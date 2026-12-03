// Owner 2026-11-29: «База вирусов» — «Вирусы · Патогены · Комбинации». The model, the normalizer, the redaction by level, the save path and the
// editor's rights for the new records.
import assert from "node:assert/strict";
import test from "node:test";
import { normalizePortiaContent, normalizeCombinations } from "./portia-content-normalize.ts";
import { combinationSlotId, redactContentForViewer, WITHHELD_NAME, withoutViewerMarkers } from "./level-redact.ts";
import { isViewerShapedContent, normalizeContentRedaction } from "./level-placeholders.ts";
import { catalogSaveRefusal, prepareContentSave } from "./content-save.ts";
import { combinationsHidingRecord, removeVirusForever } from "./editor-items.ts";
import { changedSections, sectionOfKey } from "./editor-changes.ts";
import { contentRefusal } from "./editor-tabs.ts";
import { imageUrlsOfRecord, replaceImageInContent } from "./media-rewrite.ts";
import { mediaKeysIn } from "./media-cleanup.ts";
import { buildSearchIndex } from "./search-index.ts";
import { applyLiveFraming, applyLiveImage, applyLiveText } from "./live-edit.ts";
import { emptyPortiaContent, MAX_CARD_ENTRIES, MAX_CARD_TOTAL, MAX_DERIVED_FROM, MAX_COMBINATION_CARDS, MIN_SHOWN_COMBINATION_CARDS, VIRUS_STATUS_PRESETS, virusStatusText, type PortiaContent, type Virus } from "./portia-content.ts";
import { MAX_VIRUS_CATALOG_NAME_LENGTH, MAX_VIRUS_CATALOG_NAMES, PATHOGEN_CATALOG_NAMES, VIRUS_CATALOG_NAMES, catalogNames, pathogenCatalogNames, combinationVirusChoices, isCatalogVirusName, normalizeVirusCatalog, virusNameKey } from "./virus-catalog.ts";
import { readFileSync } from "node:fs";
import {
  addCatalogName, combinationChoicesOf, removeCatalogName, renameCatalogName, virusSourceLabels, virusSourceOf,
  addCombination, addCombinationCard, addCombinationPhrase, combinationCount, combinationSequenceLine, combinationSlots, moveCombinationCard, phraseChoices,
  removeCombinationCard, sectionCount, sectionPlaceholders, sectionViruses, toggleCombinationPhrase,
  addCardEntry, setCardEntry, removeCardEntry, moveCardEntry, combinationSourcedChoices, filledCardCount, cardRoom, cardTotal,
} from "./virus-combinations.ts";

const slotOf = (id: string) => `slot-${id.length}-${[...id].reverse().join("")}`;
const virus = (id: string, name: string, extra: Partial<Virus> = {}): Virus => ({
  id, code: `C-${id}`, name, status: "Изолирован", infectedImage: "", external: "", ppu: { health: "", speed: "", abilities: "" }, physiology: "", mutations: [],
  classification: { danger: "", spread: "", transmission: "", escapeRisk: "", mind: "", appearance: "", behavior: "" }, scientistLogs: [], ...extra,
});
const site = "https://example.supabase.co";
const photo = (n: number) => `${site}/storage/v1/object/public/portia-media/viruses/0000000${n}-0000-4000-8000-000000000000.png`;

function stored(): PortiaContent {
  return normalizePortiaContent({
    ...emptyPortiaContent,
    viruses: [virus("v1", "Omega Red"), virus("p1", "Kraken", { kind: "pathogen" }), virus("v2", "Secret Strain", { level: 4 }), virus("p2", "Deep Pathogen", { kind: "pathogen", level: 5 })],
    combinations: [
      { id: "c1", name: "Open combo", cards: [{ virus: "Omega Red", count: 2 }, { virus: "Secret Strain", count: 1 }, { virus: "Deleted", count: 3 }], image: photo(1), pros: ["Быстро"], cons: ["Дорого"], notes: "заметка" },
      { id: "c2", name: "Closed combo", level: 3, cards: [{ virus: "Plague", count: 1 }], image: photo(2), pros: ["Тайный плюс"], cons: [], notes: "тайна" },
    ],
    combinationPhrases: { pros: ["Быстро", "Тайный плюс"], cons: ["Дорого"] },
  })!;
}

test("the catalog: the owner's names with «Spirit Halloween», merged with the base by name, no repeats", () => {
  assert.equal(VIRUS_CATALOG_NAMES.length, 23);
  assert.ok(VIRUS_CATALOG_NAMES.includes("Spirit Halloween") && VIRUS_CATALOG_NAMES.includes("H.H.C.2164"));
  const choices = combinationVirusChoices(["omega red", " Kraken ", "", "Kraken", "VID-91"]);
  assert.equal(choices.length, 24, "only Kraken is new");
  assert.equal(choices.at(-1), "Kraken");
  assert.ok(isCatalogVirusName("  plague ") && !isCatalogVirusName("Kraken"));
});

test("normalize: a pathogen keeps its marker, anything else is a virus; a combination is a strict shape", () => {
  const content = normalizePortiaContent({ ...emptyPortiaContent, viruses: [virus("a", "A", { kind: "pathogen" }), { ...virus("b", "B"), kind: "weird" }], combinations: [
    { id: "a", name: 5, level: 9, note: "editor note", extra: { x: 1 }, cards: [{ virus: " Plague ", count: 2.6, hp: 4 }, { virus: "Cat", count: -3 }, { virus: "Cat", count: "x" }, {}, { virus: "Gost", count: 5000 }, { virus: "Titan", count: 1 }], image: "javascript:alert(1)", imageFraming: { x: 1 }, pros: ["  a ", "a", "", 3], cons: "no", notes: null },
    { id: "a", name: "twin" },
    "junk",
  ] })!;
  assert.equal(content.viruses[0].kind, "pathogen");
  assert.ok(!("kind" in content.viruses[1]), "an unknown kind is a virus");
  const [first, twin] = content.combinations!;
  assert.deepEqual(Object.keys(first).sort(), ["cards", "cons", "id", "image", "level", "name", "notes", "pros"]);
  assert.equal(first.id, "a-dup-1", "a combination id never repeats a virus id (RLS25-31)");
  assert.equal(twin.id, "a-dup-2");
  assert.equal(first.level, 5, "a damaged level is the highest");
  assert.equal(first.name, "5");
  assert.equal(first.cards.length, 6, "owner 2026-11-29 (round 3): more than five cards");
  assert.equal(MAX_COMBINATION_CARDS, 30);
  assert.equal(normalizeCombinations([{ cards: Array.from({ length: 45 }, () => ({ entries: [] })) }])[0].cards.length, MAX_COMBINATION_CARDS, "at most 30 cards are kept");
  // Owner 2026-11-29 (round 3): a card stored before (one virus) is read as a card of one entry; a card with no virus is an empty card.
  assert.deepEqual(first.cards.map((card) => card.entries.map((entry) => [entry.name, entry.count])), [[["Plague", 3]], [["Cat", 1]], [["Cat", 1]], [], [["Gost", 5]], [["Titan", 1]]], "owner 2026-11-29 (round 4): a count is at most five");
  assert.ok(first.cards.every((card) => Object.keys(card).join() === "entries" && card.entries.every((entry) => Object.keys(entry).sort().join() === "count,name,source")), "no unknown key of a card or an entry");
  assert.equal(first.image, "", "only an allowed picture address");
  assert.deepEqual(first.pros, ["a"]);
  assert.deepEqual(first.cons, []);
  assert.equal(content.combinations!.length, 2);
  assert.deepEqual(normalizePortiaContent(content), content, "idempotent");
  const old = normalizePortiaContent({ viruses: [], infoSections: [], broadcasts: [], searchRecommendations: [] })!;
  assert.deepEqual(old.combinations, [], "data saved before has none");
  assert.deepEqual(old.combinationPhrases, { pros: [], cons: [] });
  assert.equal(normalizeCombinations([{ cards: [{ virus: "X virus", count: 1, withheld: false }] }])[0].cards[0].entries[0].withheld, true, "a forged marker fails closed");
});

