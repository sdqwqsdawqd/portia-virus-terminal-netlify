import type { AccessLevel } from "./access-levels.ts";
import type { ImageFraming } from "./image-framing.ts";
import type { CalcReset, VirusCalc } from "./virus-calc.ts";
import type { CombinationRule } from "./combination-rules.ts";

export type Mutation = {
  name: string;
  description: string;
  image: string;
  // D-63: the visible part of the picture; absent means the whole picture as before.
  imageFraming?: ImageFraming;
  /**
   * Owner 2026-12-02 (round 10, «мутации должны быть как разновидность вирусов со своими уровнями опасности, уроном, скоростью»): a variation is
   * almost a virus of its own — its own numbers, abilities and risks (the same shape and the same per-category levels as the virus's), its own
   * danger, and when it appears. No field is «not worked out yet», which is what most of them are.
   */
  calc?: VirusCalc;
  /** One of classificationOptions.danger; an empty value is no danger told. Kept for the records written before `marks`. */
  danger?: string;
  /**
   * Owner 2026-12-02 (round 16, «вместо опасности можно было выбрать иконку Протея, Абраксаса, Риска, Обливиума, Полиморфа, Инфернара»): the marks
   * of a variation — canonical classification values of any axis, by name, in the order of the axes. Compact icons the reader understands at once.
   */
  marks?: string[];
  /** «Вариация» (no field) or «Порождение» — what the virus makes in the carrier, a creature of its own that helps it. */
  kind?: MutationKind;
  /** When the variation appears: the chance, after how long (seconds), and a line for what is not a number. */
  trigger?: MutationTrigger;
};

/** Owner 2026-12-02 (round 12): no «через сколько» — the owner has no such number and does not want the field. */
export type MutationTrigger = { chance: number | null; note: string };

/**
 * Owner 2026-12-02 (round 12): «есть мутации именно самого вируса, и есть… пешки, которые ему помогают — результат самого вируса, что он
 * производит». A record of this list is therefore either a VARIATION of the virus (the carrier itself becomes it) or a SPAWN it makes.
 */
export const MUTATION_KINDS = ["variation", "spawn"] as const;
export type MutationKind = (typeof MUTATION_KINDS)[number];
export const mutationKindLabels: Record<MutationKind, string> = { variation: "Вариация", spawn: "Порождение" };
/** Owner 2026-12-02 (round 16): what each kind means, shown when the pointer rests on its chip. */
export const mutationKindHints: Record<MutationKind, string> = {
  variation: "Во что носитель может превратиться сам, с таким шансом",
  spawn: "Кого вирус создаёт в придачу к носителю: помощника, который ему служит",
};

export type RichTextStyle = {
  color?: string;
  fontSize?: number;
  fontWeight?: number;
  backgroundColor?: string;
  backgroundOpacity?: number;
  /** Owner 2026-11-27: a link to another page of the site, `info:<id>` or `guide:<id>` only (lib/rich-link.ts); never a URL. */
  link?: string;
};

export type RichTextRun = {
  text: string;
  style?: RichTextStyle;
};

export type RichTextDocument = {
  runs: RichTextRun[];
};

export type ScientistLog = {
  id: string;
  title: string;
  scientist: string;
  lockedLevel: number;
  content: string[];
  richContent?: RichTextDocument;
  // Phase 24, D-12: set only by the server redaction on a record the visitor may not read (title and scientist stay, the text does not). Never stored.
  withheld?: true;
};

