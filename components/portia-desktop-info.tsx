"use client";

import { portiaTextKey, type Broadcast, type InfoBlock, type InfoSection, type InfoSubsection, type PortiaContent } from "@/lib/portia-content";
import { formatQuestDay, questState } from "@/lib/broadcasts";
import { broadcastType } from "@/lib/search-index";
import type { InfoNextTarget } from "@/lib/info-phone-nav";
import { FormattedText } from "@/components/portia-desktop-dossier";
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { GuidePhotoViewer, YoutubeFigure, type GuideViewItem } from "@/components/portia-desktop-documents";
import { guideBlockRuns } from "@/lib/guide-card-panel";
import { infoFigureCells, infoFrameRatio, infoPhotoPlace, infoSingleStyle, infoYoutubeThumb, type InfoFigureCell } from "@/lib/info-figures";
import { normalizeImageFraming } from "@/lib/image-framing";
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
  // Owner 2026-11-25 (third pass): the video playing in the dialog (its id; null: none). Drawn beside the photo viewer, outside the blocks.
  const [video, setVideo] = useState<string | null>(null);
  const nextButton = next && <div className="info-next"><button type="button" onClick={() => onNext(next)}>Далее: {next.title}</button></div>;
  // Owner 2026-11-26 (batch 9): a section's own page holds blocks after its body, as a subsection's article does; both are drawn by one list.
  const owner = subsection ?? section;
  const blocks = subsection ? subsection.blocks : section.blocks ?? [];
  const title = (subsection ? subsection.title : section.title) || "БЕЗ НАЗВАНИЯ";
  const blockById = new Map(blocks.map((block) => [block.id, block]));
  const blockIndex = new Map(blocks.map((block, index) => [block.id, index]));
  // The viewer walks through the photos the visitor sees in this article, in order. Owner 2026-11-26: the editor opens the same viewer.
  const viewItems: GuideViewItem[] = blocks.flatMap((block) => (block.type === "photo" && block.url.trim() ? [{ key: block.id, src: block.url, caption: "" }] : []));
  const openView = (blockId: string) => { const index = viewItems.findIndex((item) => item.key === blockId); if (index >= 0) setViewing(index); };
  const shownBlock = (id: string, cell?: InfoFigureCell, place?: "left" | "center" | "right") => {
    const block = blockById.get(id);
    if (!block) return null;
    const view = <InfoBlockView key={block.id} block={block} ownerId={owner.id} title={title} formattedText={formattedText} cell={cell} onViewPhoto={openView} onPlayVideo={setVideo} />;
    if (!live) return view;
    // LIVE-02: a block is a row of the order list; its keyboard button and its remove stand inside it. In a run of figures the row itself is the cell.
    const order = live.order({ kind: "info-blocks", subsectionId: owner.id }, blockIndex.get(id) ?? 0, "");
    // Owner 2026-12-14: a lone photo carries «Слева · По центру · Справа» — where it stands against the text after it.
    const placeChoice = place && live.choice({ kind: "info-photo-align", subsectionId: owner.id, blockId: block.id }, place, { label: "Где стоит фото", options: photoPlaceOptions });
    return <div className="live-block" key={block.id} data-cell={cell} data-live-id={block.id} {...order.rowProps}>{order.handle}{view}{placeChoice}{live.remove({ kind: "info-block", subsectionId: owner.id, blockId: block.id }, "")}</div>;
  };
  // Owner 2026-11-25: photos that follow each other form one run; the live mode counts an empty photo too.
  const runs = guideBlockRuns(blocks, Boolean(live));
  // Owner 2026-11-26 (the editor's «Информация» is the window itself): a block can be added between two others — a compact «+» before each run.
  const slot = (firstId: string) => live && <Fragment key={`slot-${firstId}`}>{live.addSlot({ kind: "info-subsection", subsectionId: owner.id, at: blockIndex.get(firstId) ?? 0 })}</Fragment>;
  const blockList = runs.length > 0 && <div className="info-blocks">{runs.map((run) => {
    if (run.kind === "block") return live ? [slot(run.id), shownBlock(run.id)] : shownBlock(run.id);
    // Owner 2026-11-25 (third pass): a run is a set of article figures, its cells by its count (lib/info-figures.ts). Owner 2026-11-27 (batch 14):
    // the editor marks it data-sort-run — a dragged text lands before or after the run, never between its photos.
    const cells = infoFigureCells(run.ids.length);
    // Owner 2026-12-14: a lone photo stands left or right beside the text after it (the text flows around it), or alone in the middle.
    const lone = run.ids.length === 1 ? blockById.get(run.ids[0]) : undefined;
    const place = lone?.type === "photo" ? infoPhotoPlace(lone, blocks[(blockIndex.get(lone.id) ?? 0) + 1]) : undefined;
    const figures = <div className="info-figures" data-count={run.ids.length} data-place={place} data-sort-run={live ? "" : undefined} key={`figures-${run.ids[0]}`}>{run.ids.map((id, index) => shownBlock(id, cells[index], place))}</div>;
    return live ? [slot(run.ids[0]), figures] : figures;
  })}</div>;
  // Editor rework (owner 2026-12-14): the bar ends the article as «В конец статьи: …» — one place to add at the end, right where the new block
  // appears; the «+» between blocks adds in the middle. Before: owner 2026-11-26 (batch 11): the bar «Добавить в «…»: …» heads the article, under the title (owner 2026-11-27: the level is in the editor's bar), and stays in view at the top of the
  // article while it scrolls (a long page hid it at its end). It belongs to the page on show: another section or subsection brings its own.
  // A block it adds ends the article and is scrolled into view (InfoSurface); the «+» between blocks still inserts in the middle.
  const addBar = live && <div className="live-article-add">{live.addBar({ kind: "info-subsection", subsectionId: owner.id })}</div>;
  const viewers = <>
    {viewing !== null && viewItems.length > 0 && <GuidePhotoViewer items={viewItems} index={Math.min(viewing, viewItems.length - 1)} title={title} onIndex={setViewing} onClose={() => setViewing(null)} />}
    {video && <InfoVideoViewer videoId={video} title={title} onClose={() => setVideo(null)} />}
  </>;
  if (subsection) {
    return <div className="content-fade">
      <span className="eyebrow">{section.title}</span>
      <h1 tabIndex={phone ? -1 : undefined}>{live ? live.text({ kind: "info-subsection-title", subsectionId: subsection.id }, subsection.title) : title}</h1>
      {blockList}
      {addBar}
      {nextButton}
      {viewers}
    </div>;
  }
  return <div className="content-fade">
    <h1 tabIndex={phone ? -1 : undefined}>{live ? live.text({ kind: "info-section-title", sectionId: section.id }, section.title) : section.title}</h1>
    {live
      ? live.rich({ kind: "info-section-body", sectionId: section.id }, { text: section.body, document: formattedText[portiaTextKey.info(section.id)], className: "info-document-copy" })
      : <FormattedText className="info-document-copy" text={section.body} document={formattedText[portiaTextKey.info(section.id)]} />}
    {blockList}
    {addBar}
    {nextButton}
    {viewers}
  </div>;
}

