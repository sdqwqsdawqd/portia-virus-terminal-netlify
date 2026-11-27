import assert from "node:assert/strict";
import test from "node:test";
import { HOLD_SLOP_PX } from "./hold-gesture.ts";
import { DRAG_LIFT_PX, distanceToBox, dropPlaces, dropSlot, edgeScroll, moveTarget, sameLine } from "./drag-order.ts";

// A column of three rows 40px tall with 8px between them, and a grid of 3 tiles per line (100 x 80, 12px gaps), two lines.
const column = [0, 1, 2].map((index) => ({ left: 0, top: index * 48, width: 300, height: 40 }));
const grid = [0, 1, 2, 3, 4, 5].map((index) => ({ left: (index % 3) * 112, top: Math.floor(index / 3) * 92, width: 100, height: 80 }));

test("owner 2026-11-27 (batch 13): a row lifts after 4 px, so a click still clicks", () => {
  assert.equal(DRAG_LIFT_PX, 4);
  assert.equal(HOLD_SLOP_PX, DRAG_LIFT_PX, "the hold model lifts a mouse or a pen at the same distance");
});

test("drop slot: a column is split by the middle of the nearest row", () => {
  assert.equal(dropSlot(column, { x: 50, y: 5 })?.slot, 0, "upper half of the first row: before it");
  assert.equal(dropSlot(column, { x: 50, y: 30 })?.slot, 1, "lower half of the first row: after it");
  assert.deepEqual([dropSlot(column, { x: 50, y: 30 })?.nearest, dropSlot(column, { x: 50, y: 30 })?.before], [0, false], "the nearest row and the side");
  assert.equal(dropSlot(column, { x: 50, y: 44 })?.slot, 1, "in the gap under the first row");
  assert.equal(dropSlot(column, { x: 50, y: 500 })?.slot, 3, "far below: after the last");
  assert.equal(dropSlot(column, { x: 50, y: -80 })?.slot, 0, "far above: before the first");
  assert.equal(dropSlot(column, { x: 900, y: 60 })?.slot, 1, "beside the list counts too (upper half of the second row)");
  assert.equal(dropSlot([], { x: 0, y: 0 }), null);
});

// owner 2026-11-27 (batch 14): the line is 2 px thin (was 3 px with a glow).
test("drop slot: the line stands in the gap on the chosen side", () => {
  const before = dropSlot(column, { x: 50, y: 50 }, 8);
  assert.deepEqual(before?.marker, { left: 0, top: 48 - 4 - 1, width: 300, height: 2, horizontal: true });
  const after = dropSlot(column, { x: 50, y: 120 }, 8);
  assert.equal(after?.slot, 3);
  assert.equal(after?.marker.top, 136 + 4 - 1);
});

test("drop slot: tiles of a grid are split across, by their middle; the bar stands beside the tile", () => {
  assert.equal(dropSlot(grid, { x: 120, y: 40 })?.slot, 1, "left half of the second tile: before it");
  assert.equal(dropSlot(grid, { x: 190, y: 40 })?.slot, 2, "right half of the second tile: after it");
  assert.equal(dropSlot(grid, { x: 10, y: 130 })?.slot, 3, "left half of the first tile of the second line");
  assert.equal(dropSlot(grid, { x: 330, y: 130 })?.slot, 6, "right of the last tile: the end");
  const marker = dropSlot(grid, { x: 190, y: 40 }, 12)?.marker;
  assert.deepEqual(marker, { left: 212 + 6 - 1, top: 0, width: 2, height: 80, horizontal: false });
});

test("drop slot: a lone tile on its line is split down, like a row", () => {
  const lone = [{ left: 0, top: 0, width: 100, height: 80 }, { left: 0, top: 92, width: 100, height: 80 }];
  assert.equal(sameLine(lone[0], lone[1]), false);
  assert.equal(dropSlot(lone, { x: 90, y: 70 })?.slot, 1);
  assert.equal(dropSlot(lone, { x: 90, y: 10 })?.slot, 0);
});

test("drop slot: rows of two columns of one page are not tiles of one line", () => {
  const panel = [{ left: 0, top: 0, width: 300, height: 400 }, { left: 340, top: 0, width: 600, height: 120 }, { left: 340, top: 130, width: 600, height: 120 }];
  assert.equal(dropSlot(panel, { x: 400, y: 100 })?.marker.horizontal, false, "without lanes the side column reads as a neighbour on the line");
  const found = dropSlot(panel, { x: 400, y: 100 }, 8, ["side", "main", "main"]);
  assert.equal(found?.marker.horizontal, true);
  assert.deepEqual([found?.nearest, found?.before], [1, false], "after the first block of the main column");
});