test("redaction: a closed pathogen and a closed combination are slots of their own lists, with the three fields of a closed virus", () => {
  const content = stored();
  const level1 = redactContentForViewer(content, 1, slotOf);
  assert.deepEqual(level1.viruses.map((item) => item.id), ["v1", "p1"]);
  assert.deepEqual(level1.redaction?.viruses, [{ slot: slotOf("v2"), requiredLevel: 4, at: 1 }], "the index among the viruses");
  assert.deepEqual(level1.redaction?.pathogens, [{ slot: slotOf("p2"), requiredLevel: 5, at: 1 }], "the index among the pathogens");
  assert.deepEqual(level1.redaction?.combinations, [{ slot: slotOf(combinationSlotId("c2")), requiredLevel: 3, at: 1 }], "a combination slot has its own namespace (Low-1)");
  for (const slot of [...level1.redaction!.pathogens!, ...level1.redaction!.combinations!]) assert.deepEqual(Object.keys(slot).sort(), ["at", "requiredLevel", "slot"]);
  const text = JSON.stringify(level1);
  for (const secret of ["Closed combo", "Тайный плюс", "тайна", "Deep Pathogen", "Secret Strain", photo(2)]) assert.ok(!text.includes(secret), `a level-1 copy never names ${secret}`);
  assert.deepEqual(level1.combinationPhrases, { pros: [], cons: [] }, "the editor's catalog is never sent");
  const open = level1.combinations![0];
  assert.deepEqual(open.cards, [{ entries: [{ source: "virus", name: "Omega Red", count: 2 }] }, { entries: [{ source: "catalog", name: "", count: 1, withheld: true }] }, { entries: [{ source: "catalog", name: "Deleted", count: 3 }] }], "an entry naming a closed record keeps only its count");
  assert.equal(level1.redaction?.slots.c1, slotOf(combinationSlotId("c1")));
  assert.equal(isViewerShapedContent(level1), true);

  const level5 = redactContentForViewer(content, 5, slotOf);
  assert.deepEqual(level5.redaction?.pathogens, []);
  assert.deepEqual(level5.redaction?.combinations, []);
  assert.deepEqual(level5.combinations!.map((item) => item.name), ["Open combo", "Closed combo"]);
  assert.deepEqual(level5.combinations![0].cards[1], { entries: [{ source: "virus", name: "Secret Strain", count: 1 }] });
  assert.deepEqual(normalizeContentRedaction(level1.redaction), level1.redaction, "the marker survives the client's normalizer");
});

test("redaction: a field added to a combination later does not reach a visitor until it is placed on purpose (D-04)", () => {
  const content = stored();
  (content.combinations![0] as unknown as Record<string, unknown>).secretField = "hidden";
  (content.combinations![0].cards[0] as unknown as Record<string, unknown>).hp = 9;
  const copy = redactContentForViewer(content, 5, slotOf);
  assert.ok(!JSON.stringify(copy.combinations).includes("hidden"));
  assert.ok(!("hp" in copy.combinations![0].cards[0]));
  (content.combinations![0].cards[0].entries[0] as unknown as Record<string, unknown>).hp = 9;
  assert.ok(!("hp" in redactContentForViewer(content, 5, slotOf).combinations![0].cards[0].entries[0]));
});

test("the save path: a visitor's copy with a withheld card is refused; the editor's copy carries no marker", () => {
  const viewer = redactContentForViewer(stored(), 1, slotOf);
  const withoutMarker = { ...viewer, redaction: undefined };
  delete withoutMarker.redaction;
  const plan = prepareContentSave(normalizePortiaContent(withoutMarker)!, withoutMarker);
  assert.equal(plan.kind, "refuse", "a withheld card marks a copy built for a visitor");
  assert.equal(prepareContentSave(stored(), stored()).kind, "save");
  const cleaned = withoutViewerMarkers(normalizePortiaContent(withoutMarker)!);
  assert.ok(cleaned.combinations!.every((item) => item.cards.every((card) => card.entries.every((entry) => !("withheld" in entry)))));
});

test("rights: «Комбинации» and their catalog are the «База вирусов» tab; a restricted editor without it cannot change them", () => {
  assert.equal(sectionOfKey("combinations"), "viruses");
  assert.equal(sectionOfKey("combinationPhrases"), "viruses");
  const baseline = stored();
  const draft = structuredClone(baseline);
  draft.combinations![0].pros.push("Новый");
  assert.deepEqual(changedSections(baseline, draft), ["viruses"]);
  const catalog = structuredClone(baseline);
  catalog.combinationPhrases!.cons.push("Ещё минус");
  assert.deepEqual(changedSections(baseline, catalog), ["viruses"]);
  assert.equal(contentRefusal(baseline, draft, ["info", "guide", "broadcasts", "recycle", "search", "assistant"])?.code, "section-closed");
  assert.equal(contentRefusal(baseline, draft, ["viruses", "info"]), null);
});

test("media: the photo of a combination is rewritten by its id, and a stored photo counts as used", () => {
  const draft = stored();
  assert.deepEqual(imageUrlsOfRecord("combination", draft.combinations![0]), [photo(1)]);
  replaceImageInContent(draft, "combination", "c1", photo(1), photo(3));
  assert.equal(draft.combinations![0].image, photo(3));
  assert.equal(draft.combinations![1].image, photo(2));
  assert.ok(mediaKeysIn(JSON.stringify(draft), site).has("viruses/00000002-0000-4000-8000-000000000000.png"));
  assert.ok(applyLiveImage(draft, { kind: "combination-image", combinationId: "c2" }, ""));
  assert.equal(draft.combinations![1].image, "");
  assert.ok(applyLiveFraming(draft, { kind: "combination-image", combinationId: "c1" }, undefined));
  assert.equal(applyLiveImage(draft, { kind: "combination-image", combinationId: "gone" }, photo(1)), false);
});

test("sections: viruses and pathogens split the one list, each counts its own closed slots", () => {
  const viewer = redactContentForViewer(stored(), 1, slotOf);
  assert.deepEqual(sectionViruses(viewer.viruses, "viruses").map((item) => item.id), ["v1"]);
  assert.deepEqual(sectionViruses(viewer.viruses, "pathogens").map((item) => item.id), ["p1"]);
  assert.equal(sectionCount(viewer, "viruses"), 2);
  assert.equal(sectionCount(viewer, "pathogens"), 2);
  assert.equal(sectionCount(viewer, "combinations"), 2);
  assert.deepEqual(sectionPlaceholders(undefined, "pathogens"), undefined);
  const search = buildSearchIndex({ apps: [], viruses: viewer.viruses, employees: [], infoSections: [], guideSections: [], broadcasts: [], recycleFiles: [], recycledViruses: [] });
  assert.equal(search.find((item) => item.id === "p1")?.meta, "ПАТОГЕН · C-p1", "a pathogen is found and says so");
});

