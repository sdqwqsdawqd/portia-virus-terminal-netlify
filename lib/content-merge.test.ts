// Owner 2026-12-08: two editors at once — their edits are merged record by record; only a record both changed differently asks.
import assert from "node:assert/strict";
import test from "node:test";
import { mergeContent } from "./content-merge.ts";

const base = {
  viruses: [{ id: "v1", name: "Морок", level: 1, logs: [{ id: "l1", text: "a" }] }, { id: "v2", name: "Арахна", level: 2, logs: [] }],
  infoSections: [{ id: "i1", title: "Что такое вирусы?" }],
  formattedText: { "a.b": "x" },
};
const copy = () => structuredClone(base);

test("different records of one section merge without a question", () => {
  const mine = copy(); mine.viruses[0].name = "Морок-2";
  const theirs = copy(); theirs.viruses[1].level = 4;
  const { merged, conflicts } = mergeContent(base, mine, theirs);
  assert.deepEqual(conflicts, []);
  assert.equal(merged.viruses[0].name, "Морок-2");
  assert.equal(merged.viruses[1].level, 4);
});

test("different fields of one record both stay; the same field changed differently is one conflict named by the record", () => {
  const mine = copy(); mine.viruses[0].name = "Морок-2"; mine.viruses[0].logs[0].text = "мой";
  const theirs = copy(); theirs.viruses[0].level = 3; theirs.viruses[0].logs[0].text = "их";
  const { merged, conflicts } = mergeContent(base, mine, theirs);
  assert.equal(merged.viruses[0].name, "Морок-2");
  assert.equal(merged.viruses[0].level, 3);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].key, "viruses/v1/logs/l1/text");
  assert.equal(conflicts[0].label, "l1");
  assert.equal(merged.viruses[0].logs[0].text, "мой", "no pick keeps mine");
  assert.equal(mergeContent(base, mine, theirs, { "viruses/v1/logs/l1/text": "theirs" }).merged.viruses[0].logs[0].text, "их");
});

test("added records of both sides stay in place; a record one side removed and the other left alone is gone", () => {
  const mine = copy(); mine.viruses.splice(1, 0, { id: "v3", name: "Новый", level: 1, logs: [] });
  const theirs = copy(); theirs.viruses.push({ id: "v4", name: "Их", level: 1, logs: [] }); theirs.infoSections = [];
  const { merged, conflicts } = mergeContent(base, mine, theirs);
  assert.deepEqual(conflicts, []);
  assert.deepEqual(merged.viruses.map((virus) => virus.id), ["v1", "v3", "v2", "v4"]);
  assert.deepEqual(merged.infoSections, []);
});

test("a record I edited and they removed is a conflict (no silent loss); my reorder alone is kept", () => {
  const mine = copy(); mine.viruses[1].name = "Арахна-2";
  const theirs = copy(); theirs.viruses.splice(1, 1);
  const result = mergeContent(base, mine, theirs);
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.conflicts[0].label, "Арахна-2");
  assert.equal(result.merged.viruses.length, 2, "kept until the editor says «их»");
  assert.equal(mergeContent(base, mine, theirs, { [result.conflicts[0].key]: "theirs" }).merged.viruses.length, 1);
  const reordered = copy(); reordered.viruses.reverse();
  assert.deepEqual(mergeContent(base, reordered, copy()).merged.viruses.map((virus) => virus.id), ["v2", "v1"]);
});

test("keyed text maps merge key by key", () => {
  const mine = copy(); (mine.formattedText as Record<string, string>)["c.d"] = "мой";
  const theirs = copy(); theirs.formattedText["a.b"] = "их";
  assert.deepEqual(mergeContent(base, mine, theirs).merged.formattedText, { "a.b": "их", "c.d": "мой" });
});
