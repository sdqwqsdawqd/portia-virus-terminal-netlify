// Owner 2026-11-25 (item 1): «раскрывающийся список уходит за пределы экрана». One rule for every custom pop-up of the site and the editor
// (the live mode's popovers, the unsaved-changes details of an editor tab, the taskbar window preview): the pop-up opens where its CSS puts it;
// when it would leave the room — the visible screen, the window it belongs to and the box that clips it — it moves back inside: sideways by the
// overflow, vertically to the other side of its button when that side has the room, otherwise to the larger side with its height capped (it scrolls
// inside). Pure: rectangles in, a shift and a cap out; the hook in components/portia-popover-fit.ts measures and writes them.

export type FitRect = { left: number; top: number; right: number; bottom: number };
export type PopoverFit = { dx: number; dy: number; maxHeight?: number; maxWidth?: number };

/** The room kept between a pop-up and the edge of its room, and between a pop-up and its button. */
export const POPOVER_EDGE_PX = 8;
const MIN_HEIGHT = 96;

const finite = (value: number) => (Number.isFinite(value) ? value : 0);

/** The room: the intersection of the boxes (the screen, the window, the clipping box), less the edge. An empty intersection gives the screen. */
export function popoverRoom(boxes: readonly FitRect[], edge = POPOVER_EDGE_PX): FitRect {
  const [first, ...rest] = boxes;
  if (!first) return { left: 0, top: 0, right: 0, bottom: 0 };
  let room = { ...first };
  for (const box of rest) {
    const next = { left: Math.max(room.left, box.left), top: Math.max(room.top, box.top), right: Math.min(room.right, box.right), bottom: Math.min(room.bottom, box.bottom) };
    if (next.right - next.left > 2 * edge && next.bottom - next.top > 2 * edge) room = next;
  }
  return { left: room.left + edge, top: room.top + edge, right: room.right - edge, bottom: room.bottom - edge };
}

/** Where a pop-up drawn at `popup` (its own place, unshifted) goes so it stays inside `room`; `anchor` is its button (null: none). */
export function popoverFit(popup: FitRect, anchor: FitRect | null, room: FitRect, gap = 4): PopoverFit {
  const width = finite(popup.right - popup.left);
  const height = finite(popup.bottom - popup.top);
  const roomWidth = Math.max(0, room.right - room.left);
  const fit: PopoverFit = { dx: 0, dy: 0 };
  // Sideways: wider than the room → its left edge at the room's and its width capped; otherwise moved back by the overflow.
  if (width > roomWidth) { fit.dx = room.left - popup.left; fit.maxWidth = roomWidth; }
  else if (popup.right > room.right) fit.dx = room.right - popup.right;
  else if (popup.left < room.left) fit.dx = room.left - popup.left;
  if (popup.bottom <= room.bottom && popup.top >= room.top) return round(fit);
  // Without a button: moved back inside by the overflow, or put at the room's top with the height capped.
  if (!anchor) {
    if (height <= room.bottom - room.top) fit.dy = popup.bottom > room.bottom ? room.bottom - popup.bottom : room.top - popup.top;
    else { fit.dy = room.top - popup.top; fit.maxHeight = Math.max(MIN_HEIGHT, room.bottom - room.top); }
    return round(fit);
  }
  // Vertically: the side of the button the pop-up opened on, else the other one, else the larger one with the height capped.
  const below = room.bottom - anchor.bottom - gap;
  const above = anchor.top - gap - room.top;
  const opensDown = popup.top >= anchor.top;
  const place = (down: boolean, h: number) => (down ? anchor.bottom + gap : anchor.top - gap - h) - popup.top;
  if (opensDown ? height <= below : height > above && height <= below) fit.dy = place(true, height);
  else if (height <= above) fit.dy = place(false, height);
  else {
    const down = below >= above;
    const capped = Math.max(MIN_HEIGHT, down ? below : above);
    fit.maxHeight = capped;
    fit.dy = place(down, Math.min(height, capped));
  }
  return round(fit);
}

function round(fit: PopoverFit): PopoverFit {
  const out: PopoverFit = { dx: Math.round(fit.dx), dy: Math.round(fit.dy) };
  if (fit.maxHeight !== undefined) out.maxHeight = Math.floor(fit.maxHeight);
  if (fit.maxWidth !== undefined) out.maxWidth = Math.floor(fit.maxWidth);
  return out;
}
