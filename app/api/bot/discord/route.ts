import { answerAccessDiscord, botTokenValid, parseDiscordAnswer } from "@/lib/bot-bridge";
import { noStoreHeaders } from "@/lib/portia-cdn";
import { parseLimitedJsonObject } from "@/lib/request-json";
import { createPublicSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// Owner 2026-12-03: the owner of the Discord account given with an access request pressed «Это я» or «Не я» in the bot's private message; the
// bot reports it here with the question (the link job) and the presser's id and username. Only the bot's token opens it; the site server signs
// the call to the database, which refuses an answer to an old or withdrawn question and a press by another account.
const refuse = (status: number, code: string) => Response.json({ code }, { status, headers: noStoreHeaders });

export async function POST(request: Request) {
  if (!botTokenValid(request.headers)) return refuse(401, "unauthorized");
  try {
    const answer = parseDiscordAnswer(await parseLimitedJsonObject(request, 1024));
    if (!answer) return refuse(400, "invalid");
    const result = await answerAccessDiscord(createPublicSupabaseClient(), answer);
    if (result.code === "confirmed" || result.code === "denied") return Response.json(result, { headers: noStoreHeaders });
    if (result.code === "stale" || result.code === "other-account" || result.code === "not-found") return refuse(409, result.code);
    // Review 2026-12-03 (info): a refused signature means the two secrets differ — said in the log, never to the caller.
    if (result.code === "unauthorized") console.error("PORTIA bot discord answer: the database refused the signature");
    return refuse(result.code === "invalid" ? 400 : 503, result.code === "invalid" ? "invalid" : "bridge-unavailable");
  } catch (error) {
    console.error("PORTIA bot discord answer failed", error instanceof Error ? error.name : "unknown");
    return refuse(503, "bridge-unavailable");
  }
}
