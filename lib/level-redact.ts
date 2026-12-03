// Phase 24, D-04: server-side redaction. A closed record never reaches the response: it is left out of the arrays and its
// place is marked in `redaction`. The browser only draws what arrived. Pure, no node: imports, never mutates its input.
//
// Rules this module keeps (each one has canary tests in level-redact.test.ts):
// - D-04: every field of the answer is built by name below, never by spreading the stored top-level object, so a field added
//   to the content later does not reach a visitor until it is placed here on purpose. `formattedText` is an allow-list.
// - D-10: a closed section is one node and nothing about its children (no key in infoSubsections / guideCards).
// - D-12: the only narrow exception — a closed scientist record of an open virus stays in place with its title and scientist
//   and `withheld: true`, its text is gone. It does not apply to a virus, a section, a subsection or a card.
// - O-3 / A-4 (assumption, not an owner decision): a closed virus in the recycle bin is a placeholder at its place in the order.
//   A virus file whose virus cannot be found (empty or dangling virusId) is not level 1: it may carry the name and code of a
//   virus that was closed and deleted, so it fails closed to the top level (review round 1, M-1).
// - Free text of published broadcasts and assistant phrases is not leveled: if an editor names a closed record there, the
//   server does not cut it. This is a known limit written in .planning/PROJECT.md, not hidden. A draft broadcast is not sent.
// - Owner 2026-11-29: a closed pathogen or combination is a slot of its own list (`redaction.pathogens`, `redaction.combinations`) with the same
//   three fields as a closed virus, at its index in that list; a combination's slot is taken in its own namespace (combinationSlotId, Low-1).
//   An open combination is copied by name; an entry of a card (round 3: a card holds several) and a «Получен из» name are shown by an ALLOW-list
//   (security review 2026-11-29, M-1/L-1): only a name equal — case, spaces, hyphens and dots do not matter, Low-3 — to the name or code of an open
//   record the viewer sees or to a name of the owner's catalogs (lib/virus-catalog.ts); any other entry keeps only its count and `withheld: true`,
//   any other «Получен из» name is dropped (so a closed record deleted for ever, or «Kraken Prime» for closed «Kraken», never shows); the source of an open entry is «патоген»/«база» only when an open record of that kind carries it. Its free text goes through the closed-name check (Low-2): a pro, a con or a line of the notes naming a closed record is
//   dropped, a name naming one is «ЗАСЕКРЕЧЕНО». The editor's catalog of pros and cons (`combinationPhrases`) is never sent.
// - Owner 2026-11-29 (round 2, RLS25-53): the catalog is the owner's editable list (`content.virusCatalog`, default the document's names); only the
//   owner can change it (the server refuses anyone else's save that does), so a name in it is owner-trusted public. The visitor's copy never
//   carries the catalog itself.
// - Known limits of that check (it matches text, it does not understand it): a closed record named by a paraphrase, a translation, a
//   misspelling or a word split by other letters is not caught; a short closed name or code (2+ letters) may also drop an innocent phrase
//   (fail closed). A card naming a closed record by a name it shares with an open record or the catalog is shown: that name is public. Free text
//   of a combination is checked against the closed names and the names withheld from its cards and «Получен из» only: a name that appears in free
//   text alone and belongs to no record any more (deleted for ever) is not caught.
import { redactVirusCalc } from "./virus-calc.ts";
import { MAX_ACCESS_LEVEL, requiredLevelOf, type AccessLevel } from "./access-levels.ts";
import { effectiveLevel } from "./level-hierarchy.ts";
import type { CombinationRule } from "./combination-rules.ts";
import { isPathogen, portiaTextKey, type CombinationCard, type CombinationEntry, type ContentRedaction, type PortiaContent, type RedactedSlot, type ScientistLog, type Virus, type VirusCombination } from "./portia-content.ts";
import { catalogNames, isCatalogVirusName, pathogenCatalogNames, virusNameKey } from "./virus-catalog.ts";
import { normalizeSearch } from "./search-index.ts";
import { withoutLinks } from "./rich-link.ts";

// Opaque, stable key of one record id (the HMAC lives in content-response.ts). It never contains the id.
export type SlotKey = (id: string) => string;

// Low-1: what the slot of a combination is taken of. U+0000 cannot be stored in jsonb, so no stored id of another record spells this value.
export const combinationSlotId = (id: string) => `combination\u0000${id}`;
// The name an open combination shows when its own name names a closed record.
export const WITHHELD_NAME = "ЗАСЕКРЕЧЕНО";