export const classificationOptions = {
  danger: [
    { value: "Гефест", level: 1 },
    { value: "Протей", level: 2 },
    { value: "Апейрон", level: 3 },
  ],
  spread: [
    { value: "Номос", level: 1 },
    { value: "Тезей", level: 2 },
    { value: "Абраксас", level: 3 },
  ],
  // OWN-03 (owner 2026-11-20): six routes, then «Не распространяется», which excludes the others. Owner 2026-12-02: «Неизвестно» is retired —
  // an unfilled route shows no cell at all. The same names as TRANSMISSION_CHOICES in lib/transmission-routes.ts (lib/transmission-routes.test.ts
  // keeps them equal).
  transmission: [
    { value: "Аэрозольный" },
    { value: "Контактно-бытовой" },
    { value: "Фекально-оральный" },
    { value: "Трансмиссивный" },
    { value: "Гемоконтактный" },
    { value: "Половой путь" },
    // Owner 2026-11-29 (round 3): for viruses and pathogens alike.
    { value: "Не распространяется" },
  ],
  escapeRisk: [
    { value: "Предупреждение", level: 1 },
    { value: "Риск", level: 2 },
    { value: "Эснов", level: 3 },
  ],
  mind: [
    { value: "Люцидиум", level: 1 },
    { value: "Транзитиум", level: 2 },
    { value: "Обливиум", level: 3 },
  ],
  appearance: [
    { value: "Изоморф", level: 1 },
    { value: "Полиморф", level: 2 },
    { value: "Ксеноморф", level: 3 },
  ],
  behavior: [
    { value: "Стабилар", level: 1 },
    { value: "Импульсар", level: 2 },
    { value: "Инфернар", level: 3 },
  ],
} satisfies Record<keyof Virus["classification"], readonly { value: string; level?: number }[]>;

// D-35 / D-36(а): the old names of the three renamed axes, mapped to the new ones with the same level.
// Saved records may still carry an old name until the SQL rewrite (20-21) runs; reading maps it, saving writes the new name.
export const legacyClassificationNames: Readonly<Record<string, string>> = Object.freeze({
  "Рубедо": "Люцидиум", "Альбедо": "Транзитиум", "Нигредо": "Обливиум",
  "Фобус": "Стабилар", "Ареус": "Импульсар", "Селенус": "Инфернар",
  "Нюктея": "Изоморф", "Морфея": "Полиморф", "Дедалея": "Ксеноморф",
});

/**
 * Owner 2026-12-02 (round 16): the values a variation may be marked with — every classification axis but the routes of transmission (those say how a
 * virus travels, not what a variation is). The order is the order of the axes, so marks always read the same way round.
 * Owner 2026-12-02 (round 17, «всего лишь 6, по одному на классификацию; странно, что можно выбрать несколько одной и той же»): ONE value per axis.
 * The editor shows six marks and steps each one through its three levels, so the marks of a variation read like the classification of a virus.
 */
export const MUTATION_MARK_AXES = ["danger", "spread", "escapeRisk", "mind", "appearance", "behavior"] as const;
export type MutationMarkAxis = (typeof MUTATION_MARK_AXES)[number];
export const mutationMarkAxisLabels: Record<MutationMarkAxis, string> = {
  danger: "Опасность", spread: "Распространение", escapeRisk: "Риск побега", mind: "Разум", appearance: "Внешность", behavior: "Поведение",
};
export const MUTATION_MARK_VALUES: readonly string[] = Object.freeze(MUTATION_MARK_AXES.flatMap((axis) => classificationOptions[axis].map((option) => option.value)));

/** The axis a mark belongs to, or undefined for a value of no axis. */
export function mutationMarkAxisOf(value: string): MutationMarkAxis | undefined {
  return MUTATION_MARK_AXES.find((axis) => classificationOptions[axis].some((option) => option.value === value));
}

// The accent mark U+0301 belongs only to the text of the «Классификация» section (D-37); a class value never keeps it.
// Own keys only (Object.hasOwn), so "__proto__" or "constructor" never resolve to a prototype member; unknown values stay as they are.
export function canonicalClassificationName(value: string): string {
  const plain = value.replace(/́/g, "");
  return Object.hasOwn(legacyClassificationNames, plain) ? legacyClassificationNames[plain] : plain;
}

export function scientistLogPlainText(log: ScientistLog) {
  if (log.richContent?.runs?.length) return log.richContent.runs.map((run) => run.text).join("");
  return log.content.join("\n\n");
}

