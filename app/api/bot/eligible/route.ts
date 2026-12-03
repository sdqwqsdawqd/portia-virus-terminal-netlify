import { botTokenValid } from "@/lib/bot-bridge";
import { botEligibleOf } from "@/lib/bot-eligible";
import { noStoreHeaders } from "@/lib/portia-cdn";
import { loadPromotionRoster } from "@/lib/portia-promotion-sheet";

export const dynamic = "force-dynamic";

// Owner 2026-12-03: the Discord bot asks who may move up now (lib/bot-eligible.ts) and writes each one «можно подавать на повышение» with the title.
// Only the bot's token opens it; the answer is what the promotion sheet already holds, never access or device data.
export async function GET(request: Request) {
  if (!botTokenValid(request.headers)) return Response.json({ code: "unauthorized" }, { status: 401, headers: noStoreHeaders });
  try {
    const roster = await loadPromotionRoster();
    if (roster.status !== "ok") return Response.json({ code: "sheet-unavailable" }, { status: 503, headers: noStoreHeaders });
    return Response.json({ code: "ok", people: botEligibleOf(roster.roster, new Date()) }, { headers: noStoreHeaders });
  } catch (error) {
    console.error("PORTIA bot eligible failed", error instanceof Error ? error.name : "unknown");
    return Response.json({ code: "sheet-unavailable" }, { status: 503, headers: noStoreHeaders });
  }
}
