import assert from "node:assert/strict";
import test from "node:test";
import { GUIDE_TILE_GAP_PX, GUIDE_TILE_MIN_PX, GUIDE_TILE_PHONE_PX, GUIDE_TILE_TITLE_LINES, guideTileColumns, guideTileTarget, guideTileTitleFit, guideTileTitleLines } from "./guide-tile.ts";

// Owner 2026-11-22, item 9 (variant Б «ступенями») supersedes OWN-01 (up to 5 a row): the wider the window, the smaller each tile and the more of them a row.
test("owner 2026-11-22 item 9: the tile target steps down with the window width: ≤ 900px — 190px, ≤ 1400px — 150px, wider — 122px", () => {
  assert.equal(guideTileTarget(521), 190);
  assert.equal(guideTileTarget(900), 190);
  assert.equal(guideTileTarget(901), 150);
  assert.equal(guideTileTarget(1400), 150);
  // Owner 2026-11-26 approved (item 6): the wide step grows with the window, round(min(240, max(170, window / 11))).
  assert.equal(guideTileTarget(1401), 170);
  assert.equal(guideTileTarget(1600), 170);
  assert.equal(guideTileTarget(1920), 175);
  assert.equal(guideTileTarget(2560), 233);
  assert.equal(guideTileTarget(4000), 240);
});

test("owner 2026-11-26 approved (item 6): a maximized wide window has tiles no smaller than a normal 820px «Справочник» window (~175px at 1920, ~233px+ at 2560)", () => {
  const tile = (windowWidth: number) => {
    const gridWidth = windowWidth - 64;
    const columns = guideTileColumns({ gridWidth, windowWidth });
    return (gridWidth - (columns - 1) * GUIDE_TILE_GAP_PX) / columns;
  };
  assert.ok(Math.abs(tile(1920) - 175) < 2, `1920: ${tile(1920)}`);
  assert.ok(tile(2560) >= 233 && tile(2560) < 240, `2560: ${tile(2560)}`);
  // every wide window has tiles of at least 158px (never the 106–122px of the old fixed step), from 1900px at least 172px
  for (let windowWidth = 1401; windowWidth <= 2560; windowWidth += 1) assert.ok(tile(windowWidth) >= (windowWidth >= 1900 ? 172 : 158), `${windowWidth}: ${tile(windowWidth).toFixed(1)}`);
});

test("owner 2026-11-22 item 9: the columns are round(grid width / target), at least 2; a phone window (≤ 520px) has 2", () => {
  // The owner's example: the grid is the window less its 32px margins.
  assert.equal(guideTileColumns({ gridWidth: 836, windowWidth: 900 }), 4);
  assert.equal(guideTileColumns({ gridWidth: 1336, windowWidth: 1400 }), 9);
  // Owner 2026-11-26 approved (item 6): wider than 1400px the columns count the gap, round((grid + 12) / (target + 12)).
  assert.equal(guideTileColumns({ gridWidth: 1536, windowWidth: 1600 }), 9);
  assert.equal(guideTileColumns({ gridWidth: 1856, windowWidth: 1920 }), 10);
  assert.equal(guideTileColumns({ gridWidth: 2496, windowWidth: 2560 }), 10);
  assert.equal(guideTileColumns({ gridWidth: 536, windowWidth: 600 }), 3);
  assert.equal(guideTileColumns({ gridWidth: 368, windowWidth: 400 }), 2);
  assert.equal(guideTileColumns({ gridWidth: 1800, windowWidth: 520 }), 2, "a phone window is 2 a row, whatever the grid");
  for (const gridWidth of [0, -10, Number.NaN]) assert.equal(guideTileColumns({ gridWidth, windowWidth: 1600 }), 2, String(gridWidth));
  assert.equal(guideTileColumns({ gridWidth: 1536, windowWidth: Number.NaN }), 2, "an unknown window falls back to 2");
});

test("owner 2026-11-22 item 9: the columns are a whole number of 2 or more for any input (T-26.2-13)", () => {
  for (let windowWidth = 300; windowWidth <= 2600; windowWidth += 37) {
    for (const gridWidth of [0, windowWidth - 64, windowWidth / 2, windowWidth * 3]) {
      const columns = guideTileColumns({ gridWidth, windowWidth });
      assert.ok(Number.isInteger(columns) && columns >= 2, `${windowWidth}/${gridWidth}: ${columns}`);
    }
  }
});

test("owner 2026-11-21 item 23: the title field of every tile is three lines high, always", () => {
  assert.equal(GUIDE_TILE_TITLE_LINES, 3);
});

