import {
  type Broadcast,
  canonicalClassificationName,
  classificationOptions,
  type InfoBlock,
  type InfoSection,
  LEVELED_APP_IDS,
  type InfoSubsection,
  createVirusRecycleFiles,
  assistantDefaults,
  type GuideBlock,
  type GuideCard,
  type GuideSection,
  type PortiaContent,
  type RecycleFile,
  type RichTextDocument,
  type RichTextStyle,
  MUTATION_KINDS,
  MUTATION_MARK_VALUES,
  mutationMarkAxisOf,
  type Mutation,
  type Virus,
  virusStatusText,
  type VirusCombination,
  type CombinationPhrases,
  type CombinationCard,
  type CombinationEntry,
  type VirusSource,
  MAX_CARD_ENTRIES,
  MAX_CARD_TOTAL,
  MAX_DERIVED_FROM,
  MAX_COMBINATION_CARDS,
  MAX_COMBINATION_COUNT,
  VIRUS_SOURCES,
} from "./portia-content.ts";
import { CALC_PARAMS, CALC_RESETS, MAX_SECONDS, normalizeVirusCalc, percent, tenths, type VirusCalc } from "./virus-calc.ts";
import {
  MAX_COMBINATION_RULES, MAX_RULE_ACTIONS, MAX_RULE_OUTCOMES, MAX_RULE_PARTS, MAX_RULE_TEXT_LENGTH, MAX_RULE_WEIGHT, RULE_ACTION_KINDS,
  type CombinationRule, type RuleAction, type RuleDeath, type RuleOutcome, type RulePart,
} from "./combination-rules.ts";
import { MAX_SCIENTIST_LOGS } from "./content-limits.ts";
import { normalizeOutlineSections, normalizeRecommendationSections } from "./editor-outline.ts";
import { isAllowedMediaUrl } from "./media-url.ts";
import { type ImageFraming, normalizeImageFraming } from "./image-framing.ts";
import { MIN_ACCESS_LEVEL, requiredLevelOf, type AccessLevel } from "./access-levels.ts";
import { normalizeContentRedaction } from "./level-placeholders.ts";
import { canonicalTransmission } from "./transmission-routes.ts";
import { MAX_VIRUS_CATALOG_NAME_LENGTH, normalizeVirusCatalog, virusNameKey } from "./virus-catalog.ts";
import { parseRichLink, richLinkValue } from "./rich-link.ts";

// Every save and every cached read passes through here: unknown input in, a complete PortiaContent out.
// It coerces shape and never cuts or drops user content (D-01); the limits in content-limits.ts only drive editor warnings.
// Kept on purpose: media links at 2048 characters, formatted-text keys over 240 characters, scientist logs at MAX_SCIENTIST_LOGS.
function normalizeRecycleFiles(value: unknown, viruses: PortiaContent["viruses"]): RecycleFile[] {
  if (!Array.isArray(value)) return createVirusRecycleFiles(viruses);

  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const file = item as Partial<RecycleFile>;
    if (
      typeof file.id !== "string" ||
      typeof file.name !== "string" ||
      !["virus", "text", "image"].includes(file.kind ?? "")
    ) return [];

    const image = normalizeMediaUrl(file.image);
    return [{
      id: file.id,
      name: file.name,
      location: typeof file.location === "string" ? file.location : "C:\\PORTIA\\RECYCLE_BIN",
      kind: file.kind as RecycleFile["kind"],
      content: typeof file.content === "string" ? file.content : "",
      image,
      ...framingEntry("imageFraming", image, file.imageFraming),
      virusId: typeof file.virusId === "string" ? file.virusId : "",
    }];
  });
}

function normalizeHexColor(value: unknown) {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : undefined;
}

function normalizeRichText(value: unknown): RichTextDocument | undefined {
  if (!value || typeof value !== "object" || !Array.isArray((value as RichTextDocument).runs)) return undefined;

  const runs = (value as RichTextDocument).runs.flatMap((run) => {
    if (!run || typeof run !== "object" || typeof run.text !== "string") return [];
    const rawStyle = run.style && typeof run.style === "object" ? run.style : {};
    const style: RichTextStyle = {};
    const color = normalizeHexColor(rawStyle.color);
    const backgroundColor = normalizeHexColor(rawStyle.backgroundColor);
    if (color) style.color = color;
    if (backgroundColor) style.backgroundColor = backgroundColor;
    if (typeof rawStyle.fontSize === "number" && Number.isFinite(rawStyle.fontSize)) style.fontSize = Math.min(48, Math.max(10, Math.round(rawStyle.fontSize)));
    if (typeof rawStyle.fontWeight === "number" && [400, 500, 600, 700, 800, 900].includes(rawStyle.fontWeight)) style.fontWeight = rawStyle.fontWeight;
    if (typeof rawStyle.backgroundOpacity === "number" && Number.isFinite(rawStyle.backgroundOpacity)) style.backgroundOpacity = Math.min(1, Math.max(0, rawStyle.backgroundOpacity));
    // Owner 2026-11-27: a link between articles is kept only as an internal target (`info:<id>` / `guide:<id>`); any other value (a URL, javascript:) goes.
    const link = parseRichLink(rawStyle.link);
    if (link) style.link = richLinkValue(link);
    return [{ text: run.text, ...(Object.keys(style).length ? { style } : {}) }];
  });

  return { runs };
}

function normalizeFormattedText(value: unknown): Record<string, RichTextDocument> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value)
      .flatMap(([key, document]) => {
        if (!key || key.length > 240) return [];
        const normalized = normalizeRichText(document);
        return normalized ? [[key, normalized] as const] : [];
      }),
  );
}

function normalizeMediaUrl(value: unknown, fallback = "") {
  if (typeof value !== "string") return fallback;
  const url = value.trim().slice(0, 2048);
  return isAllowedMediaUrl(url) ? url : fallback;
}

// D-63: a frame is kept only for a picture that is there. The result is a field to spread: nothing at all for no frame, so the JSON of a
// record without a frame stays what it was. It is built from the normalized numbers only, never from the raw object.
const framingEntry = <Key extends string>(key: Key, picture: string, framing: unknown): Partial<Record<Key, ImageFraming>> => {
  const safe = picture ? normalizeImageFraming(framing) : undefined;
  return safe ? ({ [key]: safe } as Record<Key, ImageFraming>) : {};
};