export type Virus = {
  id: string;
  code: string;
  name: string;
  status: string;
  infectedImage: string;
  infectedImageFraming?: ImageFraming;
  external: string;
  ppu: { health: string; speed: string; abilities: string };
  /** Owner 2026-12-02: shown as «ОПИСАНИЕ» — what the virus is. The stored name stays as it was, so nothing written is lost. */
  physiology: string;
  /** Owner 2026-12-02 (round 11): «ПОСЛЕДСТВИЯ ЗАРАЖЕНИЯ» — what becomes of the carrier. No field means it was never written. */
  aftermath?: string;
  mutations: Mutation[];
  classification: {
    danger: string;
    spread: string;
    // OWN-03: a list of routes joined by ", " (2026-11-20); read and write it only through lib/transmission-routes.ts.
    transmission: string;
    escapeRisk: string;
    mind: string;
    appearance: string;
    behavior: string;
  };
  scientistLogs: ScientistLog[];
  // Phase 24, D-03: the access level this record needs; no field means level 1.
  level?: AccessLevel;
  /**
   * Owner 2026-12-03: «кто видит, какой это вирус» — the level needed to read this record's NAME inside a chain: an entry of a card of a
   * combination and a «Получен из» name. It guards the recipe, not the record: a viewer who has the record's own level still sees that the
   * card holds something and how many (the count and the pips stay), but not which virus it is, until they have this level too.
   * No field means the record's own level, that is: nothing extra. It can only close more, never open what `level` closed
   * (lib/level-redact.ts takes the stricter of the two), and a name of the owner's catalogs is closed by it as well.
   */
  cardLevel?: AccessLevel;
  /**
   * Owner 2026-11-29: «Патоген» — a record derived from a virus to make a bioweapon (СС). The same record, fields, dossier, levels and editor as a virus;
   * it stands in the «Патогены» section of «База вирусов». No field is a virus. It follows the record into the recycle bin and back.
   */
  kind?: "pathogen";
  /**
   * Owner 2026-11-29 (round 3): «Получен из» — the viruses a pathogen is made from (names of the owner's catalog or of «База вирусов»), in the owner's
   * order; only a pathogen keeps it (lib/portia-content-normalize.ts), the visitor's copy drops a name of a record closed to them (lib/level-redact.ts).
   */
  derivedFrom?: string[];
  /**
   * Owner 2026-11-29 (round 4): «Данные для расчёта» — HP, speed, height, damage as numbers, then the details (changes with a condition, abilities with
   * their cooldown and duration, risks); lib/virus-calc.ts normalizes it and builds the viewer's copy by level. No field is no data.
   */
  calc?: VirusCalc;
};

/** Owner 2026-11-29 (round 3): the most viruses «Получен из» of a pathogen keeps. */
export const MAX_DERIVED_FROM = 12;

export const isPathogen = (virus: Pick<Virus, "kind">) => virus.kind === "pathogen";

/** Owner 2026-11-29 (round 2): the status of a virus or a pathogen is always in capitals — stored so, typed lowercase it becomes uppercase. */
export const virusStatusText = (value: string) => value.toLocaleUpperCase("ru");

/** Owner 2026-11-29 (round 3): the quick choices of the status. «УКРЕПЛЕНИЕ», «ПАРЕГОРИЯ», «ЛИКВИДАЦИЯ» are pathogens, not statuses — they are the
 * owner's catalog of pathogen names now (lib/virus-catalog.ts PATHOGEN_CATALOG_NAMES). */
export const VIRUS_STATUS_PRESETS: readonly string[] = Object.freeze(["ИЗОЛИРОВАН", "НАБЛЮДЕНИЕ", "ЛИКВИДИРОВАН"]);

// Owner 2026-11-29: «Комбинации» — a bioweapon combination proven over time: an ordered sequence of cards. Owner 2026-11-29 (round 3): a card holds
// several entries in its own order — each a virus of the owner's catalog, a virus of «База вирусов» or a pathogen (by its name) and how many of it.
// The record, the card and the entry are plain objects, so a field (health, speed) can be added later in one place: the type here,
// normalizeCombinations and the redaction (lib/level-redact.ts builds the visitor's copy by name).
// Owner 2026-11-29 (round 3): not five — four empty places are shown, «+ КАРТА» adds more; the normalizer keeps at most 30.
export const MAX_COMBINATION_CARDS = 30;
/** The places the sequence always shows (the empty ones say so), however few cards the record holds. */
export const MIN_SHOWN_COMBINATION_CARDS = 4;
/**
 * Owner 2026-11-29 (round 4, «максимально пять вирусов»): one card holds at most five viruses and pathogens in all, the counts summed («Titan ×3 +
 * Cold ×2» is full). A count is therefore 1..5, and a card has at most five entries.
 */