test("move target: a drop on the row's own place, or right after it, moves nothing", () => {
  assert.equal(moveTarget(1, 1), null);
  assert.equal(moveTarget(1, 2), null);
  assert.equal(moveTarget(0, 3), 2, "after the last of three: the end");
  assert.equal(moveTarget(2, 0), 0);
  assert.equal(moveTarget(0, 2), 1);
  assert.equal(moveTarget(3, 1), 1);
});

test("the distance to a box is 0 inside and grows outside", () => {
  assert.equal(distanceToBox({ left: 0, top: 0, width: 10, height: 10 }, { x: 5, y: 5 }), 0);
  assert.equal(distanceToBox({ left: 0, top: 0, width: 10, height: 10 }, { x: 13, y: 14 }), 5);
});

test("edge scroll: still in the middle, faster the nearer the edge", () => {
  assert.equal(edgeScroll(300, 0, 600), 0);
  assert.ok(edgeScroll(10, 0, 600) < 0 && edgeScroll(590, 0, 600) > 0);
  assert.ok(edgeScroll(2, 0, 600) <= edgeScroll(40, 0, 600), "nearer the top scrolls up faster");
  assert.equal(edgeScroll(-50, 0, 600), -14, "capped");
});

test("owner 2026-11-27 (batch 13): the mutations of a virus are a list to drag; their formatted descriptions move with them", async () => {
  const { applyLiveMove } = await import("./live-edit.ts");
  const { emptyPortiaContent, portiaTextKey } = await import("./portia-content.ts");
  const draft = structuredClone(emptyPortiaContent);
  const mutation = (name: string) => ({ name, description: name, image: "" });
  draft.viruses = [{ ...structuredClone(draft.viruses[0] ?? {}), id: "v1", mutations: [mutation("A"), mutation("B"), mutation("C")] } as (typeof draft.viruses)[number]];
  draft.formattedText = { [portiaTextKey.mutation("v1", 0)]: { runs: [{ text: "A" }] }, [portiaTextKey.mutation("v1", 2)]: { runs: [{ text: "C" }] } };
  assert.equal(applyLiveMove(draft, { kind: "mutations", virusId: "v1" }, 0, 2), true);
  assert.deepEqual(draft.viruses[0].mutations.map((item) => item.name), ["B", "C", "A"]);
  assert.equal(draft.formattedText[portiaTextKey.mutation("v1", 0)], undefined, "B had no formatting");
  assert.deepEqual(draft.formattedText[portiaTextKey.mutation("v1", 1)], { runs: [{ text: "C" }] });
  assert.deepEqual(draft.formattedText[portiaTextKey.mutation("v1", 2)], { runs: [{ text: "A" }] });
  assert.equal(applyLiveMove(draft, { kind: "mutations", virusId: "nope" }, 0, 1), false);
});

// owner 2026-11-27 (batch 14): a dragged text is never shown a place among photos; a run of photos is one place for it.
test("drop places: a text sees a run of photos as one place, a photo sees each photo; lanes never mix", () => {
  const col = "column", run = "run", gallery = "gallery";
  const box = (top: number, left = 0, width = 300) => ({ left, top, width, height: 40 });
  // 0 text, 1-2 two photos side by side in a run, 3 text; a «Панель» gallery photo 4 in its own lane
  const rows = [
    { box: box(0), index: 0, lane: col, run: null },
    { box: box(50, 0, 140), index: 1, lane: run, run },
    { box: box(50, 160, 140), index: 2, lane: run, run },
    { box: box(100), index: 3, lane: col, run: null },
    { box: box(150), index: 4, lane: gallery, run: null },
  ];
  const runLane = () => col;
  const forText = dropPlaces(rows, { lane: col, run: null }, runLane);
  assert.deepEqual(forText.map((place) => [place.before, place.after]), [[0, 1], [1, 3], [3, 4]], "the run is one place: before 1 or after 2");
  assert.deepEqual(forText[1].box, { left: 0, top: 50, width: 300, height: 40 }, "its box covers the run");
  const forPhoto = dropPlaces(rows, { lane: run, run }, runLane);
  assert.deepEqual(forPhoto.map((place) => place.before), [0, 1, 2, 3], "a photo may go between photos and between texts, not into the gallery");
  assert.equal(forPhoto[1].lane, run, "photos of a run read as tiles of one line");
  const forGallery = dropPlaces(rows, { lane: gallery, run: null }, runLane);
  assert.deepEqual(forGallery.map((place) => place.before), [4], "a gallery photo stays among the gallery");
});
