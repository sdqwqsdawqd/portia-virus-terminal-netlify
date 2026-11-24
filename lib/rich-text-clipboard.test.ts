import assert from "node:assert/strict";
import test from "node:test";
import { clipboardStyleKeys, insertRuns, runsForClipboard, runsFromClipboard } from "./rich-text-clipboard.ts";
import type { RichTextDocument } from "./portia-content.ts";

const all = clipboardStyleKeys("guide");
const source: RichTextDocument = { runs: [{ text: "plain " }, { text: "RED", style: { color: "#b43632", fontWeight: 700 } }, { text: " end" }] };

// Owner 2026-11-24 (26.2-13, item 16): copy and paste keep the style where the field can show it.
test("26.2-13: the copied part keeps its style and comes back the same", () => {
  const raw = runsForClipboard(source, 4, 11);
  assert.deepEqual(runsFromClipboard(raw, all), [{ text: "n " }, { text: "RED", style: { color: "#b43632", fontWeight: 700 } }, { text: " e" }]);
});

test("26.2-13: unknown keys, foreign colours and sizes out of range are dropped or clamped; the text stays", () => {
  const raw = JSON.stringify({ v: 1, runs: [{ text: "x", style: { color: "red", fontSize: 400, fontWeight: 650, onclick: "alert(1)", backgroundColor: "#00FF00", backgroundOpacity: 7 } }] });
  assert.deepEqual(runsFromClipboard(raw, all), [{ text: "x", style: { fontSize: 48, backgroundColor: "#00ff00", backgroundOpacity: 1 } }]);
});

test("26.2-13: a field that shows no style gets the text only", () => {
  assert.deepEqual(clipboardStyleKeys("assistant"), []);
  assert.deepEqual(runsFromClipboard(runsForClipboard(source, 6, 9), clipboardStyleKeys("assistant")), [{ text: "RED" }]);
});

test("26.2-13: anything that is not our payload is refused (then plain text is pasted)", () => {
  for (const raw of ["", "plain text", "<b>x</b>", "{}", JSON.stringify({ v: 2, runs: [] }), JSON.stringify({ v: 1, runs: [{ text: 5 }] }), JSON.stringify({ v: 1, runs: "x" })]) {
    assert.equal(runsFromClipboard(raw, all), null, raw);
  }
});

test("26.2-13: insertRuns puts the runs in place of the selection and keeps the rest", () => {
  const target: RichTextDocument = { runs: [{ text: "ab", style: { fontWeight: 700 } }, { text: "cd" }] };
  const out = insertRuns(target, 1, 3, [{ text: "X", style: { color: "#b43632" } }]);
  assert.deepEqual(out.document, { runs: [{ text: "a", style: { fontWeight: 700 } }, { text: "X", style: { color: "#b43632" } }, { text: "d" }] });
  assert.equal(out.caret, 2);
});

test("26.2-13: the field writes our payload on copy and cut and reads it first on paste; HTML is never read", async () => {
  const { readFileSync } = await import("node:fs");
  const field = readFileSync(new URL("../components/portia-editor-rich-text.tsx", import.meta.url), "utf8");
  assert.ok(field.includes("event.clipboardData.setData(PORTIA_RUNS_TYPE, runsForClipboard(currentDocument, selection.start, selection.end));"), "copy");
  assert.ok(field.includes("event.clipboardData.setData(PORTIA_RUNS_TYPE, runsForClipboard(currentDocument, from, to));"), "cut");
  assert.ok(field.includes("runsFromClipboard(event.clipboardData.getData(PORTIA_RUNS_TYPE), clipboardStyleKeys(area))"), "paste");
  assert.doesNotMatch(field, /getData\("text\/html"\)/u);
});
