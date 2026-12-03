// Owner 2026-11-29: «База вирусов» has three sections — «Вирусы», «Патогены» (records of the same list with kind "pathogen") and «Комбинации».
// Pure helpers of the sections and of the editing of a combination; the editor's page calls them inside its draft change, so one edit is one undo step.
import { isPathogen, MAX_CARD_ENTRIES, MAX_CARD_TOTAL, MAX_COMBINATION_CARDS, MIN_SHOWN_COMBINATION_CARDS, MAX_COMBINATION_COUNT, type CombinationCard, type CombinationEntry, type PortiaContent, type RedactedSlot, type Virus, type VirusCombination, type VirusSource } from "./portia-content.ts";
import { catalogNames, combinationVirusChoices, MAX_VIRUS_CATALOG_NAMES, normalizeVirusCatalog, pathogenCatalogNames, virusNameKey } from "./virus-catalog.ts";
import { emptyCopy } from "./app-state.ts";

export type ArchiveSection = "viruses" | "pathogens" | "combinations";
export const ARCHIVE_SECTIONS: readonly ArchiveSection[] = ["viruses", "pathogens", "combinations"];
export const archiveSectionLabels: Record<ArchiveSection, string> = { viruses: "Вирусы", pathogens: "Патогены", combinations: "Комбинации" };

/**
 * Owner 2026-11-29 (round 2): a pathogen is not a virus — a microorganism of the pathogen machine that makes its carrier stronger or weaker. Every
 * text of a section is read from here, so «Патогены» never says «вирус» and the three sections (the visitor's window, the editor and «Сайт глазами
 * уровня») say the same thing in the same place.
 */
export type ArchiveWords = {
  /** The heading of the list. */
  title: string;
  /** The list (aria-label) and its rows. */
  list: string;
  records: string;
  search: string;
  searchLabel: string;
  labels: readonly [string, string];
  noMatch: string;
  /** Nothing in the section at all. */
  empty: { heading: string; body: string };
  /** Only closed records (placeholders) for this viewer. */
  noOpen: { heading: string; body: string };
  /** Records exist, none is picked. */
  pick: string;
  create: string;
};

export const archiveWords: Record<ArchiveSection, ArchiveWords> = {
  viruses: {
    title: "База вирусов", list: "Список вирусов", records: "Записи вирусов", search: "Поиск по имени или коду", searchLabel: "Поиск вирусов",
    labels: ["СУБЪЕКТ", "СТАТУС"], noMatch: "Совпадений нет",
    empty: emptyCopy.archive,
    noOpen: { heading: "Доступных вирусов нет", body: "Все вирусы требуют более высокого допуска." },
    pick: "Выберите вирус в списке", create: "+ СОЗДАТЬ ВИРУС",
  },
  pathogens: {
    title: "База патогенов", list: "Список патогенов", records: "Записи патогенов", search: "Поиск по имени или коду", searchLabel: "Поиск патогенов",
    labels: ["ПАТОГЕН", "СТАТУС"], noMatch: "Совпадений нет",
    empty: { heading: "Патогенов пока нет", body: "Новые патогены появятся здесь после публикации." },
    noOpen: { heading: "Доступных патогенов нет", body: "Все патогены требуют более высокого допуска." },
    pick: "Выберите патоген в списке", create: "+ СОЗДАТЬ ПАТОГЕН",
  },
  combinations: {
    title: "Комбинации", list: "Список комбинаций", records: "Записи комбинаций", search: "Имя или вирус", searchLabel: "Поиск комбинаций",
    labels: ["КОМБИНАЦИЯ", "КАРТ"], noMatch: "Совпадений нет",
    empty: { heading: "Комбинаций пока нет", body: "Проверенные комбинации появятся здесь." },
    noOpen: { heading: "Доступных комбинаций нет", body: "Все комбинации требуют более высокого допуска." },
    pick: "Выберите комбинацию в списке", create: "+ СОЗДАТЬ КОМБИНАЦИЮ",
  },
};

