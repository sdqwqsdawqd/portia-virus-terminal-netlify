// Owner 2026-11-22, items 10-11 (variant 3 «Панель»): an open «Справочник» card in a wide maximized window follows ONE rule, never a special
// block for one section. The left column holds the lead picture (the cover, otherwise the first photo with an address) and the «Карточки» blocks;
// the right column holds every other block in the editor's order. A card with no picture is one column, and its «Карточки» blocks keep their places.
// Only block ids move here: the blocks are still drawn by the one GuideBlockView.
import type { GuideCard } from "./portia-content.ts";

export type GuideCardPanel = {
  lead: { kind: "cover" } | { kind: "photo"; blockId: string } | null;
  side: string[];
  /** Owner 2026-11-24 (item 17): the other photos of the card, in the left column under the lead, seen without scrolling. */
  gallery: string[];
  main: string[];
};

export function guideCardPanel(card: GuideCard): GuideCardPanel {
  const leadPhoto = card.cover.trim() ? null : card.blocks.find((block) => block.type === "photo" && block.url.trim());
  const lead: GuideCardPanel["lead"] = card.cover.trim() ? { kind: "cover" } : leadPhoto ? { kind: "photo", blockId: leadPhoto.id } : null;
  if (!lead) return { lead: null, side: [], gallery: [], main: card.blocks.map((block) => block.id) };
  const side: string[] = [];
  const gallery: string[] = [];
  const main: string[] = [];
  for (const block of card.blocks) {
    if (block.type === "cards") side.push(block.id);
    else if (block.id === leadPhoto?.id) continue;
    else if (block.type === "photo" && block.url.trim()) gallery.push(block.id);
    else main.push(block.id);
  }
  return { lead, side, gallery, main };
}