export const MAX_CARD_TOTAL = 5;
export const MAX_COMBINATION_COUNT = MAX_CARD_TOTAL;
/** Owner 2026-11-29 (round 3): the most entries one card keeps (a longer list is cut by the normalizer). */
export const MAX_CARD_ENTRIES = MAX_CARD_TOTAL;

/** Owner 2026-11-29 (round 2/3): where the name of an entry comes from — the owner's catalog of names, a virus of the base or a pathogen. */
export type VirusSource = "catalog" | "virus" | "pathogen";
export const VIRUS_SOURCES: readonly VirusSource[] = ["catalog", "virus", "pathogen"];

export type CombinationEntry = {
  /** Where the name was picked from (the editor's picker); the visitor's copy says only what that viewer may know (lib/level-redact.ts). */
  source: VirusSource;
  /** The virus or the pathogen by its name. */
  name: string;
  /** How many of it, a whole number 1..MAX_COMBINATION_COUNT. */
  count: number;
  /**
   * Owner 2026-12-02 (plan 26.2-NEXT-PLAN, step 2): the variation of that record this entry stands for, by its name — «Гу вирус (вариация 3)».
   * The calculator then reads the numbers of the variation, not of the virus. No field is the virus itself.
   */
  mutation?: string;
  /** Set only by the server redaction when the name is that of a record closed to the visitor (the name is then ""). Never stored. */
  withheld?: true;
};

export type CombinationCard = {
  /** The entries of the card in their order; an empty list is an empty card. */
  entries: CombinationEntry[];
  /**
   * Owner 2026-12-02 (round 9, «упоминание про карту нужно сделать только в комбинации»): what this card resets in the NEXT card of the chain. It is
   * the state of this chain, not a property of a virus, so it is set here and nowhere else; the calculator reads it (lib/combination-calc.ts).
   */
  resets?: CalcReset[];
  /** A line of the editor beside those switches. */
  resetNote?: string;
};

export type VirusCombination = {
  id: string;
  name: string;
  cards: CombinationCard[];
  /** The photo of the result. */
  image: string;
  imageFraming?: ImageFraming;
  /** Pros and cons as phrases (picked from combinationPhrases or added to it); the record keeps the text itself. */
  pros: string[];
  cons: string[];
  notes: string;
  level?: AccessLevel;
};

/** The editor's shared catalog of the phrases of pros and cons. The visitor's copy never carries it (each record carries its own phrases). */
export type CombinationPhrases = { pros: string[]; cons: string[] };

// Guides (03.3 D-06..D-08): a category holds ordered subcategories, each a list of blocks in any order.
export type InfoBlock =
  // Owner 2026-11-26 (batch 9): a heading inside an article — one plain line, drawn as the article's sub-heading.
  | { id: string; type: "heading"; text: string }
  | { id: string; type: "text"; text: string }
  | { id: string; type: "table"; rows: { id: string; key: string; value: string }[] }
  | { id: string; type: "photo"; url: string; framing?: ImageFraming }
  | { id: string; type: "video"; videoId: string };

export type InfoSubsection = {
  id: string;
  title: string;
  blocks: InfoBlock[];
  level?: AccessLevel;
};

export type InfoSection = {
  id: string;
  title: string;
  body: string;
  /**
   * Owner 2026-11-26 (batch 9): the blocks of the section's own article, after its body (text, heading, photo, table, video). Absent on sections saved
   * before; the section's level covers them (they are part of the section, like its body).
   */
  blocks?: InfoBlock[];
  subsections: InfoSubsection[];
  level?: AccessLevel;
};