/** The words of one record of the list: a virus or a pathogen (the noun in its cases, the bin, the search mark). */
export function recordWords(virus: Pick<Virus, "kind">) {
  return isPathogen(virus)
    ? { one: "патоген", of: "патогена", by: "патогеном", One: "Патоген", ONE: "ПАТОГЕН", inBin: "ПАТОГЕН В КОРЗИНЕ", mark: "PTG", letter: "P", mutations: "МУТАЦИИ ПАТОГЕНА" } as const
    : { one: "вирус", of: "вируса", by: "вирусом", One: "Вирус", ONE: "ВИРУС", inBin: "ВИРУС В КОРЗИНЕ", mark: "VIS", letter: "V", mutations: "МУТАЦИИ ВИРУСА" } as const;
}

/** The records of a virus section in the order of the list (viruses without the pathogens, or the pathogens alone). */
export function sectionViruses<T extends Pick<Virus, "kind">>(viruses: readonly T[], section: Exclude<ArchiveSection, "combinations">): T[] {
  return viruses.filter((virus) => (section === "pathogens") === isPathogen(virus));
}

/** The closed slots the server sent for a section (a copy built before the sections has none for pathogens and combinations). */
export function sectionPlaceholders(redaction: PortiaContent["redaction"], section: ArchiveSection): RedactedSlot[] | undefined {
  if (!redaction) return undefined;
  return section === "viruses" ? redaction.viruses : section === "pathogens" ? redaction.pathogens ?? [] : redaction.combinations ?? [];
}

/** How many records a section has for this viewer, the closed ones included (they stand in the list as placeholders). */
export function sectionCount(content: Pick<PortiaContent, "viruses" | "combinations" | "redaction">, section: ArchiveSection): number {
  const closed = sectionPlaceholders(content.redaction, section)?.length ?? 0;
  if (section === "combinations") return (content.combinations ?? []).length + closed;
  return sectionViruses(content.viruses, section).length + closed;
}

/** The section a virus record of the list stands in. */
export const sectionOfVirus = (virus: Pick<Virus, "kind">): ArchiveSection => (isPathogen(virus) ? "pathogens" : "viruses");

/** The places of the sequence: the cards in their order, then empty places up to MIN_SHOWN_COMBINATION_CARDS. */
export function combinationSlots(combination: Pick<VirusCombination, "cards">): (CombinationCard | null)[] {
  return Array.from({ length: Math.max(MIN_SHOWN_COMBINATION_CARDS, combination.cards.length) }, (_, index) => combination.cards[index] ?? null);
}

/** One entry as text: «Omega Red ×2»; a withheld one is «███ ×2». */
export const combinationEntryText = (entry: CombinationEntry) => `${entry.withheld ? "███" : entry.name || "—"} ×${entry.count}`;

/** A short line of the sequence for the list: «Omega Red ×2 + Cat ×1 → Plague ×1». An empty card is «—». */
export function combinationSequenceLine(combination: Pick<VirusCombination, "cards">): string {
  return combination.cards.map((card) => (card.entries.length ? card.entries.map(combinationEntryText).join(" + ") : "—")).join(" → ");
}

/** Every name the cards of a combination carry (the search of the list reads them). */
export const combinationNames = (combination: Pick<VirusCombination, "cards">) => combination.cards.flatMap((card) => card.entries.flatMap((entry) => (entry.withheld ? [] : [entry.name])));

/** How many cards of a combination hold at least one entry. */
export const filledCardCount = (combination: Pick<VirusCombination, "cards">) => combination.cards.filter((card) => card.entries.length > 0).length;

/**
 * Owner 2026-11-29 (round 2): where the name of a card comes from — a pathogen of «База вирусов», a virus of the base, or only the owner's catalog of
 * names. A record of the base wins over the catalog (a base virus called like a catalog one is that one). `catalog` is the catalog in force for the
 * editor; the visitor has no catalog (it is never sent), so a name no open record carries is read as a catalog name there (the picker offers only
 * the catalog and the base). A name neither carries — in the editor, a name the owner took out of the catalog — has no source.
 */
