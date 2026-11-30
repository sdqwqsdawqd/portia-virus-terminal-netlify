import { botTokenValid, claimBotJobs, finishBotJob, parseBotFinish } from "@/lib/bot-bridge";
import { noStoreHeaders } from "@/lib/portia-cdn";
import { parseLimitedJsonObject } from "@/lib/request-json";
import { createPublicSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// Owner 2026-11-30: the Portia Discord bot takes its jobs here (GET) and answers each one (POST). Only the bot's token opens it; the site server
// signs the call to the database (lib/bot-bridge.ts). No cookie, no session: the public client, every refusal is a short JSON with no-store.

const refuse = (status: number, code: string) => Response.json({ code }, { status, headers: noStoreHeaders });

export async function GET(request: Request) {
  if (!botTokenValid(request.headers)) return refuse(401, "unauthorized");
  try {
    const claimed = await claimBotJobs(createPublicSupabaseClient());
    if (!claimed) return refuse(503, "bridge-unavailable");
    return Response.json({ code: "ok", ...claimed }, { headers: noStoreHeaders });
  } catch (error) {
    console.error("PORTIA bot claim failed", error instanceof Error ? error.name : "unknown");
    return refuse(503, "bridge-unavailable");
  }
}

export async function POST(request: Request) {
  if (!botTokenValid(request.headers)) return refuse(401, "unauthorized");
  try {
    const finish = parseBotFinish(await parseLimitedJsonObject(request, 8 * 1024));
    if (!finish) return refuse(400, "invalid");
    const code = await finishBotJob(createPublicSupabaseClient(), finish);
    if (code === "updated" || code === "not-claimed") return Response.json({ code }, { headers: noStoreHeaders });
    return refuse(code === "invalid" ? 400 : 503, code);
  } catch (error) {
    console.error("PORTIA bot finish failed", error instanceof Error ? error.name : "unknown");
    return refuse(503, "bridge-unavailable");
  }
}
