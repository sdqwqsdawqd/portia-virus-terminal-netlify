"use client";

import { portiaTextKey, type Broadcast, type InfoBlock, type InfoSection, type InfoSubsection, type PortiaContent } from "@/lib/portia-content";
import { formatQuestDay, questState } from "@/lib/broadcasts";
import { broadcastType } from "@/lib/search-index";
import type { InfoNextTarget } from "@/lib/info-phone-nav";
import { FormattedText } from "@/components/portia-desktop-dossier";
import { useState } from "react";
import { GuidePhotoViewer, YoutubeFigure, type GuideViewItem } from "@/components/portia-desktop-documents";
import { guideBlockRuns } from "@/lib/guide-card-panel";
import { PortiaImage } from "@/components/portia-desktop-media";
import { mediaBox } from "@/lib/media-box";
import { useLiveEdit } from "@/components/portia-live-edit";

// The visitor's view of «Информация» (the article) as one component, shared by the desktop window and the editor's live mode (LIVE-02, 26.1-11).
// The desktop draws it with no context and gets the markup it always had; the editor's live mode draws the same component inside the provider of the live tools,
// and the places that can be edited in place (LIVE-04) ask `useLiveEdit("info")`. The table of contents, the closed-level blocks and the phone bar stay with the window.

/** The article of a section (no subsection) or of a subsection. The caller keys it by the id it shows, so a new article fades in. */
export function InfoArticle({ section, subsection, formattedText, phone, next, onNext }: {
  section: InfoSection;
  subsection: InfoSubsection | null;
  formattedText: PortiaContent["formattedText"];
  /** The phone layout: the title takes focus programmatically when «Далее» moves the page. */
  phone: boolean;
  next: InfoNextTarget | null;
  onNext: (target: InfoNextTarget) => void;
}) {
  const live = useLiveEdit("info");
  // Owner 2026-11-25: the photo viewer of this article (null: closed). The caller keys the article by its id, so a new article starts closed.
  const [viewing, setViewing] = useState<number | null>(null);
  const nextButton = next && <div className="info-next"><button type="button" onClick={() => onNext(next)}>Далее: {next.title}</button></div>;
  if (subsection) {
    const blockById = new Map(subsection.blocks.map((block) => [block.id, block]));
    const blockIndex = new Map(subsection.blocks.map((block, index) => [block.id, index]));
    // The viewer walks through the photos the visitor sees in this article, in order; the live mode has none.
    const viewItems: GuideViewItem[] = live ? [] : subsection.blocks.flatMap((block) => (block.type === "photo" && block.url.trim() ? [{ key: block.id, src: block.url, caption: "" }] : []));
    const openView = (blockId: string) => { const index = viewItems.findIndex((item) => item.key === blockId); if (index >= 0) setViewing(index); };
    const shownBlock = (id: string) => {
      const block = blockById.get(id);
      if (!block) return null;
      const view = <InfoBlockView key={block.id} block={block} subsection={subsection} formattedText={formattedText} onViewPhoto={live ? undefined : openView} />;
      if (!live) return view;
      // LIVE-02: a block is a row of the order list; its keyboard button and its remove stand inside it (inside a strip too).
      const order = live.order({ kind: "info-blocks", subsectionId: subsection.id }, blockIndex.get(id) ?? 0, "");
      return <div className="live-block" key={block.id} {...order.rowProps}>{order.handle}{view}{live.remove({ kind: "info-block", subsectionId: subsection.id, blockId: block.id }, "")}</div>;
    };
    // Owner 2026-11-25: photos that follow each other form one strip of equal tiles, as in «Справочник»; the live mode counts an empty photo too.
    const runs = guideBlockRuns(subsection.blocks, Boolean(live));
    const title = subsection.title || "БЕЗ НАЗВАНИЯ";
    return <div className="content-fade">
      <span className="eyebrow">{section.title}</span>
      <h1 tabIndex={phone ? -1 : undefined}>{live ? live.text({ kind: "info-subsection-title", subsectionId: subsection.id }, subsection.title) : title}</h1>
      <div className="info-blocks">{runs.map((run) => run.kind === "photos"
        ? <div className="guide-photo-strip info-photo-strip" key={`strip-${run.ids[0]}`}>{run.ids.map((id) => shownBlock(id))}</div>
        : shownBlock(run.id))}</div>
      {live && live.addBar({ kind: "info-subsection", subsectionId: subsection.id })}
      {nextButton}
      {viewing !== null && viewItems.length > 0 && <GuidePhotoViewer items={viewItems} index={Math.min(viewing, viewItems.length - 1)} title={title} onIndex={setViewing} onClose={() => setViewing(null)} />}
    </div>;
  }
  return <div className="content-fade">
    <h1 tabIndex={phone ? -1 : undefined}>{live ? live.text({ kind: "info-section-title", sectionId: section.id }, section.title) : section.title}</h1>
    {live
      ? live.rich({ kind: "info-section-body", sectionId: section.id }, { text: section.body, document: formattedText[portiaTextKey.info(section.id)], className: "info-document-copy" })
      : <FormattedText className="info-document-copy" text={section.body} document={formattedText[portiaTextKey.info(section.id)]} />}
    {nextButton}
  </div>;
}

