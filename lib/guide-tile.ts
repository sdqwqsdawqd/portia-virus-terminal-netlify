// «Справочник» tiles (owner 2026-11-20, OWN-01): up to 5 tiles a row, and a long title gets a smaller size instead of an ellipsis.
// Owner 2026-11-21, item 23: all tiles are ONE size (with a cover and without), so the title field has a fixed height of GUIDE_TILE_TITLE_LINES lines
// and a tile never grows. A long title shrinks its font first (the three tiers below); the third line is cut only as the last resort, and the full
// title stays in the tile's `title` and in the button's name.
// The rule is one pure function: the CSS only reads the data-title-fit attribute it produces.
// Owner 2026-11-22, item 9 (variant Б «ступенями») supersedes OWN-01 (up to 5 tiles a row): the tile target steps down with the width of the window
// (≤ 900px — 190px, ≤ 1400px — 150px, wider — 122px; owner 2026-11-26: wider grows, see guideTileTarget), the columns are round(grid width / target) and at least 2, and a phone window (≤ 520px) has 2.
// The CSS reads the number from --guide-cols (repeat(N, minmax(0, 1fr))), so a row always reaches the right edge. The window is not a size
// container (that would move its fixed layers), so the columns are counted here and set by an observer in components/portia-desktop-documents.tsx.

export const GUIDE_TILE_TITLE_LINES = 3;
export const GUIDE_TILE_GAP_PX = 12; // the gap of .guide-grid
export const GUIDE_TILE_PHONE_PX = 520;
const MIN_COLUMNS = 2;

// Owner 2026-11-26 approved (item 6): in a maximized wide window the tiles must not get smaller than in a normal one, so the wide step (> 1400px)
// is no longer a fixed 122px but grows with the window: round(min(240, max(170, window / 11))) — 175px at 1920, 233px at 2560. In that step the
// columns count the gap too (round((grid + gap) / (target + gap))), so a drawn tile is close to its target (1920: 10 tiles of 174.8px, 2560: 10 of
// 238.8px) instead of losing a gap's share. The band framing of the sections (D-67, an 820px window) does not read the tiles and stays as it was.
export const GUIDE_TILE_WIDE_FROM_PX = 1400;

/** The tile width a window aims at: two fixed steps by the window width, then a step that grows with a wide window. */
export function guideTileTarget(windowWidth: number): number {
  if (windowWidth <= 900) return 190;
  if (windowWidth <= GUIDE_TILE_WIDE_FROM_PX) return 150;
  return Math.round(Math.min(240, Math.max(170, windowWidth / 11)));
}

/** The columns of a tile grid: 2 on a phone window, otherwise round(grid width / target), never fewer than 2. Any odd input gives 2. */
export function guideTileColumns({ gridWidth, windowWidth }: { gridWidth: number; windowWidth: number }): number {
  if (!Number.isFinite(gridWidth) || !Number.isFinite(windowWidth) || gridWidth <= 0 || windowWidth <= GUIDE_TILE_PHONE_PX) return MIN_COLUMNS;
  const target = guideTileTarget(windowWidth);
  const columns = windowWidth > GUIDE_TILE_WIDE_FROM_PX ? Math.round((gridWidth + GUIDE_TILE_GAP_PX) / (target + GUIDE_TILE_GAP_PX)) : Math.round(gridWidth / target);
  return Math.max(MIN_COLUMNS, columns);
}

export type GuideTileTitleFit = "regular" | "small" | "smaller";

// The estimate is made on the narrowest tile of a PC, as classification-fit does it: a monospace-like width, characters a line = text width /
// (font size * 0.55). The sizes are the CSS tiers of .guide-tile-title (13px, 12px, 11px).
// Owner 2026-11-22, item 9: the narrowest tile is the one the stepped grid gives (was 132px, the minimum of the old grid): over windows of
// 521–2560px, the grid being the window less its 32px margins, the least is 105.9px (a 1467px window: 12 tiles of a 1403px grid), so 105px.
// Owner 2026-11-26 approved (item 6): the wide step grows, so the narrowest tile is now the 150px step's: 129px (a 1039px window: 7 tiles of a
// 975px grid). lib/guide-tile.test.ts proves it by trying every width.
export const GUIDE_TILE_MIN_PX = 129;
const TILE_BORDER_PX = 2;
const TILE_TEXT_PADDING_PX = 6; // each side; the same in .guide-tile-title
const GLYPH_WIDTH = 0.55;
const FONT_PX: Readonly<Record<GuideTileTitleFit, number>> = { regular: 13, small: 12, smaller: 11 };
// The regular size is kept while the title needs at most two lines: three full lines at 13px read as a block, so the font shrinks first.
const REGULAR_MAX_LINES = 2;

/** The lines a title needs at a tier's size on the narrowest tile: a greedy wrap, a word longer than a line is broken and starts a line of its own. */
export function guideTileTitleLines(title: string, fit: GuideTileTitleFit): number {
  const perLine = Math.max(1, Math.floor((GUIDE_TILE_MIN_PX - TILE_BORDER_PX - 2 * TILE_TEXT_PADDING_PX) / (FONT_PX[fit] * GLYPH_WIDTH)));
  let lines = 1;
  let used = 0;
  for (const word of title.trim().split(/\s+/u).filter(Boolean)) {
    if (word.length > perLine) {
      if (used > 0) lines += 1;
      const parts = Math.ceil(word.length / perLine);
      lines += parts - 1;
      used = word.length - (parts - 1) * perLine;
    } else if (used === 0) {
      used = word.length;
    } else if (used + 1 + word.length <= perLine) {
      used += 1 + word.length;
    } else {
      lines += 1;
      used = word.length;
    }
  }
  return lines;
}

export function guideTileTitleFit(title: string): GuideTileTitleFit {
  if (guideTileTitleLines(title, "regular") <= REGULAR_MAX_LINES) return "regular";
  if (guideTileTitleLines(title, "small") <= GUIDE_TILE_TITLE_LINES) return "small";
  return "smaller";
}
