import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { popoverFit, popoverRoom } from "./popover-fit.ts";

// Owner 2026-11-25 (item 1): «раскрывающийся список уходит за пределы экрана» — one rule keeps every custom pop-up inside its room.
const rect = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height });
const room = popoverRoom([rect(0, 0, 1600, 900), rect(0, 44, 1600, 812)]);

test("owner 2026-11-25 item 1: the room is the screen ∩ the window ∩ the clipping box, less 8px; a box that leaves nothing is skipped", () => {
  assert.deepEqual(room, { left: 8, top: 52, right: 1592, bottom: 848 });
  assert.deepEqual(popoverRoom([rect(0, 0, 400, 400), rect(500, 500, 10, 10)]), { left: 8, top: 8, right: 392, bottom: 392 });
});

test("owner 2026-11-25 item 1: a pop-up inside its room stays where its CSS put it", () => {
  assert.deepEqual(popoverFit(rect(100, 140, 300, 200), rect(100, 100, 80, 36), room), { dx: 0, dy: 0 });
});

test("owner 2026-11-25 item 1: past the right edge it moves left by the overflow; wider than the room it takes the room's width", () => {
  assert.deepEqual(popoverFit(rect(1358, 300, 640, 153), rect(1358, 260, 80, 36), room), { dx: -406, dy: 0 });
  assert.deepEqual(popoverFit(rect(-20, 300, 100, 50), null, room), { dx: 28, dy: 0 });
  assert.deepEqual(popoverFit(rect(100, 300, 2000, 50), null, room), { dx: -92, dy: 0, maxWidth: 1584 });
});

test("owner 2026-11-25 item 1: past the bottom it flips above its button when that side has the room, else it takes the larger side, capped", () => {
  // the button at 700..736, the pop-up below it: 153px do not fit under it (848 - 740), they fit above
  assert.deepEqual(popoverFit(rect(400, 740, 300, 153), rect(400, 700, 80, 36), room), { dx: 0, dy: -197 });
  // 824px fit on neither side of a button at 400..436: the larger side (below, 408px) with the height capped
  const tall = popoverFit(rect(400, 440, 300, 824), rect(400, 400, 80, 36), room);
  assert.equal(tall.maxHeight, 408);
  assert.equal(tall.dy, 0);
  // no button: moved up to fit, or capped to the room
  assert.deepEqual(popoverFit(rect(10, 800, 100, 100), null, room), { dx: 0, dy: -52 });
  assert.equal(popoverFit(rect(10, 100, 100, 2000), null, room).maxHeight, 796);
});

test("owner 2026-11-25 item 1: every result is whole numbers, whatever the input", () => {
  for (const popup of [rect(0.4, 0.6, 333.3, 777.7), rect(Number.NaN, 0, 10, 10), rect(1590.2, 847.9, 50.5, 50.5)]) {
    const fit = popoverFit(popup, rect(5.5, 5.5, 10.1, 10.1), room);
    for (const value of Object.values(fit)) assert.ok(Number.isInteger(value), JSON.stringify(fit));
  }
});

test("owner 2026-11-25 item 1: the live mode's popovers and the unsaved details of a tab use the shared hook", () => {
  const live = readFileSync(new URL("../components/portia-editor-live.tsx", import.meta.url), "utf8");
  // Owner 2026-11-26 (batch 11): LivePopover is the editor's one PopoverPanel (also the picture control's panel), which uses the hook.
  assert.match(live, /function LivePopover\([^]*?<PopoverPanel /);
  const dossier = readFileSync(new URL("../components/portia-editor-dossier.tsx", import.meta.url), "utf8");
  assert.match(dossier, /export function PopoverPanel\([^]*?usePopoverFit\(ref, true\);/);
  const shell = readFileSync(new URL("../components/portia-editor-tab-shell.tsx", import.meta.url), "utf8");
  assert.match(shell, /usePopoverFit\(detailsRef, open\);/);
  assert.match(shell, /className="etab-unsaved-details" ref=\{detailsRef\}/);
  const hook = readFileSync(new URL("../components/portia-popover-fit.ts", import.meta.url), "utf8");
  assert.match(hook, /popup\.closest\("\.app-window"\)/, "the window the pop-up belongs to is part of its room");
  assert.match(hook, /new ResizeObserver/);
});

test("owner 2026-11-26: a sticky bar above the pop-up's place takes the top of the room, so a pop-up that turns upward stays under the bar", () => {
  // The editor's sticky bar ends at 253; the clipping box starts at 90. A photo's button at 639..660 with no room below.
  const room = popoverRoom([{ left: 0, top: 0, right: 1600, bottom: 950 }, { left: 0, top: 90, right: 1600, bottom: 906 }, { left: -Infinity, top: 253, right: Infinity, bottom: Infinity }]);
  assert.equal(room.top, 261);
  const fit = popoverFit({ left: 66, top: 664, right: 706, bottom: 664 + 537 }, { left: 66, top: 639, right: 160, bottom: 660 }, room);
  const top = 664 + fit.dy;
  assert.ok(top >= room.top, `the pop-up starts under the bar (${top})`);
  assert.ok(fit.maxHeight !== undefined, "it is capped and scrolls instead of going under the bar");
  const hook = readFileSync(new URL("../components/portia-popover-fit.ts", import.meta.url), "utf8");
  assert.match(hook, /previousElementSibling[^]*?position !== "sticky"/, "the hook counts the sticky bars before the pop-up's place");
});