// One block of a subsection. A visitor sees the empty ones left out (a table row with nothing in it, a video without a link, a photo without an address); the live mode shows every place so it can be filled.
function InfoBlockView({ block, subsection, formattedText, onViewPhoto }: { block: InfoBlock; subsection: InfoSubsection; formattedText: PortiaContent["formattedText"]; /** Owner 2026-11-25: a click on a photo opens it whole. */ onViewPhoto?: (blockId: string) => void }) {
  const live = useLiveEdit("info");
  if (block.type === "text") {
    return live
      ? live.rich({ kind: "info-block-text", subsectionId: subsection.id, blockId: block.id }, { text: block.text, document: formattedText[portiaTextKey.infoBlock(block.id)], className: "info-document-copy" })
      : <FormattedText className="info-document-copy" text={block.text} document={formattedText[portiaTextKey.infoBlock(block.id)]} />;
  }
  if (block.type === "table") {
    if (live) {
      return <div className="live-table"><dl className="info-ledger info-classification">{block.rows.map((row) => <div key={row.id}>
        <dt>{live.text({ kind: "info-table-key", subsectionId: subsection.id, blockId: block.id, rowId: row.id }, row.key)}</dt>
        <dd>{live.text({ kind: "info-table-value", subsectionId: subsection.id, blockId: block.id, rowId: row.id }, row.value)}{live.remove({ kind: "info-table-row", subsectionId: subsection.id, blockId: block.id, rowId: row.id }, row.key)}</dd>
      </div>)}</dl>{live.addBar({ kind: "info-table", subsectionId: subsection.id, blockId: block.id })}</div>;
    }
    return <dl className="info-ledger info-classification">{block.rows.filter((row) => row.key || row.value).map((row, rowIndex) => <div key={rowIndex}><dt>{row.key}</dt><dd>{row.value}</dd></div>)}</dl>;
  }
  if (block.type === "video") {
    // nocookie embed, id validated by normalizePortiaContent (D-09); default referrer policy, YouTube refuses embeds without a Referer.
    const figure = block.videoId ? <YoutubeFigure videoId={block.videoId} title={subsection.title} /> : null;
    return live ? <>{live.video({ kind: "info-video-url", subsectionId: subsection.id, blockId: block.id }, block.videoId)}{figure}</> : figure;
  }
  return <InfoPhoto block={block} subsection={subsection} onView={onViewPhoto} />;
}

// Owner 2026-11-25: an «Информация» photo is a tile of the «Справочник» strip (same classes, same rules): 4:3, the whole picture never enlarged past its
// pixels, or the editor's part covering it; the free part shows the picture blurred; the frame is the tile's. A click opens it whole (GuidePhotoViewer).
// The picture is the visitor's PortiaImage in both views, so a GIF plays in the live mode as it does for a visitor (LIVE-05); the live mode only adds the way to change it.
function InfoPhoto({ block, subsection, onView }: { block: Extract<InfoBlock, { type: "photo" }>; subsection: InfoSubsection; onView?: (blockId: string) => void }) {
  const live = useLiveEdit("info");
  const className = `info-block-photo guide-photo${block.framing ? " is-framed" : ""}`;
  const picture = block.url ? <PortiaImage src={block.url} alt={`Иллюстрация: ${subsection.title}`} recordId={block.id} priority="lazy" icon="info" framing={block.framing} box={mediaBox("info-photo", { framing: block.framing })} /> : null;
  if (live) return <figure className={className}>{live.image({ kind: "info-photo-url", subsectionId: subsection.id, blockId: block.id }, { value: block.url, framing: block.framing, children: picture })}</figure>;
  if (!picture) return null;
  return <figure className={className}>{onView ? <button type="button" className="guide-photo-open" aria-label={subsection.title ? `Открыть фото: ${subsection.title}` : "Открыть фото"} onClick={() => onView(block.id)}>
    {/* Behind the picture its own copy, blurred: a tile never shows flat dark bands (as «Справочник»). */}
    <PortiaImage src={block.url} alt="" recordId={`${block.id}:blur`} priority="lazy" icon="info" className="guide-photo-blur" />
    {picture}
  </button> : picture}</figure>;
}