/** Owner 2026-12-14: the places of a lone photo, in the order of the switch. */
const photoPlaceOptions = [{ value: "left", label: "Слева" }, { value: "center", label: "По центру" }, { value: "right", label: "Справа" }] as const;

// One block of an article (a subsection's, or a section's own page: `ownerId`). A visitor sees the empty ones left out (a table row with nothing in it, a video without a link, a photo without an address); the live mode shows every place so it can be filled.
function InfoBlockView({ block, ownerId, title, formattedText, cell, onViewPhoto, onPlayVideo }: {
  block: InfoBlock;
  /** The id of the subsection, or of the section whose own page holds the block. */
  ownerId: string;
  /** The article's title (the alt text of a photo, the name of a video). */
  title: string;
  formattedText: PortiaContent["formattedText"];
  /** Owner 2026-11-25 (third pass): the figure cell of a photo in its run. */
  cell?: InfoFigureCell;
  /** Owner 2026-11-25: a click on a photo opens it whole. */
  onViewPhoto?: (blockId: string) => void;
  /** Owner 2026-11-25 (third pass): «Смотреть» opens the video in the dialog; absent in the live mode. */
  onPlayVideo?: (videoId: string) => void;
}) {
  const live = useLiveEdit("info");
  if (block.type === "heading") {
    // Owner 2026-11-26 (batch 9): a heading of the article — one plain line; an empty one is left out for a visitor.
    if (live) return <h2 className="guide-heading info-block-heading">{live.text({ kind: "info-heading", subsectionId: ownerId, blockId: block.id }, block.text)}</h2>;
    return block.text.trim() ? <h2 className="guide-heading info-block-heading">{block.text}</h2> : null;
  }
  if (block.type === "text") {
    return live
      ? live.rich({ kind: "info-block-text", subsectionId: ownerId, blockId: block.id }, { text: block.text, document: formattedText[portiaTextKey.infoBlock(block.id)], className: "info-document-copy" })
      : <FormattedText className="info-document-copy" text={block.text} document={formattedText[portiaTextKey.infoBlock(block.id)]} />;
  }
  if (block.type === "table") {
    if (live) {
      // Owner 2026-11-26 (the form is gone): a row is held to move it, as in the form; the bar of the table adds a row and swaps the columns.
      return <div className="live-table"><dl className="info-ledger info-classification">{block.rows.map((row, rowIndex) => {
        const order = live.order({ kind: "info-table-rows", subsectionId: ownerId, blockId: block.id }, rowIndex, row.key);
        return <div key={row.id} {...order.rowProps}>{order.handle}
        <dt>{live.text({ kind: "info-table-key", subsectionId: ownerId, blockId: block.id, rowId: row.id }, row.key)}</dt>
        <dd>{live.text({ kind: "info-table-value", subsectionId: ownerId, blockId: block.id, rowId: row.id }, row.value)}{live.remove({ kind: "info-table-row", subsectionId: ownerId, blockId: block.id, rowId: row.id }, row.key)}</dd>
      </div>;
      })}</dl>{live.addBar({ kind: "info-table", subsectionId: ownerId, blockId: block.id })}</div>;
    }
    return <dl className="info-ledger info-classification">{block.rows.filter((row) => row.key || row.value).map((row, rowIndex) => <div key={rowIndex}><dt>{row.key}</dt><dd>{row.value}</dd></div>)}</dl>;
  }
  if (block.type === "video") {
    // The id is validated by normalizePortiaContent (D-09); the player itself is the shared YoutubeFigure, in the dialog.
    // Owner 2026-11-26: in the editor the link is typed into the card itself (a compact card even before the link is there).
    if (live) return <InfoVideo videoId={block.videoId} title={title} onPlay={onPlayVideo} field={live.video({ kind: "info-video-url", subsectionId: ownerId, blockId: block.id }, block.videoId)} />;
    return block.videoId ? <InfoVideo videoId={block.videoId} title={title} onPlay={onPlayVideo} /> : null;
  }
  return <InfoPhoto block={block} ownerId={ownerId} title={title} cell={cell} onView={onViewPhoto} />;
}