test("editing a combination: ordered cards of several entries, five in a card at most (owner 2026-11-29 round 4), pros and cons from the shared catalog", () => {
  const draft = structuredClone(emptyPortiaContent);
  addCombination(draft, "n1");
  const combination = draft.combinations![0];
  assert.equal(combination.cards.length, 0, "a new combination has only empty places");
  assert.ok(addCardEntry(combination, 0, { name: " Plague ", source: "catalog" }, 3));
  assert.ok(addCardEntry(combination, 0, { name: "Kraken", source: "pathogen" }));
  assert.ok(addCardEntry(combination, 2, { name: "Titan", source: "virus" }), "a later place makes the empty cards before it");
  assert.equal(combination.cards[1].entries.length, 0);
  assert.equal(filledCardCount(combination), 2);
  assert.ok(!addCardEntry(combination, 0, { name: "  ", source: "catalog" }));
  assert.equal(combinationSequenceLine(combination), "Plague ×3 + Kraken ×1 → — → Titan ×1");
  assert.ok(moveCardEntry(combination, 0, 1, 0));
  assert.deepEqual(combination.cards[0].entries.map((entry) => entry.name), ["Kraken", "Plague"]);
  assert.ok(setCardEntry(combination, 0, 1, { choice: { name: "Gost", source: "catalog" }, count: "12" }));
  assert.deepEqual(combination.cards[0].entries[1], { source: "catalog", name: "Gost", count: 4 }, "the count takes what Kraken ×1 leaves of five");
  assert.equal(cardTotal(combination.cards[0]), MAX_CARD_TOTAL);
  assert.equal(cardRoom(combination.cards[0]), 0, "a full card takes no more");
  assert.ok(!addCardEntry(combination, 0, { name: "Cat", source: "catalog" }), "a full card refuses a sixth");
  assert.equal(cardRoom(combination.cards[0], 1), 4, "the room of an entry is what the others leave");
  assert.ok(removeCardEntry(combination, 0, 0));
  assert.ok(moveCombinationCard(combination, 0, 2));
  assert.equal(combinationSequenceLine(combination), "— → Titan ×1 → Gost ×4");
  assert.ok(removeCombinationCard(combination, 0));
  assert.equal(combination.cards.length, 2);
  assert.equal(combinationSlots(combination).length, MIN_SHOWN_COMBINATION_CARDS, "four places are shown however few cards there are");
  assert.equal(combinationSlots(combination).at(-1), null, "an empty place stays a place");
  assert.ok(addCombinationCard(combination), "«+ КАРТА» adds a place after the shown ones");
  assert.equal(combination.cards.length, MIN_SHOWN_COMBINATION_CARDS + 1);
  assert.equal(combinationSlots(combination).length, MIN_SHOWN_COMBINATION_CARDS + 1);
  assert.equal(combinationCount("12"), 5);
  assert.equal(combinationCount("0"), 1);
  assert.ok(addCombinationPhrase(draft, "n1", "cons", "  Долго заряжается "));
  assert.ok(addCombinationPhrase(draft, "n1", "cons", "Долго заряжается"));
  assert.deepEqual(draft.combinationPhrases?.cons, ["Долго заряжается"], "a phrase enters the catalog once");
  assert.deepEqual(combination.cons, ["Долго заряжается"]);
  toggleCombinationPhrase(combination, "cons", "Долго заряжается");
  assert.deepEqual(combination.cons, []);
  assert.deepEqual(draft.combinationPhrases?.cons, ["Долго заряжается"], "dropping it from the record keeps it in the catalog");
  assert.deepEqual(phraseChoices({ pros: ["A"], cons: [] }, { pros: ["B", "A"], cons: [] }, "pros"), ["A", "B"]);
  assert.equal(addCombinationPhrase(draft, "missing", "pros", "x"), false);
  for (let index = 0; index < 20; index += 1) addCardEntry(combination, 0, { name: "Cat", source: "catalog" });
  assert.equal(cardTotal(combination.cards[0]), MAX_CARD_TOTAL, "a card keeps at most five in all");
  assert.ok(combination.cards[0].entries.length <= MAX_CARD_ENTRIES);
  assert.deepEqual(normalizeCombinations([{ cards: [{ entries: [{ name: "A", count: 3 }, { name: "B", count: 4 }, { name: "C", count: 1 }] }] }])[0].cards[0].entries.map((entry) => [entry.name, entry.count]), [["A", 3], ["B", 2]], "the normalizer keeps five in all: an entry takes what is left, the rest is dropped");
  assert.deepEqual(combinationSourcedChoices(stored()).map((choice) => choice.source), [...combinationSourcedChoices(stored()).map((choice) => choice.source)].sort((a, b) => ["catalog", "virus", "pathogen"].indexOf(a) - ["catalog", "virus", "pathogen"].indexOf(b)), "owner 2026-11-29 (round 4): the catalog, then the base, then the pathogens");
  const choices = combinationSourcedChoices(stored());
  assert.deepEqual(choices.find((choice) => choice.name === "Kraken"), { name: "Kraken", source: "pathogen" });
  assert.deepEqual(choices.find((choice) => choice.name === "Omega Red"), { name: "Omega Red", source: "virus" }, "a base record wins over the catalog by name");
  assert.deepEqual(choices.find((choice) => choice.name === "Plague"), { name: "Plague", source: "catalog" });
});

test("security Low-1: a combination id is unique across every id of the content, and its slot is in a namespace of its own", () => {
  const content = normalizePortiaContent({
    ...emptyPortiaContent,
    viruses: [virus("v1", "Omega Red")],
    infoSections: [{ id: "info-1", title: "Раздел", body: "", subsections: [{ id: "sub-1", title: "Под", blocks: [{ id: "blk-1", type: "text", text: "т" }] }] }],
    guideSections: [{ id: "guide-1", title: "Справка", cards: [{ id: "card-1", title: "Карта", blocks: [] }] }],
    broadcasts: [{ id: "b-1", title: "Эфир", body: "", published: true }],
    recycleFiles: [{ id: "file-1", kind: "text", name: "Файл", content: "" }],
    combinations: ["v1", "info-1", "sub-1", "blk-1", "guide-1", "card-1", "b-1", "file-1", "own"].map((id) => ({ id, name: id, cards: [] })),
  })!;
  const ids = content.combinations!.map((item) => item.id);
  assert.deepEqual(ids.slice(0, -1).map((id) => id.endsWith("-dup-1")), ids.slice(0, -1).map(() => true), `every taken id is renamed: ${ids.join()}`);
  assert.equal(ids.at(-1), "own");
  const others = new Set(["v1", "info-1", "sub-1", "blk-1", "guide-1", "card-1", "b-1", "file-1", ...content.recycleFiles.map((file) => file.id)]);
  assert.ok(ids.every((id) => !others.has(id)));
  assert.deepEqual(normalizePortiaContent(content), content, "idempotent");
  assert.notEqual(slotOf(combinationSlotId("x")), slotOf("x"), "the slot of a combination never equals the slot of a record with the same id");
  const copy = redactContentForViewer({ ...content, combinations: [{ id: "info-1", name: "C", level: 5, cards: [], image: "", pros: [], cons: [], notes: "" }] }, 1, slotOf);
  assert.notEqual(copy.redaction!.combinations![0].slot, copy.redaction!.slots["info-1"]);
});

test("security Low-3: a card typed as the code or a punctuation variant of a closed record is withheld", () => {
  const content = stored();
  content.combinations![0].cards = ["C-v2", "c v2", "SECRET-STRAIN", "secret.strain", "Secret  Strain", "Omega-Red", "C-v1", "VID 91"].map((name) => ({ entries: [{ source: "virus" as const, name, count: 1 }] }));
  const cards = redactContentForViewer(content, 1, slotOf).combinations![0].cards;
  assert.deepEqual(cards.map((card) => card.entries[0].withheld === true), [true, true, true, true, true, false, false, false]);
  assert.equal(virusNameKey("Omega-Red"), virusNameKey("omega red"));
  assert.equal(virusNameKey("H.H.C.2164"), virusNameKey("hhc 2164"));
  assert.deepEqual(redactContentForViewer(content, 5, slotOf).combinations![0].cards.map((card) => card.entries[0].name), ["C-v2", "c v2", "SECRET-STRAIN", "secret.strain", "Secret  Strain", "Omega-Red", "C-v1", "VID 91"]);
});

test("security Low-2: the free text of an open combination naming a closed record is withheld", () => {
  const content = stored();
  content.infoSections = [{ id: "s-closed", title: "Проект Гидра", body: "", level: 4, subsections: [] }];
  Object.assign(content.combinations![0], {
    name: "Secret-Strain combo",
    pros: ["Быстро", "Лучше чем Secret Strain", "Дружит с C-v2"],
    cons: ["Дорого", "Хуже Closed combo"],
    notes: "первая строка\nсм. проект гидра\nпро DEEP.PATHOGEN\nпоследняя",
  });
  content.combinations!.push({ id: "c3", name: "Fine", cards: [], image: "", pros: ["Ок"], cons: [], notes: "Omega Red" });
  const copy = redactContentForViewer(content, 1, slotOf);
  const [open, fine] = copy.combinations!;
  assert.equal(open.name, WITHHELD_NAME);
  assert.deepEqual(open.pros, ["Быстро"]);
  assert.deepEqual(open.cons, ["Дорого"]);
  assert.equal(open.notes, "первая строка\nпоследняя");
  assert.deepEqual([fine.name, fine.pros, fine.notes], ["Fine", ["Ок"], "Omega Red"], "text naming open records only is kept");
  const text = JSON.stringify(copy.combinations);
  for (const secret of ["Secret", "C-v2", "Closed combo", "гидра", "DEEP"]) assert.ok(!text.includes(secret), secret);
  const full = redactContentForViewer(content, 5, slotOf).combinations![0];
  assert.equal(full.name, "Secret-Strain combo");
  assert.equal(full.pros.length, 3);
  assert.equal(stored().combinations![0].notes, "заметка", "the input is never mutated");
});