export type { VirusSource };
export const virusSourceLabels: Record<VirusSource, string> = { catalog: "каталог", virus: "база", pathogen: "патоген" };
export function virusSourceOf(records: readonly Pick<Virus, "name" | "kind">[], catalog?: readonly string[]): (name: string) => VirusSource | undefined {
  const pathogens = new Set(records.filter(isPathogen).map((record) => virusNameKey(record.name)));
  const viruses = new Set(records.filter((record) => !isPathogen(record)).map((record) => virusNameKey(record.name)));
  const listed = catalog ? new Set(catalog.map(virusNameKey)) : null;
  return (name) => {
    const key = virusNameKey(name);
    if (!key) return undefined;
    if (pathogens.has(key)) return "pathogen";
    if (viruses.has(key)) return "virus";
    return !listed || listed.has(key) ? "catalog" : undefined;
  };
}

/** The names a card may pick: the catalog and the names of «База вирусов» (viruses and pathogens, the live list), merged by name. */
export function combinationChoicesOf(content: Pick<PortiaContent, "viruses" | "virusCatalog">): string[] {
  return combinationVirusChoices(content.viruses.map((virus) => virus.name), catalogNames(content.virusCatalog));
}

/** Owner 2026-11-29 (round 3): a choice of the picker of an entry — a name and where it comes from. */
export type CombinationChoice = { name: string; source: VirusSource; mutation?: string };

/** «Гу вирус (вариация 3)» — how a choice and an entry of a variation read. */
export const combinationEntryLabel = (name: string, mutation?: string) => (mutation ? `${name} (${mutation})` : name);

/**
 * The choices of the picker: every name of combinationChoicesOf with its source (a record of the base wins over the catalog by name), then the owner's
 * catalog of pathogen names (round 3) the list does not hold yet, as pathogens.
 */
export function combinationSourcedChoices(content: Pick<PortiaContent, "viruses" | "virusCatalog" | "pathogenCatalog">): CombinationChoice[] {
  const sourceOf = virusSourceOf(content.viruses, catalogNames(content.virusCatalog));
  const choices: CombinationChoice[] = combinationChoicesOf(content).map((name) => ({ name, source: sourceOf(name) ?? "catalog" }));
  const seen = new Set(choices.map((choice) => virusNameKey(choice.name)));
  for (const name of pathogenCatalogNames(content.pathogenCatalog)) if (!seen.has(virusNameKey(name))) { seen.add(virusNameKey(name)); choices.push({ name, source: "pathogen" }); }
  // Owner 2026-12-02 (plan step 2): after a record of the base come its variations, each a choice of its own — the calculator counts their numbers.
  for (const record of content.viruses) {
    const source: VirusSource = record.kind === "pathogen" ? "pathogen" : "virus";
    for (const mutation of record.mutations) if (mutation.name.trim()) choices.push({ name: record.name, source, mutation: mutation.name.trim() });
  }
  // Owner 2026-11-29 (round 4, «сперва каталоги, потом база, потом патогенные»): the names in groups by source, each group in its own order.
  const rank: Record<VirusSource, number> = { catalog: 0, virus: 1, pathogen: 2 };
  return choices.map((choice, index) => ({ choice, index })).sort((a, b) => rank[a.choice.source] - rank[b.choice.source] || a.index - b.index).map(({ choice }) => choice);
}

// Owner 2026-11-29 (round 2): the owner edits the catalog of virus names (add, rename, delete) in «Комбинации». The first change makes the draft's own
// list of the catalog in force; every name goes through the server's own normalizer (trimmed, cut, once by name, capped), so the draft never holds
// what the server would change. The server refuses the save of anyone but the owner that changes the list (lib/content-save.ts).
// Owner 2026-11-29 (round 3): the same edits for the catalog of pathogen names (`kind: "pathogen"`).
export type CatalogKind = "virus" | "pathogen";
const draftCatalog = (draft: PortiaContent, kind: CatalogKind = "virus"): string[] => (kind === "pathogen" ? (draft.pathogenCatalog ??= [...pathogenCatalogNames(undefined)]) : (draft.virusCatalog ??= [...catalogNames(undefined)]));
const cleanName = (name: string) => normalizeVirusCatalog([name])?.[0] ?? "";

/** A new name at the end of the catalog; false when it is empty, already there (by name) or the catalog is full. */
export function addCatalogName(draft: PortiaContent, name: string, kind: CatalogKind = "virus"): boolean {
  const text = cleanName(name);
  const catalog = draftCatalog(draft, kind);
  if (!text || catalog.length >= MAX_VIRUS_CATALOG_NAMES || catalog.some((entry) => virusNameKey(entry) === virusNameKey(text))) return false;
  catalog.push(text);
  return true;
}

