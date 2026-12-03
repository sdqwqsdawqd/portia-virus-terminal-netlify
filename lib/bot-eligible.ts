import { promotionEligibility, promotionTitle, type PromotionRosterEntry } from "./portia-promotion.ts";

// Owner 2026-12-03: «ЛС „можно подавать на повышение“, говоря на какое звание». The bot asks the site (GET /api/bot/eligible) who may move up NOW,
// by the same sheet and the same rule as the «Повышение» window (lib/portia-promotion.ts), and writes to each one once per step. Only what the
// sheet already shows the leaders leaves the site: the nickname, the title, the next title and the day the wait ended.

export type BotEligibleWay = "ordinary" | "qualification" | "special";
export type BotEligible = { nickname: string; title: string; nextTitle: string; way: BotEligibleWay; since: string };

/** The cap of one answer: the sheet has far fewer people; a broken sheet never makes the bot write to hundreds at once. */
export const MAX_BOT_ELIGIBLE = 300;

/**
 * Everyone whose wait is over: «ordinary» — may ask for the tasks of the next title; «qualification» — the next title needs the qualification
 * first; «special» — the special task of the top title, given by a reviewer. A person still waiting, waiting for the sheet, or at the top is
 * not listed. `since` is the day the wait ended (column E), so the bot writes again only after a new wait.
 */
export function botEligibleOf(roster: readonly PromotionRosterEntry[], now: Date): BotEligible[] {
  const found: BotEligible[] = [];
  for (const entry of roster) {
    if (!entry.nextTitleId) continue;
    let status: string;
    try {
      status = promotionEligibility(entry, { now, kind: "ordinary" }).status;
    } catch {
      continue;
    }
    const way: BotEligibleWay | null = status === "eligible" ? "ordinary" : status === "qualification-required" ? "qualification" : status === "special-task" ? "special" : null;
    if (!way) continue;
    found.push({ nickname: entry.nickname, title: promotionTitle(entry.titleId).label, nextTitle: promotionTitle(entry.nextTitleId).label, way, since: entry.availableFrom });
    if (found.length >= MAX_BOT_ELIGIBLE) break;
  }
  return found;
}
