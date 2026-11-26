// Owner 2026-11-26 (batch 11): a «Справочник» card is dragged from one section's grid into another's. Pure helpers, no DOM: where the card lands
// among the target grid's tiles, and the move itself with the section limit. The drag gesture (components/portia-editor-dossier.tsx,
// OrderDragHandle) measures the tile under the pointer and calls these; the keyboard way stays the card page's «Раздел карточки ▾».
import { MAX_SUBSECTIONS } from "./content-limits.ts";
import type { PortiaContent } from "./portia-content.ts";

export type DropRect = { left: number; top: number; width: number; height: number };

/**
 * The index the dragged card takes when it is let go over the tile at `rowIndex` (its rectangle `rect`). Tiles that stand side by side (a grid of
 * columns) are read by the pointer's side: right of the tile's middle puts the card after it; a list of rows is read top/bottom the same way.
 */
export function guideDropIndex(rowIndex: number, rect: DropRect, pointer: { x: number; y: number }, sideBySide: boolean): number {
  const index = Number.isFinite(rowIndex) && rowIndex > 0 ? Math.floor(rowIndex) : 0;
  const after = sideBySide ? pointer.x > rect.left + rect.width / 2 : pointer.y > rect.top + rect.height / 2;
  return index + (after ? 1 : 0);
}

/**
 * Moves the card `cardId` into the section `toSectionId` at `toIndex` (clamped to the section; Number.MAX_SAFE_INTEGER — dropped on the section's
 * head — is its end). Refused (false, nothing changes): an unknown card or section, the card's own section (that is a reorder), or a target
 * section that already holds the limit of cards.
 */
export function moveGuideCardAcross(content: PortiaContent, cardId: string, toSectionId: string, toIndex: number, limit = MAX_SUBSECTIONS): boolean {
  const from = content.guideSections.find((section) => section.cards.some((card) => card.id === cardId));
  const to = content.guideSections.find((section) => section.id === toSectionId);
  if (!from || !to || from === to || to.cards.length >= limit) return false;
  const [card] = from.cards.splice(from.cards.findIndex((item) => item.id === cardId), 1);
  const at = Number.isFinite(toIndex) ? Math.min(Math.max(Math.floor(toIndex), 0), to.cards.length) : to.cards.length;
  to.cards.splice(at, 0, card);
  return true;
}
