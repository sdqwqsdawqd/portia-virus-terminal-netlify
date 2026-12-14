import assert from "node:assert/strict";
import test from "node:test";
import { linkPageApp, linkPageGroups, linkPagesOf, linkTargetPresent } from "./link-pages.ts";
import type { PortiaContent } from "./portia-content.ts";

// Owner 2026-12-14: the link picker — a tab per app, a search, the pages under their sections with the level each needs.

const draft = {
  infoSections: [
    { id: "i1", title: "Вирусы", body: "", level: 2, subsections: [{ id: "i1a", title: "Оболочка", blocks: [] }, { id: "i1b", title: "Капсид", level: 4, blocks: [] }] },
    { id: "i2", title: "Бактерии", body: "", subsections: [] },
  ],
  guideSections: [{ id: "g1", title: "Оружие", photo: "", level: 3, cards: [{ id: "c1", title: "Нож", cover: "", blocks: [] }, { id: "c2", title: "Огнемёт", cover: "", level: 5, blocks: [] }] }],
} as unknown as PortiaContent;

test("the pages carry their app, section and effective level (a child never below its section)", () => {
  const pages = linkPagesOf(draft);
  assert.deepEqual(pages.map((page) => [page.value, page.section, page.level, page.sub]), [
    ["info:i1", "01 Вирусы", 2, false],
    ["info:i1a", "01 Вирусы", 2, true],
    ["info:i1b", "01 Вирусы", 4, true],
    ["info:i2", "02 Бактерии", 1, false],
    ["guide:c1", "Оружие", 3, false],
    ["guide:c2", "Оружие", 5, false],
  ]);
});

test("the groups show one app, filtered by the page's or its section's title", () => {
  const pages = linkPagesOf(draft);
  assert.deepEqual(linkPageGroups(pages, "info", "").map((group) => [group.section, group.pages.length]), [["01 Вирусы", 3], ["02 Бактерии", 1]]);
  assert.deepEqual(linkPageGroups(pages, "info", "капс").flatMap((group) => group.pages.map((page) => page.value)), ["info:i1b"]);
  assert.deepEqual(linkPageGroups(pages, "guide", "оруж").flatMap((group) => group.pages.map((page) => page.value)), ["guide:c1", "guide:c2"]);
  assert.deepEqual(linkPageGroups(pages, "guide", "нет такого"), []);
});

test("the tab opens on the app of the link set; a link is drawn only when its page is in the reader's content", () => {
  assert.equal(linkPageApp("guide:c1"), "guide");
  assert.equal(linkPageApp(undefined), null);
  assert.equal(linkTargetPresent(draft, { kind: "info", id: "i1b" }), true);
  assert.equal(linkTargetPresent(draft, { kind: "guide", id: "c2" }), true);
  assert.equal(linkTargetPresent(draft, { kind: "info", id: "c1" }), false, "a card id is not an info page");
  assert.equal(linkTargetPresent(draft, { kind: "guide", id: "gone" }), false);
});
