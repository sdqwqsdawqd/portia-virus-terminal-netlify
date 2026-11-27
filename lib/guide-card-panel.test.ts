import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

// Owner 2026-11-25 (layout by a UI review): photos that follow each other form one strip; the lead frame is never wider than its own pixels allow.
test("26.2-14: guideBlockRuns groups photos that follow each other and keeps every other block alone, in order", async () => {
  const { guideBlockRuns } = await import("./guide-card-panel.ts");
  assert.deepEqual(guideBlockRuns([text("a"), photo("p1"), photo("p2"), text("b"), photo("e", " "), photo("p3")]), [
    { kind: "block", id: "a" },
    { kind: "photos", ids: ["p1", "p2"] },
    { kind: "block", id: "b" },
    { kind: "block", id: "e" },
    { kind: "photos", ids: ["p3"] },
  ]);
});

test("26.2-14: guideLeadMaxWidth never lets the 16:10 cut grow past the picture's own pixels", async () => {
  const { guideLeadMaxWidth } = await import("./guide-card-panel.ts");
  assert.equal(guideLeadMaxWidth({ width: 1600, height: 1000 }), 1600);
  assert.equal(guideLeadMaxWidth({ width: 400, height: 300 }), 400);
  assert.equal(guideLeadMaxWidth({ width: 800, height: 400 }, 200), 320);
  assert.equal(guideLeadMaxWidth({ width: 400, height: 300 }, 50), 400, "a zoom under 100 counts as 100");
  assert.equal(guideLeadMaxWidth({ width: 0, height: 10 }), undefined);
});

test("owner 2026-11-25: «Информация» blocks group into the same runs — photos in a row form one strip, an empty photo only in the live mode", async () => {
  const { guideBlockRuns } = await import("./guide-card-panel.ts");
  const blocks = [
    { id: "t", type: "text" },
    { id: "p1", type: "photo", url: "https://x/1.png" },
    { id: "p2", type: "photo", url: "https://x/2.png" },
    { id: "v", type: "video" },
    { id: "p3", type: "photo", url: " " },
  ];
  assert.deepEqual(guideBlockRuns(blocks), [{ kind: "block", id: "t" }, { kind: "photos", ids: ["p1", "p2"] }, { kind: "block", id: "v" }, { kind: "block", id: "p3" }]);
  assert.deepEqual(guideBlockRuns(blocks, true), [{ kind: "block", id: "t" }, { kind: "photos", ids: ["p1", "p2"] }, { kind: "block", id: "v" }, { kind: "photos", ids: ["p3"] }]);
});

// owner 2026-11-25 (second request): Info photo runs are article figures (lib/info-figures.ts), no longer the guide's strip.
test("owner 2026-11-25: the Info article draws photo runs as article figures with the blurred fill and the viewer; the live mode has neither", () => {
  const info = readFileSync(new URL("../components/portia-desktop-info.tsx", import.meta.url), "utf8").replace(/\r/g, "");
  // owner 2026-11-26 (batch 9): one list draws the blocks of a subsection and of a section's own page
  assert.ok(info.includes("const runs = guideBlockRuns(blocks, Boolean(live));"));
  assert.ok(info.includes("const blocks = subsection ? subsection.blocks : section.blocks ?? [];"));
  assert.ok(info.includes('className="info-figures"'));
  assert.ok(info.includes("infoFigureCells(run.ids.length)"));
  assert.ok(info.includes("<GuidePhotoViewer items={viewItems}"));
  assert.ok(info.includes('className="guide-photo-blur"'));
  const photo = info.slice(info.indexOf("function InfoPhoto("));
  const liveBranch = photo.slice(photo.indexOf("if (live) return"), photo.indexOf("if (!picture) return null;"));
  assert.ok(!liveBranch.includes("guide-photo-open") && !liveBranch.includes("guide-photo-blur"));
});