// Phase 24, D-03: a stored level is kept as a valid level (a damaged one becomes the highest, never open); no field stays no field.
const levelEntry = (raw: unknown): { level?: AccessLevel } => (raw === undefined ? {} : { level: requiredLevelOf(raw) });

const dayPattern =/^\d{4}-\d{2}-\d{2}$/;
const normalizeDay = (value: unknown) => (typeof value === "string" && dayPattern.test(value) ? value : "");

// Text slots only ever hold text: a number or boolean becomes its text, anything else "" (D-20, never an object in a text slot).
const textOf = (value: unknown) => (typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : "");
const asText = (value: unknown) => (typeof value === "string" ? value : "");
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object";

// D-47: editor notes never belong in the public payload (the owner removed them in 20-33), so a stored "note" key is not
// carried over by the spreads below that keep the unknown fields of a record.
const withoutNote = (record: Record<string, unknown>): Record<string, unknown> => {
  const rest = { ...record };
  delete rest.note;
  return rest;
};

// D-63: the spreads of virus and mutation keep unknown keys, so a frame field is taken out of the spread and set again from normalized numbers.
const withoutNoteAndKey = (record: Record<string, unknown>, key: string): Record<string, unknown> => {
  const rest = withoutNote(record);
  delete rest[key];
  return rest;
};

const withoutKeys = (record: Record<string, unknown>, keys: string[]): Record<string, unknown> => {
  const rest = withoutNote(record);
  for (const key of keys) delete rest[key];
  return rest;
};

const realId = (value: unknown) => {
  const id = textOf(value);
  return id.trim() ? id : "";
};
const claimIds = (items: Record<string, unknown>[], taken: Set<string>) => {
  for (const item of items) {
    const id = realId(item.id);
    if (id) taken.add(id);
  }
};
// D-21: a blank id becomes `${prefix}-${position}`, stable across polls because it depends on position only; never ':' because formatted keys split on it.
function deriveIds(items: Record<string, unknown>[], prefix: string, taken: Set<string>): string[] {
  return items.map((item, index) => {
    const id = realId(item.id);
    if (id) return id;
    let derived = `${prefix}-${index}`;
    for (let n = 2; taken.has(derived); n += 1) derived = `${prefix}-${index}-${n}`;
    taken.add(derived);
    return derived;
  });
}

// Broadcasts saved before 03.2 have no important flag, dates or conditions.
export function normalizeBroadcasts(value: unknown): Broadcast[] {
  if (!Array.isArray(value)) return [];
  const items = value.filter(isRecord);
  const taken = new Set<string>();
  claimIds(items, taken);
  const ids = deriveIds(items, "broadcast", taken);
  return items.map((item, index) => {
    const type = item.type === "quest" || item.type === "task" ? item.type : "news";
    return {
      ...withoutNote(item),
      id: ids[index],
      type,
      title: textOf(item.title),
      body: textOf(item.body),
      published: item.published === true,
      // D-19: only news can be important.
      important: type === "news" && item.important === true,
      startsAt: normalizeDay(item.startsAt),
      endsAt: normalizeDay(item.endsAt),
      conditions: typeof item.conditions === "string" ? item.conditions : "",
      // Owner 2026-11-24 (26.2-12): only a real YYYY-MM-DD day, anything else is "" (no date).
      publishedAt: normalizeDay(item.publishedAt),
      // D-41: the editor group of the entry; the site does not read it.
      sectionId: typeof item.sectionId === "string" ? item.sectionId : "",
    };
  });
}

const youtubeIdPattern = /^[\w-]{11}$/;
const youtubeHosts = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "www.youtube-nocookie.com"]);

// Only a YouTube link yields an id; anything else is "" so no typed URL can reach the player iframe (D-09).
export function parseYoutubeId(value: unknown): string {
  if (typeof value !== "string") return "";
  let url: URL;
  try { url = new URL(value.trim()); } catch { return ""; }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || !youtubeHosts.has(url.hostname)) return "";
  const [first = "", second = ""] = url.pathname.split("/").filter(Boolean);
  const id = url.hostname === "youtu.be" ? first
    : first === "watch" ? url.searchParams.get("v") ?? ""
    : first === "embed" || first === "shorts" ? second
    : "";
  return youtubeIdPattern.test(id) ? id : "";
}

// Stable row ids let the editor's ≡ keep a row's identity (EDIT-07); a positional fallback is stable across polls (D-21).
function normalizeTableRows(rows: unknown, blockId: string) {
  const seen = new Set<string>();
  return (Array.isArray(rows) ? rows : []).filter(isRecord).map((row, rowIndex) => {
    const rowId = typeof row.id === "string" && row.id && !seen.has(row.id) ? row.id : `${blockId}-row-${rowIndex}`;
    seen.add(rowId);
    return { id: rowId, key: asText(row.key), value: asText(row.value) };
  });
}

function normalizeInfoBlock(value: unknown, subsectionId: string, index: number): InfoBlock[] {
  if (!isRecord(value)) return [];
  const id = typeof value.id === "string" && value.id ? value.id : `${subsectionId}-block-${index}`;
  switch (value.type) {
    case "heading":
      return [{ id, type: "heading", text: asText(value.text) }];
    case "text":
      return [{ id, type: "text", text: asText(value.text) }];
    case "table":
      return [{ id, type: "table", rows: normalizeTableRows(value.rows, id) }];
    case "photo": {
      const url = normalizeMediaUrl(value.url);
      return [{ id, type: "photo", url, ...framingEntry("framing", url, value.framing) }];
    }
    case "video":
      return [{ id, type: "video", videoId: typeof value.videoId === "string" && youtubeIdPattern.test(value.videoId) ? value.videoId : "" }];
    default:
      return [];
  }
}

