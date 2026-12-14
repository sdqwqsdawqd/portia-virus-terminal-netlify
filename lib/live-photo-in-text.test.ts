import assert from "node:assert/strict";
import test from "node:test";
import { MAX_BLOCKS } from "./content-limits.ts";
import { applyLivePhotoInText, photoCutPoint } from "./live-edit.ts";
import { portiaTextKey, type InfoBlock, type PortiaContent } from "./portia-content.ts";

// Owner 2026-12-14: a photo is put into a text of «Информация» at the caret, between its paragraphs.

function draft(text: string, blocks: InfoBlock[] = []): PortiaContent {
  return {
    infoSections: [{ id: "s1", title: "Раздел", body: "", subsections: [{ id: "sub1", title: "Подраздел", blocks: [{ id: "t1", type: "text", text }, ...blocks] }] }],
    guideSections: [],
    formattedText: {},
  } as unknown as PortiaContent;
}
const blocksOf = (content: PortiaContent) => content.infoSections[0].subsections[0].blocks;

test("the cut point is the caret at a line start, else the end of its line", () => {
  const text = "один\nдва три\nчетыре";
  assert.equal(photoCutPoint(text, 0), 0);
  assert.equal(photoCutPoint(text, 5), 5);
  assert.equal(photoCutPoint(text, 7), 12, "inside «два три» → end of that line");
  assert.equal(photoCutPoint(text, 99), text.length);
  assert.equal(photoCutPoint(text, Number.NaN), text.length);
});

test("a photo in the middle splits the text into two blocks, and the formatting goes with its characters", () => {
  const content = draft("Первый абзац.\n\nВторой абзац.");
  const key = portiaTextKey.infoBlock("t1");
  content.formattedText[key] = { runs: [{ text: "Первый", style: { fontWeight: 800 } }, { text: " абзац.\n\n" }, { text: "Второй", style: { link: "info:s1" } }, { text: " абзац." }] };
  assert.equal(applyLivePhotoInText(content, "sub1", "t1", 3, "p1", "t2"), "p1");
  const blocks = blocksOf(content);
  assert.deepEqual(blocks.map((block) => [block.id, block.type]), [["t1", "text"], ["p1", "photo"], ["t2", "text"]]);
  assert.equal((blocks[0] as { text: string }).text, "Первый абзац.");
  assert.equal((blocks[2] as { text: string }).text, "Второй абзац.");
  assert.deepEqual(content.formattedText[key], { runs: [{ text: "Первый", style: { fontWeight: 800 } }, { text: " абзац." }] });
  assert.deepEqual(content.formattedText[portiaTextKey.infoBlock("t2")], { runs: [{ text: "Второй", style: { link: "info:s1" } }, { text: " абзац." }] });
});

test("at the start or the end of the text the photo goes before or after the block, with no empty text left", () => {
  const start = draft("Текст");
  assert.equal(applyLivePhotoInText(start, "sub1", "t1", 0, "p1", "t2"), "p1");
  assert.deepEqual(blocksOf(start).map((block) => block.id), ["p1", "t1"]);
  const end = draft("Текст", [{ id: "h1", type: "heading", text: "Дальше" }]);
  assert.equal(applyLivePhotoInText(end, "sub1", "t1", 2, "p1", "t2"), "p1");
  assert.deepEqual(blocksOf(end).map((block) => block.id), ["t1", "p1", "h1"]);
  assert.equal((blocksOf(end)[0] as { text: string }).text, "Текст");
});

test("nothing happens for a missing block, a block that is not text, or a full page", () => {
  const content = draft("a\nb", [{ id: "h1", type: "heading", text: "x" }]);
  assert.equal(applyLivePhotoInText(content, "sub1", "nope", 1, "p1", "t2"), null);
  assert.equal(applyLivePhotoInText(content, "sub1", "h1", 1, "p1", "t2"), null);
  assert.equal(applyLivePhotoInText(content, "missing", "t1", 1, "p1", "t2"), null);
  const full = draft("a\nb", Array.from({ length: MAX_BLOCKS - 2 }, (_, index) => ({ id: `h${index}`, type: "heading" as const, text: "" })));
  assert.equal(applyLivePhotoInText(full, "sub1", "t1", 1, "p1", "t2"), null, "a split needs two places");
  assert.equal(blocksOf(full).length, MAX_BLOCKS - 1);
});