/** The blocks of the article an id names: a subsection's blocks, or the blocks of a section's own page (none yet: an empty list). */
export function infoArticleBlocks(sections: InfoSection[], id: string): InfoBlock[] {
  const found = findInfo(sections, id);
  if (!found) return [];
  return found.subsection ? found.subsection.blocks : found.section.blocks ?? [];
}

// Resolves a section id or a subsection id to the section (and subsection) it names.
export function findInfo(sections: InfoSection[], id: string): { section: InfoSection; subsection: InfoSubsection | null } | null {
  for (const section of sections) {
    if (section.id === id) return { section, subsection: null };
    const subsection = section.subsections.find((item) => item.id === id);
    if (subsection) return { section, subsection };
  }
  return null;
}

// Справочник (Phase 13 D-01..D-06): a section holds cards, a card is one ribbon of blocks; heading text, captions and the callout label are plain strings, text and callout bodies are formatted.
export type GuideBlock =
  | { id: string; type: "heading"; text: string }
  | { id: string; type: "text"; text: string }
  | { id: string; type: "table"; rows: { id: string; key: string; value: string }[] }
  | { id: string; type: "photo"; url: string; caption: string; width?: number; height?: number; align?: "left" | "center" | "right"; focusX?: number; focusY?: number; framing?: ImageFraming }
  | { id: string; type: "video"; videoId: string }
  | { id: string; type: "callout"; label: string; text: string }
  // Owner 2026-11-18: cards inside a card — the ids of other «Справочник» cards, shown as tiles on the page. A card the visitor may not open is simply not shown.
  | { id: string; type: "cards"; cardIds: string[] };

export type GuideCard = {
  id: string;
  title: string;
  cover: string;
  coverFraming?: ImageFraming;
  blocks: GuideBlock[];
  level?: AccessLevel;
};

export type GuideSection = {
  id: string;
  title: string;
  photo: string;
  photoFraming?: ImageFraming;
  cards: GuideCard[];
  level?: AccessLevel;
};

// Resolves a section id or a card id to the section (and card) it names.
export function findGuide(sections: GuideSection[], id: string): { section: GuideSection; card: GuideCard | null } | null {
  for (const section of sections) {
    if (section.id === id) return { section, card: null };
    const card = section.cards.find((item) => item.id === id);
    if (card) return { section, card };
  }
  return null;
}

export type Broadcast = {
  id: string;
  type: "quest" | "task" | "news";
  title: string;
  body: string;
  published: boolean;
  important: boolean;
  // Quest period, YYYY-MM-DD or empty, and plain-text conditions (03.2 D-03).
  startsAt: string;
  endsAt: string;
  conditions: string;
  // Owner 2026-11-24 (26.2-12): the publishing day, YYYY-MM-DD or empty (records made before it); the feed is ordered by it after «Важно».
  publishedAt?: string;
  // D-41: the editor group (a section or subsection id of broadcastSections, "" for «Без раздела»). The site does not read it.
  sectionId?: string;
};

// D-41/D-47: stored sections of the «Сводка» and «Рекомендации» tabs. The editor no longer shows them (20-33); they are kept
// only so old data stays readable. There is no note field: the owner removed editor notes.
export type OutlineSubsection = { id: string; title: string };
export type OutlineSection = { id: string; title: string; subsections: OutlineSubsection[] };
export type RecommendationSubsection = OutlineSubsection & { items: string[] };
export type RecommendationSection = { id: string; title: string; items: string[]; subsections: RecommendationSubsection[] };

export type RecycleFile = {
  id: string;
  name: string;
  location: string;
  kind: "virus" | "text" | "image";
  content: string;
  image: string;
  imageFraming?: ImageFraming;
  virusId: string;
};

// Phase 24, O-1: the apps whose window can be closed by level. One new line here is one new closable app.
export const LEVELED_APP_IDS = ["charter"] as const;
export type LeveledAppId = (typeof LEVELED_APP_IDS)[number];

// Phase 24, D-08/D-09: the place of a closed record. Only the level it needs, an opaque key and the index it had in the full list.
export type RedactedSlot = { slot: string; requiredLevel: AccessLevel; at: number };