// Owner 2026-11-25 (third pass): an «Информация» photo is a figure of the article: its box is its cell (.info-figures [data-cell], known before loading),
// the whole picture sits in it at most at its own pixels, or the editor's part covers it; the free part shows the picture blurred; the frame is the figure's.
// A click opens it whole (GuidePhotoViewer). The picture is the visitor's PortiaImage in both views, so a GIF plays in the live mode as it does for a
// visitor (LIVE-05); the live mode only adds the way to change it, and an empty photo keeps its full place there.
function InfoPhoto({ block, ownerId, title, cell = "single", onView }: { block: Extract<InfoBlock, { type: "photo" }>; ownerId: string; title: string; cell?: InfoFigureCell; onView?: (blockId: string) => void }) {
  const live = useLiveEdit("info");
  const framed = !!normalizeImageFraming(block.framing);
  const className = `info-block-photo info-figure${framed ? " is-framed" : ""}`;
  // Owner 2026-11-25 (item 2): the editor's «Видимая часть» of an «Информация» photo is a frame of the picture's own proportions (box "natural"), so the
  // site draws exactly that part: a frame of the picture's proportions, as large as the cell allows, inside the cell (its blurred copy around it).
  // Before, the part covered the cell (16:9, 3:2, 4:3 or the height cap), which cut a different part and enlarged it differently from the editor.
  const [natural, setNatural] = useState<string | null>(null);
  // Owner decision 2026-11-27 (batch 14): a lone photo («single») is drawn at most at its own size — its width and proportion come from the picture.
  const [single, setSingle] = useState<CSSProperties | undefined>(undefined);
  const measure = framed || cell === "single" ? (size: { width: number; height: number }) => { setNatural(infoFrameRatio(size)); setSingle((infoSingleStyle(size) ?? undefined) as CSSProperties | undefined); } : undefined;
  const image = block.url ? <PortiaImage src={block.url} alt={`Иллюстрация: ${title}`} recordId={block.id} priority="lazy" icon="info" framing={block.framing} box={mediaBox("info-photo", { framing: block.framing })} onNaturalSize={measure} /> : null;
  const picture = image && framed ? <span className="info-figure-frame" data-ratio={natural ? "natural" : undefined} style={natural ? { "--info-natural-ratio": natural } as CSSProperties : undefined}>{image}</span> : image;
  const shown = picture && onView ? <button type="button" className="guide-photo-open info-figure-open" aria-label={title ? `Открыть фото: ${title}` : "Открыть фото"} onClick={() => onView(block.id)}>
    {/* Behind the picture its own copy, blurred: a figure never shows flat dark bands. */}
    <PortiaImage src={block.url} alt="" recordId={`${block.id}:blur`} priority="lazy" icon="info" className="guide-photo-blur" />
    {picture}
  </button> : picture;
  // Owner 2026-11-26: the editor draws the visitor's own figure (the blurred fill, the press that opens the viewer); its tools stand over it.
  const style = cell === "single" ? single : undefined;
  if (live) return <figure className={className} data-cell={cell} style={style}>{live.image({ kind: "info-photo-url", subsectionId: ownerId, blockId: block.id }, { value: block.url, framing: block.framing, children: shown ?? <span className="info-figure-empty">Фото не выбрано</span> })}</figure>;
  if (!shown) return null;
  return <figure className={className} data-cell={cell} style={style}>{shown}</figure>;
}

