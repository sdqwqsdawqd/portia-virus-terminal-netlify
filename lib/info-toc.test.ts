import assert from "node:assert/strict";
import test from "node:test";
import { infoArticleToc } from "./info-toc.ts";
import type { InfoSection } from "./portia-content.ts";

const section = (body: string, subsections: { id: string; title: string }[]): InfoSection => ({ id: "s", title: "Раздел", body, subsections: subsections.map((item) => ({ ...item, blocks: [] })) });

// Owner 2026-11-22, item 11 («Информация», approved): a wide maximized window shows «В этой статье» — the subsections of the current section.
test("26.2-08: a section without subsections has no table of contents", () => {
  assert.equal(infoArticleToc(section("Текст", []), "s", 0), null);
});

test("26.2-08: a section with its own text lists «Обзор раздела» first, then the subsections; the current one is marked", () => {
  assert.deepEqual(infoArticleToc(section("Текст", [{ id: "a", title: "Первый" }, { id: "b", title: "" }]), "b", 2), [
    { id: "s", title: "Обзор раздела", number: "03", current: false },
    { id: "a", title: "Первый", number: "03.1", current: false },
    { id: "b", title: "БЕЗ НАЗВАНИЯ", number: "03.2", current: true },
  ]);
});

test("26.2-08: a section without its own text has no «Обзор раздела»; the section itself is current when no subsection is", () => {
  assert.deepEqual(infoArticleToc(section("  ", [{ id: "a", title: "Первый" }]), "s", 0), [{ id: "a", title: "Первый", number: "01.1", current: false }]);
});

test("26.2-08: the numbers follow the places of the full list (closed subsections keep their places)", () => {
  const positions = new Map([["a", 0], ["b", 2]]);
  const toc = infoArticleToc(section("", [{ id: "a", title: "А" }, { id: "b", title: "Б" }]), "a", 9, (id) => positions.get(id) ?? 0);
  assert.deepEqual(toc?.map((item) => item.number), ["10.1", "10.3"]);
});