// Owner 2026-11-29 (round 2, RLS25-53): the catalog is the owner's editable list now (content.virusCatalog). The canary keeps its meaning: the
// exception reads the catalog in force — the owner's list or the document's names — and never the names of «База вирусов».
test("security Info-1 canary (RLS25-51, RLS25-53): the catalog exception reads only the catalog in force, never the names of the base", () => {
  const before = VIRUS_CATALOG_NAMES.join("|");
  const choices = combinationVirusChoices(["Kraken Prime", "Secret Strain"]);
  assert.ok(choices.includes("Kraken Prime"));
  assert.ok(!isCatalogVirusName("Kraken Prime") && !isCatalogVirusName("Secret Strain"), "merging base names never makes them catalog names");
  assert.equal(VIRUS_CATALOG_NAMES.join("|"), before);
  assert.ok(Object.isFrozen(VIRUS_CATALOG_NAMES));
  assert.throws(() => (VIRUS_CATALOG_NAMES as string[]).push("Secret Strain"));
  const content = stored();
  redactContentForViewer(content, 1, slotOf);
  assert.ok(!isCatalogVirusName("Secret Strain") && !isCatalogVirusName("Secret Strain", catalogNames(content.virusCatalog)), "a redaction pass never extends the catalog");
  assert.equal(content.virusCatalog, undefined, "the redaction never writes a catalog into the content");
  const source = readFileSync(new URL("./virus-catalog.ts", import.meta.url), "utf8");
  assert.match(source, /export function isCatalogVirusName\(name: string, catalog: readonly string\[\] = VIRUS_CATALOG_NAMES\): boolean \{\s*const key = virusNameKey\(name\);\s*return key !== "" && catalog\.some\(\(entry\) => virusNameKey\(entry\) === key\);\s*\}/);
  assert.ok(!/^import .*portia-content/m.test(source), "the catalog module never reads stored content");
  const redact = readFileSync(new URL("./level-redact.ts", import.meta.url), "utf8");
  assert.match(redact, /const pathogenCatalog = pathogenCatalogNames\(content\.pathogenCatalog\);\s*const catalog = \[\.\.\.catalogNames\(content\.virusCatalog\), \.\.\.pathogenCatalog\];/, "the redaction's catalog is the stored catalogs in force (round 3: viruses and pathogens)");
  // Owner 2026-11-29 (round 3); security review 2026-11-29 (M-1, allow-list): one allow-list for an entry of a card and a name of «Получен из», and the
  // source of a pathogen entry; each reads the catalog in force and nothing else.
  assert.deepEqual(redact.match(/isCatalogVirusName\([^)]*\)/g), ["isCatalogVirusName(name, catalog)", "isCatalogVirusName(entry.name, pathogenCatalog)"]);
  assert.match(redact, /openVirusNames\.has\(key\) \|\| isCatalogVirusName\(name, catalog\)/, "and only that list is the exception (never the base names)");
});

test("owner 2026-11-29 (round 2/3): the status of a virus and of a pathogen is stored in capitals; «УКРЕПЛЕНИЕ», «ПАРЕГОРИЯ», «ЛИКВИДАЦИЯ» are pathogens, not statuses", () => {
  const content = stored();
  assert.deepEqual(content.viruses.map((item) => item.status), ["ИЗОЛИРОВАН", "ИЗОЛИРОВАН", "ИЗОЛИРОВАН", "ИЗОЛИРОВАН"], "a stored lowercase status is read in capitals, pathogens too");
  assert.equal(normalizePortiaContent(content)!.viruses[0].status, "ИЗОЛИРОВАН", "idempotent");
  const draft = structuredClone(content);
  assert.ok(applyLiveText(draft, { kind: "virus-status", virusId: "p1" }, "наблюдение ёж"));
  assert.equal(draft.viruses[1].status, "НАБЛЮДЕНИЕ ЁЖ", "typed lowercase becomes uppercase");
  assert.equal(virusStatusText("Ликвидирован"), "ЛИКВИДИРОВАН");
  assert.deepEqual([...VIRUS_STATUS_PRESETS], ["ИЗОЛИРОВАН", "НАБЛЮДЕНИЕ", "ЛИКВИДИРОВАН"]);
  assert.deepEqual([...PATHOGEN_CATALOG_NAMES], ["УКРЕПЛЕНИЕ", "ПАРЕГОРИЯ", "ЛИКВИДАЦИЯ"], "the three are the owner's catalog of pathogen names");
  for (const word of VIRUS_STATUS_PRESETS) assert.equal(word, virusStatusText(word), "every quick choice is in capitals");
});

test("owner 2026-11-29 (round 2, «можно взять только один вирус»): every card picks any virus — the picker's names keep the press, the open place stands over its neighbours, cards move by the shared drag", () => {
  const view = readFileSync(new URL("../components/portia-desktop-combinations.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../app/portia.css", import.meta.url), "utf8");
  const seam = readFileSync(new URL("../components/portia-editor-live.tsx", import.meta.url), "utf8");
  assert.match(view, /onMouseDown=\{\(event\) => event\.preventDefault\(\)\}/, "a press on a name never moves the focus out of the panel first");
  assert.match(view, /document\.addEventListener\("pointerdown", outside, true\)/, "the panel closes on a press outside, not on the field's blur");
  assert.match(css, /\.combo-slot:has\(\.combo-picker-panel\) \{ z-index: 30; \}/, "an empty place (a layer of its own) never covers the open panel");
  assert.match(view, /"data-sort-index": index/, "a card is a row of the shared drag");
  assert.match(seam, /cardHandle: \(combination, index, label\) => <OrderDragHandle index=\{index\} label=\{label\} onMove=\{\(from, to\) => change\(combination\.id, \(item\) => \{ moveCombinationCard\(item, from, to\); \}\)\} \/>/);
  const draft = structuredClone(stored());
  const combination = draft.combinations![0];
  combination.cards = [];
  for (let index = 0; index < MAX_COMBINATION_CARDS; index += 1) assert.ok(addCardEntry(combination, index, { name: "Omega Red", source: "virus" }), "the same virus in every place");
  assert.ok(!addCardEntry(combination, MAX_COMBINATION_CARDS, { name: "Plague", source: "catalog" }), "no place past the last");
  assert.ok(!addCombinationCard(combination), "no card past the last");
  assert.ok(moveCombinationCard(combination, 4, 0));
  assert.equal(normalizePortiaContent(draft)!.combinations![0].cards.length, MAX_COMBINATION_CARDS, "repeated viruses survive the normalizer");
});

test("owner 2026-11-29 (round 2): the catalog of virus names is stored strictly; absent it is the 23 names of the document", () => {
  assert.equal(normalizeVirusCatalog(undefined), undefined);
  assert.equal(normalizeVirusCatalog("Plague"), undefined);
  const long = "Ж".repeat(MAX_VIRUS_CATALOG_NAME_LENGTH + 20);
  assert.deepEqual(normalizeVirusCatalog(["  Omega   Red ", "omega-red", 7, null, "", " ... ", "Kraken", long, { name: "x" }]), ["Omega Red", "Kraken", "Ж".repeat(MAX_VIRUS_CATALOG_NAME_LENGTH)]);
  assert.equal(normalizeVirusCatalog(Array.from({ length: MAX_VIRUS_CATALOG_NAMES + 50 }, (_, index) => `Name ${index}`))!.length, MAX_VIRUS_CATALOG_NAMES);
  assert.equal(stored().virusCatalog, undefined, "no field when the content has none");
  assert.deepEqual(catalogNames(undefined), VIRUS_CATALOG_NAMES);
  const own = normalizePortiaContent({ ...stored(), virusCatalog: ["Titan", " titan ", "Kraken"] })!;
  assert.deepEqual(own.virusCatalog, ["Titan", "Kraken"]);
  assert.deepEqual(normalizePortiaContent(own)!.virusCatalog, ["Titan", "Kraken"], "idempotent");
  assert.deepEqual(normalizePortiaContent({ ...stored(), virusCatalog: [] })!.virusCatalog, [], "the owner may empty it");
  assert.deepEqual(combinationChoicesOf(own).slice(0, 2), ["Titan", "Kraken"], "the picker reads the catalog in force, then the base");
  assert.equal(sectionOfKey("virusCatalog"), "viruses");
});