function normalizeInfoSubsection(value: unknown, sectionId: string, index: number): InfoSubsection[] {
  if (!isRecord(value)) return [];
  const id = typeof value.id === "string" && value.id ? value.id : `${sectionId}-sub-${index}`;
  const blocks = (Array.isArray(value.blocks) ? value.blocks : [])
    .flatMap((block, blockIndex) => normalizeInfoBlock(block, id, blockIndex));
  return [{ id, title: asText(value.title), ...levelEntry(value.level), blocks }];
}

// Sections saved before 03.3 have no subsections (D-12); title and body keep today's behaviour, never cut.
export function normalizeInfoSections(value: unknown): InfoSection[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item, index) => {
    if (!isRecord(item)) return [];
    const id = typeof item.id === "string" && item.id ? item.id : `info-${index}`;
    // Owner 2026-11-26 (batch 9): the blocks of the section's own page; a section without any keeps no field (older saves read the same).
    const blocks = (Array.isArray(item.blocks) ? item.blocks : []).flatMap((block, blockIndex) => normalizeInfoBlock(block, id, blockIndex));
    return [{
      id,
      title: typeof item.title === "string" ? item.title : "",
      ...levelEntry(item.level),
      body: typeof item.body === "string" ? item.body : "",
      ...(blocks.length ? { blocks } : {}),
      subsections: (Array.isArray(item.subsections) ? item.subsections : [])
        .flatMap((sub, subIndex) => normalizeInfoSubsection(sub, id, subIndex)),
    }];
  });
}

function normalizeGuideBlock(value: unknown, cardId: string, index: number): GuideBlock[] {
  if (!isRecord(value)) return [];
  const id = typeof value.id === "string" && value.id ? value.id : `${cardId}-block-${index}`;
  switch (value.type) {
    case "heading":
      return [{ id, type: "heading", text: asText(value.text) }];
    case "text":
      return [{ id, type: "text", text: asText(value.text) }];
    case "table":
      return [{ id, type: "table", rows: normalizeTableRows(value.rows, id) }];
    case "photo":
      return [{ id, type: "photo", url: normalizeMediaUrl(value.url), caption: asText(value.caption),
        ...(typeof value.width === "number" && Number.isFinite(value.width) ? { width: Math.min(100, Math.max(40, Math.round(value.width))) } : {}),
        ...(typeof value.height === "number" && Number.isFinite(value.height) ? { height: Math.min(600, Math.max(0, Math.round(value.height))) } : {}),
        ...(value.align === "left" || value.align === "center" || value.align === "right" ? { align: value.align } : {}),
        ...(typeof value.focusX === "number" && Number.isFinite(value.focusX) ? { focusX: Math.min(100, Math.max(0, Math.round(value.focusX))) } : {}),
        ...(typeof value.focusY === "number" && Number.isFinite(value.focusY) ? { focusY: Math.min(100, Math.max(0, Math.round(value.focusY))) } : {}),
        ...framingEntry("framing", normalizeMediaUrl(value.url), value.framing),
      }];
    case "video":
      return [{ id, type: "video", videoId: typeof value.videoId === "string" && youtubeIdPattern.test(value.videoId) ? value.videoId : "" }];
    case "callout":
      return [{ id, type: "callout", label: asText(value.label), text: asText(value.text) }];
    case "cards": {
      // Only plain ids, each once, at most 24; the card itself is never listed (a page that opens itself).
      const ids = Array.isArray(value.cardIds) ? value.cardIds.filter((entry): entry is string => typeof entry === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(entry) && entry !== cardId) : [];
      return [{ id, type: "cards", cardIds: [...new Set(ids)].slice(0, 24) }];
    }
    default:
      return [];
  }
}

function normalizeGuideCard(value: unknown, sectionId: string, index: number): GuideCard[] {
  if (!isRecord(value)) return [];
  const id = typeof value.id === "string" && value.id ? value.id : `${sectionId}-card-${index}`;
  const cover = normalizeMediaUrl(value.cover);
  return [{
    id,
    title: asText(value.title),
    ...levelEntry(value.level),
    cover,
    ...framingEntry("coverFraming", cover, value.coverFraming),
    blocks: (Array.isArray(value.blocks) ? value.blocks : []).flatMap((block, blockIndex) => normalizeGuideBlock(block, id, blockIndex)),
  }];
}

// Saves from before Phase 13 have no guide: they read as an empty one (D-00f). Text is never cut.
export function normalizeGuideSections(value: unknown): GuideSection[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item, index) => {
    if (!isRecord(item)) return [];
    const id = typeof item.id === "string" && item.id ? item.id : `guide-${index}`;
    const photo = normalizeMediaUrl(item.photo);
    return [{
      id,
      title: asText(item.title),
      ...levelEntry(item.level),
      photo,
      ...framingEntry("photoFraming", photo, item.photoFraming),
      cards: (Array.isArray(item.cards) ? item.cards : []).flatMap((card, cardIndex) => normalizeGuideCard(card, id, cardIndex)),
    }];
  });
}

