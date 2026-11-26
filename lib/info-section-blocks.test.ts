// Owner 2026-11-26 (batch 9): a section of «Информация» holds blocks on its own page (after its body), and an article takes a heading block.
// Content model only (no SQL): normalize, the live edits, the removal, the visitor's redaction, the search and the picture addresses.
import test from "node:test";
import assert from "node:assert/strict";
import { normalizePortiaContent } from "./portia-content-normalize.ts";
import { emptyPortiaContent, infoArticleBlocks, portiaTextKey, type PortiaContent } from "./portia-content.ts";
import { applyLiveAdd, applyLiveMove, applyLiveRemove, applyLiveText, liveAddBlocked, liveAddKinds, liveRemovedKeys } from "./live-edit.ts";
import { removeInfoSection } from "./editor-items.ts";
import { redactContentForViewer } from "./level-redact.ts";
import { slotKeyFactory } from "./content-response.ts";
import { buildSearchIndex, matchSearch } from "./search-index.ts";
import { imageUrlsOfRecord } from "./media-rewrite.ts";
import { MAX_BLOCKS } from "./content-limits.ts";

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function draft(): PortiaContent {
  const content = clone(emptyPortiaContent);
  content.infoSections = [
    { id: "s1", title: "Раздел", body: "Текст раздела", subsections: [{ id: "sub1", title: "Подраздел", blocks: [] }] },
    { id: "s2", title: "Закрытый", body: "", level: 3, blocks: [{ id: "b-closed", type: "text", text: "CANARY_SECTION_BLOCK" }], subsections: [] },
  ];
  return content;
}

test("normalize keeps the blocks of a section's own page and the heading block; a section without blocks keeps no field", () => {
  const content = normalizePortiaContent({
    ...clone(emptyPortiaContent),
    infoSections: [
      { id: "a", title: "A", body: "x", blocks: [{ id: "h", type: "heading", text: "Заголовок" }, { id: "p", type: "photo", url: "javascript:alert(1)" }, { type: "bogus" }], subsections: [{ id: "a1", title: "A1", blocks: [{ id: "h2", type: "heading", text: 5 }] }] },
      { id: "b", title: "B", body: "", subsections: [] },
    ],
  });
  assert.ok(content);
  assert.deepEqual(content.infoSections[0].blocks, [{ id: "h", type: "heading", text: "Заголовок" }, { id: "p", type: "photo", url: "" }]);
  assert.deepEqual(content.infoSections[0].subsections[0].blocks, [{ id: "h2", type: "heading", text: "" }]);
  assert.equal("blocks" in content.infoSections[1], false, "an older section reads exactly as before");
});

test("the bar of an article offers Текст · Заголовок · Фото · Таблицу · Видео, on a section's page and on a subsection's", () => {
  assert.deepEqual(liveAddKinds({ kind: "info-subsection", subsectionId: "s1" }), ["text", "heading", "photo", "table", "video"]);
  const next = draft();
  assert.equal(applyLiveAdd(next, { kind: "info-subsection", subsectionId: "s1" }, "photo", "p1"), "p1");
  assert.equal(applyLiveAdd(next, { kind: "info-subsection", subsectionId: "s1", at: 0 }, "heading", "h1"), "h1");
  assert.deepEqual(next.infoSections[0].blocks?.map((block) => block.type), ["heading", "photo"]);
  assert.equal(applyLiveAdd(next, { kind: "info-subsection", subsectionId: "sub1" }, "heading", "h2"), "h2");
  assert.deepEqual(next.infoSections[0].subsections[0].blocks, [{ id: "h2", type: "heading", text: "" }]);
  assert.equal(applyLiveAdd(next, { kind: "info-subsection", subsectionId: "gone" }, "text"), null);
  assert.deepEqual(infoArticleBlocks(next.infoSections, "s1").map((block) => block.id), ["h1", "p1"]);
});