/** The header of «Сводки», the same for the window and the live mode. */
export function BroadcastsHeader() {
  return <header><h1>Объявления</h1><p>Еженедельные квесты, задачи и новости.</p></header>;
}

/** The two tabs of the feed: the id the window keeps and the visitor's word for it. */
export const broadcastTabs = [["news", "Новости"], ["quests", "Квесты"]] as const;

/**
 * One card of the feed of «Сводки»: the type and the state of a quest, the title, the dates and conditions of a quest, the text.
 * The window draws it as it always did; the editor's live mode draws it inside the provider and puts the places of the entry in place (LIVE-02):
 * the title, the dates, the conditions and the text are edited in the card, «Показывать посетителям» and «Важно» are switches in it, and a card not yet shown to visitors says so.
 */
export function BroadcastCard({ item, today, formattedText, hit = false, lead = false }: {
  item: Broadcast;
  /** The visitor's local day (YYYY-MM-DD): the state of a quest comes from it. */
  today: string;
  formattedText: PortiaContent["formattedText"];
  /** The card a search result named: marked, as the window marks a hit. */
  hit?: boolean;
  /** Owner 2026-11-22, item 11 (variant 2): the lead record of a wide maximized «Сводка»; absent in the live mode. */
  lead?: boolean;
}) {
  const live = useLiveEdit("broadcasts");
  const state = item.type === "quest" ? questState(item, today) : null;
  // D-19: a quest or task never shows ВАЖНО, whatever the stored data says.
  const important = item.type === "news" && item.important;
  const badge = state === "active" ? "АКТИВЕН" : state === "upcoming" ? `СКОРО · с ${formatQuestDay(item.startsAt).slice(0, 5)}` : "ЗАВЕРШЁН";
  return <article className={`broadcast-card ${item.type}${important ? " important" : ""}${state ? ` state-${state}` : ""}${hit ? " search-hit" : ""}${lead ? " is-lead" : ""}${live && !item.published ? " live-draft" : ""}`} {...(hit ? { "data-search-hit": "true", "aria-current": "true" as const } : {})}>
    <span>{broadcastType(item.type)}{important ? " · ВАЖНО" : ""}{!live && item.publishedAt ? <time className="broadcast-day" dateTime={item.publishedAt}> · {formatQuestDay(item.publishedAt)}</time> : null}</span>
    {/* Owner 2026-11-24 (26.2-12): the publishing day, shown to the visitor and editable in the live mode. */}
    {live && <div className="broadcast-dates">{live.date({ kind: "broadcast-published-at", broadcastId: item.id }, item.publishedAt ?? "")}</div>}
    {state && <em className="quest-badge">{badge}</em>}
    <h2>{live ? live.text({ kind: "broadcast-title", broadcastId: item.id }, item.title) : item.title || "БЕЗ НАЗВАНИЯ"}</h2>
    {live
      ? item.type === "quest" && <div className="broadcast-dates">{live.date({ kind: "broadcast-starts", broadcastId: item.id }, item.startsAt)}{live.date({ kind: "broadcast-ends", broadcastId: item.id }, item.endsAt)}</div>
      : item.type === "quest" && (item.startsAt || item.endsAt) && <div className="broadcast-dates">{item.startsAt && <span>Начало: {formatQuestDay(item.startsAt)}</span>}{item.endsAt && <span>Окончание: {formatQuestDay(item.endsAt)}</span>}</div>}
    {live
      ? item.type === "quest" && <div className="broadcast-conditions"><b>УСЛОВИЯ</b>{live.text({ kind: "broadcast-conditions", broadcastId: item.id }, item.conditions, { multiline: true })}</div>
      : item.type === "quest" && item.conditions && <div className="broadcast-conditions"><b>УСЛОВИЯ</b><p>{item.conditions}</p></div>}
    {live
      ? live.rich({ kind: "broadcast-body", broadcastId: item.id }, { text: item.body, document: formattedText[portiaTextKey.broadcast(item.id)], className: "broadcast-card-copy" })
      : <FormattedText className="broadcast-card-copy" text={item.body} document={formattedText[portiaTextKey.broadcast(item.id)]} />}
    {live && <div className="live-card-tools">
      {live.flag({ kind: "broadcast-published", broadcastId: item.id }, item.published)}
      {item.type === "news" && live.flag({ kind: "broadcast-important", broadcastId: item.id }, item.important)}
      {live.remove({ kind: "broadcast", broadcastId: item.id }, item.title)}
    </div>}
  </article>;
}