/** Renames a name of the catalog; the cards of every combination that named it follow. False when the new name is empty or another one's. */
export function renameCatalogName(draft: PortiaContent, index: number, name: string, kind: CatalogKind = "virus"): boolean {
  const text = cleanName(name);
  const catalog = draftCatalog(draft, kind);
  const old = catalog[index];
  if (old === undefined || !text || old === text) return false;
  if (catalog.some((entry, at) => at !== index && virusNameKey(entry) === virusNameKey(text))) return false;
  catalog[index] = text;
  const oldKey = virusNameKey(old);
  for (const combination of draft.combinations ?? []) for (const card of combination.cards) for (const entry of card.entries) if (!entry.withheld && entry.source === (kind === "pathogen" ? "pathogen" : "catalog") && virusNameKey(entry.name) === oldKey) entry.name = text;
  return true;
}

/** Removes a name of the catalog (the entries that named it keep their text). */
export function removeCatalogName(draft: PortiaContent, index: number, kind: CatalogKind = "virus"): boolean {
  const catalog = draftCatalog(draft, kind);
  if (index < 0 || index >= catalog.length) return false;
  catalog.splice(index, 1);
  return true;
}

export function blankCombination(id: string): VirusCombination {
  return { id, name: "НОВАЯ КОМБИНАЦИЯ", cards: [], image: "", pros: [], cons: [], notes: "" };
}

export function findCombination(content: Pick<PortiaContent, "combinations">, id: string): VirusCombination | undefined {
  return (content.combinations ?? []).find((item) => item.id === id);
}

/** Adds a new combination at the end of the list; returns its id. */
export function addCombination(draft: PortiaContent, id: string): string {
  (draft.combinations ??= []).push(blankCombination(id));
  return id;
}

export function removeCombination(draft: PortiaContent, id: string): boolean {
  const list = draft.combinations ?? [];
  const index = list.findIndex((item) => item.id === id);
  if (index < 0) return false;
  list.splice(index, 1);
  return true;
}

export function moveCombination(draft: PortiaContent, from: number, to: number): boolean {
  const list = draft.combinations ?? [];
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= list.length || to >= list.length || from === to) return false;
  const [item] = list.splice(from, 1);
  list.splice(to, 0, item);
  return true;
}

/** A count as typed: a whole number 1..MAX_COMBINATION_COUNT, anything else 1. */
export function combinationCount(value: unknown): number {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : Number.NaN;
  return Number.isFinite(number) ? Math.min(MAX_COMBINATION_COUNT, Math.max(1, Math.round(number))) : 1;
}

/** The card at a place of the sequence; a place past the end makes the empty cards up to it (the editor shows empty places to fill). */
export function cardAt(combination: Pick<VirusCombination, "cards">, index: number): CombinationCard | null {
  if (!Number.isInteger(index) || index < 0 || index >= MAX_COMBINATION_CARDS) return null;
  while (combination.cards.length <= index) combination.cards.push({ entries: [] });
  return combination.cards[index];
}

/** Owner 2026-11-29 (round 4): how many viruses and pathogens a card holds, the counts summed (at most MAX_CARD_TOTAL). */
export const cardTotal = (card: CombinationCard | undefined | null) => (card?.entries ?? []).reduce((sum, entry) => sum + entry.count, 0);

/** The most an entry of a card may count: what the other entries leave of MAX_CARD_TOTAL (an entry not yet in the card: `at` = -1). */
export function cardRoom(card: CombinationCard | undefined | null, at = -1): number {
  const others = (card?.entries ?? []).reduce((sum, entry, index) => (index === at ? sum : sum + entry.count), 0);
  return Math.max(0, MAX_CARD_TOTAL - others);
}