test("owner 2026-11-29 (round 2): the owner adds, renames (the cards follow) and removes names; the draft holds only what the server keeps", () => {
  const draft = structuredClone(stored());
  assert.ok(addCatalogName(draft, "  Kraken  Prime "));
  assert.equal(draft.virusCatalog!.length, 24);
  assert.equal(draft.virusCatalog!.at(-1), "Kraken Prime");
  assert.ok(!addCatalogName(draft, "kraken-prime"), "a name already there (by name) is refused");
  assert.ok(!addCatalogName(draft, "  "));
  const omega = draft.virusCatalog!.indexOf("Omega Red");
  draft.combinations![0].cards.push({ entries: [{ source: "catalog", name: "omega-red", count: 1 }] });
  assert.ok(renameCatalogName(draft, omega, "Omega Blue"));
  assert.equal(draft.combinations![0].cards.at(-1)!.entries[0].name, "Omega Blue", "a catalog entry that named the old name follows");
  assert.equal(draft.combinations![0].cards[0].entries[0].name, "Omega Red", "an entry of the base record of that name does not (round 3)");
  assert.ok(!renameCatalogName(draft, omega, "Plague"), "never into another name of the catalog");
  assert.ok(removeCatalogName(draft, omega));
  assert.ok(!draft.virusCatalog!.includes("Omega Blue"));
  assert.equal(draft.combinations![0].cards.at(-1)!.entries[0].name, "Omega Blue", "a removed name stays on its cards");
  assert.deepEqual(normalizePortiaContent(draft)!.virusCatalog, draft.virusCatalog);
});

test("security RLS25-53: the visitor never gets the catalog; the exception follows the owner's catalog (owner-trusted)", () => {
  const content = stored();
  const level1 = redactContentForViewer(content, 1, slotOf);
  assert.ok(!("virusCatalog" in level1), "the visitor's copy has no catalog");
  assert.equal(level1.combinations![0].cards[1].entries[0].withheld, true, "«Secret Strain» (closed, not in the catalog) is withheld");
  const trusted = normalizePortiaContent({ ...content, virusCatalog: [...VIRUS_CATALOG_NAMES, "Secret Strain"] })!;
  assert.equal(redactContentForViewer(trusted, 1, slotOf).combinations![0].cards[1].entries[0].name, "Secret Strain", "a name the owner put into the catalog is public");
  const shrunk = normalizePortiaContent({ ...content, viruses: [...content.viruses, virus("v9", "Deleted", { level: 5 })], virusCatalog: VIRUS_CATALOG_NAMES.filter((name) => name !== "Deleted") })!;
  assert.equal(redactContentForViewer(shrunk, 1, slotOf).combinations![0].cards[2].entries[0].withheld, true, "a name the owner took out of the catalog is withheld when a closed record carries it");
  const editorCopy = normalizePortiaContent(structuredClone(trusted))!;
  assert.ok(editorCopy.virusCatalog?.includes("Secret Strain"), "the editor reads the stored catalog");
});