const BASE_LEVEL = requiredLevelOf(undefined);
// A search line and a closed name this short would match half of the language.
const MIN_TERM_LENGTH = 2;

/**
 * Owner 2026-12-03: the level a name needs inside a chain is the owner's own setting, not something a reader uses — the visitor's copy of a
 * record does not carry it. The name it guards is already cut out of the cards and of «Получен из» above.
 */
function withoutCardLevel(virus: Virus): Virus {
  if (virus.cardLevel === undefined) return virus;
  const rest = { ...virus };
  delete rest.cardLevel;
  return rest;
}

function withoutWithheld(virus: Virus): Virus {
  // Owner 2026-11-29 (round 4): the viewer's marker of «Данные для расчёта» is never stored either.
  if (virus.calc?.withheld !== undefined) {
    const calc = { ...virus.calc };
    delete calc.withheld;
    virus = { ...virus, calc };
  }
  if (!virus.scientistLogs.some((log) => log.withheld !== undefined)) return virus;
  return {
    ...virus,
    scientistLogs: virus.scientistLogs.map((log) => {
      const rest = { ...log };
      delete rest.withheld;
      return rest;
    }),
  };
}

// The stored payload must never carry the viewer's markers: a direct write to the database cannot make the editor see
// (or save back) a copy built for a visitor.
export function withoutViewerMarkers(content: PortiaContent): PortiaContent {
  const rest = { ...content };
  delete rest.redaction;
  return {
    ...rest,
    viruses: rest.viruses.map(withoutWithheld),
    recycledViruses: rest.recycledViruses.map(withoutWithheld),
    ...(rest.combinations ? { combinations: rest.combinations.map((combination) => combination.cards.some((card) => card.entries.some((entry) => entry.withheld !== undefined)) ? { ...combination, cards: combination.cards.map((card) => ({ entries: card.entries.map(({ source, name, count }) => ({ source, name, count })) })) } : combination) } : {}),
  };
}

// D-12: a closed record keeps five fields and the marker; richContent and any unknown key are not copied.
function redactScientistLogs(virus: Virus, level: AccessLevel): Virus {
  if (!virus.scientistLogs.some((log) => requiredLevelOf(log.lockedLevel) > level)) return virus;
  return {
    ...virus,
    scientistLogs: virus.scientistLogs.map((log): ScientistLog => {
      const required = requiredLevelOf(log.lockedLevel);
      if (required <= level) return log;
      return { id: log.id, title: log.title, scientist: log.scientist, lockedLevel: required, content: [], withheld: true };
    }),
  };
}

type Leveled = { id: string; title: string; level?: AccessLevel };

// A section tree (info: section -> subsection, guide: section -> card). The open sections keep their own order, each with
// its open children in their own order. A closed section is one node and its children leave no trace but their titles in
// `terms` (D-10). A child's level is max(own, section) (effectiveLevel), a closed child is a node in its section's list.
function redactTree<S extends Leveled, C extends Leveled>(
  sections: readonly S[],
  childrenOf: (section: S) => readonly C[],
  rebuild: (section: S, children: C[]) => S,
  level: AccessLevel,
  slotOf: SlotKey,
  slots: Record<string, string>,
  terms: string[],
) {
  const open: S[] = [];
  const closed: RedactedSlot[] = [];
  const closedChildren: Record<string, RedactedSlot[]> = {};
  const openChildren: C[] = [];
  sections.forEach((section, index) => {
    const required = requiredLevelOf(section.level);
    if (required > level) {
      closed.push({ slot: slotOf(section.id), requiredLevel: required, at: index });
      terms.push(section.title, ...childrenOf(section).map((child) => child.title));
      return;
    }
    const keep: C[] = [];
    const nodes: RedactedSlot[] = [];
    childrenOf(section).forEach((child, childIndex) => {
      const own = effectiveLevel(child.level, required);
      if (own <= level) {
        keep.push(child);
        slots[child.id] = slotOf(child.id);
      } else {
        nodes.push({ slot: slotOf(child.id), requiredLevel: own, at: childIndex });
        terms.push(child.title);
      }
    });
    open.push(rebuild(section, keep));
    openChildren.push(...keep);
    slots[section.id] = slotOf(section.id);
    if (nodes.length) closedChildren[section.id] = nodes;
  });
  return { open, closed, closedChildren, openChildren };
}

