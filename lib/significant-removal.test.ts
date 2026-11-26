import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { isSignificantRemoval, type RemovalDraft } from "./live-edit.ts";
import type { PortiaContent, Virus } from "./portia-content.ts";

// Owner 2026-11-26: «Удалить?» only when a removal takes a lot with it; small things go at once (↶ / Ctrl+Z brings them back).

const virus = (id: string, patch: Partial<Virus> = {}): Virus => ({
  id, code: "VIR-", name: "В", status: "", infectedImage: "", external: "", ppu: { health: "", speed: "", abilities: "" }, physiology: "",
  mutations: [{ name: "Пустая", description: "", image: "" }, { name: "С фото", description: "", image: "https://x/1.png" }, { name: "С текстом", description: "Описание", image: "" }, { name: "Пробелы", description: "   ", image: " " }],
  classification: { danger: "", spread: "", transmission: "", escapeRisk: "", mind: "", appearance: "", behavior: "" },
  scientistLogs: [
    { id: "empty", title: "Пустая", scientist: "", lockedLevel: 1, content: [""], richContent: { runs: [{ text: "" }] } },
    { id: "text", title: "С текстом", scientist: "", lockedLevel: 1, content: ["Запись"], richContent: { runs: [{ text: "Запись" }] } },
    { id: "plain", title: "Без документа", scientist: "", lockedLevel: 1, content: ["", "абзац"] },
  ],
  ...patch,
});

const draft = (): RemovalDraft => ({
  guideSections: [
    { id: "g-empty", title: "", photo: "", cards: [] },
    { id: "g-photo", title: "", photo: "https://x/s.png", cards: [] },
    { id: "g-cards", title: "", photo: "", cards: [
      { id: "c-empty", title: "Пустая", cover: "", blocks: [] },
      { id: "c-cover", title: "", cover: "https://x/c.png", blocks: [] },
      { id: "c-blocks", title: "", cover: "", blocks: [{ id: "b1", type: "text", text: "" }, { id: "b2", type: "table", rows: [{ id: "r1", key: "", value: "" }] }] },
    ] },
  ],
  infoSections: [
    { id: "i-empty", title: "", body: "  ", subsections: [] },
    { id: "i-body", title: "", body: "Текст раздела", subsections: [] },
    { id: "i-subs", title: "", body: "", subsections: [{ id: "u-empty", title: "", blocks: [] }, { id: "u-blocks", title: "", blocks: [{ id: "p1", type: "photo", url: "" }] }] },
  ],
  broadcasts: [
    { id: "n-title", type: "news", title: "Только заголовок", body: "", published: false, important: false, startsAt: "", endsAt: "", conditions: "" },
    { id: "n-body", type: "news", title: "", body: "Текст новости", published: false, important: false, startsAt: "", endsAt: "", conditions: "" },
    { id: "q-cond", type: "quest", title: "", body: "", published: false, important: false, startsAt: "", endsAt: "", conditions: "Условие" },
  ],
  viruses: [virus("v1")],
  recycledViruses: [virus("r1")],
  recycleFiles: [
    { id: "f-empty", name: "a.txt", location: "", kind: "text", content: "", image: "", virusId: "" },
    { id: "f-text", name: "b.txt", location: "", kind: "text", content: "Содержимое", image: "", virusId: "" },
    { id: "f-image", name: "c.png", location: "", kind: "image", content: "", image: "https://x/f.png", virusId: "" },
  ],
} as unknown as PortiaContent);

test("owner 2026-11-26: small things go at once — a phrase, a table row, one block", () => {
  const content = draft();
  assert.equal(isSignificantRemoval({ kind: "assistant-phrase", group: "advice", index: 0 }, content), false);
  assert.equal(isSignificantRemoval({ kind: "guide-table-row", cardId: "c-blocks", blockId: "b2", rowId: "r1" }, content), false);
  assert.equal(isSignificantRemoval({ kind: "info-table-row", subsectionId: "u-blocks", blockId: "p1", rowId: "r" }, content), false);
  assert.equal(isSignificantRemoval({ kind: "guide-block", cardId: "c-blocks", blockId: "b1" }, content), false);
  assert.equal(isSignificantRemoval({ kind: "info-block", subsectionId: "u-blocks", blockId: "p1" }, content), false);
});