// RLS25-31: one id space spans every node of «Информация» (sections, subsections, the blocks of both, table rows) and «Справочник» (sections, cards,
// blocks, rows): the formatting keys (`info:<id>:body`, `info-block:<id>:text`, `guide-block:<id>:text`), the redaction allow-list and the link targets
// all name a node by its id alone, so two nodes sharing one would share one formatting document across levels. In document order the first node keeps
// its id; a later one becomes `<id>-dup-<n>`, an id no node holds and no formatting key names, so it starts with no formatting rather than the shared one.
// A shared document is kept for the node that keeps the id only when its plain text is that node's own text: a document written for a renamed
// (possibly closed) duplicate never moves to an open page. Content without a repeated id is returned as it came, so the pass is idempotent.
function uniqueContentIds(infoSections: InfoSection[], guideSections: GuideSection[], formattedText: Record<string, RichTextDocument>) {
  type Node = { id: string };
  type Holder = { id: string; text: string };
  const nodes: Node[] = [];
  const blocksOf = (blocks: readonly (InfoBlock | GuideBlock)[]) => {
    for (const block of blocks) {
      nodes.push(block);
      if (block.type === "table") nodes.push(...block.rows);
    }
  };
  for (const section of infoSections) {
    nodes.push(section);
    blocksOf(section.blocks ?? []);
    for (const subsection of section.subsections) {
      nodes.push(subsection);
      blocksOf(subsection.blocks);
    }
  }
  for (const section of guideSections) {
    nodes.push(section);
    for (const card of section.cards) {
      nodes.push(card);
      blocksOf(card.blocks);
    }
  }
  const counts = new Map<string, number>();
  for (const node of nodes) counts.set(node.id, (counts.get(node.id) ?? 0) + 1);
  if (![...counts.values()].some((count) => count > 1)) return;

  const used = new Set(counts.keys());
  const named = (id: string) => [`info:${id}:body`, `info-block:${id}:text`, `guide-block:${id}:text`].some((key) => Object.hasOwn(formattedText, key));
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const node of nodes) {
    if (!seen.has(node.id)) {
      seen.add(node.id);
      continue;
    }
    repeated.add(node.id);
    let n = 1;
    while (used.has(`${node.id}-dup-${n}`) || named(`${node.id}-dup-${n}`)) n += 1;
    node.id = `${node.id}-dup-${n}`;
    used.add(node.id);
  }

  // The node of each formatting kind that now holds a repeated id, with the plain text its document must spell.
  const holders = { info: new Map<string, Holder>(), "info-block": new Map<string, Holder>(), "guide-block": new Map<string, Holder>() };
  const textOfBlock = (block: InfoBlock | GuideBlock) => ("text" in block ? block.text : "");
  for (const section of infoSections) {
    holders.info.set(section.id, { id: section.id, text: section.body });
    for (const block of [...(section.blocks ?? []), ...section.subsections.flatMap((subsection) => subsection.blocks)]) holders["info-block"].set(block.id, { id: block.id, text: textOfBlock(block) });
  }
  for (const block of guideSections.flatMap((section) => section.cards.flatMap((card) => card.blocks))) holders["guide-block"].set(block.id, { id: block.id, text: textOfBlock(block) });
  for (const id of repeated) {
    for (const [kind, key] of [["info", `info:${id}:body`], ["info-block", `info-block:${id}:text`], ["guide-block", `guide-block:${id}:text`]] as const) {
      const document = formattedText[key];
      if (!document) continue;
      const holder = holders[kind].get(id);
      if (!holder || document.runs.map((run) => run.text).join("") !== holder.text) delete formattedText[key];
    }
  }
}

// Every id of «Информация» and «Справочник» (sections, subsections, cards, their blocks and table rows) — the id space of RLS25-31.
function contentNodeIds(infoSections: readonly InfoSection[], guideSections: readonly GuideSection[]): string[] {
  const ids: string[] = [];
  const blocksOf = (blocks: readonly (InfoBlock | GuideBlock)[]) => {
    for (const block of blocks) {
      ids.push(block.id);
      if (block.type === "table") ids.push(...block.rows.map((row) => row.id));
    }
  };
  for (const section of infoSections) {
    ids.push(section.id);
    blocksOf(section.blocks ?? []);
    for (const subsection of section.subsections) {
      ids.push(subsection.id);
      blocksOf(subsection.blocks);
    }
  }
  for (const section of guideSections) {
    ids.push(section.id);
    for (const card of section.cards) {
      ids.push(card.id);
      blocksOf(card.blocks);
    }
  }
  return ids;
}

// Owner 2026-11-29: a phrase list (the pros or cons of a combination, a list of the catalog): text only, trimmed, no empty line, each once.
function normalizePhraseList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((item) => {
    const text = typeof item === "string" ? item.trim() : "";
    if (!text || seen.has(text)) return [];
    seen.add(text);
    return [text];
  });
}

/**
 * Owner 2026-12-02 (plan 26.2 step 3): the table of rules of combinations. Every field is built BY NAME — an unknown key, a note of the editor or a
 * forged marker of the server never passes (D-04). The chance of which mutation falls is never stored: it is counted from the weights
 * (lib/combination-rules.ts), so nothing here can write a chance by hand. The chance of the host's death IS stored, because the owner enters it.
 * Limits: at most MAX_COMBINATION_RULES rules, MAX_RULE_PARTS parts in a condition, MAX_RULE_OUTCOMES mutations, MAX_RULE_ACTIONS actions.
 * A rule with no part or with no mutation is dropped: it would match everything or say nothing.
 */