// A recommendation line goes if it contains a closed name or is part of one (both after normalizeSearch, both long enough).
function namesClosedRecord(line: string, terms: readonly string[]): boolean {
  const text = normalizeSearch(line.trim());
  if (text.length < MIN_TERM_LENGTH) return false;
  return terms.some((term) => text.includes(term) || term.includes(text));
}

const VIRUS_TEXT_KEY = /^virus:(.+):(?:external|physiology|aftermath|ppu-health|ppu-speed|ppu-abilities|mutation:\d+:description)$/;
const INFO_BODY_KEY = /^info:(.+):body$/;
const INFO_BLOCK_KEY = /^info-block:(.+):text$/;
const GUIDE_BLOCK_KEY = /^guide-block:(.+):text$/;
const BROADCAST_KEY = /^broadcast:(.+):body$/;
const RECYCLE_KEY = /^recycle:(.+):content$/;
const SEARCH_RECOMMENDATIONS_KEY = "search:recommendations";
// The four keys the editor writes for the assistant, not any key that starts with "assistant:".
const ASSISTANT_KEYS: ReadonlySet<string> = new Set([
  portiaTextKey.assistantAdvice,
  portiaTextKey.assistantOffended,
  portiaTextKey.assistantIdle,
  portiaTextKey.assistantActivity,
]);