test("a heading takes one plain line; the blocks of a section's page are written, moved and removed like a subsection's", () => {
  const next = draft();
  applyLiveAdd(next, { kind: "info-subsection", subsectionId: "s1" }, "heading", "h1");
  applyLiveAdd(next, { kind: "info-subsection", subsectionId: "s1" }, "text", "t1");
  assert.ok(applyLiveText(next, { kind: "info-heading", subsectionId: "s1", blockId: "h1" }, "Строение\nвируса"));
  assert.deepEqual(next.infoSections[0].blocks?.[0], { id: "h1", type: "heading", text: "Строение\nвируса" });
  assert.equal(applyLiveText(next, { kind: "info-heading", subsectionId: "s1", blockId: "t1" }, "x"), false, "a heading place never writes a text block");
  assert.ok(applyLiveText(next, { kind: "info-block-text", subsectionId: "s1", blockId: "t1" }, "Абзац"));
  assert.ok(applyLiveMove(next, { kind: "info-blocks", subsectionId: "s1" }, 0, 1));
  assert.deepEqual(next.infoSections[0].blocks?.map((block) => block.id), ["t1", "h1"]);
  next.formattedText[portiaTextKey.infoBlock("t1")] = { runs: [{ text: "Абзац" }] };
  assert.deepEqual(liveRemovedKeys(next, { kind: "info-section", sectionId: "s1" }).includes(portiaTextKey.infoBlock("t1")), true);
  assert.ok(applyLiveRemove(next, { kind: "info-block", subsectionId: "s1", blockId: "t1" }));
  assert.deepEqual(next.infoSections[0].blocks?.map((block) => block.id), ["h1"]);
  assert.equal(next.formattedText[portiaTextKey.infoBlock("t1")], undefined);
});

test("a section's page is full at MAX_BLOCKS blocks", () => {
  const next = draft();
  next.infoSections[0].blocks = Array.from({ length: MAX_BLOCKS }, (_, index) => ({ id: `b${index}`, type: "text" as const, text: "" }));
  assert.equal(liveAddBlocked(next, { kind: "info-subsection", subsectionId: "s1" }, "heading"), true);
  assert.equal(applyLiveAdd(next, { kind: "info-subsection", subsectionId: "s1" }, "heading"), null);
});

test("removing a section drops the formatting of its own blocks", () => {
  const next = draft();
  next.formattedText[portiaTextKey.infoBlock("b-closed")] = { runs: [{ text: "CANARY" }] };
  removeInfoSection(next, "s2");
  assert.equal(next.formattedText[portiaTextKey.infoBlock("b-closed")], undefined);
});

test("a visitor below a section's level gets none of its blocks nor their formatting; at its level both arrive", () => {
  const content = draft();
  content.formattedText[portiaTextKey.infoBlock("b-closed")] = { runs: [{ text: "CANARY_SECTION_BLOCK" }] };
  const slotOf = slotKeyFactory("s".repeat(48));
  const low = redactContentForViewer(content, 1, slotOf);
  assert.equal(JSON.stringify(low).includes("CANARY_SECTION_BLOCK"), false);
  const high = redactContentForViewer(content, 3, slotOf);
  assert.equal(high.infoSections.find((section) => section.id === "s2")?.blocks?.[0]?.id, "b-closed");
  assert.ok(high.formattedText[portiaTextKey.infoBlock("b-closed")], "the formatting of an open section's block is allowed");
});

test("search finds the text and the headings of a section's page; the pictures of a section include its own photos", () => {
  const items = buildSearchIndex({ apps: [], viruses: [], employees: [], guideSections: [], broadcasts: [], recycleFiles: [], recycledViruses: [],
    infoSections: [{ id: "s1", title: "Раздел", body: "", blocks: [{ id: "h", type: "heading", text: "Капсид" }], subsections: [{ id: "a", title: "Под", blocks: [{ id: "h2", type: "heading", text: "Мембрана" }] }] }] });
  assert.deepEqual(matchSearch(items, "капсид").map((item) => item.id), ["s1"]);
  assert.deepEqual(matchSearch(items, "мембрана").map((item) => item.id), ["a"]);
  assert.deepEqual(imageUrlsOfRecord("info-section", { blocks: [{ type: "photo", url: "https://x/1.png" }], subsections: [{ blocks: [{ type: "photo", url: "https://x/2.png" }] }] }), ["https://x/1.png", "https://x/2.png"]);
});
