import assert from "node:assert/strict";
import test from "node:test";
import { continueList, listMarker, removeEmptyMarker, toggleList } from "./rich-text-lists.ts";
import type { RichTextDocument } from "./portia-content.ts";

const doc = (text: string): RichTextDocument => ({ runs: [{ text }] });
const textOf = (document: RichTextDocument) => document.runs.map((run) => run.text).join("");

// Owner 2026-11-24 (26.2-13, item 15): bulleted and numbered lists.
test("26.2-13: listMarker reads «• » and «N. »", () => {
  assert.deepEqual(listMarker("• a"), { kind: "bullet", length: 2 });
  assert.deepEqual(listMarker("12. a"), { kind: "number", length: 4, number: 12 });
  assert.equal(listMarker("1.a"), null);
  assert.equal(listMarker("a"), null);
});

test("26.2-13: toggleList makes the line of the caret an item and removes it again", () => {
  const on = toggleList(doc("one\ntwo"), { start: 5, end: 5 }, "bullet");
  assert.equal(textOf(on.document), "one\n• two");
  assert.deepEqual(on.selection, { start: 7, end: 7 });
  const off = toggleList(on.document, on.selection, "bullet");
  assert.equal(textOf(off.document), "one\ntwo");
});

test("26.2-13: a selection over several lines numbers them in order; a bullet list turns numbered", () => {
  assert.equal(textOf(toggleList(doc("a\nb\nc"), { start: 0, end: 5 }, "number").document), "1. a\n2. b\n3. c");
  assert.equal(textOf(toggleList(doc("• a\n• b"), { start: 0, end: 7 }, "number").document), "1. a\n2. b");
});

test("26.2-13: a numbered list continues the number above it", () => {
  assert.equal(textOf(toggleList(doc("1. a\nb"), { start: 6, end: 6 }, "number").document), "1. a\n2. b");
});

test("26.2-13: the style of the text stays and the marker takes the style of its line", () => {
  const styled: RichTextDocument = { runs: [{ text: "red", style: { color: "#B43632" } }] };
  assert.deepEqual(toggleList(styled, { start: 0, end: 0 }, "bullet").document, { runs: [{ text: "• red", style: { color: "#B43632" } }] });
});

test("26.2-13: Enter in an item adds the next item; Enter on an empty item ends the list; plain lines are left to the field", () => {
  const next = continueList(doc("9. a"), 4);
  assert.equal(next && textOf(next.document), "9. a\n10. ");
  assert.deepEqual(next?.selection, { start: 9, end: 9 });
  const bullet = continueList(doc("• a"), 3);
  assert.equal(bullet && textOf(bullet.document), "• a\n• ");
  const end = continueList(doc("• a\n• "), 6);
  assert.equal(end && textOf(end.document), "• a\n");
  assert.equal(continueList(doc("plain"), 3), null);
  assert.equal(continueList(doc("• a"), 1), null, "inside the marker");
});

test("26.2-13: Backspace right after the marker of an empty item removes it", () => {
  const out = removeEmptyMarker(doc("x\n• "), 4);
  assert.equal(out && textOf(out.document), "x\n");
  assert.equal(removeEmptyMarker(doc("• a"), 2), null, "the item has text");
});

test("26.2-13: the format panel has the two list buttons and the field continues and ends lists with Enter and Backspace", async () => {
  const { readFileSync } = await import("node:fs");
  const field = readFileSync(new URL("../components/portia-editor-rich-text.tsx", import.meta.url), "utf8");
  assert.ok(field.includes('aria-label="Списки"') && field.includes("• Список") && field.includes("1. Список"));
  // Owner 2026-11-25 (item 22): inside the row of ready styles, on its right end.
  const presets = field.slice(field.indexOf('<div className="format-presets'), field.indexOf('<div className="format-tabs'));
  assert.ok(presets.includes('<div className="format-lists" role="group" aria-label="Списки">'));
  const css = readFileSync(new URL("../app/portia.css", import.meta.url), "utf8");
  assert.ok(css.includes(".format-presets > .format-lists { display: flex; gap: 5px; margin-left: auto; }"));
  assert.ok(field.includes("continueList(currentDocument, selection.start)"), "Enter");
  assert.ok(field.includes("removeEmptyMarker(currentDocument, selection.start)"), "Backspace");
  assert.ok(field.includes("toggleList(documentRef.current, listSelection, kind)"), "the buttons");
});

test("26.2-13: a list item is drawn as a block with a hanging indent on the site, in the live mode and in the «Шаблон» file", async () => {
  const { readFileSync } = await import("node:fs");
  const card = readFileSync(new URL("../components/portia-virus-card.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../app/portia.css", import.meta.url), "utf8");
  const exporter = readFileSync(new URL("./portia-template-export.ts", import.meta.url), "utf8");
  assert.ok(card.includes('className="rich-list-item" data-list={marker[0].startsWith("•") ? "bullet" : "number"}'));
  assert.ok(css.includes(".rich-list-item { display: block; padding-left: 1.5em; text-indent: -1.5em; }"));
  assert.ok(exporter.includes('"rich-list-item"'), "the file carries the rule");
});