test("a lone photo's place: the editor's choice, else left beside a text and alone in the middle otherwise", async () => {
  const { infoPhotoPlace } = await import("./info-figures.ts");
  assert.equal(infoPhotoPlace({}, { type: "text" }), "left");
  assert.equal(infoPhotoPlace({}, { type: "heading" }), "left");
  assert.equal(infoPhotoPlace({}, { type: "video" }), "center");
  assert.equal(infoPhotoPlace({}, undefined), "center", "the last block of the article");
  assert.equal(infoPhotoPlace({ align: "right" }, { type: "text" }), "right");
  assert.equal(infoPhotoPlace({ align: "bad" as never }, undefined), "center");
});

test("the place is set by the editor's switch and kept by the server's normalisation", async () => {
  const { applyLiveChoice } = await import("./live-edit.ts");
  const { normalizeInfoSections } = await import("./portia-content-normalize.ts");
  const content = draft("Текст", [{ id: "p1", type: "photo", url: "" }]);
  assert.equal(applyLiveChoice(content, { kind: "info-photo-align", subsectionId: "sub1", blockId: "p1" }, "right"), true);
  assert.equal(applyLiveChoice(content, { kind: "info-photo-align", subsectionId: "sub1", blockId: "p1" }, "top"), false);
  assert.equal(applyLiveChoice(content, { kind: "info-photo-align", subsectionId: "sub1", blockId: "t1" }, "left"), false, "not a photo");
  assert.equal((blocksOf(content)[1] as { align?: string }).align, "right");
  const sections = normalizeInfoSections([{ id: "s1", title: "Р", subsections: [{ id: "sub1", title: "П", blocks: [{ id: "p1", type: "photo", url: "https://x.example/a.png", align: "right" }, { id: "p2", type: "photo", url: "https://x.example/b.png", align: "diagonal" }] }] }]);
  const blocks = sections[0].subsections[0].blocks as { align?: string }[];
  assert.equal(blocks[0].align, "right");
  assert.equal(blocks[1].align, undefined);
});

test("editor rework: «Фото» in the first text of a section cuts the body and opens the section's blocks with the photo and the rest", async () => {
  const { applyLiveBodyPhotoInText } = await import("./live-edit.ts");
  const content = { infoSections: [{ id: "s1", title: "Раздел", body: "Первый абзац.\n\nВторой абзац.", blocks: [{ id: "h1", type: "heading", text: "Дальше" }], subsections: [] }], guideSections: [], formattedText: {} } as unknown as PortiaContent;
  content.formattedText[portiaTextKey.info("s1")] = { runs: [{ text: "Первый", style: { fontWeight: 800 } }, { text: " абзац.\n\n" }, { text: "Второй", style: { link: "info:s1" } }, { text: " абзац." }] };
  assert.equal(applyLiveBodyPhotoInText(content, "s1", 3, "p1", "t2"), "p1");
  const section = content.infoSections[0];
  assert.equal(section.body, "Первый абзац.");
  assert.deepEqual(section.blocks!.map((block) => [block.id, block.type]), [["p1", "photo"], ["t2", "text"], ["h1", "heading"]]);
  assert.deepEqual(content.formattedText[portiaTextKey.info("s1")], { runs: [{ text: "Первый", style: { fontWeight: 800 } }, { text: " абзац." }] });
  assert.deepEqual(content.formattedText[portiaTextKey.infoBlock("t2")], { runs: [{ text: "Второй", style: { link: "info:s1" } }, { text: " абзац." }] });
  const end = { infoSections: [{ id: "s1", title: "Р", body: "Текст", subsections: [] }], guideSections: [], formattedText: {} } as unknown as PortiaContent;
  assert.equal(applyLiveBodyPhotoInText(end, "s1", 5, "p1", "t2"), "p1");
  assert.equal(end.infoSections[0].body, "Текст");
  assert.deepEqual(end.infoSections[0].blocks!.map((block) => block.id), ["p1"]);
  assert.equal(applyLiveBodyPhotoInText(end, "missing", 0, "p2", "t3"), null);
});