export function normalizeCombinationRules(value: unknown, taken?: Set<string>): CombinationRule[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const text = (raw: unknown) => textOf(raw).replace(/\s+/g, " ").trim().slice(0, MAX_RULE_TEXT_LENGTH).trim();
  const number = (raw: unknown, min: number, max: number, step: number) => {
    if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
    const value = Math.round(raw / step) * step;
    return Math.min(max, Math.max(min, Math.round(value * 1000) / 1000));
  };
  const partOf = (raw: unknown): RulePart | null => {
    if (!isRecord(raw)) return null;
    const name = text(raw.name).slice(0, MAX_VIRUS_CATALOG_NAME_LENGTH).trim();
    if (!name) return null;
    const mutation = text(raw.mutation).slice(0, MAX_VIRUS_CATALOG_NAME_LENGTH).trim();
    const count = number(raw.count, 1, MAX_COMBINATION_COUNT, 1);
    return { name, ...(mutation ? { mutation } : {}), ...(count === null ? {} : { count }) };
  };
  const actionOf = (raw: unknown): RuleAction | null => {
    if (!isRecord(raw)) return null;
    const param = CALC_PARAMS.find((item) => item === raw.param);
    const kind = RULE_ACTION_KINDS.find((item) => item === raw.kind);
    const amount = number(raw.value, -1_000_000, 1_000_000, 0.001);
    if (!param || !kind || amount === null) return null;
    const strength = number(raw.strength, 0, 100, 1);
    return { param, kind, value: amount, ...(strength === null || strength === 1 ? {} : { strength }) };
  };
  const deathOf = (raw: unknown): RuleDeath | undefined => {
    if (!isRecord(raw)) return undefined;
    const chance = number(raw.chance, 0, 100, 0.1);
    if (chance === null) return undefined;
    const afterMinutes = number(raw.afterMinutes, 0, 100_000, 0.1);
    const note = text(raw.note);
    return { chance, ...(afterMinutes === null ? {} : { afterMinutes }), ...(note ? { note } : {}) };
  };
  const outcomeOf = (raw: unknown): RuleOutcome | null => {
    if (!isRecord(raw)) return null;
    const actions = (Array.isArray(raw.actions) ? raw.actions : []).map(actionOf).filter((item): item is RuleAction => item !== null).slice(0, MAX_RULE_ACTIONS);
    const abilities = (Array.isArray(raw.abilities) ? raw.abilities : []).map((item) => text(item)).filter((item) => item !== "").slice(0, MAX_RULE_ACTIONS);
    const weight = number(raw.weight, 0, MAX_RULE_WEIGHT, 0.1);
    const death = deathOf(raw.death);
    const note = text(raw.note);
    const name = text(raw.name);
    // A mutation that neither changes a number, nor adds an ability, nor kills, nor is even named says nothing at all.
    if (!name && actions.length === 0 && abilities.length === 0 && !death) return null;
    return {
      name,
      actions,
      ...(abilities.length ? { abilities } : {}),
      ...(weight === null || weight === 1 ? {} : { weight }),
      ...(death ? { death } : {}),
      ...(note ? { note } : {}),
    };
  };
  const rules: CombinationRule[] = [];
  const ids = new Set<string>();
  for (const raw of value.slice(0, MAX_COMBINATION_RULES)) {
    if (!isRecord(raw)) continue;
    const parts = (Array.isArray(raw.parts) ? raw.parts : []).map(partOf).filter((item): item is RulePart => item !== null).slice(0, MAX_RULE_PARTS);
    const outcomes = (Array.isArray(raw.outcomes) ? raw.outcomes : []).map(outcomeOf).filter((item): item is RuleOutcome => item !== null).slice(0, MAX_RULE_OUTCOMES);
    if (parts.length === 0 || outcomes.length === 0) continue;
    // Low-1 (RLS25-31): an id is unique among the rules and among every other id of the content, so nothing names two records at once.
    let id = textOf(raw.id).trim().slice(0, 80) || `rule-${rules.length + 1}`;
    let guard = 0;
    while (ids.has(id) || taken?.has(id)) id = `${id}-dup-${(guard += 1)}`;
    ids.add(id);
    taken?.add(id);
    const title = text(raw.title);
    const note = text(raw.note);
    rules.push({ id, ...(title ? { title } : {}), parts, ...(raw.ordered === true ? { ordered: true as const } : {}), outcomes, ...(note ? { note } : {}) });
  }
  return rules.length ? rules : undefined;
}

export function normalizeCombinationPhrases(value: unknown): CombinationPhrases {
  const raw = isRecord(value) ? value : {};
  return { pros: normalizePhraseList(raw.pros), cons: normalizePhraseList(raw.cons) };
}

// Owner 2026-11-29: «Комбинации». Strict shapes: every field is built by name (an unknown key, a note, a forged marker of the server do not
// pass), at most MAX_COMBINATION_CARDS cards in their order, a count is a whole number 1..MAX_COMBINATION_COUNT. RLS25-31 / Low-1: a combination
// id is unique across `taken` (normalizePortiaContent passes every other id of the content: the slots of the visitor's copy and the media rewrite
// name a record by its id alone): an id another record or an earlier combination holds becomes `<id>-dup-<n>`.
// Owner 2026-11-29 (round 3): a card is a list of entries (at most MAX_CARD_ENTRIES, each a source, a name and a count; an entry without a name is
// dropped). A card stored before (`{ virus, count }`) becomes a card of one entry — its source read from the records of the base by name
// (`sourceOf`), else the catalog — and a card with no virus an empty card; a stored source the list does not know is read the same way.
const countOf = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? Math.min(MAX_COMBINATION_COUNT, Math.max(1, Math.round(value))) : 1);
function normalizeCombinationEntry(entry: Record<string, unknown>, nameField: "name" | "virus", sourceOf: (name: string) => VirusSource): CombinationEntry | null {
  // Security review 2026-11-29 (L-2): a name is cut to the length a catalog name keeps, as «Получен из» is.
  const name = textOf(entry[nameField]).replace(/\s+/g, " ").trim().slice(0, MAX_VIRUS_CATALOG_NAME_LENGTH).trim();
  // A withheld marker is kept as true whatever its value: a forged or damaged one fails closed (the save refuses a copy that carries it).
  const withheld = "withheld" in entry;
  if (!name && !withheld) return null;
  const source = typeof entry.source === "string" && (VIRUS_SOURCES as readonly string[]).includes(entry.source) ? entry.source as VirusSource : sourceOf(name);
  // The name of a variation is cut like the name of a record; it is kept as written, and the reader decides whether such a variation exists.
  const mutation = textOf(entry.mutation).replace(/\s+/g, " ").trim().slice(0, MAX_VIRUS_CATALOG_NAME_LENGTH).trim();
  return { source, name, count: countOf(entry.count), ...(mutation ? { mutation } : {}), ...(withheld ? { withheld: true as const } : {}) };
}
/** Owner 2026-11-29 (round 4): the counts of a card add up to at most MAX_CARD_TOTAL — an entry takes what is left, an entry past the full card is dropped. */
function capCardTotal(entries: CombinationEntry[]): CombinationEntry[] {
  let left = MAX_CARD_TOTAL;
  return entries.flatMap((entry) => {
    if (left <= 0) return [];
    const count = Math.min(entry.count, left);
    left -= count;
    return [{ ...entry, count }];
  });
}
/**
 * Owner 2026-12-02 (round 10): the extra of a variation — its own data for the calculator, its danger (a known name only) and when it appears.
 * Each piece is a field only when it holds something, so an untouched mutation stays exactly as it was stored.
 */
