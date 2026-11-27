import type { Broadcast } from "./portia-content.ts";

export type BroadcastTab = "news" | "quests";
export type QuestState = "active" | "upcoming" | "finished";

// Tasks are assignments like quests, so they share the quests tab (D-03).
export function broadcastTabOf(type: Broadcast["type"]): BroadcastTab {
  return type === "news" ? "news" : "quests";
}

// Quest state comes from the visitor's local date (D-03); YYYY-MM-DD strings compare as dates.
export function localDateKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Start and end are inclusive; an empty or missing side is ignored, so undated quests are active.
export function questState(item: Partial<Pick<Broadcast, "startsAt" | "endsAt">>, today: string): QuestState {
  if (item.startsAt && today < item.startsAt) return "upcoming";
  if (item.endsAt && today > item.endsAt) return "finished";
  return "active";
}

// D-18: ISO day strings compare as dates; the editor blocks a reversed quest, the server accepts it.
export function questDateError(item: Pick<Broadcast, "type" | "startsAt" | "endsAt">): boolean {
  return item.type === "quest" && !!item.startsAt && !!item.endsAt && item.endsAt < item.startsAt;
}

// CONT-05: the first card of `to` that moved between news and quests; ids are stable since 09-03, so matching by id is safe.
export function categoryChange(from: Broadcast[], to: Broadcast[]): { id: string; tab: BroadcastTab } | null {
  for (const card of to) {
    const before = from.find((item) => item.id === card.id);
    if (before && broadcastTabOf(before.type) !== broadcastTabOf(card.type)) return { id: card.id, tab: broadcastTabOf(card.type) };
  }
  return null;
}

export function formatQuestDay(day: string): string {
  return day ? day.split("-").reverse().join(".") : "";
}

const stateRank: Record<QuestState, number> = { active: 0, upcoming: 1, finished: 2 };

// Published items of one tab. News: important first. Quests: active, upcoming, finished; tasks count as active.
// Editor order otherwise (sort is stable).
// Owner 2026-11-24 (26.2-12): after «Важно» (news) or the quest state, the newer publishing day comes first; a record without a day keeps its
// place after the dated ones. The sort is stable, so equal days keep the editor's order.
const byDay = (a: Broadcast, b: Broadcast) => {
  const dayA = a.publishedAt ?? "";
  const dayB = b.publishedAt ?? "";
  if (!dayA || !dayB) return Number(!dayA) - Number(!dayB);
  return dayA < dayB ? 1 : dayA > dayB ? -1 : 0;
};

export function broadcastFeed(broadcasts: Broadcast[], tab: BroadcastTab, today: string): Broadcast[] {
  const list = broadcasts.filter((item) => item.published && broadcastTabOf(item.type) === tab);
  if (tab === "news") return list.sort((a, b) => Number(b.important === true) - Number(a.important === true) || byDay(a, b));
  const rank = (item: Broadcast) => (item.type === "quest" ? stateRank[questState(item, today)] : 0);
  return list.sort((a, b) => rank(a) - rank(b) || byDay(a, b));
}

// Owner 2026-11-22, item 11 (variant 2 «Главная новость»): a wide maximized «Сводка» shows the first record of the feed large on the left and the
// rest in two columns. A record has no publishing date: the editor puts a new one on top and «Важно» news are pinned first, so the first is the lead.
export function broadcastLead<T>(feed: readonly T[]): { lead: T | null; rest: T[] } {
  return { lead: feed[0] ?? null, rest: feed.slice(1) };
}

// Seen quest ids come from visitor-editable storage: only an array of strings counts, anything else is "nothing seen".
export function parseSeenQuestIds(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

const activePublishedQuests = (list: Broadcast[], today: string) => list.filter((item) => item.published && item.type === "quest" && questState(item, today) === "active");

// One window for all unseen active quests: the first in editor order, `more` counts the rest (D-03).
export function questPopup(list: Broadcast[], seen: string[], today: string): { quest: Broadcast; more: number } | null {
  const unseen = activePublishedQuests(list, today).filter((item) => !seen.includes(item.id));
  return unseen.length ? { quest: unseen[0], more: unseen.length - 1 } : null;
}

const SEEN_QUEST_LIMIT = 200;

// Nothing is pruned by this tab's list (a stale tab would drop a quest seen elsewhere and it would pop up again); the oldest stored ids go once SEEN_QUEST_LIMIT is passed.
// shortcut: more than SEEN_QUEST_LIMIT active quests at once would exceed the cap, upgrade if that ever happens.
export function markQuestsSeen(list: Broadcast[], seen: string[], today: string): string[] {
  const active = new Set(activePublishedQuests(list, today).map((item) => item.id));
  const all = [...new Set([...seen, ...active])];
  let drop = all.length - SEEN_QUEST_LIMIT;
  return all.filter((id) => active.has(id) || drop-- <= 0);
}

// Owner 2026-11-27 (batch 14): the kind of a record is chosen by the button that adds it; one quiet line each says what it is (D-56: ≤ 6 words).
// News: in the news feed, an important one is pinned on top. A weekly quest: its dates and conditions; while active it pops up for visitors
// (questPopup). A task: an assignment without dates, always among the active ones (broadcastFeed ranks it as active, it never pops up).
export const broadcastKindCopy = {
  news: { add: "+ НОВАЯ НОВОСТЬ", hint: "Объявление в ленте; важную закрепляют сверху" },
  quest: { add: "+ ЕЖЕНЕДЕЛЬНЫЙ КВЕСТ", hint: "Со сроками; активный всплывает у посетителей" },
  task: { add: "+ ЗАДАЧА", hint: "Поручение без сроков, всегда среди активных" },
} as const;