// Phase 24: what the server withheld from this visitor. Present only in the copy built for a visitor (never for the editor).
export type ContentRedaction = {
  level: AccessLevel;
  // id of an open record -> its slot key, so the client can tell that a record it had became closed (D-20).
  slots: Record<string, string>;
  viruses: RedactedSlot[];
  // Owner 2026-11-29: the closed records of «Патогены» and «Комбинации», each at its index in its own list (the same three fields as a virus).
  pathogens?: RedactedSlot[];
  combinations?: RedactedSlot[];
  recycle: RedactedSlot[];
  infoSections: RedactedSlot[];
  infoSubsections: Record<string, RedactedSlot[]>;
  guideSections: RedactedSlot[];
  guideCards: Record<string, RedactedSlot[]>;
  apps: Partial<Record<LeveledAppId, { requiredLevel: AccessLevel }>>;
};

// A document window: the embedded address and the external one.
export type DocumentLink = { src: string; external: string };
export type DocumentLinks = Partial<Record<LeveledAppId, DocumentLink>>;

export type PortiaContent = {
  viruses: Virus[];
  recycledViruses: Virus[];
  // Owner 2026-11-29: «Комбинации» of «База вирусов» and the editor's catalog of their pros and cons (absent in data saved before).
  combinations?: VirusCombination[];
  combinationPhrases?: CombinationPhrases;
  /**
   * Owner 2026-12-02 (plan 26.2 step 3, model sections 7 and 8): the table of rules «A + B (in this count, in this order) → a list of mutations».
   * It is the knowledge of the base, not a property of one combination, so it lives here. Each rule's mutations carry their own numbers; the chance
   * of which one falls is COUNTED (1/N, lib/combination-rules.ts), only the chance of the host's death is entered by hand.
   * A rule reaches a visitor only when every name in it is public to that viewer (lib/level-redact.ts), otherwise the whole rule stays behind.
   */
  combinationRules?: CombinationRule[];
  /**
   * Owner 2026-11-29 (round 2): the owner's catalog of virus names a combination card may pick (lib/virus-catalog.ts); absent — the 23 names of the
   * owner's document. Only the owner changes it (the server refuses anyone else's save that does); a visitor's copy never carries it.
   */
  virusCatalog?: string[];
  /** Owner 2026-11-29 (round 3): the owner's catalog of pathogen names (lib/virus-catalog.ts); absent — «УКРЕПЛЕНИЕ», «ПАРЕГОРИЯ», «ЛИКВИДАЦИЯ». */
  pathogenCatalog?: string[];
  infoSections: InfoSection[];
  guideSections: GuideSection[];
  broadcasts: Broadcast[];
  recycleFiles: RecycleFile[];
  recycleOrder: string[];
  searchRecommendations: string[];
  // D-41: the editor's view of the two lists above; the site reads only broadcasts and the flat searchRecommendations.
  broadcastSections?: OutlineSection[];
  searchRecommendationSections?: RecommendationSection[];
  assistantAdvice: string[];
  assistantOffendedPhrase: string;
  assistantOffendedPhrases: string[];
  assistantPatienceSeconds: number;
  assistantPatienceVariants: number[];
  assistantIdlePhrases: string[];
  assistantActivityPhrases: string[];
  assistantIdleEnabled: boolean;
  assistantActivityEnabled: boolean;
  assistantAutoTimingMode: "fixed" | "random";
  assistantAutoIntervalSeconds: number;
  assistantAutoMinSeconds: number;
  assistantAutoMaxSeconds: number;
  formattedText: Record<string, RichTextDocument>;
  // Phase 24: the level each leveled app asks of its visitor (a missing key is level 1).
  appLevels?: Partial<Record<LeveledAppId, AccessLevel>>;
  // Only in the copy for a visitor; PUT rejects it.
  redaction?: ContentRedaction;
};

