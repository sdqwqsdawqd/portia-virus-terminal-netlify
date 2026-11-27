import assert from "node:assert/strict";
import test from "node:test";
import { filterInfoIndex, infoPageLevels, levelChipText } from "./info-index-filter.ts";
import type { InfoSection } from "./portia-content.ts";

const sections = [
  { id: "s1", title: "Что такое вирусы?", body: "", level: 2, subsections: [
    { id: "u1", title: "Строение вируса", blocks: [{ id: "k1", type: "text", text: "Капсид и оболочка" }] },
    { id: "u2", title: "Жизненный цикл", level: 4, blocks: [{ id: "k2", type: "table", rows: [{ id: "r1", key: "Фаза", value: "Ёмкость" }] }] },
  ] },
  { id: "s2", title: "Классификация", body: "Классы и группы", subsections: [] },
] as unknown as InfoSection[];

test("owner 2026-11-27: the level chip says «все» or «N+», and a subsection is never below its section", () => {
  assert.equal(levelChipText(1), "все");
  assert.equal(levelChipText(3), "3+");
  const levels = infoPageLevels(sections[0]);
  assert.equal(levels.section, 2);
  assert.equal(levels.subsections.get("u1"), 2, "the section's level covers a subsection without its own");
  assert.equal(levels.subsections.get("u2"), 4);
});

test("owner 2026-11-27: the contents' search matches titles and texts, ё as е, a section with a matching subsection stays", () => {
  assert.equal(filterInfoIndex(sections, "  "), null, "no query: everything");
  assert.deepEqual([...filterInfoIndex(sections, "капсид")!].map(([id, subs]) => [id, [...subs]]), [["s1", ["u1"]]]);
  assert.deepEqual([...filterInfoIndex(sections, "емкость")!].map(([id, subs]) => [id, [...subs]]), [["s1", ["u2"]]], "a table cell, ё as е");
  assert.deepEqual([...filterInfoIndex(sections, "группы")!].map(([id, subs]) => [id, [...subs]]), [["s2", []]], "a section's body");
  assert.equal(filterInfoIndex(sections, "нет такого")!.size, 0);
});
