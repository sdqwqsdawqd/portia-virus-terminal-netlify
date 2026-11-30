import { botTokenValid } from "@/lib/bot-bridge";
import { botStatusOf } from "@/lib/bot-status";
import { isRobloxUsername } from "@/lib/roblox-username";
import { noStoreHeaders } from "@/lib/portia-cdn";
import { findPromotionRosterEntry, loadPromotionRoster } from "@/lib/portia-promotion-sheet";

export const dynamic = "force-dynamic";

// Owner 2026-11-30: «/статус ник» of the Discord bot — the promotion state of one nickname from the sheet (lib/bot-status.ts). Only the bot's token.
export async function GET(request: Request) {
  if (!botTokenValid(request.headers)) return Response.json({ code: "unauthorized" }, { status: 401, headers: noStoreHeaders });
  // A Roblox nickname only (3–20 letters, digits, one «_»): nothing else reaches the sheet lookup.
  const nick = new URL(request.url).searchParams.get("nick")?.trim() ?? "";
  if (!isRobloxUsername(nick)) return Response.json({ code: "invalid" }, { status: 400, headers: noStoreHeaders });
  try {
    const roster = await loadPromotionRoster();
    if (roster.status !== "ok") return Response.json({ code: "sheet-unavailable" }, { status: 503, headers: noStoreHeaders });
    return Response.json({ code: "ok", ...botStatusOf(nick, findPromotionRosterEntry(roster.roster, nick), new Date()) }, { headers: noStoreHeaders });
  } catch (error) {
    console.error("PORTIA bot status failed", error instanceof Error ? error.name : "unknown");
    return Response.json({ code: "sheet-unavailable" }, { status: 503, headers: noStoreHeaders });
  }
}
