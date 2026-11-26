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

/** `withEmpty` (owner 2026-11-26, the editor): a photo with no address yet stands in the gallery too — the place where it was added beside the pictures. */
export function guideCardPanel(card: GuideCard, withEmpty = false): GuideCardPanel {
  const leadPhoto = card.cover.trim() ? null : card.blocks.find((block) => block.type === "photo" && block.url.trim());
  const lead: GuideCardPanel["lead"] = card.cover.trim() ? { kind: "cover" } : leadPhoto ? { kind: "photo", blockId: leadPhoto.id } : null;
  if (!lead) return { lead: null, side: [], gallery: [], main: card.blocks.map((block) => block.id) };
  const side: string[] = [];
  const gallery: string[] = [];
  const main: string[] = [];
  for (const block of card.blocks) {
    if (block.type === "cards") side.push(block.id);
    else if (block.id === leadPhoto?.id) continue;
    else if (block.type === "photo" && (withEmpty || block.url.trim())) gallery.push(block.id);
    else main.push(block.id);
  }
  return { lead, side, gallery, main };
}

/**
 * «Справочник» (owner 2026-11-26): where a photo or a video added beside the card's pictures goes — right after the last photo of the card, so a
 * new photo joins the photos (their strip, the «Панель» gallery) and a video stands under them; a card with no photo takes it first.
 */
export function guideMediaPlace(blocks: readonly { type: string }[]): number {
  for (let index = blocks.length - 1; index >= 0; index -= 1) if (blocks[index].type === "photo") return index + 1;
  return 0;
}

/** Owner 2026-11-25: a one-column card shows photos that follow each other as one strip of thumbnails; every other block stands alone, in the editor's order.
 *  «Информация» uses the same runs (owner 2026-11-25, second request): its blocks have the same `type: "photo"` and `url`. */
export type GuideBlockRun = { kind: "block"; id: string } | { kind: "photos"; ids: string[] };
type RunBlock = { id: string; type: string; url?: string };
/** `withEmpty`: the live mode counts a photo without an address as a photo too (its place to upload stands in the strip). */
export function guideBlockRuns(blocks: readonly RunBlock[], withEmpty = false): GuideBlockRun[] {
  const runs: GuideBlockRun[] = [];
  for (const block of blocks) {
    if (block.type === "photo" && (withEmpty || (block.url ?? "").trim())) {
      const last = runs[runs.length - 1];
      if (last?.kind === "photos") last.ids.push(block.id);
      else runs.push({ kind: "photos", ids: [block.id] });
    } else runs.push({ kind: "block", id: block.id });
  }
  return runs;
}

/** Owner 2026-11-25: the widest a lead frame of `ratio` (16:10) can be without enlarging the cut past the picture's own pixels:
 *  the cover scale times the zoom stays ≤ 1, i.e. W ≤ min(naturalW, ratio·naturalH)·100/zoom. Undefined for an unknown size. */
export function guideLeadMaxWidth(natural: { width: number; height: number }, zoom?: number, ratio = 16 / 10): number | undefined {
  if (!(natural.width > 0 && natural.height > 0)) return undefined;
  const z = typeof zoom === "number" && Number.isFinite(zoom) ? Math.min(300, Math.max(100, zoom)) : 100;
  return Math.floor((Math.min(natural.width, natural.height * ratio) * 100) / z);
}

// Owner 2026-11-25 (item 3): the card's own main picture (the «Панель» lead: its cover or its lead photo) and the photos added inside the card are
// two separate groups, never one shared gallery. A click on the lead opens only the lead; a click on an added photo walks through the added photos.
export function guideViewGroup<T extends { key: string }>(items: readonly T[], leadKey: string | null, key: string): { items: T[]; index: number } {
  const group = items.filter((item) => (key === leadKey) === (item.key === leadKey));
  return { items: group, index: group.findIndex((item) => item.key === key) };
}
