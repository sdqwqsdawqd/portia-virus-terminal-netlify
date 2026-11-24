import assert from "node:assert/strict";
import test from "node:test";
import { guideCardPanel } from "./guide-card-panel.ts";
import type { GuideBlock, GuideCard } from "./portia-content.ts";

const card = (cover: string, blocks: GuideBlock[]): GuideCard => ({ id: "c", title: "Карточка", cover, blocks });
const text = (id: string): GuideBlock => ({ id, type: "text", text: "текст" });
const photo = (id: string, url = "https://example.test/p.jpg"): GuideBlock => ({ id, type: "photo", url, caption: "" });
const cards = (id: string): GuideBlock => ({ id, type: "cards", cardIds: ["x"] });

// Owner 2026-11-22, items 10-11 (variant 3 «Панель»): one rule for every card in a wide maximized window.
test("26.2-07: a card with a cover leads with the cover; the «Карточки» blocks go to the side, the rest stays in order", () => {
  assert.deepEqual(guideCardPanel(card("https://example.test/c.jpg", [text("a"), cards("k"), photo("p"), text("b")])), {
    lead: { kind: "cover" },
    side: ["k"],
    gallery: ["p"],
    main: ["a", "b"],
  });
});

test("26.2-07: without a cover the first photo with an address leads and is not repeated on the right; the second photo stays", () => {
  assert.deepEqual(guideCardPanel(card("", [text("a"), photo("empty", " "), photo("p1"), text("b"), photo("p2")])), {
    lead: { kind: "photo", blockId: "p1" },
    side: [],
    gallery: ["p2"],
    main: ["a", "empty", "b"],
  });
});

test("26.2-07: a card without pictures is one column: no lead, no side, the «Карточки» block keeps its place", () => {
  assert.deepEqual(guideCardPanel(card("  ", [text("a"), cards("k"), text("b")])), { lead: null, side: [], gallery: [], main: ["a", "k", "b"] });
});

test("26.2-07: an empty card is one column with nothing in it", () => {
  assert.deepEqual(guideCardPanel(card("", [])), { lead: null, side: [], gallery: [], main: [] });
});