export const portiaTextKey = {
  virus: (virusId: string, field: "external" | "physiology" | "aftermath" | "ppu-health" | "ppu-speed" | "ppu-abilities") => `virus:${virusId}:${field}`,
  mutation: (virusId: string, index: number) => `virus:${virusId}:mutation:${index}:description`,
  info: (sectionId: string) => `info:${sectionId}:body`,
  infoBlock: (blockId: string) => `info-block:${blockId}:text`,
  guideBlock: (blockId: string) => `guide-block:${blockId}:text`,
  broadcast: (broadcastId: string) => `broadcast:${broadcastId}:body`,
  recycle: (fileId: string) => `recycle:${fileId}:content`,
  searchRecommendations: "search:recommendations",
  assistantAdvice: "assistant:advice",
  assistantOffended: "assistant:offended",
  assistantIdle: "assistant:idle",
  assistantActivity: "assistant:activity",
} as const;

export function createVirusRecycleFiles(viruses: Virus[]): RecycleFile[] {
  return viruses.slice(0, 3).map((virus) => ({
    id: `recycle-${virus.id}`,
    name: `${virus.name}_${virus.code}.virus`,
    location: "C:\\PORTIA\\VIRUS_ARCHIVE",
    kind: "virus",
    content: "",
    image: "",
    // D-63: the file made from a virus carries the frame of the virus photo.
    ...(virus.infectedImageFraming ? { imageFraming: virus.infectedImageFraming } : {}),
    virusId: virus.id,
  }));
}

// The working code carries no starting content (Phase 25, owner decision 4б, SEC-03): the records live in the database, and the
// former seed is only a test fixture kept under lib/testing. This empty structure is for a new database and the
// fallback of an editor with no row. A visitor with no data is refused by GET /api/content instead (D-22).

// The assistant's service phrases and timings are interface text, not records (assumption A1 of 25-RESEARCH.md); the normalizer
// falls back to them when a saved field is missing or damaged.
export const assistantDefaults = {
  assistantAdvice: [
    "Глобальный поиск видит названия, коды, классификации и сообщения станции.",
    "В каждой карточке только одна запись учёного доступна с уровнем II.",
    "После сохранения изменения автоматически появляются у посетителей.",
    "Файлы в Корзине доступны только для чтения. Управление ими находится в редакторе владельца.",
  ],
  assistantOffendedPhrase: "Я обиделась. Дайте мне немного времени.",
  assistantOffendedPhrases: [
    "Я обиделась. Дайте мне немного времени.",
    "Слишком много нажатий. Я беру короткую паузу.",
    "Мои лапки устали. Вернусь через десять секунд.",
  ],
  assistantPatienceSeconds: 3,
  assistantPatienceVariants: [3],
  assistantIdlePhrases: [
    "Вы давно ничего не делали. Я всё ещё здесь.",
    "Станция притихла. Может, пора продолжить работу?",
    "Тишина затянулась. Позвать вас ещё раз?",
  ],
  assistantActivityPhrases: [
    "Вижу, работа идёт. Не отвлекаю — просто наблюдаю.",
    "Хороший темп. Продолжайте в том же духе.",
    "Вы заняты, а значит станция не простаивает.",
  ],
  assistantIdleEnabled: true,
  assistantActivityEnabled: true,
  assistantAutoTimingMode: "random",
  assistantAutoIntervalSeconds: 60,
  assistantAutoMinSeconds: 45,
  assistantAutoMaxSeconds: 120,
} satisfies Pick<
  PortiaContent,
  | "assistantAdvice"
  | "assistantOffendedPhrase"
  | "assistantOffendedPhrases"
  | "assistantPatienceSeconds"
  | "assistantPatienceVariants"
  | "assistantIdlePhrases"
  | "assistantActivityPhrases"
  | "assistantIdleEnabled"
  | "assistantActivityEnabled"
  | "assistantAutoTimingMode"
  | "assistantAutoIntervalSeconds"
  | "assistantAutoMinSeconds"
  | "assistantAutoMaxSeconds"
>;

export const emptyPortiaContent: PortiaContent = {
  viruses: [],
  recycledViruses: [],
  combinations: [],
  combinationPhrases: { pros: [], cons: [] },
  infoSections: [],
  guideSections: [],
  broadcasts: [],
  broadcastSections: [],
  recycleFiles: [],
  recycleOrder: [],
  searchRecommendations: [],
  searchRecommendationSections: [],
  ...assistantDefaults,
  formattedText: {},
};