export function redactContentForViewer(content: PortiaContent, level: AccessLevel, slotOf: SlotKey): PortiaContent {
  const slots: Record<string, string> = {};
  // Names that identify a closed record; a search recommendation naming one of them is dropped.
  const terms: string[] = [];

  // Viruses: live ones and the ones in the recycle bin. The file made from a virus takes the level of that virus.
  const virusLevels = new Map<string, AccessLevel>();
  for (const virus of [...content.viruses, ...content.recycledViruses]) virusLevels.set(virus.id, requiredLevelOf(virus.level));
  const isVirusOpen = (virus: Virus) => requiredLevelOf(virus.level) <= level;

  const openViruses = content.viruses.filter(isVirusOpen);
  const openRecycled = content.recycledViruses.filter(isVirusOpen);
  const closedViruses = [...content.viruses, ...content.recycledViruses].filter((virus) => !isVirusOpen(virus));
  for (const virus of closedViruses) terms.push(virus.name, virus.code);
  // Owner 2026-11-29: viruses and pathogens share the list; each closed one is a slot at its index in its own section.
  const virusRows: RedactedSlot[] = [];
  const pathogenRows: RedactedSlot[] = [];
  let virusIndex = 0;
  let pathogenIndex = 0;
  for (const virus of content.viruses) {
    const rows = isPathogen(virus) ? pathogenRows : virusRows;
    const at = isPathogen(virus) ? pathogenIndex++ : virusIndex++;
    if (!isVirusOpen(virus)) rows.push({ slot: slotOf(virus.id), requiredLevel: requiredLevelOf(virus.level), at });
  }
  for (const virus of [...openViruses, ...openRecycled]) slots[virus.id] = slotOf(virus.id);

  // The recycle bin. A text or image file is level 1; a virus file follows its virus (not found = the top level, fail closed).
  const fileLevel = (file: PortiaContent["recycleFiles"][number]): AccessLevel =>
    file.kind === "virus" ? (virusLevels.get(file.virusId) ?? MAX_ACCESS_LEVEL) : BASE_LEVEL;
  const openFiles = content.recycleFiles.filter((file) => fileLevel(file) <= level);
  for (const file of content.recycleFiles) if (fileLevel(file) > level) terms.push(file.name);
  for (const file of openFiles) slots[file.id] = slotOf(file.id);
  const filesById = new Map(content.recycleFiles.map((file) => [file.id, file]));
  const recycledById = new Map(content.recycledViruses.map((virus) => [virus.id, virus]));
  const recycleOrder: string[] = [];
  const recycleRows: RedactedSlot[] = [];
  content.recycleOrder.forEach((key, index) => {
    let id: string;
    let required: AccessLevel;
    if (key.startsWith("file:")) {
      id = key.slice("file:".length);
      const file = filesById.get(id);
      if (!file) return;
      required = fileLevel(file);
    } else if (key.startsWith("virus:")) {
      id = key.slice("virus:".length);
      const virus = recycledById.get(id);
      if (!virus) return;
      required = requiredLevelOf(virus.level);
    } else return;
    if (required <= level) recycleOrder.push(key);
    else recycleRows.push({ slot: slotOf(id), requiredLevel: required, at: index });
  });

  // Owner 2026-11-29: «Комбинации». A closed one is a slot; an open one is built field by field (D-04) once every closed name is known (below).
  // Low-1: the slot of a combination is taken in a namespace of its own, so it never equals the slot of a virus, a file or a node with the same id.
  const combinationRows: RedactedSlot[] = [];
  const openCombinationSources: VirusCombination[] = [];
  (content.combinations ?? []).forEach((combination, index) => {
    const required = requiredLevelOf(combination.level);
    if (required > level) {
      combinationRows.push({ slot: slotOf(combinationSlotId(combination.id)), requiredLevel: required, at: index });
      terms.push(combination.name);
      return;
    }
    slots[combination.id] = slotOf(combinationSlotId(combination.id));
    openCombinationSources.push(combination);
  });

  // «Информация» and «Справочник».
  const info = redactTree(content.infoSections, (section) => section.subsections, (section, subsections) => ({ ...section, subsections }), level, slotOf, slots, terms);
  const guide = redactTree(content.guideSections, (section) => section.cards, (section, cards) => ({ ...section, cards }), level, slotOf, slots, terms);

  // The two redaction apps.
  const apps: ContentRedaction["apps"] = {};
  const charterRequired = requiredLevelOf(content.appLevels?.charter);
  if (charterRequired > level) apps.charter = { requiredLevel: charterRequired };

  // Search recommendations: a line naming a closed record goes, and with it the shared formatting document of the list.
  const closedTerms = terms.map((term) => normalizeSearch(term.trim())).filter((term) => term.length >= MIN_TERM_LENGTH);
  const searchRecommendations = content.searchRecommendations.filter((line) => !namesClosedRecord(line, closedTerms));
  const recommendationsChanged = searchRecommendations.length !== content.searchRecommendations.length;

  // An open combination. A card entry keeps its name only when the name is public to the viewer (the allow-list below: an open record's name or code,
  // whatever the case, the spaces, the hyphens and the dots — Low-3 — or a catalog name); else only its count. Its free text (Low-2) goes through the
  // closed-name check: a pro or a con naming a closed record is dropped, so is a line of the notes, and a name naming one is «ЗАСЕКРЕЧЕНО».
  const recordKeys = (viruses: readonly Virus[]) => viruses.flatMap((virus) => [virusNameKey(virus.name), virusNameKey(virus.code)]).filter(Boolean);
  const openVirusNames = new Set(recordKeys([...openViruses, ...openRecycled]));
  // RLS25-53 (owner 2026-11-29, round 2): the catalog is the owner's own list (content.virusCatalog, only the owner can change it — the server refuses
  // any other save that does), else the names of the document; it is owner-trusted. It is never built of the names of the base (RLS25-51).
  // Owner 2026-11-29 (round 3): with it the owner's catalog of pathogen names (content.pathogenCatalog, the same owner-only rule).
  const pathogenCatalog = pathogenCatalogNames(content.pathogenCatalog);
  const catalog = [...catalogNames(content.virusCatalog), ...pathogenCatalog];
  // Owner 2026-11-29 (round 3): a card holds several entries; each one is checked as a card was. The source the visitor sees is only what that viewer
  // may know: «патоген» or «база» when an open record of that kind carries the name, else «каталог» (a name shown thanks to the catalog never says
  // that a closed record of the base carries it too). A withheld entry keeps only its count.
  const openKinds = (kind: "virus" | "pathogen") => new Set([...openViruses, ...openRecycled].filter((virus) => (kind === "pathogen") === isPathogen(virus)).map((virus) => virusNameKey(virus.name)).filter(Boolean));
  const openPathogenNames = openKinds("pathogen");
  const openBaseNames = openKinds("virus");
  // Security review 2026-11-29 (M-1, L-1): an ALLOW-list, not a block-list. A name is public to this viewer only when it equals (by virusNameKey) the
  // name or code of an open record the viewer sees, or a name of the owner's catalogs in force. Anything else — the name of a record closed to the
  // viewer, of a record deleted for ever (its closed level went with it), a longer name around a closed one («Kraken Prime»), a name no record and
  // no catalog carries — is withheld. Every name withheld here also joins the free-text check of the combinations (below).
  // Owner 2026-12-03: «кто видит, какой это вирус» — every record may ask for a level of its own for its NAME inside a chain (`cardLevel`,
  // lib/portia-content.ts). It only ever closes more: the level a name needs is the strictest `cardLevel` of ANY record of the base or the bin
  // that carries that name or code, so two records sharing a name are judged by the stricter one, and a name the owner's catalog would make
  // public is closed by it too. A record without the field asks for nothing extra.
  const nameCardLevels = new Map<string, AccessLevel>();
  for (const virus of [...content.viruses, ...content.recycledViruses]) {
    if (virus.cardLevel === undefined) continue;
    const required = requiredLevelOf(virus.cardLevel);
    for (const key of [virusNameKey(virus.name), virusNameKey(virus.code)]) {
      if (!key) continue;
      const known = nameCardLevels.get(key);
      if (known === undefined || required > known) nameCardLevels.set(key, required);
    }
  }
  const publicName = (name: string) => {
    const key = virusNameKey(name);
    if (key === "" || (nameCardLevels.get(key) ?? BASE_LEVEL) > level) return false;
    return openVirusNames.has(key) || isCatalogVirusName(name, catalog);
  };
  const withheldNames: string[] = [];
  const entryFor = (entry: CombinationEntry): CombinationEntry => {
    const key = virusNameKey(entry.name);
    if (entry.withheld !== undefined || !publicName(entry.name)) {
      if (entry.name) withheldNames.push(entry.name);
      return { source: "catalog", name: "", count: entry.count, withheld: true };
    }
    const source = entry.source === "pathogen" && (openPathogenNames.has(key) || isCatalogVirusName(entry.name, pathogenCatalog)) ? "pathogen" : entry.source === "virus" && openBaseNames.has(key) ? "virus" : "catalog";
    // Owner 2026-12-02 (plan step 2): the variation an entry names travels with it, but only here — a closed entry above returns before this line,
    // so the name of a variation of a record the viewer may not see never leaves the server.
    return { source, name: entry.name, count: entry.count, ...(entry.mutation ? { mutation: entry.mutation } : {}) };
  };
  // Owner 2026-12-02: what a card resets in the next one reaches the visitor too. Built by name, never spread (D-04): a field added to a card later
  // does not travel until it is placed here on purpose.
  const cardFor = (card: CombinationCard): CombinationCard => ({
    entries: card.entries.map(entryFor),
    ...(card.resets?.length ? { resets: [...card.resets] } : {}),
    ...(card.resetNote ? { resetNote: card.resetNote } : {}),
  });
  // Owner 2026-11-29 (round 3): «Получен из» of an open pathogen is checked name by name with the same allow-list: a name that is not public to the
  // viewer is dropped; nothing left is no field.
  const derivedFor = (virus: Virus): Virus => {
    if (!virus.derivedFrom) return virus;
    const names = virus.derivedFrom.filter(publicName);
    if (names.length === virus.derivedFrom.length) return virus;
    const rest = { ...virus };
    delete rest.derivedFrom;
    return names.length ? { ...rest, derivedFrom: names } : rest;
  };
  for (const virus of [...openViruses, ...openRecycled]) for (const name of virus.derivedFrom ?? []) if (!publicName(name)) withheldNames.push(name);
  // Owner 2026-11-29 (round 4): «Данные для расчёта» of an open record — the basic numbers and the details each only from their own level (never below
  // the record's); the rest is emptied with the level that opens it, the levels themselves are not sent.
  // Owner 2026-12-02 (round 10): a variation carries data of its own, redacted by the same rule and at the record's own level.
  const calcFor = (virus: Virus): Virus => {
    const mutations = virus.mutations.some((mutation) => mutation.calc)
      ? virus.mutations.map((mutation) => {
          if (!mutation.calc) return mutation;
          const calc = redactVirusCalc(mutation.calc, virus.level, level);
          const rest = { ...mutation };
          delete rest.calc;
          return calc ? { ...rest, calc } : rest;
        })
      : virus.mutations;
    const withMutations = mutations === virus.mutations ? virus : { ...virus, mutations };
    if (!withMutations.calc) return withMutations;
    const calc = redactVirusCalc(withMutations.calc, virus.level, level);
    const rest = { ...withMutations };
    delete rest.calc;
    return calc ? { ...rest, calc } : rest;
  };
  const openCards = openCombinationSources.map((combination) => combination.cards.map(cardFor));
  // The free text of an open combination (its name, pros, cons, lines of the notes) stays prose, so it keeps the substring check against the closed
  // names, now with every name withheld above (a card entry or a «Получен из» name that is not public). A name only free text carries — never put
  // in a card or «Получен из» — and not a closed record's (e.g. of a record deleted for ever) is not caught: the known limit of free text.
  const freeTextTerms = [...terms, ...withheldNames];
  const freeTextClosed = freeTextTerms.map((term) => normalizeSearch(term.trim())).filter((term) => term.length >= MIN_TERM_LENGTH);
  const closedKeys = freeTextTerms.map(virusNameKey).filter((key) => key.length >= MIN_TERM_LENGTH);
  const namesClosed = (text: string) => {
    if (namesClosedRecord(text, freeTextClosed)) return true;
    const key = virusNameKey(text);
    return key.length >= MIN_TERM_LENGTH && closedKeys.some((term) => key.includes(term));
  };
  const openCombinations: VirusCombination[] = openCombinationSources.map((combination, index) => ({
    id: combination.id,
    name: namesClosed(combination.name) ? WITHHELD_NAME : combination.name,
    ...(combination.level !== undefined ? { level: combination.level } : {}),
    cards: openCards[index],
    image: combination.image,
    ...(combination.imageFraming ? { imageFraming: combination.imageFraming } : {}),
    pros: combination.pros.filter((phrase) => !namesClosed(phrase)),
    cons: combination.cons.filter((phrase) => !namesClosed(phrase)),
    notes: combination.notes.split("\n").filter((line) => !namesClosed(line)).join("\n"),
  }));

  // `formattedText` is an allow-list (D-04): a key is kept only when it names an open record that exists. Unknown prefixes go.
  const openVirusIds = new Set([...openViruses, ...openRecycled].map((virus) => virus.id));
  const openInfoSectionIds = new Set(info.open.map((section) => section.id));
  // Owner 2026-11-26 (batch 9): a section's own page holds blocks too; they are open with the section.
  const openInfoBlockIds = new Set([...info.open.flatMap((section) => (section.blocks ?? []).map((block) => block.id)), ...info.openChildren.flatMap((subsection) => subsection.blocks.map((block) => block.id))]);
  const openGuideBlockIds = new Set(guide.openChildren.flatMap((card) => card.blocks.map((block) => block.id)));
  const openFileIds = new Set(openFiles.map((file) => file.id));
  // The site shows only published broadcasts; a draft may name a closed record and is not sent (review round 1, L-4).
  const publishedBroadcasts = content.broadcasts.filter((broadcast) => broadcast.published);
  const broadcastIds = new Set(publishedBroadcasts.map((broadcast) => broadcast.id));
  const textKeyAllowed = (key: string): boolean => {
    if (ASSISTANT_KEYS.has(key)) return true;
    if (key === SEARCH_RECOMMENDATIONS_KEY) return !recommendationsChanged;
    const pairs: [RegExp, Set<string>][] = [
      [VIRUS_TEXT_KEY, openVirusIds],
      [INFO_BODY_KEY, openInfoSectionIds],
      [INFO_BLOCK_KEY, openInfoBlockIds],
      [GUIDE_BLOCK_KEY, openGuideBlockIds],
      [RECYCLE_KEY, openFileIds],
      [BROADCAST_KEY, broadcastIds],
    ];
    for (const [pattern, ids] of pairs) {
      const match = pattern.exec(key);
      if (match) return ids.has(match[1]);
    }
    return false;
  };
  // Owner 2026-11-27: a link between articles survives only when its page is open to this viewer (an open «Информация» section or subsection, an open
  // «Справочник» card); otherwise its text stays and the link goes, so a closed page is never named by its id.
  const openLinkIds = { info: new Set([...info.open.map((section) => section.id), ...info.openChildren.map((subsection) => subsection.id)]), guide: new Set(guide.openChildren.map((card) => card.id)) };
  const linkOpen = (target: { kind: "info" | "guide"; id: string }) => openLinkIds[target.kind].has(target.id);
  const formattedText = Object.fromEntries(Object.entries(content.formattedText).filter(([key]) => textKeyAllowed(key)).map(([key, document]) => [key, withoutLinks(document, linkOpen)]));
  // The text of a scientist record carries its own document; its links follow the same rule.
  const logLinks = (virus: Virus): Virus => virus.scientistLogs.some((log) => log.richContent) ? { ...virus, scientistLogs: virus.scientistLogs.map((log) => log.richContent ? { ...log, richContent: withoutLinks(log.richContent, linkOpen) } : log) } : virus;

  const redaction: ContentRedaction = {
    level,
    slots,
    viruses: virusRows,
    pathogens: pathogenRows,
    combinations: combinationRows,
    recycle: recycleRows,
    infoSections: info.closed,
    infoSubsections: info.closedChildren,
    guideSections: guide.closed,
    guideCards: guide.closedChildren,
    apps,
  };

  /**
   * Owner 2026-12-02 (plan step 3): a rule of the table of combinations names records («Вендета + Гост → 1500 или 300 ХП»), so it is a way to learn
   * a name. It travels whole or not at all: a rule reaches this viewer only when EVERY name of its condition is public to them by the same
   * allow-list the cards use (so `cardLevel` and a closed record close the rule too). Built by name (D-04): a field added to a rule later does not
   * travel until it is placed here on purpose. Nothing of a dropped rule is sent — not its title, not its mutations, not its numbers.
   */
  const ruleFor = (rule: CombinationRule): CombinationRule => ({
    id: rule.id,
    ...(rule.title ? { title: rule.title } : {}),
    parts: rule.parts.map((part) => ({ name: part.name, ...(part.mutation ? { mutation: part.mutation } : {}), ...(part.count === undefined ? {} : { count: part.count }) })),
    ...(rule.ordered ? { ordered: true as const } : {}),
    outcomes: rule.outcomes.map((outcome) => ({
      name: outcome.name,
      actions: outcome.actions.map((action) => ({ param: action.param, kind: action.kind, value: action.value, ...(action.strength === undefined ? {} : { strength: action.strength }) })),
      ...(outcome.abilities?.length ? { abilities: [...outcome.abilities] } : {}),
      ...(outcome.weight === undefined ? {} : { weight: outcome.weight }),
      ...(outcome.death ? { death: { chance: outcome.death.chance, ...(outcome.death.afterMinutes === undefined ? {} : { afterMinutes: outcome.death.afterMinutes }), ...(outcome.death.note ? { note: outcome.death.note } : {}) } } : {}),
      ...(outcome.note ? { note: outcome.note } : {}),
    })),
    ...(rule.note ? { note: rule.note } : {}),
  });
  const openRules = (content.combinationRules ?? []).filter((rule) => rule.parts.every((part) => publicName(part.name))).map(ruleFor);

  return {
    viruses: openViruses.map((virus) => withoutCardLevel(calcFor(derivedFor(logLinks(redactScientistLogs(virus, level)))))),
    recycledViruses: openRecycled.map((virus) => withoutCardLevel(calcFor(derivedFor(logLinks(redactScientistLogs(virus, level)))))),
    combinations: openCombinations,
    combinationPhrases: { pros: [], cons: [] },
    ...(openRules.length ? { combinationRules: openRules } : {}),
    infoSections: info.open,
    guideSections: guide.open,
    broadcasts: publishedBroadcasts,
    recycleFiles: openFiles,
    recycleOrder,
    searchRecommendations,
    // The editor's own views of the two lists carry free text; the site reads only the flat lists.
    broadcastSections: [],
    searchRecommendationSections: [],
    assistantAdvice: content.assistantAdvice,
    assistantOffendedPhrase: content.assistantOffendedPhrase,
    assistantOffendedPhrases: content.assistantOffendedPhrases,
    assistantPatienceSeconds: content.assistantPatienceSeconds,
    assistantPatienceVariants: content.assistantPatienceVariants,
    assistantIdlePhrases: content.assistantIdlePhrases,
    assistantActivityPhrases: content.assistantActivityPhrases,
    assistantIdleEnabled: content.assistantIdleEnabled,
    assistantActivityEnabled: content.assistantActivityEnabled,
    assistantAutoTimingMode: content.assistantAutoTimingMode,
    assistantAutoIntervalSeconds: content.assistantAutoIntervalSeconds,
    assistantAutoMinSeconds: content.assistantAutoMinSeconds,
    assistantAutoMaxSeconds: content.assistantAutoMaxSeconds,
    formattedText,
    redaction,
  };
}