// Owner 2026-11-25 (third pass): a video of «Информация» is a compact card, never a 820px frame: YouTube's 320px preview (never enlarged), the
// title and two actions. It plays in a dialog over the page, so the article stays tidy and nothing of YouTube's player loads before the click;
// the preview comes through PortiaImage (checked link, no Referer, lazy). The live mode shows the card without the dialog (its link stays).
// Owner 2026-11-26: the editor hands `field` (the YouTube link), drawn in the card under its title; before a link is there the card keeps its place.
function InfoVideo({ videoId, title, onPlay, field }: { videoId: string; title: string; onPlay?: (videoId: string) => void; field?: ReactNode }) {
  const name = title || "Без названия";
  const preview = <>
    {videoId && <PortiaImage src={infoYoutubeThumb(videoId)} alt="" recordId={`${videoId}:preview`} priority="lazy" icon="info" />}
    <span className="info-video-play" aria-hidden="true">▶</span>
  </>;
  return <figure className={`info-video-card${videoId ? "" : " is-empty"}`}>
    {onPlay && videoId ? <button type="button" className="info-video-thumb" aria-label={`Смотреть видео: ${name}`} onClick={() => onPlay(videoId)}>{preview}</button>
      : <div className="info-video-thumb">{preview}</div>}
    <figcaption>
      <span className="info-video-kind">Видео · YouTube</span>
      {videoId && <strong>{name}</strong>}
      {field}
      {videoId && <span className="info-video-actions">
        {onPlay && <button type="button" onClick={() => onPlay(videoId)}>▶ Смотреть</button>}
        <a href={`https://www.youtube.com/watch?v=${videoId}`} target="_blank" rel="noopener noreferrer">Открыть на YouTube ↗</a>
      </span>}
    </figcaption>
  </figure>;
}

// Owner 2026-11-25 (third pass): the video at its full size, the shared YoutubeFigure in a native modal dialog that always fits the screen (16:9 plus its bar).
// Esc / × / a click on the backdrop close it and remove the player (playback stops); focus returns to the button that opened it.
function InfoVideoViewer({ videoId, title, onClose }: { videoId: string; title: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (element && !element.open) element.showModal();
    // The first focusable place of the dialog is the player's frame: there Esc would never reach the dialog, so × takes the focus.
    close.current?.focus({ preventScroll: true });
    return () => {
      if (element?.open) element.close();
      opener?.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={dialog} className="portia-dialog info-video-viewer" aria-label={`Видео: ${title}`}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
    <div className="info-video-viewer-body">
      <YoutubeFigure videoId={videoId} title={title} autoplay />
      <div className="guide-viewer-bar">
        <span className="guide-viewer-caption">{title}</span>
        <a href={`https://www.youtube.com/watch?v=${videoId}`} target="_blank" rel="noopener noreferrer">Открыть на YouTube ↗</a>
        <button type="button" ref={close} onClick={onClose} aria-label="Закрыть">×</button>
      </div>
    </div>
  </dialog>;
}

/** The header of «Сводки», the same for the window and the live mode. */
export function BroadcastsHeader() {
  return <header><h1 className="sr-only">Объявления</h1><p>Еженедельные квесты, задачи и новости.</p></header>;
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
