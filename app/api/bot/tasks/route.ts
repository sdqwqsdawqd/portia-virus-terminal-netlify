import { botTokenValid, readBotTasks } from "@/lib/bot-bridge";
import { noStoreHeaders } from "@/lib/portia-cdn";
import { createPublicSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// Owner 2026-12-07 (bot, step 2): «/задания» — the tasks of the person whose Discord account is CONFIRMED with their access request
// (supabase/migrations/20261207000000_portia_bot_tasks.sql). Only the bot's token opens it; the bot passes the id of the member who asked.
const refuse = (status: number, code: string) => Response.json({ code }, { status, headers: noStoreHeaders });

export async function GET(request: Request) {
  if (!botTokenValid(request.headers)) return refuse(401, "unauthorized");
  const discordId = new URL(request.url).searchParams.get("discordId") ?? "";
  if (!/^[0-9]{17,20}$/u.test(discordId)) return refuse(400, "invalid");
  try {
    const result = await readBotTasks(createPublicSupabaseClient(), discordId);
    if (result.code === "ok" || result.code === "not-linked") return Response.json(result, { headers: noStoreHeaders });
    if (result.code === "unauthorized") console.error("PORTIA bot tasks: the database refused the signature");
    return refuse(result.code === "invalid" ? 400 : 503, result.code === "invalid" ? "invalid" : "bridge-unavailable");
  } catch (error) {
    console.error("PORTIA bot tasks failed", error instanceof Error ? error.name : "unknown");
    return refuse(503, "bridge-unavailable");
  }
}