export function normalizeMutationExtra(value: Record<string, unknown>): Partial<Pick<Mutation, "calc" | "danger" | "kind" | "trigger">> {
  const calc = normalizeVirusCalc(value.calc);
  const danger = typeof value.danger === "string" ? canonicalClassificationName(value.danger.trim()) : "";
  const known = classificationOptions.danger.some((option) => option.value === danger);
  const source = value.trigger && typeof value.trigger === "object" && !Array.isArray(value.trigger) ? value.trigger as Record<string, unknown> : {};
  const trigger = { chance: percent(source.chance), note: typeof source.note === "string" ? source.note.replace(/\s+/g, " ").trim().slice(0, 300) : "" };
  const hasTrigger = trigger.chance !== null || trigger.note !== "";
  const kind = MUTATION_KINDS.find((name) => name === value.kind && name !== "variation");
  // Owner 2026-12-02 (round 16): the marks are canonical classification values of any axis, each once, in the order the axes are listed; a danger
  // written before this round becomes the first mark, so nothing already chosen is lost.
  const picked = new Set((Array.isArray(value.marks) ? value.marks : []).filter((item): item is string => typeof item === "string").map((item) => canonicalClassificationName(item.trim())));
  if (known) picked.add(danger);
  // Owner 2026-12-02 (round 17): one mark per axis — the first value of the axis that was picked, in the order of the classification.
  const perAxis = new Map<string, string>();
  for (const name of MUTATION_MARK_VALUES) {
    if (!picked.has(name)) continue;
    const axis = mutationMarkAxisOf(name);
    if (axis && !perAxis.has(axis)) perAxis.set(axis, name);
  }
  const marks = MUTATION_MARK_VALUES.filter((name) => perAxis.get(mutationMarkAxisOf(name) ?? "") === name);
  return { ...(calc ? { calc } : {}), ...(kind ? { kind } : {}), ...(marks.length ? { marks } : {}), ...(hasTrigger ? { trigger } : {}) };
}

function normalizeCombinationCard(card: Record<string, unknown>, sourceOf: (name: string) => VirusSource): CombinationCard {
  // Owner 2026-12-02 (round 9): the resets of the next card, by name and in their own order; an empty list and an empty line are no field.
  const resets = Array.isArray(card.resets) ? CALC_RESETS.filter((reset) => (card.resets as unknown[]).includes(reset)) : [];
  const resetNote = typeof card.resetNote === "string" ? card.resetNote.replace(/\r\n?/g, "\n").replace(/\s+/g, " ").trim().slice(0, 300) : "";
  const extra = { ...(resets.length ? { resets: [...resets] } : {}), ...(resetNote ? { resetNote } : {}) };
  if (Array.isArray(card.entries)) {
    return { entries: capCardTotal(card.entries.filter(isRecord).flatMap((entry) => normalizeCombinationEntry(entry, "name", sourceOf) ?? []).slice(0, MAX_CARD_ENTRIES)), ...extra };
  }
  const legacy = normalizeCombinationEntry(card, "virus", sourceOf);
  return { entries: legacy ? [legacy] : [], ...extra };
}

/** The source a name has in the records of the base: a pathogen, a virus, else the catalog (a name the base does not carry). */
export function recordSourceOf(records: readonly Pick<Virus, "name" | "kind">[]): (name: string) => VirusSource {
  const kinds = new Map<string, VirusSource>();
  for (const record of records) {
    const key = virusNameKey(record.name);
    if (key && !kinds.has(key)) kinds.set(key, record.kind === "pathogen" ? "pathogen" : "virus");
  }
  return (name) => kinds.get(virusNameKey(name)) ?? "catalog";
}

export function normalizeCombinations(value: unknown, taken: ReadonlySet<string> = new Set(), sourceOf: (name: string) => VirusSource = () => "catalog"): VirusCombination[] {
  if (!Array.isArray(value)) return [];
  const items = value.filter(isRecord);
  const used = new Set(taken);
  const ids = items.map((item, index) => {
    const own = realId(item.id) || `combination-${index}`;
    if (!used.has(own)) { used.add(own); return own; }
    let n = 1;
    while (used.has(`${own}-dup-${n}`)) n += 1;
    used.add(`${own}-dup-${n}`);
    return `${own}-dup-${n}`;
  });
  return items.map((item, index) => {
    const image = normalizeMediaUrl(item.image);
    const cards = (Array.isArray(item.cards) ? item.cards : []).filter(isRecord).slice(0, MAX_COMBINATION_CARDS).map((card) => normalizeCombinationCard(card, sourceOf));
    return {
      id: ids[index],
      name: textOf(item.name),
      ...levelEntry(item.level),
      cards,
      image,
      ...framingEntry("imageFraming", image, item.imageFraming),
      pros: normalizePhraseList(item.pros),
      cons: normalizePhraseList(item.cons),
      notes: textOf(item.notes),
    };
  });
}

// Owner 2026-11-29 (round 3): «Получен из» of a pathogen — names only (trimmed, cut, once by name, as the catalog keeps them), at most MAX_DERIVED_FROM;
// none is no field.
function calcEntry(value: unknown): { calc?: VirusCalc } {
  const calc = normalizeVirusCalc(value);
  return calc ? { calc } : {};
}

function derivedFromEntry(value: unknown): { derivedFrom?: string[] } {
  const names = (normalizeVirusCatalog(value) ?? []).slice(0, MAX_DERIVED_FROM);
  return names.length ? { derivedFrom: names } : {};
}

// D-03: only the apps this phase levels keep an entry; a damaged level is the highest one, an empty result is no field at all.
function normalizeAppLevels(value: unknown): Partial<Record<(typeof LEVELED_APP_IDS)[number], AccessLevel>> | undefined {
  if (!isRecord(value) || Array.isArray(value)) return undefined;
  const entries = LEVELED_APP_IDS.flatMap((id) => (Object.prototype.hasOwnProperty.call(value, id) ? [[id, requiredLevelOf(value[id])] as const] : []));
  return entries.length ? Object.fromEntries(entries) : undefined;
}