/** A new entry at the end of a card (the card is made when the place was empty); false when the name is empty or the card is full (five in all). */
export function addCardEntry(combination: Pick<VirusCombination, "cards">, index: number, choice: CombinationChoice, count = 1): boolean {
  const name = choice.name.trim();
  if (!name) return false;
  const card = cardAt(combination, index);
  if (!card || card.entries.length >= MAX_CARD_ENTRIES) return false;
  const room = cardRoom(card);
  if (room <= 0) return false;
  card.entries.push({ source: choice.source, name, count: Math.min(room, combinationCount(count)), ...(choice.mutation ? { mutation: choice.mutation } : {}) });
  return true;
}

/** Changes one entry of a card (another name with its source, or the count). */
export function setCardEntry(combination: Pick<VirusCombination, "cards">, index: number, at: number, patch: { choice?: CombinationChoice; count?: unknown }): boolean {
  const entry = combination.cards[index]?.entries[at];
  if (!entry) return false;
  if (patch.choice) {
    const name = patch.choice.name.trim();
    if (!name) return false;
    entry.name = name;
    entry.source = patch.choice.source;
    // Owner 2026-12-02 (plan step 2): picking the virus itself clears the variation the entry stood for.
    if (patch.choice.mutation) entry.mutation = patch.choice.mutation; else delete entry.mutation;
    delete entry.withheld;
  }
  if (patch.count !== undefined) entry.count = Math.max(1, Math.min(cardRoom(combination.cards[index], at), combinationCount(patch.count)));
  return true;
}

export function removeCardEntry(combination: Pick<VirusCombination, "cards">, index: number, at: number): boolean {
  const entries = combination.cards[index]?.entries;
  if (!entries || at < 0 || at >= entries.length) return false;
  entries.splice(at, 1);
  return true;
}

/** Moves an entry inside its card (the order inside a card matters too). */
export function moveCardEntry(combination: Pick<VirusCombination, "cards">, index: number, from: number, to: number): boolean {
  const entries = combination.cards[index]?.entries;
  if (!entries || !Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= entries.length || to >= entries.length || from === to) return false;
  const [entry] = entries.splice(from, 1);
  entries.splice(to, 0, entry);
  return true;
}

/** A new empty place after the ones shown («+ КАРТА»: the shown empty places become cards first); false when all the places are taken. */
export function addCombinationCard(combination: Pick<VirusCombination, "cards">): boolean {
  const shown = Math.max(MIN_SHOWN_COMBINATION_CARDS, combination.cards.length);
  if (shown >= MAX_COMBINATION_CARDS) return false;
  return cardAt(combination, shown) !== null;
}

export function removeCombinationCard(combination: Pick<VirusCombination, "cards">, index: number): boolean {
  if (index < 0 || index >= combination.cards.length) return false;
  combination.cards.splice(index, 1);
  return true;
}

/** Moves a card to another place of the sequence (the order matters: 1→N). */
export function moveCombinationCard(combination: VirusCombination, from: number, to: number): boolean {
  const length = combination.cards.length;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= length || to >= length || from === to) return false;
  const [card] = combination.cards.splice(from, 1);
  combination.cards.splice(to, 0, card);
  return true;
}

export type PhraseSide = "pros" | "cons";

/** Picks or drops a phrase of the record (its own text is kept in the record). */
export function toggleCombinationPhrase(combination: VirusCombination, side: PhraseSide, phrase: string): boolean {
  const text = phrase.trim();
  if (!text) return false;
  const list = combination[side];
  const at = list.indexOf(text);
  if (at >= 0) list.splice(at, 1);
  else list.push(text);
  return true;
}

/** A new phrase goes into the shared catalog (once) and is picked for the record. */
export function addCombinationPhrase(draft: PortiaContent, combinationId: string, side: PhraseSide, phrase: string): boolean {
  const text = phrase.trim();
  const combination = findCombination(draft, combinationId);
  if (!text || !combination) return false;
  const catalog = (draft.combinationPhrases ??= { pros: [], cons: [] });
  if (!catalog[side].includes(text)) catalog[side].push(text);
  if (!combination[side].includes(text)) combination[side].push(text);
  return true;
}

/** The phrases the editor offers for a side: the catalog, then the record's own phrases the catalog does not hold (each once). */
export function phraseChoices(catalog: PortiaContent["combinationPhrases"], combination: Pick<VirusCombination, PhraseSide>, side: PhraseSide): string[] {
  return [...new Set([...(catalog?.[side] ?? []), ...combination[side]])];
}
