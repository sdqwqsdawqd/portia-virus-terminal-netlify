// Owner 2026-11-29: «База вирусов» has three sections — «Вирусы», «Патогены» (records of the same list with kind "pathogen") and «Комбинации».
// Pure helpers of the sections and of the editing of a combination; the editor's page calls them inside its draft change, so one edit is one undo step.
import { isPathogen, MAX_COMBINATION_CARDS, MAX_COMBINATION_COUNT, type CombinationCard, type PortiaContent, type RedactedSlot, type Virus, type VirusCombination } from "./portia-content.ts";
import { catalogNames, combinationVirusChoices, MAX_VIRUS_CATALOG_NAMES, normalizeVirusCatalog, virusNameKey } from "./virus-catalog.ts";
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

/** The five places of the sequence: the cards in their order, then empty places. */
export function combinationSlots(combination: Pick<VirusCombination, "cards">): (CombinationCard | null)[] {
  return Array.from({ length: MAX_COMBINATION_CARDS }, (_, index) => combination.cards[index] ?? null);
}

/** A short line of the sequence for the list: «Omega Red ×2 → Plague ×1». A withheld card is «███». */
export function combinationSequenceLine(combination: Pick<VirusCombination, "cards">): string {
  return combination.cards.map((card) => `${card.withheld ? "███" : card.virus || "—"} ×${card.count}`).join(" → ");
}

/**
 * Owner 2026-11-29 (round 2): where the name of a card comes from — a pathogen of «База вирусов», a virus of the base, or only the owner's catalog of
 * names. A record of the base wins over the catalog (a base virus called like a catalog one is that one). `catalog` is the catalog in force for the
 * editor; the visitor has no catalog (it is never sent), so a name no open record carries is read as a catalog name there (the picker offers only
 * the catalog and the base). A name neither carries — in the editor, a name the owner took out of the catalog — has no source.
 */
export type VirusSource = "catalog" | "virus" | "pathogen";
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

// Owner 2026-11-29 (round 2): the owner edits the catalog of virus names (add, rename, delete) in «Комбинации». The first change makes the draft's own
// list of the catalog in force; every name goes through the server's own normalizer (trimmed, cut, once by name, capped), so the draft never holds
// what the server would change. The server refuses the save of anyone but the owner that changes the list (lib/content-save.ts).
const draftCatalog = (draft: PortiaContent): string[] => (draft.virusCatalog ??= [...catalogNames(undefined)]);
const cleanName = (name: string) => normalizeVirusCatalog([name])?.[0] ?? "";

/** A new name at the end of the catalog; false when it is empty, already there (by name) or the catalog is full. */
export function addCatalogName(draft: PortiaContent, name: string): boolean {
  const text = cleanName(name);
  const catalog = draftCatalog(draft);
  if (!text || catalog.length >= MAX_VIRUS_CATALOG_NAMES || catalog.some((entry) => virusNameKey(entry) === virusNameKey(text))) return false;
  catalog.push(text);
  return true;
}

/** Renames a name of the catalog; the cards of every combination that named it follow. False when the new name is empty or another one's. */
export function renameCatalogName(draft: PortiaContent, index: number, name: string): boolean {
  const text = cleanName(name);
  const catalog = draftCatalog(draft);
  const old = catalog[index];
  if (old === undefined || !text || old === text) return false;
  if (catalog.some((entry, at) => at !== index && virusNameKey(entry) === virusNameKey(text))) return false;
  catalog[index] = text;
  const oldKey = virusNameKey(old);
  for (const combination of draft.combinations ?? []) for (const card of combination.cards) if (!card.withheld && virusNameKey(card.virus) === oldKey) card.virus = text;
  return true;
}

/** Removes a name of the catalog (the cards that named it keep their text). */
export function removeCatalogName(draft: PortiaContent, index: number): boolean {
  const catalog = draftCatalog(draft);
  if (index < 0 || index >= catalog.length) return false;
  catalog.splice(index, 1);
  return true;
}

export function blankCombination(id: string): VirusCombination {
  return { id, name: "НОВАЯ КОМБИНАЦИЯ", cards: [{ virus: "", count: 1 }], image: "", pros: [], cons: [], notes: "" };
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

type CardPatch = Partial<Pick<CombinationCard, "virus" | "count">>;

/** Changes one card; a card past the end is not made. */
export function setCombinationCard(combination: VirusCombination, index: number, patch: CardPatch): boolean {
  const card = combination.cards[index];
  if (!card) return false;
  if (patch.virus !== undefined) card.virus = patch.virus.trim();
  if (patch.count !== undefined) card.count = combinationCount(patch.count);
  delete card.withheld;
  return true;
}

/** A new card at the end (the next empty place); false when all five places are taken. */
export function addCombinationCard(combination: VirusCombination, virus = ""): boolean {
  if (combination.cards.length >= MAX_COMBINATION_CARDS) return false;
  combination.cards.push({ virus: virus.trim(), count: 1 });
  return true;
}

export function removeCombinationCard(combination: VirusCombination, index: number): boolean {
  if (index < 0 || index >= combination.cards.length) return false;
  combination.cards.splice(index, 1);
  return true;
}

/** Moves a card to another place of the sequence (the order matters: 1→5). */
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
