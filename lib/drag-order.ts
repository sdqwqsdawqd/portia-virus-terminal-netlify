// Owner 2026-11-27 (batch 13, «чуть полегче двигать карточки и текст»): the pure geometry of a drag that reorders a list. The lifted row stays in its
// place (dimmed) while a copy follows the pointer; nothing moves until the drop, and the place it would land is shown as a line between rows (or
// beside a tile in a grid). Every list of the editor — tiles in grids, blocks, the contents, the archive — reads its drop from here, so the row
// lands exactly under the pointer. The DOM side lives in components/portia-editor-dossier.tsx (OrderDragHandle).

export type DragBox = { left: number; top: number; width: number; height: number };
export type DragPoint = { x: number; y: number };

/** The drop line: a thin bar between two rows (`horizontal`) or beside a tile of a grid (vertical). */
export type DropMarker = { left: number; top: number; width: number; height: number; horizontal: boolean };

/**
 * Where a drop would land: before or after the `nearest` row; `slot` is that place among the rows as given (0 = before the first, rows.length = after
 * the last). A list drawn in several places (a «Панель» card, a run of figures) reads the place from the nearest row's own index instead.
 */
export type DropSlot = { slot: number; nearest: number; before: boolean; marker: DropMarker };

/** How far a pressed mouse or pen moves before the row lifts (owner 2026-11-27: ~4 px, so a click still clicks). */
export const DRAG_LIFT_PX = 4;

const right = (box: DragBox) => box.left + box.width;
const bottom = (box: DragBox) => box.top + box.height;

/** True when two boxes stand side by side on one line (a grid of tiles): their heights overlap by more than half of the smaller one. */
export function sameLine(a: DragBox, b: DragBox): boolean {
  const overlap = Math.min(bottom(a), bottom(b)) - Math.max(a.top, b.top);
  return overlap > Math.min(a.height, b.height) / 2 && Math.abs(a.left - b.left) > 1;
}

/** The distance from a point to a box, 0 inside it. */
export function distanceToBox(box: DragBox, point: DragPoint): number {
  const dx = Math.max(box.left - point.x, 0, point.x - right(box));
  const dy = Math.max(box.top - point.y, 0, point.y - bottom(box));
  return Math.hypot(dx, dy);
}

/**
 * The place under the pointer among `rows` (in their order). The nearest row decides: a tile that has neighbours on its line is split by its middle
 * across (left half: before it), any other row by its middle down (upper half: before it). The marker stands in the gap on that side. `lanes` tells
 * which rows share a container: rows of two columns of a page (the «Панель» of a card) are never read as tiles of one line.
 */
export function dropSlot(rows: readonly DragBox[], point: DragPoint, gap = 6, lanes?: readonly unknown[]): DropSlot | null {
  if (!rows.length) return null;
  let nearest = 0;
  let best = Infinity;
  rows.forEach((box, index) => {
    const distance = distanceToBox(box, point);
    if (distance < best) { best = distance; nearest = index; }
  });
  const box = rows[nearest];
  const sideways = rows.some((other, index) => index !== nearest && (!lanes || lanes[index] === lanes[nearest]) && sameLine(box, other));
  const before = sideways ? point.x < box.left + box.width / 2 : point.y < box.top + box.height / 2;
  const slot = nearest + (before ? 0 : 1);
  return { slot, nearest, before, marker: edgeMarker(box, before, sideways, gap) };
}

/** Owner 2026-11-27 (batch 14, «индикатор слишком отвлекает»): the drop line is 2 px thin (it was 3 px with a glow), in the gap on the chosen side of `box`. */
export function edgeMarker(box: DragBox, before: boolean, sideways: boolean, gap = 6): DropMarker {
  const half = gap / 2;
  return sideways
    ? { left: (before ? box.left : right(box)) - (before ? half : -half) - 1, top: box.top, width: 2, height: box.height, horizontal: false }
    : { left: box.left, top: (before ? box.top : bottom(box)) - (before ? half : -half) - 1, width: box.width, height: 2, horizontal: true };
}


/**
 * Owner 2026-11-27 (batch 14, «при перетаскивании текста показываются места среди фото, куда текст не встанет»): the places a dragged row may be
 * shown among. A list of the live page can be drawn in several boxes («lanes»): the one column of an article, its runs of photos (a strip, a set of
 * figures), the gallery and the text column of the «Панель». A row only ever lands in its own lane: the drop is never shown where the page would
 * draw the row elsewhere (a text dropped between gallery photos stays in the text column). A row that is not a photo never lands inside a run of
 * photos (it would cut the run in two): a run is one place for it, before its first photo or after its last. A photo may join any run of its lane.
 * `rows` are in the list's order; `index` is a row's place in the list, `lane` the box it is drawn in, `run` the run of photos it stands in (or null).
 */
export type DropCandidate<L, R> = { box: DragBox; index: number; lane: L; run: R | null };
export type DropPlace<L> = { box: DragBox; before: number; after: number; lane: L };
export function dropPlaces<L, R>(rows: readonly DropCandidate<L, R>[], dragged: { lane: L; run: R | null }, runLane: (run: R) => L): DropPlace<L>[] {
  const places: DropPlace<L>[] = [];
  const runs = new Map<R, DropPlace<L>>();
  // a photo of a run counts in the lane its run stands in (the column of the article), so it may leave the run for another place of that column
  const own = dragged.run !== null ? runLane(dragged.run) : dragged.lane;
  for (const row of rows) {
    const lane = row.run !== null ? runLane(row.run) : row.lane;
    if (lane !== own) continue;
    if (row.run === null || dragged.run !== null) { places.push({ box: row.box, before: row.index, after: row.index + 1, lane: row.run !== null ? row.lane : lane }); continue; }
    const run = runs.get(row.run);
    if (!run) { const place = { box: { ...row.box }, before: row.index, after: row.index + 1, lane }; runs.set(row.run, place); places.push(place); continue; }
    const left = Math.min(run.box.left, row.box.left), top = Math.min(run.box.top, row.box.top);
    run.box = { left, top, width: Math.max(right(run.box), right(row.box)) - left, height: Math.max(bottom(run.box), bottom(row.box)) - top };
    run.before = Math.min(run.before, row.index);
    run.after = Math.max(run.after, row.index + 1);
  }
  return places;
}

/** The `to` of a move from `from` to the place `slot` (counted with the moved row still in the list); null when the row would stay where it is. */
export function moveTarget(from: number, slot: number): number | null {
  const to = slot > from ? slot - 1 : slot;
  return to === from ? null : to;
}

/** The speed of the edge scroll: 0 away from the edges, up to `max` px a frame within `zone` px of the top or the bottom of the scrolling box. */
export function edgeScroll(pointerY: number, top: number, bottomEdge: number, zone = 56, max = 14): number {
  if (pointerY < top + zone) return -Math.ceil(max * Math.min(1, (top + zone - pointerY) / zone));
  if (pointerY > bottomEdge - zone) return Math.ceil(max * Math.min(1, (pointerY - (bottomEdge - zone)) / zone));
  return 0;
}
