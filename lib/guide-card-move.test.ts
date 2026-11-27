import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { guideDropIndex, moveGuideCardAcross } from "./guide-card-move.ts";
import type { PortiaContent } from "./portia-content.ts";

const card = (id: string) => ({ id, title: id, cover: "", blocks: [] }) as unknown as PortiaContent["guideSections"][number]["cards"][number];
const content = (): PortiaContent => ({ guideSections: [
  { id: "s1", title: "A", photo: "", cards: [card("a1"), card("a2"), card("a3")] },
  { id: "s2", title: "B", photo: "", cards: [card("b1"), card("b2")] },
  { id: "s3", title: "C", photo: "", cards: [] },
] } as unknown as PortiaContent);
const ids = (c: PortiaContent) => c.guideSections.map((section) => section.cards.map((item) => item.id).join(","));

test("owner 2026-11-26 (batch 11): a card dropped over a tile of a grid goes before it left of its middle, after it right of it", () => {
  const rect = { left: 100, top: 50, width: 200, height: 160 };
  assert.equal(guideDropIndex(2, rect, { x: 150, y: 200 }, true), 2);
  assert.equal(guideDropIndex(2, rect, { x: 250, y: 60 }, true), 3);
  // a list of rows reads the vertical middle
  assert.equal(guideDropIndex(0, rect, { x: 290, y: 100 }, false), 0);
  assert.equal(guideDropIndex(0, rect, { x: 110, y: 140 }, false), 1);
  assert.equal(guideDropIndex(Number.NaN, rect, { x: 110, y: 60 }, true), 0);
});

test("owner 2026-11-26 (batch 11): a card moves into another section at the drop place; the head of a section puts it at the end", () => {
  const c = content();
  assert.equal(moveGuideCardAcross(c, "a2", "s2", 1), true);
  assert.deepEqual(ids(c), ["a1,a3", "b1,a2,b2", ""]);
  assert.equal(moveGuideCardAcross(c, "b1", "s1", Number.MAX_SAFE_INTEGER), true);
  assert.deepEqual(ids(c), ["a1,a3,b1", "a2,b2", ""]);
  assert.equal(moveGuideCardAcross(c, "a1", "s3", 0), true, "an empty section takes the card");
  assert.deepEqual(ids(c), ["a3,b1", "a2,b2", "a1"]);
  assert.equal(moveGuideCardAcross(c, "a2", "s1", -4), true, "a place before the first is the first");
  assert.deepEqual(ids(c), ["a2,a3,b1", "b2", "a1"]);
});

test("owner 2026-11-26 (batch 11): the move is refused for its own section, an unknown card or section, and a full section", () => {
  const c = content();
  assert.equal(moveGuideCardAcross(c, "a1", "s1", 2), false);
  assert.equal(moveGuideCardAcross(c, "zz", "s2", 0), false);
  assert.equal(moveGuideCardAcross(c, "a1", "zz", 0), false);
  assert.equal(moveGuideCardAcross(c, "a1", "s2", 0, 2), false, "s2 holds the limit");
  assert.deepEqual(ids(c), ["a1,a2,a3", "b1,b2", ""]);
});

test("owner 2026-11-26 (batch 11): the live «Справочник» wires the drag between grids — the grids, the section heads and the move", () => {
  const live = readFileSync(new URL("../components/portia-editor-live.tsx", import.meta.url), "utf8");
  assert.match(live, /moveGuideCardAcross\(next, itemId, groupId, toIndex\)/);
  const page = readFileSync(new URL("../components/portia-desktop-documents.tsx", import.meta.url), "utf8");
  assert.match(page, /data-sort-group": "guide-cards", "data-group-id": section\.id/);
  assert.match(page, /"data-drop-group": section\.id/);
  const handle = readFileSync(new URL("../components/portia-editor-dossier.tsx", import.meta.url), "utf8");
  assert.match(handle, /document\.querySelectorAll<HTMLElement>\("\[data-drop-group\]"\)/);
  assert.match(handle, /:scope > :is\(\.nested-editor-head, \.guide-section-head\)/, "the head of a section takes a card (its end)");
  // owner 2026-11-27 (batch 13): the place in another grid is read by the shared geometry of every drag (lib/drag-order.ts), not by guideDropIndex.
  assert.match(handle, /dropSlot\(/);
});
