"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { LiveApp, LiveCardsTarget, LiveChoiceTarget, LiveContainer, LiveDateTarget, LiveFlagTarget, LiveImageTarget, LiveList, LiveRemovable, LiveTarget } from "@/lib/live-edit";

export type { LiveVirusField } from "@/lib/live-edit";
import type { CalcNotes } from "@/components/portia-virus-calc-panel";
import type { ImageFraming } from "@/lib/image-framing";
import type { RichTextDocument, Virus } from "@/lib/portia-content";

// LIVE-04 (26.1-10): the one door between the visitor's components and the tools of the editor's live mode.
// A component of the visitor's app asks useLiveEdit(app); without a provider it gets null and draws exactly its old markup.
// Only the editor seam (components/portia-editor-live.tsx) provides the context, so none of the tools below is in the visitor's bundle:
// this file holds types and a hook, nothing that edits.

/** What `order` hands a row: the attribute that makes it a row of the order lists, and the keyboard button that goes inside the row. */
/** Owner 2026-11-27 (batch 13): `data-sort-list` names the list on each of its rows, so a list drawn in several places is still one list for a drag. */
export type LiveOrder = { rowProps: { "data-sort-index": number; "data-sort-list"?: string }; handle: ReactNode };

/** The drawing functions of the live mode. Each returns what the visitor's component puts in the place of its plain markup; texts and labels are the seam's, never the component's. */
export type LiveEditApi = {
  app: LiveApp;
  /** A plain text in place; `className` is the visitor's own class for the place, so the look stays the visitor's. */
  text: (target: LiveTarget, value: string, options?: { className?: string; multiline?: boolean }) => ReactNode;
  /** A formatted text: the visitor's drawing at rest, the editor's field with the strip of its GIFs while edited. */
  rich: (target: LiveTarget, props: { text: string; document?: RichTextDocument; className?: string }) => ReactNode;
  /** A picture place: `children` is the visitor's drawing of the picture (null when there is none), the seam adds the way to change it. */
  image: (target: LiveImageTarget, props: { value: string; framing?: ImageFraming; children?: ReactNode }) => ReactNode;
  /** The YouTube link of a video block. */
  video: (target: LiveTarget, videoId: string) => ReactNode;
  /** The choice of cards of a block «Карточки». */
  cards: (target: LiveCardsTarget, cardIds: string[]) => ReactNode;
  /** The compact bar «Добавить: …» of a place. */
  addBar: (container: LiveContainer) => ReactNode;
  /** The order of a list: spread `rowProps` on the row and put `handle` inside it. `title` is the row's own name (may be empty). */
  /** `itemId`: the id of the row's item, for a list whose items also move into another list of its kind (the cards of «Справочник»). */
  order: (list: LiveList, index: number, title: string, itemId?: string) => LiveOrder;
  /** A day of a quest (its start or end); a day that would put the end before the start is not written and says so beside the field. */
  date: (target: LiveDateTarget, value: string) => ReactNode;
  /** A switch of an entry of «Сводки»: shown to visitors, important. */
  flag: (target: LiveFlagTarget, checked: boolean) => ReactNode;
  /** A value chosen from a list, in place: one axis of the classification of a virus, the level of a scientist record. `options.label` names the place; the seam draws the choice. */
  choice: (target: LiveChoiceTarget, value: string, options: { label: string; options?: readonly { value: string; label: string }[] }) => ReactNode;
  /** The small remove button with its question. */
  remove: (item: LiveRemovable, title: string) => ReactNode;
  /** The right side of a dossier header: `status` (the visitor's status plate, editable) with the editor's tools of the virus around it (owner 2026-11-26: «В КОРЗИНУ»; owner 2026-11-27: who sees it is in the editor's bar); only the archive adds tools. */
  recordTools: (virus: Virus, status: ReactNode) => ReactNode;
  /** Owner 2026-11-29 (round 3): «Получен из» of a pathogen — the viruses it is made from, chips to take out and a picker to add one. */
  derivedFrom?: (virus: Virus) => ReactNode;
  /** Owner 2026-11-29 (round 4): «Данные для расчёта» of a virus or a pathogen — the editor's form in the place of the visitor's panel. */
  /** Owner 2026-12-02 (round 8): the form of «ХАРАКТЕРИСТИКИ»; the words of PPU come with it, each shown under its own number. */
  calc?: (virus: Virus, notes: CalcNotes) => ReactNode;
  /** Owner 2026-12-02 (round 10): the same form for a variation — its own numbers, danger and when it appears, plus «Дублировать». */
  /** Owner 2026-12-02 (round 14): `description` is the variation's own description, drawn by the card; the form keeps it with the numbers, so the
   *  window of «Данные для расчёта» shows and edits it instead of leaving the editor guessing whose numbers it holds. */
  mutationCalc?: (virus: Virus, index: number, description?: ReactNode) => ReactNode;
  /** «Справочник»: the section a card lies in (its page's eyebrow `title`), a choice that moves the card to another section. */
  cardSection: (cardId: string, title: string) => ReactNode;
  /** «Справочник»: the last tile of a section's grid, which adds a card there. */
  addTile: (container: LiveContainer) => ReactNode;
  /** «Информация» (owner 2026-11-26): a compact «+» between two blocks that opens the bar «Добавить: …» for that place (a dropped file adds a photo there). */
  addSlot: (container: LiveContainer) => ReactNode;
};

export const LiveEditContext = createContext<LiveEditApi | null>(null);

/** The live tools of `app`, or null: outside the editor's live mode, or inside the live mode of another app. */
export function useLiveEdit(app: LiveApp): LiveEditApi | null {
  const api = useContext(LiveEditContext);
  return api && api.app === app ? api : null;
}