test("owner 2026-11-26: a section, subsection or card asks only when it holds blocks, cards, subsections, text or a picture", () => {
  const content = draft();
  assert.equal(isSignificantRemoval({ kind: "guide-section", sectionId: "g-empty" }, content), false);
  assert.equal(isSignificantRemoval({ kind: "guide-section", sectionId: "g-photo" }, content), true);
  assert.equal(isSignificantRemoval({ kind: "guide-section", sectionId: "g-cards" }, content), true);
  assert.equal(isSignificantRemoval({ kind: "guide-card", cardId: "c-empty" }, content), false);
  assert.equal(isSignificantRemoval({ kind: "guide-card", cardId: "c-cover" }, content), true);
  assert.equal(isSignificantRemoval({ kind: "guide-card", cardId: "c-blocks" }, content), true);
  assert.equal(isSignificantRemoval({ kind: "info-section", sectionId: "i-empty" }, content), false, "blank text is empty");
  assert.equal(isSignificantRemoval({ kind: "info-section", sectionId: "i-body" }, content), true);
  assert.equal(isSignificantRemoval({ kind: "info-section", sectionId: "i-subs" }, content), true);
  assert.equal(isSignificantRemoval({ kind: "info-subsection", sectionId: "i-subs", subsectionId: "u-empty" }, content), false);
  assert.equal(isSignificantRemoval({ kind: "info-subsection", sectionId: "i-subs", subsectionId: "u-blocks" }, content), true);
});

test("owner 2026-11-26: a mutation, a scientist record, a news or quest and a file of the bin ask only when they hold something", () => {
  const content = draft();
  assert.deepEqual([0, 1, 2, 3].map((index) => isSignificantRemoval({ kind: "mutation", virusId: "v1", index }, content)), [false, true, true, false]);
  assert.equal(isSignificantRemoval({ kind: "mutation", virusId: "r1", index: 1 }, content), true, "a virus of the bin too");
  assert.equal(isSignificantRemoval({ kind: "log", virusId: "v1", logId: "empty" }, content), false);
  assert.equal(isSignificantRemoval({ kind: "log", virusId: "v1", logId: "text" }, content), true);
  assert.equal(isSignificantRemoval({ kind: "log", virusId: "v1", logId: "plain" }, content), true, "a record without a document reads its paragraphs");
  assert.equal(isSignificantRemoval({ kind: "broadcast", broadcastId: "n-title" }, content), false, "a title alone is nearly empty");
  assert.equal(isSignificantRemoval({ kind: "broadcast", broadcastId: "n-body" }, content), true);
  assert.equal(isSignificantRemoval({ kind: "broadcast", broadcastId: "q-cond" }, content), true);
  assert.equal(isSignificantRemoval({ kind: "recycle-file", fileId: "f-empty" }, content), false);
  assert.equal(isSignificantRemoval({ kind: "recycle-file", fileId: "f-text" }, content), true);
  assert.equal(isSignificantRemoval({ kind: "recycle-file", fileId: "f-image" }, content), true);
  assert.equal(isSignificantRemoval({ kind: "recycled-virus", virusId: "r1" }, content), true, "a virus always asks");
});

test("owner 2026-11-26: what is gone asks nothing, and the form of one virus of the bin can ask with that virus alone", () => {
  assert.equal(isSignificantRemoval({ kind: "guide-card", cardId: "nope" }, draft()), false);
  assert.equal(isSignificantRemoval({ kind: "log", virusId: "nope", logId: "text" }, draft()), false);
  assert.equal(isSignificantRemoval({ kind: "mutation", virusId: "r9", index: 2 }, { recycledViruses: [virus("r9")] }), true);
  assert.equal(isSignificantRemoval({ kind: "info-section", sectionId: "i-body" }, {}), false);
});

test("owner 2026-11-26: the form and the live mode both ask the one rule", () => {
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const live = read("components/portia-editor-live.tsx");
  assert.match(live, /if \(isSignificantRemoval\(item, bridge\.draft\)\) setAsked\(true\); else remove\(\);/, "the × of the live mode");
  const editor = read("components/portia-editor.tsx");
  // Owner 2026-11-26: the mutations and records of «База вирусов» are removed on the page (the × of the live mode above); the form of that tab is gone.
  // Owner 2026-11-26: the sections and cards of «Справочник» are removed on the page too (the × of the live mode above); the form of that tab is gone.
  // Owner 2026-11-26: so are the sections and subsections of «Информация».
  for (const kind of ["broadcast"]) {
    assert.match(editor, new RegExp(`<ConfirmRemoveButton kind="${kind}"[^\\n]*?filled=\\{isSignificantRemoval\\(\\{ kind: "${kind}"`), `the form's «Удалить» of ${kind}`);
  }
  assert.match(editor, /if \(isSignificantRemoval\(\{ kind: "recycle-file", fileId: selectedRecycleFile\.id \}, draft\)\) setDialog\("delete-file"\); else deleteSelectedRecycleFile\(\);/);
  assert.match(editor, /recycleVirus: \(id\) => \{ setSelectedVirusId\(id\); setDialog\("recycle"\); \}/, "moving a virus to the bin keeps its dialog");
  const dossier = read("components/portia-editor-dossier.tsx");
  assert.equal(dossier.match(/<RemoveWithQuestion significant=\{isSignificantRemoval\(/g)?.length, 2, "the mutation and the record of a virus of the bin");
});