export function normalizePortiaContent(value: unknown): PortiaContent | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<PortiaContent>;
  if (
    !Array.isArray(candidate.viruses) ||
    !Array.isArray(candidate.infoSections) ||
    !Array.isArray(candidate.broadcasts) ||
    !Array.isArray(candidate.searchRecommendations)
  ) return null;

  const normalizeVirus = (virus: Record<string, unknown>, id: string): Virus => {
    const ppu = isRecord(virus.ppu) ? virus.ppu : {};
    const classification = isRecord(virus.classification) ? virus.classification : {};
    const infectedImage = normalizeMediaUrl(virus.infectedImage);
    return {
      ...withoutKeys(virus, ["infectedImageFraming", "level", "cardLevel", "kind", "derivedFrom", "calc"]),
      id,
      code: textOf(virus.code),
      name: textOf(virus.name),
      // Owner 2026-11-29 (round 2): the status is stored in capitals.
      status: virusStatusText(textOf(virus.status)),
      external: textOf(virus.external),
      physiology: textOf(virus.physiology),
      // Owner 2026-12-02 (round 11): «Последствия заражения»; a record that never had it keeps no field.
      ...(textOf(virus.aftermath) ? { aftermath: textOf(virus.aftermath) } : {}),
      ppu: { health: textOf(ppu.health), speed: textOf(ppu.speed), abilities: textOf(ppu.abilities) },
      classification: Object.fromEntries(
        // OWN-03: the routes of transmission are a list; old names are translated and the list is put in the owner's order on every read and save.
        Object.keys(classificationOptions).map((key) => [key, key === "transmission" ? canonicalTransmission(textOf(classification[key])) : canonicalClassificationName(textOf(classification[key]))]),
      ) as Virus["classification"],
      infectedImage,
      ...framingEntry("infectedImageFraming", infectedImage, virus.infectedImageFraming),
      ...levelEntry(virus.level),
      // Owner 2026-12-03: the level for the record's name inside a chain, built by name like every other level — no field stays no field,
      // a damaged value becomes the highest (D-03), so a broken value closes the name instead of opening it.
      ...(virus.cardLevel === undefined ? {} : { cardLevel: requiredLevelOf(virus.cardLevel) }),
      // Owner 2026-11-29: a pathogen keeps its marker; any other value is a virus (no field).
      ...(virus.kind === "pathogen" ? { kind: "pathogen" as const, ...derivedFromEntry(virus.derivedFrom) } : {}),
      // Owner 2026-11-29 (round 4): «Данные для расчёта», built by name (the viewer's marker never passes); nothing in it is no field.
      ...calcEntry(virus.calc),
      mutations: Array.isArray(virus.mutations)
        ? virus.mutations.map((item) => {
            const mutation = isRecord(item) ? item : {};
            const image = normalizeMediaUrl(mutation.image);
            // Owner 2026-12-02 (round 10): the data of a variation is built by name like the virus's own, so an unknown key never passes.
            return { ...withoutKeys(withoutNote(mutation), ["imageFraming", "calc", "danger", "kind", "trigger"]), name: textOf(mutation.name), description: textOf(mutation.description), image, ...framingEntry("imageFraming", image, mutation.imageFraming), ...normalizeMutationExtra(mutation) };
          })
        : [],
      scientistLogs: Array.isArray(virus.scientistLogs)
        ? virus.scientistLogs.slice(0, MAX_SCIENTIST_LOGS).map((item) => {
            const log = isRecord(item) ? item : {};
            return {
              ...withoutKeys(log, ["withheld"]),
              id: textOf(log.id),
              title: textOf(log.title),
              scientist: textOf(log.scientist),
              // D-13: no field is level 1, an integer 1..5 is itself, a damaged value is the highest level.
              lockedLevel: log.lockedLevel === undefined ? MIN_ACCESS_LEVEL : requiredLevelOf(log.lockedLevel),
              // The withheld marker is kept as true whatever its stored value: a forged or damaged marker fails closed for PUT and the editor.
              ...("withheld" in log ? { withheld: true as const } : {}),
              content: Array.isArray(log.content) ? log.content.filter((paragraph): paragraph is string => typeof paragraph === "string") : [],
              richContent: normalizeRichText(log.richContent),
            };
          })
        : [],
    };
  };
  // One id set spans both lists: they share the `virus:<id>:` formatting namespace and recycleOrder.
  const rawViruses = candidate.viruses.filter(isRecord);
  const rawRecycled = (Array.isArray(candidate.recycledViruses) ? candidate.recycledViruses : []).filter(isRecord);
  const takenIds = new Set<string>();
  claimIds(rawViruses, takenIds);
  claimIds(rawRecycled, takenIds);
  const virusIds = deriveIds(rawViruses, "virus", takenIds);
  const recycledIds = deriveIds(rawRecycled, "recycled", takenIds);
  const viruses = rawViruses.map((virus, index) => normalizeVirus(virus, virusIds[index]));
  const recycledViruses = rawRecycled.map((virus, index) => normalizeVirus(virus, recycledIds[index]));
  const recycleFiles = normalizeRecycleFiles(candidate.recycleFiles, viruses);
  const combinationPhrases = normalizeCombinationPhrases(candidate.combinationPhrases);
  // Owner 2026-12-02 (plan step 3): the table of rules of combinations; ids are unique across the content (`takenIds` already holds the records').
  const combinationRules = normalizeCombinationRules(candidate.combinationRules, takenIds);
  // Owner 2026-11-29 (round 2): the owner's catalog of virus names — strict (strings, trimmed, cut, once by name, capped); not a list: no field.
  const virusCatalog = normalizeVirusCatalog(candidate.virusCatalog);
  // Owner 2026-11-29 (round 3): the owner's catalog of pathogen names, the same strict list.
  const pathogenCatalog = normalizeVirusCatalog(candidate.pathogenCatalog);
  const validRecycleKeys = new Set([
    ...recycleFiles.map((file) => `file:${file.id}`),
    ...recycledViruses.map((virus) => `virus:${virus.id}`),
  ]);
  const requestedRecycleOrder = Array.isArray(candidate.recycleOrder)
    ? candidate.recycleOrder.filter((key): key is string => typeof key === "string" && validRecycleKeys.has(key))
    : [];
  const recycleOrder = [...new Set([
    ...requestedRecycleOrder,
    ...recycleFiles.map((file) => `file:${file.id}`),
    ...recycledViruses.map((virus) => `virus:${virus.id}`),
  ])];
  const assistantOffendedPhrases = Array.isArray(candidate.assistantOffendedPhrases)
    ? candidate.assistantOffendedPhrases.filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
    : typeof candidate.assistantOffendedPhrase === "string" && candidate.assistantOffendedPhrase.trim()
      ? [candidate.assistantOffendedPhrase]
      : [...assistantDefaults.assistantOffendedPhrases];
  if (!assistantOffendedPhrases.length) assistantOffendedPhrases.push(...assistantDefaults.assistantOffendedPhrases);

  const assistantPatienceVariants = Array.isArray(candidate.assistantPatienceVariants)
    ? candidate.assistantPatienceVariants
        .filter((item): item is number => typeof item === "number" && Number.isFinite(item))
        .map((item) => Math.min(60, Math.max(1, Math.round(item))))
    : typeof candidate.assistantPatienceSeconds === "number" && Number.isFinite(candidate.assistantPatienceSeconds)
      ? [Math.min(60, Math.max(1, Math.round(candidate.assistantPatienceSeconds)))]
      : [...assistantDefaults.assistantPatienceVariants];
  if (!assistantPatienceVariants.length) assistantPatienceVariants.push(...assistantDefaults.assistantPatienceVariants);

  const assistantIdlePhrases = Array.isArray(candidate.assistantIdlePhrases)
    ? candidate.assistantIdlePhrases.filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
    : [...assistantDefaults.assistantIdlePhrases];
  if (!assistantIdlePhrases.length) assistantIdlePhrases.push(...assistantDefaults.assistantIdlePhrases);

  const assistantActivityPhrases = Array.isArray(candidate.assistantActivityPhrases)
    ? candidate.assistantActivityPhrases.filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
    : [...assistantDefaults.assistantActivityPhrases];
  if (!assistantActivityPhrases.length) assistantActivityPhrases.push(...assistantDefaults.assistantActivityPhrases);

  const clampAutoSeconds = (value: unknown, fallback: number) => typeof value === "number" && Number.isFinite(value)
    ? Math.min(3600, Math.max(1, Math.round(value)))
    : fallback;
  const assistantAutoIntervalSeconds = clampAutoSeconds(candidate.assistantAutoIntervalSeconds, assistantDefaults.assistantAutoIntervalSeconds);
  let assistantAutoMinSeconds = clampAutoSeconds(candidate.assistantAutoMinSeconds, assistantDefaults.assistantAutoMinSeconds);
  let assistantAutoMaxSeconds = clampAutoSeconds(candidate.assistantAutoMaxSeconds, assistantDefaults.assistantAutoMaxSeconds);
  if (assistantAutoMinSeconds > assistantAutoMaxSeconds) {
    [assistantAutoMinSeconds, assistantAutoMaxSeconds] = [assistantAutoMaxSeconds, assistantAutoMinSeconds];
  }

  const searchRecommendations = candidate.searchRecommendations.filter((item): item is string => typeof item === "string");

  const infoSections = normalizeInfoSections(candidate.infoSections);
  const guideSections = normalizeGuideSections(candidate.guideSections);
  const formattedText = normalizeFormattedText(candidate.formattedText);
  uniqueContentIds(infoSections, guideSections, formattedText);
  const broadcasts = normalizeBroadcasts(candidate.broadcasts);
  // Security review 2026-11-29 (Low-1): a combination id is unique across every id of the content — the records of «База вирусов» and the recycle
  // bin, every node of «Информация» and «Справочник» (after RLS25-31 made them unique) and the broadcasts — so its slot and its key in
  // `redaction.slots` never coincide with those of another record. The other lists do not depend on the combinations: the pass stays idempotent.
  const combinations = normalizeCombinations(candidate.combinations, new Set([
    ...virusIds, ...recycledIds, ...recycleFiles.map((file) => file.id), ...contentNodeIds(infoSections, guideSections), ...broadcasts.map((broadcast) => broadcast.id),
  ]), recordSourceOf(viruses));

  const redaction = normalizeContentRedaction(candidate.redaction);
  const appLevels = normalizeAppLevels(candidate.appLevels);

  return {
    viruses,
    recycledViruses,
    combinations,
    combinationPhrases,
    ...(combinationRules ? { combinationRules } : {}),
    ...(virusCatalog ? { virusCatalog } : {}),
    ...(pathogenCatalog ? { pathogenCatalog } : {}),
    infoSections,
    guideSections,
    broadcasts,
    broadcastSections: normalizeOutlineSections(candidate.broadcastSections, "broadcast-section"),
    recycleFiles,
    recycleOrder,
    searchRecommendations,
    searchRecommendationSections: normalizeRecommendationSections(candidate.searchRecommendationSections, searchRecommendations),
    assistantAdvice: Array.isArray(candidate.assistantAdvice)
      ? candidate.assistantAdvice.filter((item): item is string => typeof item === "string")
      : [...assistantDefaults.assistantAdvice],
    assistantOffendedPhrase: typeof candidate.assistantOffendedPhrase === "string"
      ? candidate.assistantOffendedPhrase
      : assistantDefaults.assistantOffendedPhrase,
    assistantOffendedPhrases,
    assistantPatienceSeconds: typeof candidate.assistantPatienceSeconds === "number" && Number.isFinite(candidate.assistantPatienceSeconds)
      ? Math.min(60, Math.max(1, Math.round(candidate.assistantPatienceSeconds)))
      : assistantDefaults.assistantPatienceSeconds,
    assistantPatienceVariants,
    assistantIdlePhrases,
    assistantActivityPhrases,
    assistantIdleEnabled: typeof candidate.assistantIdleEnabled === "boolean" ? candidate.assistantIdleEnabled : true,
    assistantActivityEnabled: typeof candidate.assistantActivityEnabled === "boolean" ? candidate.assistantActivityEnabled : true,
    assistantAutoTimingMode: candidate.assistantAutoTimingMode === "fixed" || candidate.assistantAutoTimingMode === "random"
      ? candidate.assistantAutoTimingMode
      : assistantDefaults.assistantAutoTimingMode,
    assistantAutoIntervalSeconds,
    assistantAutoMinSeconds,
    assistantAutoMaxSeconds,
    formattedText,
    ...(appLevels ? { appLevels } : {}),
    ...(redaction ? { redaction } : {}),
  };
}