// Owner 2026-11-22, item 9: the narrowest tile is the one the stepped grid itself gives, not the 132px minimum of the old grid.
test("owner 2026-11-22 item 9: GUIDE_TILE_MIN_PX is the narrowest tile the stepped grid gives for windows of 521–2560px (the grid is the window less 64px, a 12px gap)", () => {
  let narrowest = Number.POSITIVE_INFINITY;
  for (let windowWidth = GUIDE_TILE_PHONE_PX + 1; windowWidth <= 2560; windowWidth += 1) {
    const gridWidth = windowWidth - 64;
    const columns = guideTileColumns({ gridWidth, windowWidth });
    const tile = (gridWidth - (columns - 1) * GUIDE_TILE_GAP_PX) / columns;
    assert.ok(tile >= GUIDE_TILE_MIN_PX, `${windowWidth}px: ${columns} tiles of ${tile.toFixed(1)}px`);
    narrowest = Math.min(narrowest, tile);
  }
  assert.ok(narrowest < GUIDE_TILE_MIN_PX + 1, `the minimum is tight: ${narrowest.toFixed(2)}px`);
  assert.equal(GUIDE_TILE_MIN_PX, 129, "owner 2026-11-26 approved (item 6): the narrowest is now the 150px step's (a 1039px window)");
});

// The estimate is monospace-like, as classification-fit does it: characters a line = text width / (font size * 0.55), on the narrowest tile
// (GUIDE_TILE_MIN_PX, 129px since owner 2026-11-26): 16 characters at 13px, 17 at 12px, 19 at 11px.
test("guideTileTitleLines: a greedy wrap on the narrowest tile; a long word is broken, and starts a line of its own", () => {
  assert.equal(guideTileTitleLines("", "regular"), 1);
  assert.equal(guideTileTitleLines("Glock 13", "regular"), 1);
  assert.equal(guideTileTitleLines("a".repeat(16), "regular"), 1, "16 characters fill the 13px line exactly");
  assert.equal(guideTileTitleLines("a".repeat(17), "regular"), 2);
  assert.equal(guideTileTitleLines("abc " + "d".repeat(16), "regular"), 2, "the word that does not fit goes to the next line whole");
  assert.equal(guideTileTitleLines("a".repeat(48), "regular"), 3);
  assert.equal(guideTileTitleLines("a".repeat(49), "regular"), 4);
  assert.equal(guideTileTitleLines("a".repeat(57), "smaller"), 3);
  assert.ok(guideTileTitleLines("a".repeat(48), "smaller") <= guideTileTitleLines("a".repeat(48), "regular"), "a smaller size never needs more lines");
});

test("guideTileTitleFit: a title that is at most two lines at 13px keeps the regular size", () => {
  assert.equal(guideTileTitleFit("Glock 13"), "regular");
  assert.equal(guideTileTitleFit(""), "regular");
  assert.equal(guideTileTitleFit("   "), "regular");
  assert.equal(guideTileTitleFit("a".repeat(32)), "regular", "two full lines");
  assert.equal(guideTileTitleFit("a".repeat(33)), "small", "the third line is needed, so the font shrinks first");
  assert.equal(guideTileTitleFit("  Glock 13  "), "regular", "spaces at the edges do not count");
});

test("guideTileTitleFit: a title that needs a third line at 13px, but only three at 12px, gets the small size; the rest the smallest", () => {
  assert.equal(guideTileTitleFit("a".repeat(51)), "small", "three full lines at 12px");
  assert.equal(guideTileTitleFit("a".repeat(52)), "smaller");
  assert.equal(guideTileTitleFit("слово ".repeat(30)), "smaller");
});

// Owner 2026-11-22, item 9: the tiles are narrower (105px at least instead of 132px), so the guarantee is 41 characters of words (45 unbroken) instead of 54 (57).
// Owner 2026-11-26 approved (item 6): the narrowest tile is 129px again, so the guarantee is 56 characters of words (57 unbroken).
test("owner 2026-11-21 item 23: a title of up to 56 characters fits three lines at its own size on the narrowest tile (57 unbroken ones too); longer is the last resort, the third line is cut", () => {
  const family = { regular: 13, small: 12, smaller: 11 } as const;
  const words = ["Газ", "Контейнеры", "и", "баллоны", "Противогаз", "ГП-7", "Защита", "органов", "дыхания"];
  for (let length = 1; length <= 70; length += 1) {
    // a deterministic title of exactly `length` characters: the words in turn, cut to length
    let title = "";
    for (let i = 0; title.length < length; i += 1) title += (title ? " " : "") + words[i % words.length];
    title = title.slice(0, length).trim();
    const fit = guideTileTitleFit(title);
    assert.ok(fit in family);
    assert.ok(guideTileTitleLines(title, fit) <= GUIDE_TILE_TITLE_LINES || title.length > 56, `${length}: "${title}" is ${guideTileTitleLines(title, fit)} lines at ${family[fit]}px`);
  }
  assert.equal(guideTileTitleFit("a".repeat(57)), "smaller");
  assert.equal(guideTileTitleLines("a".repeat(57), "smaller"), 3);
  assert.equal(guideTileTitleLines("a".repeat(58), "smaller"), 4, "the last resort begins right after");
});

test("guideTileTitleFit returns only one of three literals (T-26.1-01)", () => {
  const allowed = new Set(["regular", "small", "smaller"]);
  for (const title of ["", "x", "<script>alert(1)</script>", "\"onload=\"x", "я".repeat(400), "слово ".repeat(30)]) {
    assert.ok(allowed.has(guideTileTitleFit(title)), title.slice(0, 20));
  }
});