test("security RLS25-53: only the owner changes the catalog — the save of any other editor that changes it is refused before the write", () => {
  const base = stored();
  const changed = { ...base, virusCatalog: [...VIRUS_CATALOG_NAMES, "Kraken Prime"] };
  const asStored = JSON.parse(JSON.stringify(base));
  assert.deepEqual(catalogSaveRefusal({ owner: false, storedPayload: asStored, next: changed }), { status: 403, body: { error: "Каталог имён вирусов меняет только владелец.", code: "catalog-owner" } });
  assert.equal(catalogSaveRefusal({ owner: true, storedPayload: asStored, next: changed }), null, "the owner may");
  assert.equal(catalogSaveRefusal({ owner: false, storedPayload: asStored, next: base }), null, "an editor who leaves it alone may save");
  assert.equal(catalogSaveRefusal({ owner: false, storedPayload: asStored, next: { virusCatalog: [...VIRUS_CATALOG_NAMES] } }), null, "the document's names written out are no change");
  assert.ok(catalogSaveRefusal({ owner: false, storedPayload: { ...asStored, virusCatalog: ["Titan"] }, next: base }), "dropping the owner's catalog is a change too");
  assert.ok(catalogSaveRefusal({ owner: false, storedPayload: null, next: changed }), "a first save is judged against the document's names");
  assert.ok(catalogSaveRefusal({ owner: false, storedPayload: { ...asStored, virusCatalog: ["Titan", "Kraken"] }, next: { virusCatalog: ["Kraken", "Titan"] } }), "the order is the owner's too");
  // RLS25-55 (2026-11-29, round 3): no revision skips the check any more; the route answers a non-owner's other revision with 409 before it.
  assert.equal(catalogSaveRefusal.length, 1);
  assert.doesNotMatch(readFileSync(new URL("./content-save.ts", import.meta.url), "utf8"), /storedRevision|baseRevision/, "the check has no revision to skip on");
  const route = readFileSync(new URL("../app/api/content/route.ts", import.meta.url), "utf8");
  const call = route.indexOf("catalogSaveRefusal({ owner: access.canManageEditors, storedPayload: stored?.payload ?? null, next: prepared.content })");
  assert.ok(call > 0, "the route asks with the server's own owner answer and the row it read");
  assert.ok(call > route.indexOf('.from("portia_content").select("payload, revision")') && call < route.indexOf('.from("portia_content").update(row)'), "after the stored row is read, before any write");
  assert.match(route.slice(call, call + 400), /if \(catalogRefusal\) return Response\.json\(catalogRefusal\.body, \{ status: catalogRefusal\.status, headers: noStoreHeaders \}\);/);
  const access = readFileSync(new URL("./editor-access.ts", import.meta.url), "utf8");
  assert.match(access, /if \(owner\) return \{ canEdit: true, canManageEditors: true,/);
  assert.match(access, /canManageEditors: false,\n    openTabs: openTabIds/, "every other editor is not the owner");
});

test("security RLS25-55: a non-owner's save on any revision but the one just read is a conflict before the catalog and section checks", () => {
  const route = readFileSync(new URL("../app/api/content/route.ts", import.meta.url), "utf8");
  const guard = route.search(/if \(!access\.canManageEditors && \(stored\?\.revision \?\? 0\) !== baseRevision\) \{\r?\n\s*return Response\.json\(\{ error: conflictMessage \}, \{ status: 409, headers: noStoreHeaders \}\);\r?\n\s*\}/);
  assert.ok(guard > 0, "every non-owner, not only a restricted editor, gets the same 409 conflict answer");
  assert.ok(guard > route.indexOf('.from("portia_content").select("payload, revision")'), "after the row is read");
  assert.ok(guard < route.indexOf("if (restricted) {"), "before the section check");
  assert.ok(guard < route.indexOf("catalogSaveRefusal({"), "before the catalog check");
  assert.ok(guard < route.indexOf('.from("portia_content").update(row)') && guard < route.indexOf('.from("portia_content").insert('), "before any write");
  // The race of the review: base = read + 1 with a changed catalog skipped the check, then won if another save made read + 1 real.
  // That base now ends at the guard (409), so the write is never sent.
  assert.ok(catalogSaveRefusal({ owner: false, storedPayload: JSON.parse(JSON.stringify(stored())), next: { virusCatalog: [...VIRUS_CATALOG_NAMES, "Kraken Prime"] } }), "and the catalog check itself no longer skips any copy");
  assert.equal(route.match(/!== baseRevision/g)?.length, 1, "one revision guard, shared by the restricted editor");
});

test("owner 2026-11-29 (round 2): the mark of where a card's name comes from — a pathogen, a virus of the base, the owner's catalog", () => {
  const records = [virus("v1", "Omega Red"), virus("p1", "Kraken", { kind: "pathogen" }), virus("v2", "Titan")];
  const editor = virusSourceOf(records, ["Omega Red", "Plague", "Kraken"]);
  assert.equal(editor("kraken"), "pathogen", "a pathogen of the base wins over the catalog");
  assert.equal(editor("Omega-Red"), "virus", "a virus of the base wins over the catalog");
  assert.equal(editor("Titan"), "virus");
  assert.equal(editor("plague"), "catalog");
  assert.equal(editor("Gone Name"), undefined, "a name the owner took out of the catalog has no source in the editor");
  assert.equal(editor(""), undefined);
  const visitor = virusSourceOf(records);
  assert.equal(visitor("Gone Name"), "catalog", "the visitor has no catalog: a name no open record carries reads as the catalog's");
  assert.deepEqual(virusSourceLabels, { catalog: "каталог", virus: "база", pathogen: "патоген" });
});

test("owner 2026-11-29 (round 3): a card of several entries — each checked as a card was; the visitor's source says only what that viewer may know", () => {
  const content = stored();
  assert.deepEqual(content.combinations![0].cards[0].entries[0].source, "virus", "a card stored before takes its source from the base by name");
  assert.deepEqual(content.combinations![0].cards[2].entries[0].source, "catalog");
  content.combinations![0].cards = [{ entries: [
    { source: "pathogen", name: "Kraken", count: 1 },
    { source: "pathogen", name: "Deep Pathogen", count: 2 },
    { source: "virus", name: "Plague", count: 3 },
    { source: "pathogen", name: "Omega Red", count: 4 },
  ] }];
  const level1 = redactContentForViewer(content, 1, slotOf).combinations![0].cards[0].entries;
  assert.deepEqual(level1, [
    { source: "pathogen", name: "Kraken", count: 1 },
    { source: "catalog", name: "", count: 2, withheld: true },
    { source: "catalog", name: "Plague", count: 3 },
    { source: "catalog", name: "Omega Red", count: 4 },
  ], "a closed pathogen is withheld; a kind no open record of that name has is read as the catalog");
  const trusted = normalizePortiaContent({ ...content, virusCatalog: [...VIRUS_CATALOG_NAMES, "Deep Pathogen"] })!;
  assert.deepEqual(redactContentForViewer(trusted, 1, slotOf).combinations![0].cards[0].entries[1], { source: "catalog", name: "Deep Pathogen", count: 2 }, "a catalog name of a closed pathogen never says «патоген»");
  const many = normalizeCombinations([{ cards: [{ entries: Array.from({ length: 40 }, (_, index) => ({ source: "nope", name: `N${index}`, count: 1 })) }, { entries: [{ name: "  " }, "junk"] }] }])[0];
  assert.equal(many.cards[0].entries.length, MAX_CARD_ENTRIES);
  assert.equal(many.cards[0].entries[0].source, "catalog", "an unknown source is read again");
  assert.deepEqual(many.cards[1].entries, [], "an entry without a name is dropped");
  const shaped = structuredClone(redactContentForViewer(content, 1, slotOf));
  assert.ok(withoutViewerMarkers(shaped).combinations!.every((item) => item.cards.every((card) => card.entries.every((entry) => !("withheld" in entry)))));
});

test("owner 2026-11-29 (round 3): «Получен из» of a pathogen — names only, bounded, only a pathogen keeps it; the visitor never reads a closed name there", () => {
  const content = normalizePortiaContent({ ...stored(), viruses: [
    ...stored().viruses.map((item) => (item.id === "p1" ? { ...item, derivedFrom: [" Omega  Red ", "omega-red", 5, "", "Secret Strain", "Plague", ...Array.from({ length: 20 }, (_, index) => `V${index}`)] } : item.id === "v1" ? { ...item, derivedFrom: ["Plague"] } : item)),
  ] })!;
  const kraken = content.viruses.find((item) => item.id === "p1")!;
  assert.deepEqual(kraken.derivedFrom!.slice(0, 3), ["Omega Red", "Secret Strain", "Plague"]);
  assert.equal(kraken.derivedFrom!.length, MAX_DERIVED_FROM);
  assert.ok(!("derivedFrom" in content.viruses.find((item) => item.id === "v1")!), "a virus keeps no «Получен из»");
  assert.deepEqual(normalizePortiaContent(content), content, "idempotent");
  const level1 = redactContentForViewer(content, 1, slotOf).viruses.find((item) => item.id === "p1")!;
  assert.ok(!level1.derivedFrom!.includes("Secret Strain"), "a name only a closed record carries is dropped");
  assert.deepEqual(level1.derivedFrom!.slice(0, 2), ["Omega Red", "Plague"]);
  assert.ok(redactContentForViewer(content, 5, slotOf).viruses.find((item) => item.id === "p1")!.derivedFrom!.includes("Secret Strain"));
  const onlyClosed = structuredClone(content);
  onlyClosed.viruses.find((item) => item.id === "p1")!.derivedFrom = ["Secret Strain"];
  assert.ok(!("derivedFrom" in redactContentForViewer(onlyClosed, 1, slotOf).viruses.find((item) => item.id === "p1")!), "nothing left is no field");
});

test("owner 2026-11-29 (round 3): the catalog of pathogen names — owner-only like the catalog of viruses, offered as pathogens, public to a visitor by name", () => {
  const base = stored();
  assert.deepEqual(pathogenCatalogNames(base.pathogenCatalog), ["УКРЕПЛЕНИЕ", "ПАРЕГОРИЯ", "ЛИКВИДАЦИЯ"]);
  const own = normalizePortiaContent({ ...base, pathogenCatalog: [" укрепление ", "УКРЕПЛЕНИЕ", 3, "Нова"] })!;
  assert.deepEqual(own.pathogenCatalog, ["укрепление", "Нова"], "strict, as the catalog of viruses");
  assert.deepEqual(normalizePortiaContent(own), own, "idempotent");
  const asStored = JSON.parse(JSON.stringify(base));
  assert.ok(catalogSaveRefusal({ owner: false, storedPayload: asStored, next: { ...base, pathogenCatalog: ["УКРЕПЛЕНИЕ"] } }), "another editor cannot change it");
  assert.equal(catalogSaveRefusal({ owner: true, storedPayload: asStored, next: { ...base, pathogenCatalog: ["УКРЕПЛЕНИЕ"] } }), null, "the owner may");
  assert.equal(catalogSaveRefusal({ owner: false, storedPayload: asStored, next: { ...base, pathogenCatalog: [...PATHOGEN_CATALOG_NAMES] } }), null, "the owner's three written out are no change");
  assert.equal(sectionOfKey("pathogenCatalog"), "viruses");
  const choices = combinationSourcedChoices(base);
  assert.deepEqual(choices.filter((choice) => PATHOGEN_CATALOG_NAMES.includes(choice.name)), PATHOGEN_CATALOG_NAMES.map((name) => ({ name, source: "pathogen" })));
  const draft = structuredClone(base);
  assert.ok(addCatalogName(draft, "Нова", "pathogen"));
  assert.deepEqual(draft.pathogenCatalog, [...PATHOGEN_CATALOG_NAMES, "Нова"]);
  assert.equal(draft.virusCatalog, undefined, "the catalog of viruses is not touched");
  draft.combinations![0].cards = [{ entries: [{ source: "pathogen", name: "Нова", count: 1 }, { source: "catalog", name: "Нова", count: 1 }] }];
  assert.ok(renameCatalogName(draft, 3, "Сверхнова", "pathogen"));
  assert.deepEqual(draft.combinations![0].cards[0].entries.map((entry) => entry.name), ["Сверхнова", "Нова"], "only the pathogen entries follow");
  assert.ok(removeCatalogName(draft, 3, "pathogen"));
  const visitor = redactContentForViewer(normalizePortiaContent({ ...base, combinations: [{ id: "cz", name: "Z", cards: [{ entries: [{ source: "pathogen", name: "ПАРЕГОРИЯ", count: 1 }] }] }] })!, 1, slotOf);
  assert.deepEqual(visitor.combinations![0].cards[0].entries[0], { source: "pathogen", name: "ПАРЕГОРИЯ", count: 1 }, "a pathogen of the catalog keeps its mark");
  assert.ok(!("pathogenCatalog" in visitor), "the visitor never gets the catalog");
});

test("owner 2026-11-29 (round 3): «УДАЛИТЬ НАВСЕГДА» — a virus or a pathogen leaves the base at once (not to the bin), with its formatting; always asked first", () => {
  const draft = structuredClone(stored());
  draft.formattedText["virus:p1:external"] = { runs: [{ text: "x" }] };
  draft.formattedText["virus:p10:external"] = { runs: [{ text: "y" }] };
  const bin = draft.recycledViruses.length;
  assert.ok(removeVirusForever(draft, "p1"));
  assert.ok(!draft.viruses.some((item) => item.id === "p1"));
  assert.equal(draft.recycledViruses.length, bin, "nothing goes to the bin");
  assert.ok(!("virus:p1:external" in draft.formattedText) && "virus:p10:external" in draft.formattedText);
  assert.equal(removeVirusForever(draft, "p1"), false);
  const seam = readFileSync(new URL("../components/portia-editor-live.tsx", import.meta.url), "utf8");
  assert.match(seam, /foreverTitle: "Удалить навсегда\?"/);
  assert.match(seam, /Это нельзя отменить после сохранения\./);
  assert.match(seam, /tools: \(combination\) => <div className="live-tools live-record-tools"><ForeverDelete /, "a combination's delete is the permanent one, asked first");
});

// Security review 2026-11-29 (M-1, L-1, L-2): the names of cards and of «Получен из» are shown by an allow-list, so a closed record deleted for ever
// does not become public, and a longer name around a closed one is withheld.
test("security M-1: a closed pathogen deleted for ever leaves its name withheld from level 1 — cards and «Получен из»", () => {
  const content = normalizePortiaContent({
    ...emptyPortiaContent,
    viruses: [virus("v1", "Omega Red"), virus("p1", "Kraken", { kind: "pathogen", derivedFrom: ["Hidden Seed", "Omega Red"] }), virus("p9", "Hidden Seed", { kind: "pathogen", level: 4 })],
    combinations: [{ id: "c1", name: "Open combo", cards: [{ entries: [{ source: "pathogen", name: "Hidden Seed", count: 2 }, { source: "virus", name: "Omega Red", count: 1 }] }], image: "", pros: ["Hidden Seed быстро", "Быстро"], cons: [], notes: "" }],
  })!;
  const draft = structuredClone(content);
  assert.equal(combinationsHidingRecord(draft, "p9"), 1, "the question of the deletion says one combination is touched");
  assert.equal(combinationsHidingRecord(draft, "v1"), 0, "a catalog name stays public after the deletion");
  assert.ok(removeVirusForever(draft, "p9"));
  for (const copy of [content, draft]) {
    const view = redactContentForViewer(copy, 1, slotOf);
    const json = JSON.stringify(view);
    assert.ok(!json.includes("Hidden Seed"), "the closed name never reaches level 1, before or after the deletion");
    assert.deepEqual(view.combinations![0].cards[0].entries, [{ source: "catalog", name: "", count: 2, withheld: true }, { source: "virus", name: "Omega Red", count: 1 }]);
    assert.deepEqual(view.viruses.find((item) => item.id === "p1")!.derivedFrom, ["Omega Red"]);
    assert.deepEqual(view.combinations![0].pros, ["Быстро"], "a pro naming a withheld card name goes too");
  }
  // The editor's copy (not a viewer copy) is untouched: the entries stay as they are.
  assert.equal(draft.combinations![0].cards[0].entries[0].name, "Hidden Seed");
  assert.deepEqual(draft.viruses.find((item) => item.id === "p1")!.derivedFrom, ["Hidden Seed", "Omega Red"]);
  const editor = redactContentForViewer(draft, 5, slotOf);
  assert.equal(editor.combinations![0].cards[0].entries[0].withheld, true, "a name no record and no catalog carries is withheld at every level (fail closed)");
});

test("security L-1: «Kraken Prime» for a closed «Kraken» is withheld; open record names and codes and catalog names are shown", () => {
  const content = normalizePortiaContent({
    ...emptyPortiaContent,
    viruses: [virus("v1", "Open Strain", { code: "OS-1" }), virus("v2", "Kraken", { level: 4 }), virus("p1", "Open Path", { kind: "pathogen" })],
    pathogenCatalog: ["ПАРЕГОРИЯ"],
    // Owner 2026-11-29 (round 4): five in a card at most — the seven names stand in two cards.
    combinations: [{ id: "c1", name: "Combo", cards: [{ entries: [
      { source: "catalog", name: "Kraken Prime", count: 1 },
      { source: "virus", name: "Kraken", count: 1 },
      { source: "virus", name: "open-strain", count: 1 },
      { source: "virus", name: "OS 1", count: 1 },
    ] }, { entries: [
      { source: "pathogen", name: "Open Path", count: 1 },
      { source: "catalog", name: "Plague", count: 1 },
      { source: "pathogen", name: "парегория", count: 1 },
    ] }], image: "", pros: [], cons: [], notes: "" }],
  })!;
  const entries = redactContentForViewer(content, 1, slotOf).combinations![0].cards.flatMap((card) => card.entries);
  assert.deepEqual(entries.map((entry) => entry.withheld ? `███ ×${entry.count}` : `${entry.source}:${entry.name}`), ["███ ×1", "███ ×1", "virus:open-strain", "catalog:OS 1", "pathogen:Open Path", "catalog:Plague", "pathogen:парегория"]);
  const top = redactContentForViewer(content, 5, slotOf).combinations![0].cards[0].entries;
  assert.equal(top[1].name, "Kraken", "a viewer who sees «Kraken» sees its name");
  assert.equal(top[0].withheld, true, "«Kraken Prime» is no record's name: withheld for every viewer");
});

test("security L-2: a card entry name is cut to the catalog name length; a legacy card still migrates", () => {
  const long = "X".repeat(200);
  const [combination] = normalizeCombinations([{ id: "c", cards: [{ entries: [{ source: "catalog", name: `  ${long}  `, count: 1 }] }, { virus: "  Plague  ", count: 2 }] }]);
  assert.equal(combination.cards[0].entries[0].name.length, MAX_VIRUS_CATALOG_NAME_LENGTH);
  assert.deepEqual(combination.cards[1].entries, [{ source: "catalog", name: "Plague", count: 2 }], "a stored card { virus, count } is a card of one entry");
  assert.deepEqual(normalizeCombinations(normalizeCombinations([{ id: "c", cards: [{ virus: "Plague", count: 2 }] }])), normalizeCombinations([{ id: "c", cards: [{ virus: "Plague", count: 2 }] }]), "idempotent");
});

test("owner 2026-12-02 (plan step 2): a card keeps its resets for the visitor, and the variation of an open entry travels — of a closed one, never", () => {
  const content = normalizePortiaContent({
    ...emptyPortiaContent,
    viruses: [
      virus("open", "Открытый", { mutations: [{ name: "вариация 3", description: "", image: "" }] }),
      virus("shut", "Закрытый", { level: 5 }),
    ],
    combinations: [{
      id: "c1", name: "Цепочка", image: "", pros: [], cons: [], notes: "",
      cards: [
        { entries: [{ source: "virus", name: "Открытый", count: 1, mutation: "вариация 3" }], resets: ["hp"], resetNote: "сброс" },
        { entries: [{ source: "virus", name: "Закрытый", count: 1, mutation: "тайная вариация" }] },
      ],
    }],
  } as never)!;
  const seen = redactContentForViewer(content, 1, (id) => `slot-${id}`).combinations![0];
  assert.deepEqual(seen.cards[0].resets, ["hp"], "the resets of a card reach the visitor");
  assert.equal(seen.cards[0].resetNote, "сброс");
  assert.equal(seen.cards[0].entries[0].mutation, "вариация 3", "the variation of an open record is as public as the record");
  assert.equal(seen.cards[1].entries[0].withheld, true);
  assert.equal(seen.cards[1].entries[0].mutation, undefined, "the variation of a closed record never leaves the server");
  assert.ok(!JSON.stringify(seen).includes("тайная вариация"));
});

/* ---------------------------------------------------------------- «кто видит, какой это вирус» (owner 2026-12-03) */

// Owner 2026-12-03: every record may ask for a second level — who may read WHICH virus a card of a combination holds. The combination itself,
// how many cards it has and how many viruses stand in each card are left alone: the reader sees that the card is filled and by how many, and
// only the identity is cut. The level can only close more than the record's own, and it closes a name the owner's catalog would make public.
test("owner 2026-12-03: a record's own level for its name in a chain hides which virus the card holds and leaves the count", () => {
  const content = normalizePortiaContent({
    ...emptyPortiaContent,
    // «Omega Red» is a name of the owner's catalog, so without the new level it is public to everyone (RLS25-53).
    viruses: [virus("v1", "Omega Red", { cardLevel: 4 }), virus("v2", "Kraken")],
    combinations: [{ id: "c1", name: "Open combo", cards: [{ entries: [{ source: "virus", name: "Omega Red", count: 2 }, { source: "virus", name: "Kraken", count: 1 }] }], image: "", pros: ["Omega Red быстро", "Быстро"], cons: [], notes: "" }],
  })!;
  assert.equal(content.viruses[0].cardLevel, 4, "the level is stored on the record");

  const low = redactContentForViewer(content, 3, slotOf);
  // The record itself is open, so its own name is of course there; what must not appear is the name inside the chain or in the free text of it.
  assert.ok(!JSON.stringify(low.combinations).includes("Omega Red"), "below that level the combination never names the virus, free text included");
  assert.deepEqual(low.combinations![0].cards[0].entries, [
    { source: "catalog", name: "", count: 2, withheld: true },
    { source: "virus", name: "Kraken", count: 1 },
  ], "the card still says it holds two of something and one Kraken");
  assert.equal(low.viruses.find((item) => item.id === "v1")?.name, "Omega Red", "the record itself is open — only its name in the chain is closed");
  assert.equal("cardLevel" in low.viruses.find((item) => item.id === "v1")!, false, "the owner's setting is not sent to the reader");
  assert.deepEqual(low.combinations![0].pros, ["Быстро"], "a pro naming the hidden virus goes with it");

  const high = redactContentForViewer(content, 4, slotOf);
  assert.deepEqual(high.combinations![0].cards[0].entries, [
    { source: "virus", name: "Omega Red", count: 2 },
    { source: "virus", name: "Kraken", count: 1 },
  ], "at that level the card names the virus again");
  assert.deepEqual(high.combinations![0].pros, ["Omega Red быстро", "Быстро"]);
});

test("owner 2026-12-03: the level for a name in a chain only ever closes more — the record's own level, «Получен из», two records of one name", () => {
  const content = normalizePortiaContent({
    ...emptyPortiaContent,
    viruses: [
      virus("v1", "Omega Red", { level: 2, cardLevel: 3 }),
      virus("p1", "Kraken", { kind: "pathogen", derivedFrom: ["Omega Red"] }),
    ],
    combinations: [{ id: "c1", name: "Open combo", cards: [{ entries: [{ source: "virus", name: "Omega Red", count: 2 }] }], image: "", pros: [], cons: [], notes: "" }],
  })!;
  // Below the record's own level nothing changes: the record is closed, so its name in the card was already withheld.
  const closed = redactContentForViewer(content, 1, slotOf);
  assert.equal(closed.combinations![0].cards[0].entries[0].withheld, true);
  assert.equal(closed.viruses.some((item) => item.id === "v1"), false, "the record itself is closed at level 1");
  // Between the two levels the record is readable and the chain is not.
  const between = redactContentForViewer(content, 2, slotOf);
  assert.equal(between.viruses.some((item) => item.id === "v1"), true);
  assert.equal(between.combinations![0].cards[0].entries[0].withheld, true, "the card keeps the secret of the recipe");
  assert.equal(between.viruses.find((item) => item.id === "p1")?.derivedFrom, undefined, "«Получен из» drops the name by the same rule");
  const open = redactContentForViewer(content, 3, slotOf);
  assert.equal(open.combinations![0].cards[0].entries[0].name, "Omega Red");
  assert.deepEqual(open.viruses.find((item) => item.id === "p1")?.derivedFrom, ["Omega Red"]);

  // Two records carrying one name: the stricter of the two decides (fail closed).
  const shared = normalizePortiaContent({
    ...emptyPortiaContent,
    viruses: [virus("v1", "Kraken"), virus("v2", "Kraken", { cardLevel: 5 })],
    combinations: [{ id: "c1", name: "Open combo", cards: [{ entries: [{ source: "virus", name: "Kraken", count: 1 }] }], image: "", pros: [], cons: [], notes: "" }],
  })!;
  assert.equal(redactContentForViewer(shared, 4, slotOf).combinations![0].cards[0].entries[0].withheld, true, "the strictest record of that name decides");
  assert.equal(redactContentForViewer(shared, 5, slotOf).combinations![0].cards[0].entries[0].name, "Kraken");
});

test("owner 2026-12-03: the level for a name in a chain is stored like every other level — no field, a damaged value, an idempotent read", () => {
  const read = (raw: unknown) => normalizePortiaContent({ ...emptyPortiaContent, viruses: [{ ...virus("v1", "Omega Red"), cardLevel: raw }] })!.viruses[0];
  assert.equal("cardLevel" in read(undefined), false, "no field stays no field");
  assert.equal(read(3).cardLevel, 3);
  assert.equal(read("7").cardLevel, 5, "a damaged value closes the name, it never opens it (D-03)");
  assert.equal(read(0).cardLevel, 5);
  assert.equal(read(2.5).cardLevel, 5);
  const once = normalizePortiaContent({ ...emptyPortiaContent, viruses: [{ ...virus("v1", "Omega Red"), cardLevel: 4 }] })!;
  assert.deepEqual(normalizePortiaContent(structuredClone(once))!.viruses[0], once.viruses[0], "reading it again changes nothing");
});

/* ---------------------------------------------------------------- таблица правил сочетаний (план 26.2, пункт 3) */

// Правило называет записи («Вендета + Гост → 1500 или 300 ХП»), поэтому это ещё один способ узнать имя. Правило уходит целиком или не уходит
// вовсе: только если КАЖДОЕ имя его условия публично этому зрителю по тому же списку разрешённых, что и записи карт.
test("plan 26.2 step 3: a rule of the table travels only when every name of its condition is public to the viewer", () => {
  const content = normalizePortiaContent({
    ...emptyPortiaContent,
    viruses: [virus("v1", "Omega Red"), virus("v2", "Secret Strain", { level: 4 }), virus("v3", "Quiet One", { cardLevel: 3 })],
    combinationRules: [
      { id: "open", parts: [{ name: "Omega Red" }, { name: "Plague" }], outcomes: [{ name: "2к ХП", actions: [{ param: "hp", kind: "set", value: 2000 }] }] },
      { id: "closed", parts: [{ name: "Omega Red" }, { name: "Secret Strain" }], outcomes: [{ name: "тайна", actions: [{ param: "hp", kind: "set", value: 50 }], death: { chance: 50 } }], note: "секретное правило" },
      { id: "by-card-level", parts: [{ name: "Quiet One" }], outcomes: [{ name: "тихо", actions: [{ param: "speed", kind: "set", value: 38 }] }] },
      { id: "no-record", parts: [{ name: "Deleted For Ever" }], outcomes: [{ name: "х", actions: [{ param: "hp", kind: "add", value: 1 }] }] },
    ],
  })!;
  assert.equal(content.combinationRules!.length, 4, "у владельца все четыре");

  const low = redactContentForViewer(content, 1, slotOf);
  assert.deepEqual(low.combinationRules?.map((rule) => rule.id), ["open"], "«Plague» — имя каталога владельца, поэтому первое правило публично");
  const json = JSON.stringify(low.combinationRules);
  assert.ok(!json.includes("Secret Strain") && !json.includes("тайна") && !json.includes("секретное правило"), "от закрытого правила не уходит ничего: ни имя, ни мутация, ни числа, ни заметка");
  assert.ok(!json.includes("Quiet One"), "запись, закрытая допуском «какой это вирус», закрывает и правило о ней");
  assert.ok(!json.includes("Deleted For Ever"), "имя, которого нет ни у записи, ни в каталоге, закрывает правило (fail closed)");

  // Выше уровня «какой это вирус» правило о тихой записи доезжает; правило о закрытой записи — только с её уровня.
  assert.deepEqual(redactContentForViewer(content, 3, slotOf).combinationRules?.map((rule) => rule.id), ["open", "by-card-level"]);
  assert.deepEqual(redactContentForViewer(content, 4, slotOf).combinationRules?.map((rule) => rule.id), ["open", "closed", "by-card-level"]);
  // Правило уходит собранным по именам полей: шанс выпадения в ответе не хранится (он считается), чужого поля нет.
  const openRule = redactContentForViewer(content, 4, slotOf).combinationRules!.find((rule) => rule.id === "closed")!;
  assert.deepEqual(Object.keys(openRule).sort(), ["id", "note", "outcomes", "parts"]);
  assert.deepEqual(Object.keys(openRule.outcomes[0]).sort(), ["actions", "death", "name"]);
  assert.deepEqual(openRule.outcomes[0].death, { chance: 50 });
});

test("plan 26.2 step 3: a field added to a rule later does not reach a visitor until it is placed on purpose (D-04)", () => {
  const content = normalizePortiaContent({
    ...emptyPortiaContent,
    viruses: [virus("v1", "Omega Red")],
    combinationRules: [{ id: "r1", parts: [{ name: "Omega Red" }], outcomes: [{ name: "x", actions: [{ param: "hp", kind: "set", value: 10 }] }] }],
  })!;
  const tampered = structuredClone(content);
  (tampered.combinationRules![0] as unknown as Record<string, unknown>).secret = "никому";
  (tampered.combinationRules![0].parts[0] as unknown as Record<string, unknown>).secret = "и это";
  (tampered.combinationRules![0].outcomes[0] as unknown as Record<string, unknown>).secret = "и это тоже";
  (tampered.combinationRules![0].outcomes[0].actions[0] as unknown as Record<string, unknown>).secret = "и это";
  const view = redactContentForViewer(tampered, 1, slotOf);
  assert.ok(!JSON.stringify(view.combinationRules).includes("никому"), "правило собирается по именам полей");
  assert.ok(!JSON.stringify(view.combinationRules).includes("и это"), "его части, мутации и действия тоже");
});
