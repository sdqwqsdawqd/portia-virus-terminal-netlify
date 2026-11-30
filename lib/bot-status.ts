import { promotionAvailabilityText, promotionEligibility, promotionTitle, type PromotionRosterEntry } from "./portia-promotion.ts";

// Owner 2026-11-30: «/статус ник» in Discord. The bot asks the site (GET /api/bot/status?nick=…), the site answers from the promotion sheet with the
// same rule the «Повышение» window uses (lib/portia-promotion.ts promotionEligibility): the title, the next one, when a request opens. Only what the
// sheet already shows the leaders — no access data, no device, no answers of a test.

export type BotStatus =
  | { found: false; nickname: string }
  | { found: true; nickname: string; title: string; nextTitle: string | null; state: string; line: string };

const stateLines: Record<string, string> = {
  eligible: "Можно подать заявку на повышение.",
  "qualification-required": "Сначала квалификационная проверка.",
  "special-task": "Особое задание выдаёт проверяющий.",
  "awaiting-sheet-change": "Ждёт смены звания в таблице.",
};

export function botStatusOf(nickname: string, entry: PromotionRosterEntry | undefined, now: Date): BotStatus {
  if (!entry) return { found: false, nickname };
  const eligibility = promotionEligibility(entry, { now, kind: "ordinary" });
  const line = eligibility.status === "cooldown"
    ? promotionAvailabilityText(eligibility.availableAt, now) ?? "Повышение пока недоступно."
    : stateLines[eligibility.status] ?? "Повышение пока недоступно.";
  return { found: true, nickname: entry.nickname, title: promotionTitle(entry.titleId).label, nextTitle: entry.nextTitleId ? promotionTitle(entry.nextTitleId).label : null, state: eligibility.status, line };
}
