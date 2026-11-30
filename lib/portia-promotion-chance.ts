// Owner 2026-11-29 (round 4): «люди, которые имеют шанс повыситься — им приходило уведомление, что им есть шанс повыситься».
// The desktop of an approved participant reads GET /api/promotion/status in the background (the same read the «Повышение» window makes) and, when a
// request can be made now, shows one notice. A notice is shown once per person, kind and target title: the ids already shown live in this device's
// storage (a cleared storage only shows the notice again — nothing is sent anywhere).

export type PromotionChanceKind = "ordinary" | "qualification";
export type PromotionChance = { id: string; kind: PromotionChanceKind };

export const PROMOTION_CHANCE_STORAGE_KEY = "portia-promotion-chance-v1";
/** How often the desktop looks again while the page is open. */
export const PROMOTION_CHANCE_POLL_MS = 30 * 60 * 1000;
const MAX_SEEN = 50;

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/** The same rule as the window's «ДОСТУПНО СЕЙЧАС»: nothing running, and the eligibility says a request can be made. */
function canRequest(kind: PromotionChanceKind, part: unknown) {
  if (!isRecord(part) || part.active !== null || !isRecord(part.eligibility)) return false;
  const status = part.eligibility.status;
  return status === "eligible" || (kind === "ordinary" && status === "special-task");
}

/** The chance a status answer carries (the qualification first when the rank needs it), or null. */
export function promotionChance(body: unknown): PromotionChance | null {
  if (!isRecord(body) || body.promotionRecord === null || typeof body.nickname !== "string") return null;
  const nicknameKey = body.nickname.trim().toLocaleLowerCase("en-US");
  if (!nicknameKey) return null;
  const ordinary = isRecord(body.ordinary) ? body.ordinary : null;
  const qualificationFirst = isRecord(ordinary?.eligibility) && ordinary.eligibility.status === "qualification-required";
  const order: PromotionChanceKind[] = qualificationFirst ? ["qualification", "ordinary"] : ["ordinary", "qualification"];
  for (const kind of order) {
    const part = body[kind];
    if (!canRequest(kind, part)) continue;
    const eligibility = (part as { eligibility: Record<string, unknown> }).eligibility;
    const target = typeof eligibility.targetTitleId === "string" ? eligibility.targetTitleId : "";
    return { id: `${nicknameKey}:${kind}:${target}`, kind };
  }
  return null;
}

export function parseSeenChances(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.length <= 300).slice(-MAX_SEEN) : [];
  } catch { return []; }
}

/** The notice to show now (a chance not shown on this device yet) and the list to store. */
export function nextChanceNotice(seen: readonly string[], chance: PromotionChance | null): { notice: PromotionChance | null; seen: string[] } {
  if (!chance || seen.includes(chance.id)) return { notice: null, seen: [...seen] };
  return { notice: chance, seen: [...seen, chance.id].slice(-MAX_SEEN) };
}
