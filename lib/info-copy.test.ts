import assert from "node:assert/strict";
import test from "node:test";
import { copyInfoSection, copyInfoSubsection } from "./info-copy.ts";
import { portiaTextKey, type PortiaContent } from "./portia-content.ts";

function content(): PortiaContent {
  return {
    infoSections: [{
      id: "s1", title: "Раздел", body: "тело", level: 2, blocks: [{ id: "sb1", type: "text", text: "а" }],
      subsections: [
        { id: "u1", title: "Подраздел", level: 3, blocks: [{ id: "k1", type: "text", text: "текст" }, { id: "k2", type: "table", rows: [{ id: "r1", key: "к", value: "з" }] }, { id: "k3", type: "photo", url: "https://x/y.png" }] },
        { id: "u2", title: "Второй", blocks: [] },
      ],
    }],
    guideSections: [],
    formattedText: { [portiaTextKey.infoBlock("k1")]: { runs: [{ text: "текст", style: { color: "#ff0000" } }] }, [portiaTextKey.info("s1")]: { runs: [{ text: "тело" }] } },
  } as unknown as PortiaContent;
}

const allIds = (draft: PortiaContent) => draft.infoSections.flatMap((section) => [section.id, ...(section.blocks ?? []).map((block) => block.id), ...section.subsections.flatMap((sub) => [sub.id, ...sub.blocks.flatMap((block) => [block.id, ...(block.type === "table" ? block.rows.map((row) => row.id) : [])])])]);

test("owner 2026-11-27: a copied subsection stands after the original with « (копия)», its level, its blocks and new ids everywhere", () => {
  const draft = content();
  const id = copyInfoSubsection(draft, "u1");
  assert.ok(id);
  const subs = draft.infoSections[0].subsections;
  assert.deepEqual(subs.map((sub) => sub.id), ["u1", id, "u2"]);
  const copy = subs[1];
  assert.equal(copy.title, "Подраздел (копия)");
  assert.equal(copy.level, 3);
  assert.deepEqual(copy.blocks.map((block) => block.type), ["text", "table", "photo"]);
  const ids = allIds(draft);
  assert.equal(new Set(ids).size, ids.length, "every id is unique across the content");
  assert.deepEqual(draft.formattedText[portiaTextKey.infoBlock(copy.blocks[0].id)], draft.formattedText[portiaTextKey.infoBlock("k1")], "the formatted text is copied under the new key");
  assert.notEqual(draft.formattedText[portiaTextKey.infoBlock(copy.blocks[0].id)], draft.formattedText[portiaTextKey.infoBlock("k1")], "a copy, not the same object");
  assert.equal(copyInfoSubsection(draft, "nope"), null);
});

test("owner 2026-11-27: a copied section carries its body, blocks and subsections with new ids", () => {
  const draft = content();
  const id = copyInfoSection(draft, "s1");
  assert.ok(id);
  assert.deepEqual(draft.infoSections.map((section) => section.id), ["s1", id]);
  const copy = draft.infoSections[1];
  assert.equal(copy.title, "Раздел (копия)");
  assert.equal(copy.level, 2);
  assert.deepEqual(copy.subsections.map((sub) => sub.title), ["Подраздел", "Второй"]);
  const ids = allIds(draft);
  assert.equal(new Set(ids).size, ids.length, "every id is unique across the content");
  assert.ok(draft.formattedText[portiaTextKey.info(id!)], "the body's formatting is copied");
});