// Owner 2026-11-25 (item 3): the card's own picture and the photos added inside it are not one shared gallery.
test("owner 2026-11-25 item 3: the lead opens alone, an added photo walks only through the added photos", async () => {
  const { guideViewGroup } = await import("./guide-card-panel.ts");
  const items = [{ key: "cover" }, { key: "p1" }, { key: "p2" }, { key: "p3" }];
  assert.deepEqual(guideViewGroup(items, "cover", "cover"), { items: [{ key: "cover" }], index: 0 });
  assert.deepEqual(guideViewGroup(items, "cover", "p2"), { items: [{ key: "p1" }, { key: "p2" }, { key: "p3" }], index: 1 });
  // a lead photo block (no cover) is its own group too
  assert.deepEqual(guideViewGroup(items.slice(1), "p1", "p1"), { items: [{ key: "p1" }], index: 0 });
  assert.deepEqual(guideViewGroup(items.slice(1), "p1", "p3").items.map((item) => item.key), ["p2", "p3"]);
  // no «Панель» (a normal window, a phone): every photo is the added group
  assert.deepEqual(guideViewGroup(items.slice(1), null, "p2"), { items: items.slice(1), index: 1 });
  assert.equal(guideViewGroup(items, "cover", "missing").index, -1);
  const documents = readFileSync(new URL("../components/portia-desktop-documents.tsx", import.meta.url), "utf8").replace(/\r/g, "");
  assert.ok(documents.includes("<GuidePhotoViewer items={viewGroup}"), "the viewer gets the group, not every picture of the card");
  assert.ok(documents.includes("guideViewGroup(viewItems, leadKey, viewing.key).items"));
});

// Owner 2026-11-25 (item 2): the editor's «Видимая часть» of an «Информация» photo is a frame of the picture's own proportions (box "natural");
// the site drew the same framing covering its 16:9 / 3:2 / 4:3 cell, so another part, enlarged otherwise. Now the site draws the editor's frame.
test("owner 2026-11-25 item 2: a framed «Информация» photo is the editor's natural frame, contained in its cell", async () => {
  const { infoFrameRatio } = await import("./info-figures.ts");
  assert.equal(infoFrameRatio({ width: 1600, height: 1000 }), "1600 / 1000");
  for (const size of [{ width: 0, height: 10 }, { width: Number.NaN, height: 10 }, { width: 10, height: -1 }, { width: Infinity, height: 1 }]) assert.equal(infoFrameRatio(size), null);
  const info = readFileSync(new URL("../components/portia-desktop-info.tsx", import.meta.url), "utf8").replace(/\r/g, "");
  assert.ok(info.includes('<span className="info-figure-frame" data-ratio={natural ? "natural" : undefined}'));
  // owner 2026-11-27 (batch 14): the same measure also gives a lone («single») photo its own size.
  assert.ok(info.includes("const measure = framed || cell === \"single\" ? (size: { width: number; height: number }) => { setNatural(infoFrameRatio(size));") && info.includes("onNaturalSize={measure}"));
  // Owner 2026-11-26: the form of «Информация» is gone; the photo is changed on the page, whose popover takes the natural frame of its place.
  const seam = readFileSync(new URL("../components/portia-editor-live.tsx", import.meta.url), "utf8");
  assert.match(seam, /"info-photo-url": "natural"/, "the editor's frame of an Info photo is the natural one");
  const css = readFileSync(new URL("../app/portia.css", import.meta.url), "utf8");
  assert.match(css, /\.info-figure-frame \{[^}]*aspect-ratio: var\(--portia-image-ratio, 4 \/ 3\);[^}]*container-type: size;/);
  assert.match(css, /\.info-figure-frame\[data-ratio="natural"\] > \.portia-image\.is-loaded:not\(\.guide-photo-blur\) \{ width: min\(100cqw, 100cqh \* \(var\(--info-natural-ratio\)\)\); height: auto; aspect-ratio: var\(--info-natural-ratio\) !important; \}/);
});
