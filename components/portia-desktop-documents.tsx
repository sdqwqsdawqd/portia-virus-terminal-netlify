"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { findGuide, portiaTextKey, type GuideBlock, type GuideSection, type PortiaContent, type RedactedSlot } from "@/lib/portia-content";
import { mergePlaceholders } from "@/lib/level-placeholders";
import { levelCopy } from "@/lib/level-copy";
import { guideTileColumns, guideTileTitleFit } from "@/lib/guide-tile";
import { guideBlockRuns, guideCardPanel, guideMediaPlace, guideViewGroup } from "@/lib/guide-card-panel";
import { RedactedPlaceholder } from "@/components/portia-redacted";
import { PortiaIcon, PortiaIllustration } from "@/components/portia-icons";
import { emptyCopy, iframeLoadTimeoutMs } from "@/lib/app-state";
import type { ImageFraming } from "@/lib/image-framing";
import { mediaBox } from "@/lib/media-box";
import { FormattedText } from "@/components/portia-desktop-dossier";
import { PortiaImage, useVisibleTimeout } from "@/components/portia-desktop-media";
import { AppFatalPanel, AppSkeleton } from "@/components/portia-desktop-states";
import { useLiveEdit, type LiveOrder } from "@/components/portia-live-edit";

// D-19: one permission set for every third-party frame. Scripts and same-origin let the viewers run, popups escape the sandbox so links open as normal tabs;
// no top-navigation flag, so a frame can never move the PORTIA tab. If a device needs more, add only that one flag.
const embedSandbox = "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox";

const zoomSteps = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
// D-21: Ctrl zooms everywhere and Cmd on a Mac; the Windows key never does (trackpad pinch arrives as ctrlKey).
const zoomModifier = (event: { ctrlKey: boolean; metaKey: boolean }) => event.ctrlKey || (event.metaKey && /^(Mac|iPhone|iPad|iPod)/.test(navigator.platform));

export function EmbeddedDocument({ src, external, title }: { src: string; external: string; title: string }) {
  const [zoom, setZoom] = useState(1);
  const [ctrlHeld, setCtrlHeld] = useState(false);
  const [frameState, setFrameState] = useState<"loading" | "loaded" | "failed">("loading");
  const [frameKey, setFrameKey] = useState(0);
  const frameRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const visible = useVisibleTimeout(viewportRef, frameState, iframeLoadTimeoutMs, () => setFrameState((current) => current === "loading" ? "failed" : current));
  const step = useCallback((direction: 1 | -1) => setZoom((current) => {
    const index = zoomSteps.findIndex((value) => value >= current - 0.001);
    return zoomSteps[Math.min(zoomSteps.length - 1, Math.max(0, index + direction))];
  }), []);

  // Wheel events over the embedded page never reach PORTIA, so while Ctrl is held a clear
  // layer covers the document and takes the wheel for our own zoom.
  useEffect(() => {
    const key = (event: KeyboardEvent) => setCtrlHeld(zoomModifier(event));
    const release = () => setCtrlHeld(false);
    const hide = () => { if (document.visibilityState === "hidden") setCtrlHeld(false); };
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    window.addEventListener("blur", release);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
      window.removeEventListener("blur", release);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    // Non-passive so Ctrl+wheel zooms the document instead of the whole browser tab.
    const wheel = (event: WheelEvent) => {
      if (!zoomModifier(event)) return;
      event.preventDefault();
      step(event.deltaY < 0 ? 1 : -1);
    };
    frame.addEventListener("wheel", wheel, { passive: false });
    return () => frame.removeEventListener("wheel", wheel);
  }, [step]);

  return <div className="document-app" ref={frameRef} data-frame-state={frameState} data-frame-armed={String(visible && frameState === "loading")}>
    <div className="document-app-viewport" ref={viewportRef}>
      <iframe key={frameKey} src={src} title={title} loading="lazy" sandbox={embedSandbox} referrerPolicy="no-referrer" onLoad={() => setFrameState("loaded")} style={{ width: `${100 / zoom}%`, height: `${100 / zoom}%`, transform: `scale(${zoom})` }} />
      {frameState === "loading" && <AppSkeleton shape="document" />}
      {/* Retry remounts the frame (new key) and goes back to the skeleton; the external link stays as the way out. */}
      {frameState === "failed" && <AppFatalPanel failure="iframe" illustration="microscopeGuide" extra={<a className="app-state-action" href={external} target="_blank" rel="noreferrer">Открыть отдельно</a>} retrying={false} onRetry={() => { setFrameKey((key) => key + 1); setFrameState("loading"); }} />}
      {/* A lost keyup (Ctrl+key shortcut that moved focus, a context menu) clears on the first move or press instead of leaving the document blocked (01-WR-03). */}
      {ctrlHeld && <div className="document-app-zoom-layer" aria-hidden="true" onPointerMove={(event) => { if (!zoomModifier(event)) setCtrlHeld(false); }} onPointerDown={(event) => { if (!zoomModifier(event)) setCtrlHeld(false); }} />}
    </div>
    <div className="document-app-bar">
      <div className="document-app-zoom" role="group" aria-label="Масштаб документа">
        <button type="button" onClick={() => step(-1)} aria-label="Уменьшить">−</button>
        <button type="button" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
        <button type="button" onClick={() => step(1)} aria-label="Увеличить">+</button>
      </div>
      <a className="document-app-external" href={external} target="_blank" rel="noreferrer">Открыть отдельно</a>
    </div>
  </div>;
}

// Owner 2026-11-22: every section opens by itself (the tab system left plenty of room); v4 stores only the sections the visitor FOLDED, so a new
// section comes up open. (v3 stored the opened ones and started everything folded, owner 2026-11-18.)
const guideFoldedStorageKey = "portia-guide-folded-v4";

// «Справочник»: the grid and the card page are one derived view of openCardId; a card that vanished simply means the grid (D-00d).
export function GuideApp({ sections, formattedText, openCardId, onOpenCard, hitId = "", banner, placeholders, lostLevel = null, wide = false }: {
  sections: GuideSection[];
  formattedText: PortiaContent["formattedText"];
  openCardId: string;
  onOpenCard: (id: string) => void;
  /** The card a search result named (D-14): marked on its page, or on its tile while the grid shows. */
  hitId?: string;
  banner?: ReactNode;
  /** Phase 24 (D-08): the places of closed sections and cards, from the server marker; absent for an editor. */
  placeholders?: { sections: RedactedSlot[]; cards: Record<string, RedactedSlot[]> };
  /** Phase 24 (D-20): set while the open card became closed; the page then shows the block of that level. */
  lostLevel?: number | null;
  /** Owner 2026-11-22, items 10-11 (variant 3 «Панель»): the window is maximized on a screen of 1000px or wider; in the live mode the surface is itself 1000px or wider (item 25). */
  wide?: boolean;
}) {
  // LIVE-04 (26.1-10): the editor's live mode puts its tools in a context; a visitor's page has none and keeps the markup below as it was.
  const live = useLiveEdit("guide");
  const scroller = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLElement>(null);
  const guideColumns = useGuideColumns();
  // Folded sections live on this device only (D-08): a first visit shows every section open.
  const [foldedIds, setFoldedIds] = useState<string[]>([]);
  const [foldedLoaded, setFoldedLoaded] = useState(false);
  // The live mode shows every section open and folds only for this session, so a section made a moment ago is not hidden under its own head.
  const [liveFolded, setLiveFolded] = useState<string[]>([]);
  const returnTo = useRef<{ cardId: string; scrollTop: number; sections: string } | null>(null);
  // Owner 2026-11-18: cards opened from the block «Карточки» of another card; «Назад» goes back up this chain before it returns to the grid.
  const [parentCards, setParentCards] = useState<string[]>([]);
  const backIntent = useRef(false);
  const lastShown = useRef("");
  const found = findGuide(sections, openCardId);
  const sectionRows = mergePlaceholders(sections, placeholders?.sections);
  const card = found?.card ?? null;
  const shownId = card?.id ?? "";
  // Owner 2026-11-25: the photo viewer of the open card (null: closed).
  const [viewing, setViewing] = useState<{ cardId: string; key: string; index: number } | null>(null);

  useLayoutEffect(() => {
    const root = scroller.current;
    const previous = lastShown.current;
    if (!root || previous === shownId) return;
    lastShown.current = shownId;
    if (shownId) {
      root.scrollTop = 0;
      page.current?.focus({ preventScroll: true });
      return;
    }
    const back = backIntent.current;
    backIntent.current = false;
    const saved = returnTo.current;
    root.scrollTop = back && saved && saved.cardId === previous && saved.sections === JSON.stringify(sections) ? saved.scrollTop : 0;
    returnTo.current = null; // a card opened from search later must not inherit this position
    if (back) (root.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(previous)}"]`) ?? root).focus({ preventScroll: true });
  }, [shownId, sections]);

  useEffect(() => {
    let ids: string[] | null = null;
    try {
      const stored = window.localStorage.getItem(guideFoldedStorageKey);
      const saved: unknown = stored === null ? null : JSON.parse(stored);
      if (Array.isArray(saved)) ids = saved.filter((id): id is string => typeof id === "string");
    } catch {}
    const restoreTimer = window.setTimeout(() => {
      if (ids) setFoldedIds(ids);
      setFoldedLoaded(true);
    }, 0);
    return () => window.clearTimeout(restoreTimer);
  }, []);

  useEffect(() => {
    if (!foldedLoaded) return;
    try { window.localStorage.setItem(guideFoldedStorageKey, JSON.stringify(foldedIds.filter((id) => sections.some((section) => section.id === id)))); } catch {}
  }, [foldedIds, foldedLoaded, sections]);

  const openNested = (cardId: string) => {
    if (shownId) setParentCards((current) => [...current, shownId]);
    onOpenCard(cardId);
  };
  const goBack = () => {
    const parent = parentCards[parentCards.length - 1];
    if (parent && findGuide(sections, parent)?.card) { setParentCards(parentCards.slice(0, -1)); onOpenCard(parent); return; }
    setParentCards([]);
    backIntent.current = true;
    onOpenCard("");
  };

  const openTile = (cardId: string) => {
    setParentCards([]);
    returnTo.current = { cardId, scrollTop: scroller.current?.scrollTop ?? 0, sections: JSON.stringify(sections) };
    onOpenCard(cardId);
  };

  // Owner 2026-11-18 (round 3): no sections column, also in a maximized window. Owner 2026-11-20: the open card and the nested cards fill the window.
  // Owner 2026-11-22, items 10-11 (variant 3 «Панель»): one rule for every card in a wide maximized window — the lead picture and the «Карточки»
  // blocks on the left, the rest on the right in the editor's order (lib/guide-card-panel.ts). A card without a picture, a normal window, a phone
  // keep the one column below. Item 25 (owner 2026-11-25): the live mode draws the same layout as the visitor, each block with its tools.
  const panel = wide && card ? guideCardPanel(card, Boolean(live)) : null;
  const lead = panel?.lead ?? null;
  const blockById = new Map((card?.blocks ?? []).map((block) => [block.id, block]));
  const leadPhoto = lead?.kind === "photo" ? blockById.get(lead.blockId) : undefined;
  // The pictures the visitor sees on this page: the «Панель» cover (whole, not the cut) and every photo with an address; the viewer shows one group of them.
  // Owner 2026-11-26: the live mode opens the same viewer on a click on a picture (not on its tools).
  const viewItems: GuideViewItem[] = !card ? [] : [
    ...(lead?.kind === "cover" ? [{ key: "cover", src: card.cover, caption: "" }] : []),
    ...card.blocks.flatMap((block) => (block.type === "photo" && block.url.trim() ? [{ key: block.id, src: block.url, caption: block.caption }] : [])),
  ];
  // Owner 2026-11-25 (item 3): the lead (the card's own picture) and the added photos are two groups: the lead opens alone, the photos walk among themselves.
  const leadKey = lead ? (lead.kind === "cover" ? "cover" : lead.blockId) : null;
  const openView = (key: string) => {
    const index = guideViewGroup(viewItems, leadKey, key).index;
    if (card && index >= 0) setViewing({ cardId: card.id, key, index });
  };
  const viewGroup = viewing && card && viewing.cardId === card.id ? guideViewGroup(viewItems, leadKey, viewing.key).items : [];
  const viewer = viewing && viewGroup.length ? viewing : null;
  const renderBlock = (id: string, labelled = false) => {
    const block = blockById.get(id);
    return block && card ? <GuideBlockView key={id} block={block} cardId={card.id} formattedText={formattedText} cardTitle={card.title} sections={sections} onOpenCard={openNested} onViewPhoto={openView} labelled={labelled} /> : null;
  };
  // LIVE-02 / item 25: in the live mode a block is a row of the card's order (its handle and ×) wherever the layout puts it.
  const blockIndex = new Map((card?.blocks ?? []).map((block, index) => [block.id, index]));
  const shownBlock = (id: string, labelled = false) => {
    const block = blockById.get(id);
    const order = live && block && card ? live.order({ kind: "guide-blocks", cardId: card.id }, blockIndex.get(id) ?? 0, blockName(block)) : null;
    return live && block && card && order ? <div className="live-block" key={id} {...order.rowProps}>{order.handle}{renderBlock(id, labelled)}{live.remove({ kind: "guide-block", cardId: card.id, blockId: id }, blockName(block))}</div> : renderBlock(id, labelled);
  };
  // The runs of the one column: photos that follow each other form one strip; the live mode counts a photo without an address too (its place to upload).
  const runs = card ? guideBlockRuns(card.blocks, Boolean(live)) : [];
  // Owner 2026-11-26 (polish): a card's cover is set in one place only — «Заменить» on the cover itself. Where the page does not draw the cover as
  // its lead (a normal window, a phone, a card led by a photo, a card with no cover yet), the live mode shows it as a tile's cover beside the
  // level, with the same tools and the same drop; once the cover leads the «Панель», this place is gone and the lead carries them.
  const coverPlace = live && card && lead?.kind !== "cover" ? live.image({ kind: "guide-card-cover", cardId: card.id }, {
    value: card.cover,
    framing: card.coverFraming,
    children: card.cover
      ? <span className="guide-tile-cover live-card-cover"><PortiaImage src={card.cover} alt="" recordId={`${card.id}:cover`} priority="lazy" icon="guide" className="is-fill is-compact" framing={tileFraming(card.coverFraming)} /></span>
      : <span className="guide-tile-cover live-card-cover is-empty" aria-hidden="true"><PortiaIcon name="guide" className="guide-tile-icon" /></span>,
  }) : null;
  // Owner 2026-11-26: a photo or a video is added where the card's pictures are (under the «Панель» gallery; in one column under its last photos,
  // or beside the cover when there are none); the bar of the text keeps the other kinds. The new one stands right after the last photo.
  const mediaBar = live && card ? live.addBar({ kind: "guide-card", cardId: card.id, part: "media", at: guideMediaPlace(card.blocks) }) : null;
  const lastPhotoRun = runs.reduce((last, run, index) => (run.kind === "photos" ? index : last), -1);
  const backBar = <div className="guide-back-bar"><button type="button" aria-label={parentCards.length ? "Назад к предыдущей карточке" : "Назад к списку карточек"} onClick={goBack}><span aria-hidden="true">←</span><span className="guide-back-label">Назад</span></button></div>;
  return <div className={`guide-app${lead ? " is-panel" : ""}`} ref={scroller} tabIndex={-1}>
    {banner}
    {found && card && panel && lead ? <div className="guide-panel">
      <aside className="guide-panel-side">
        {backBar}
        {live ? <div className="guide-panel-lead live-panel-lead">
          {/* Owner 2026-11-26: the cover is replaced on the cover itself («Заменить», a dropped file), like an added photo. */}
          {lead.kind === "cover"
            ? live.image({ kind: "guide-card-cover", cardId: card.id }, { value: card.cover, framing: card.coverFraming, children: <button type="button" className="guide-photo-open live-lead-open" aria-label="Открыть фото целиком" onClick={() => openView("cover")}><PortiaImage src={card.cover} alt="" recordId={`${card.id}:cover`} priority="lazy" icon="guide" className="is-fill" framing={tileFraming(card.coverFraming)} /></button> })
            : leadPhoto?.type === "photo" && live.image({ kind: "guide-photo-url", cardId: card.id, blockId: leadPhoto.id }, { value: leadPhoto.url, framing: leadPhoto.framing, children: <button type="button" className="guide-photo-open live-lead-open" aria-label="Открыть фото целиком" onClick={() => openView(leadPhoto.id)}><PortiaImage src={leadPhoto.url} alt={leadPhoto.caption} recordId={leadPhoto.id} priority="lazy" icon="guide" className="is-fill" framing={tileFraming(leadPhoto.framing)} /></button> })}
          {/* Owner 2026-11-27 (batch 14): the × of the lead photo is a corner chip of the picture, beside «Заменить ▾». */}
          {live && leadPhoto?.type === "photo" && live.remove({ kind: "guide-block", cardId: card.id, blockId: leadPhoto.id }, blockName(leadPhoto))}
        </div> : <button type="button" className="guide-panel-lead" aria-label="Открыть фото целиком" onClick={() => openView(lead.kind === "cover" ? "cover" : lead.blockId)}>
          {lead.kind === "cover"
            // Owner 2026-11-24 (item 18): the lead picture shows the part cut for the card. Owner 2026-11-25: never distorted (cover), and one size
            // in every card — the whole column (a cap by the picture's own pixels made it big in one card and small in another).
            ? <PortiaImage src={card.cover} alt="" recordId={`${card.id}:cover`} priority="lazy" icon="guide" className="is-fill" framing={tileFraming(card.coverFraming)} />
            : leadPhoto?.type === "photo" && <PortiaImage src={leadPhoto.url} alt={leadPhoto.caption} recordId={leadPhoto.id} priority="lazy" icon="guide" className="is-fill" framing={tileFraming(leadPhoto.framing)} />}
        </button>}
        {live && leadPhoto?.type === "photo"
          ? <div className="guide-panel-lead-caption live-panel-lead-tools">{live.text({ kind: "guide-photo-caption", cardId: card.id, blockId: leadPhoto.id }, leadPhoto.caption)}</div>
          : leadPhoto?.type === "photo" && leadPhoto.caption.trim() && <p className="guide-panel-lead-caption">{leadPhoto.caption}</p>}
        {panel.gallery.length > 0 && <div className="guide-panel-gallery guide-photo-strip">{panel.gallery.map((id) => shownBlock(id))}</div>}
        {mediaBar}
        {panel.side.map((id) => shownBlock(id, true))}
      </aside>
      <article className="guide-page" tabIndex={-1} ref={page}>
        <span className="eyebrow">{live ? live.cardSection(card.id, found.section.title) : found.section.title || "Без названия"}</span>
        <h1 className={hitId === card.id ? "search-hit" : undefined} {...(hitId === card.id ? { "data-search-hit": "true", "aria-current": "true" as const } : {})}>{live ? live.text({ kind: "guide-card-title", cardId: card.id }, card.title) : card.title || "Без названия"}</h1>
        {/* Owner 2026-11-26 («Справочник» is the site itself): the card's cover; who sees the card is in the editor's bar (owner 2026-11-27). */}
        {live && coverPlace && <div className="live-section-tools live-guide-card-tools">{coverPlace}</div>}
        <div className="guide-blocks">{panel.main.map((id) => shownBlock(id))}</div>
        {live && live.addBar({ kind: "guide-card", cardId: card.id, part: "text" })}
      </article>
    </div> : found && card ? <>
      {backBar}
      <article className="guide-page" tabIndex={-1} ref={page}>
        <span className="eyebrow">{live ? live.cardSection(card.id, found.section.title) : found.section.title || "Без названия"}</span>
        {/* The title carries the mark: a long page centred as a whole would hide its top. */}
        <h1 className={hitId === card.id ? "search-hit" : undefined} {...(hitId === card.id ? { "data-search-hit": "true", "aria-current": "true" as const } : {})}>{live ? live.text({ kind: "guide-card-title", cardId: card.id }, card.title) : card.title || "Без названия"}</h1>
        {/* Owner 2026-11-26 («Справочник» is the site itself): the card's cover; who sees the card is in the editor's bar (owner 2026-11-27). */}
        {live && <div className="live-section-tools live-guide-card-tools">{coverPlace}{lastPhotoRun < 0 && mediaBar}</div>}
        {!card.blocks.length && <p className="guide-section-empty">В карточке пока нет содержимого</p>}
        <div className="guide-blocks">{runs.map((run, index) => run.kind === "photos"
          // Owner 2026-11-25: photos that follow each other form one strip of thumbnails; text stays above or below, never beside them
          // (owner 2026-11-27, batch 14: a dragged text too — data-sort-run makes the strip one place for it).
          ? <Fragment key={`strip-${run.ids[0]}`}><div className="guide-photo-strip" data-sort-run={live ? "" : undefined}>{run.ids.map((id) => shownBlock(id))}</div>{index === lastPhotoRun && mediaBar}</Fragment>
          : shownBlock(run.id))}</div>
        {live && live.addBar({ kind: "guide-card", cardId: card.id, part: "text" })}
      </article>
    </> : lostLevel !== null ? <>
      <div className="guide-back-bar"><button type="button" aria-label="Назад к списку карточек" onClick={() => { backIntent.current = true; onOpenCard(""); }}><span aria-hidden="true">←</span><span className="guide-back-label">Назад</span></button></div>
      <RedactedPlaceholder variant="block" level={lostLevel} />
    </> : !sectionRows.length ? <><div className="guide-empty empty-state"><PortiaIllustration name="microscopeGuide" /><strong>{emptyCopy.guide.heading}</strong><span>{emptyCopy.guide.body}</span></div>{live && live.addBar({ kind: "guide-root" })}</>
    : <>
    {!sections.length && <div className="guide-empty empty-state"><PortiaIllustration name="microscopeGuide" /><strong>{levelCopy.sectionsNoOpen.heading}</strong><span>{levelCopy.sectionsNoOpen.body}</span></div>}
    {sectionRows.map((row, rowIndex) => {
      // D-10: a closed section is one bar in its place: no button, no photo, no chevron, no grid.
      if (row.kind === "redacted") return <section className="guide-section" key={row.slot}><RedactedPlaceholder variant="bar" level={row.requiredLevel} /></section>;
      const section = row.item;
      const folded = foldedIds.includes(section.id);
      const shut = live ? liveFolded.includes(section.id) : folded;
      const gridId = `guide-grid-${section.id}`;
      const cardRows = mergePlaceholders(section.cards, placeholders?.cards[section.id]);
      // LIVE-02: a section is a row of the order list; its keyboard button stands inside it.
      const order = live ? live.order({ kind: "guide-sections" }, rowIndex, section.title) : null;
      // Owner 2026-11-26 (batch 11): in the live mode a card is dragged into another section's grid, or onto its head (the end of that section).
      return <section className="guide-section" key={section.id} {...order?.rowProps} {...(live ? { "data-drop-group": section.id } : {})}>
        {order?.handle}
        {live ? <div className={`guide-section-head${section.photo ? " has-photo" : ""}`}>
          {section.photo && <PortiaImage src={section.photo} alt="" recordId={`${section.id}:band`} priority="lazy" icon="guide" className="guide-section-band is-fill is-quiet" framing={section.photoFraming} />}
          <span className="guide-section-title" id={`${gridId}-title`}>{live.text({ kind: "guide-section-title", sectionId: section.id }, section.title)}</span>
          <span className="live-section-photo">{live.image({ kind: "guide-section-photo", sectionId: section.id }, { value: section.photo, framing: section.photoFraming })}{/* owner 2026-11-27 (batch 14): a chip on the head, no row under it */}</span>
          <button type="button" className="live-fold" aria-expanded={!shut} aria-controls={gridId} aria-labelledby={`${gridId}-title`} onClick={() => setLiveFolded((current) => current.includes(section.id) ? current.filter((id) => id !== section.id) : [...current, section.id])}><span className="guide-section-chevron" aria-hidden="true" /></button>
          {live.remove({ kind: "guide-section", sectionId: section.id }, section.title)}
        </div> : <button type="button" className={`guide-section-head${section.photo ? " has-photo" : ""}`} aria-expanded={!folded} aria-controls={gridId} onClick={() => setFoldedIds((current) => current.includes(section.id) ? current.filter((id) => id !== section.id) : [...current, section.id])}>
          {section.photo && <PortiaImage src={section.photo} alt="" recordId={`${section.id}:band`} priority="lazy" icon="guide" className="guide-section-band is-fill is-quiet" framing={section.photoFraming} />}
          <span className="guide-section-title">{section.title || "Без названия"}</span>
          <span className="guide-section-chevron" aria-hidden="true" />
        </button>}
        <div className="guide-grid" id={gridId} hidden={shut} ref={guideColumns} {...(live ? { "data-sort-group": "guide-cards", "data-group-id": section.id } : {})}>
          {!cardRows.length && !live && <p className="guide-section-empty">В разделе пока нет карточек</p>}
          {cardRows.map((cardRow, cardIndex) => {
            if (cardRow.kind === "redacted") return <RedactedPlaceholder key={cardRow.slot} variant="tile" level={cardRow.requiredLevel} />;
            const tileOrder = live ? live.order({ kind: "guide-cards", sectionId: section.id }, cardIndex, cardRow.item.title, cardRow.item.id) : null;
            return <GuideTile key={cardRow.item.id} item={cardRow.item} hit={hitId === cardRow.item.id} onOpen={openTile} live={live && tileOrder ? { order: tileOrder, remove: live.remove({ kind: "guide-card", cardId: cardRow.item.id }, cardRow.item.title) } : undefined} />;
          })}
          {/* Owner 2026-11-26: the place to add a card is the next tile of the grid. */}
          {live && live.addTile({ kind: "guide-section", sectionId: section.id })}
        </div>
      </section>;
    })}
    {live && live.addBar({ kind: "guide-root" })}
    </>}
    {viewer && card && <GuidePhotoViewer items={viewGroup} index={Math.min(viewer.index, viewGroup.length - 1)} title={card.title || "Без названия"} onIndex={(index) => setViewing({ cardId: card.id, key: viewer.key, index })} onClose={() => setViewing(null)} />}
  </div>;
}

// Owner 2026-11-22, item 9 (variant Б): a tile grid counts its columns by its own width and by the width of its window (the nearest .app-window, the
// editor's window in the live mode; none — the viewport), lib/guide-tile.ts. The number goes straight into --guide-cols on the element: no React
// state, so a resize never re-renders the window (T-26.2-13). The callback ref returns its cleanup (React 19), which disconnects the observer.
function observeGuideColumns(grid: HTMLDivElement | null) {
  if (!grid || typeof ResizeObserver === "undefined") return;
  const frame = grid.closest<HTMLElement>(".app-window");
  let shown = "";
  const apply = () => {
    const columns = String(guideTileColumns({ gridWidth: grid.clientWidth, windowWidth: frame ? frame.offsetWidth : window.innerWidth }));
    if (columns === shown) return;
    shown = columns;
    grid.style.setProperty("--guide-cols", columns);
  };
  apply();
  const observer = new ResizeObserver(apply);
  observer.observe(grid);
  if (frame) observer.observe(frame); // a grid with its own cap does not change width with the window, the target does
  else window.addEventListener("resize", apply);
  return () => {
    observer.disconnect();
    if (!frame) window.removeEventListener("resize", apply);
  };
}
const useGuideColumns = () => useCallback((grid: HTMLDivElement | null) => observeGuideColumns(grid), []);

// Owner 2026-11-18 (round 2): one tile for the section grid and for the block «Карточки». A tile is always 4:3, so a cover keeps the position and zoom
// the editor saved but never the free proportions of its frame (an old frame with its own ratio cropped some covers differently from the rest).
const tileFraming = (framing: ImageFraming | undefined): ImageFraming | undefined => (framing && framing.ratio !== undefined ? { x: framing.x, y: framing.y, zoom: framing.zoom } : framing);

function GuideTile({ item, hit, onOpen, live }: { item: GuideSection["cards"][number]; hit: boolean; onOpen: (id: string) => void; /** LIVE-02: the tile is a row of the order list and has a remove button; absent for a visitor. */ live?: { order: LiveOrder; remove: ReactNode } }) {
  // Owner 2026-11-21, item 23: every tile is one size. A tile with no cover draws the same 16:10 area with the guide icon, the title field is a fixed three lines
  // (the font shrinks first, lib/guide-tile.ts), and the full title is the tile's `title` (React sets it as text, never as markup).
  const tile = <button type="button" className={`guide-tile${hit ? " search-hit" : ""}`} title={item.title || "Без названия"} data-card-id={item.id} data-title-fit={guideTileTitleFit(item.title || "Без названия")} {...(hit ? { "data-search-hit": "true", "aria-current": "true" as const } : {})} onClick={() => onOpen(item.id)}>
    {item.cover
      ? <span className="guide-tile-cover"><PortiaImage src={item.cover} alt="" recordId={`${item.id}:cover`} priority="lazy" icon="guide" className="is-fill is-compact" framing={tileFraming(item.coverFraming)} /></span>
      : <span className="guide-tile-cover is-empty" aria-hidden="true"><PortiaIcon name="guide" className="guide-tile-icon" /></span>}
    <span className="guide-tile-title">{item.title || "Без названия"}</span>
  </button>;
  return live ? <div className="live-tile" {...live.order.rowProps}>{live.order.handle}{tile}{live.remove}</div> : tile;
}

// A short name of a block for the live mode's labels: the text the visitor would see first, if the block has one; never a Russian word.
const blockName = (block: GuideBlock) => (block.type === "heading" ? block.text : block.type === "callout" ? block.label : "").slice(0, 40);

function GuideBlockView({ block, cardId, formattedText, cardTitle, sections, onOpenCard, labelled = false, onViewPhoto }: { block: GuideBlock; cardId: string; formattedText: PortiaContent["formattedText"]; cardTitle: string; sections: GuideSection[]; onOpenCard: (id: string) => void; /** «Панель»: a «Карточки» block in the left column carries a small label. */ labelled?: boolean; /** Owner 2026-11-25: a click on a photo opens it whole. */ onViewPhoto?: (blockId: string) => void }) {
  const live = useLiveEdit("guide");
  const guideColumns = useGuideColumns();
  const richKey = { kind: "guide-block-text", cardId, blockId: block.id } as const;
  if (block.type === "cards") {
    // Only cards this visitor has: a closed or deleted card is left out, and an empty block draws nothing.
    const cards = block.cardIds.map((id) => findGuide(sections, id)?.card).filter((item): item is NonNullable<typeof item> => !!item);
    // Owner 2026-11-26 (polish): in the live mode the place to add a card to the block is the last tile of its grid, beside the other tiles.
    const picker = live ? live.cards({ kind: "guide-cards-block", cardId, blockId: block.id }, block.cardIds) : null;
    const grid = cards.length || picker ? <div className="guide-grid guide-nested-cards" ref={guideColumns}>{cards.map((item) => <GuideTile key={item.id} item={item} hit={false} onOpen={onOpenCard} />)}{picker}</div> : null;
    // Owner 2026-11-26: the live «Панель» draws the visitor's labelled frame of the block too, so its tiles have the visitor's size.
    if (labelled && grid) return <div className="guide-panel-cards"><span className="guide-panel-cards-label">Карточки</span>{grid}</div>;
    return grid;
  }
  if (block.type === "heading") return live ? <h2 className="guide-heading">{live.text({ kind: "guide-heading", cardId, blockId: block.id }, block.text)}</h2> : block.text.trim() ? <h2 className="guide-heading">{block.text}</h2> : null;
  if (block.type === "text") return live ? live.rich(richKey, { text: block.text, document: formattedText[portiaTextKey.guideBlock(block.id)], className: "info-document-copy" }) : <FormattedText className="info-document-copy" text={block.text} document={formattedText[portiaTextKey.guideBlock(block.id)]} />;
  if (block.type === "table") {
    if (live) return <div className="guide-table"><dl className="info-ledger info-classification">{block.rows.map((row) => <div key={row.id}>
      <dt>{live.text({ kind: "guide-table-key", cardId, blockId: block.id, rowId: row.id }, row.key)}</dt>
      <dd>{live.text({ kind: "guide-table-value", cardId, blockId: block.id, rowId: row.id }, row.value)}{live.remove({ kind: "guide-table-row", cardId, blockId: block.id, rowId: row.id }, row.key)}</dd>
    </div>)}</dl>{live.addBar({ kind: "guide-table", cardId, blockId: block.id })}</div>;
    return <div className="guide-table"><dl className="info-ledger info-classification">{block.rows.filter((row) => row.key || row.value).map((row) => <div key={row.id}><dt>{row.key}</dt><dd>{row.value}</dd></div>)}</dl></div>;
  }
  if (block.type === "photo") return block.url || live ? <GuidePhoto block={block} cardId={cardId} onView={onViewPhoto} /> : null;
  if (block.type === "video") return live ? <>{live.video({ kind: "guide-video-url", cardId, blockId: block.id }, block.videoId)}{block.videoId ? <YoutubeFigure videoId={block.videoId} title={cardTitle || "Без названия"} /> : null}</> : block.videoId ? <YoutubeFigure videoId={block.videoId} title={cardTitle || "Без названия"} /> : null;
  return <aside className="guide-callout">
    {live ? <span className="guide-callout-label">{live.text({ kind: "guide-callout-label", cardId, blockId: block.id }, block.label)}</span> : block.label.trim() && <span className="guide-callout-label">{block.label}</span>}
    {live ? live.rich(richKey, { text: block.text, document: formattedText[portiaTextKey.guideBlock(block.id)], className: "info-document-copy" }) : <FormattedText className="info-document-copy" text={block.text} document={formattedText[portiaTextKey.guideBlock(block.id)]} />}
  </aside>;
}

// Owner 2026-11-25: a card photo is a thumbnail of one height, the --guide-photo-cap of its place (a strip in a normal window, 140px in the
// «Панель»), at its own proportions: never wider than its place, never enlarged past its own pixels, the frame hugs it. The author's width and
// side are no longer read. A frame «Видимая часть» keeps its cut at the same height. A click opens the whole picture (GuidePhotoViewer).
function GuidePhoto({ block, cardId, onView }: { block: Extract<GuideBlock, { type: "photo" }>; cardId: string; onView?: (blockId: string) => void }) {
  const live = useLiveEdit("guide");
  const framed = !!block.framing;
  // The box stands before the photo loads (the frame's proportions, otherwise 16:9 with the whole photo inside), so the text under it never jumps.
  const box = mediaBox("guide-photo", { framing: block.framing });
  const picture = framed ? <PortiaImage src={block.url} alt={block.caption} recordId={block.id} priority="lazy" icon="guide" framing={block.framing} box={box} />
    : <PortiaImage src={block.url} alt={block.caption} recordId={block.id} priority="lazy" icon="guide" box={box} />;
  const width = block.framing?.ratio ? `min(100%, calc(var(--guide-photo-cap, min(45svh, 400px)) * ${block.framing.ratio / 1000}))` : "min(100%, calc(var(--guide-photo-cap, min(45svh, 400px)) * 16 / 9))";
  const caption = block.caption.trim();
  // Owner 2026-11-26: the live mode draws the visitor's own tile (the blurred fill, the click that opens the viewer); its tools stand over it.
  const tile = onView ? <button type="button" className="guide-photo-open" aria-label={caption ? `Открыть фото: ${caption}` : "Открыть фото"} onClick={() => onView(block.id)}>
    {/* Owner 2026-11-25: a tile's free space shows the picture itself, blurred, not a flat dark field (as in the viewer). */}
    <PortiaImage src={block.url} alt="" recordId={`${block.id}:blur`} priority="lazy" icon="guide" className="guide-photo-blur" />
    {picture}
  </button> : picture;
  return <figure className={`info-block-photo guide-photo${framed ? " is-framed" : ""}`} style={{ width }}>
    {/* Owner 2026-11-26: a photo with no picture yet keeps a tile's empty place (the empty cover), so it is seen where it was added. */}
    {live ? live.image({ kind: "guide-photo-url", cardId, blockId: block.id }, { value: block.url, framing: block.framing, children: block.url ? tile : <span className="guide-tile-cover live-card-cover is-empty" aria-hidden="true"><PortiaIcon name="guide" className="guide-tile-icon" /></span> }) : tile}
    {live ? <figcaption>{live.text({ kind: "guide-photo-caption", cardId, blockId: block.id }, block.caption)}</figcaption> : caption && <figcaption>{block.caption}</figcaption>}
  </figure>;
}

export type GuideViewItem = { key: string; src: string; caption: string };

// Owner 2026-11-25: the whole picture at its own size (limited only by the screen), over the 32px grid. A native modal dialog: focus stays
// inside, Esc / × / a click on the backdrop close it, ← → step through the card's photos, focus returns to the thumbnail that opened it.
export function GuidePhotoViewer({ items, index, title, onIndex, onClose }: { items: GuideViewItem[]; index: number; title: string; onIndex: (index: number) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (element && !element.open) element.showModal();
    return () => {
      if (element?.open) element.close();
      opener?.focus({ preventScroll: true });
    };
  }, []);
  const item = items[index];
  if (!item) return null;
  const many = items.length > 1;
  const step = (direction: 1 | -1) => onIndex((index + direction + items.length) % items.length);
  return <dialog ref={dialog} className="portia-dialog guide-viewer" aria-label={`${title}: фото ${index + 1} из ${items.length}`}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    onKeyDown={(event) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); }
      else if (many && event.key === "ArrowRight") { event.preventDefault(); step(1); }
      else if (many && event.key === "ArrowLeft") { event.preventDefault(); step(-1); }
    }}>
    <div className="guide-viewer-body">
      <div className="guide-viewer-stage">
        {/* Owner 2026-11-25: the free space beside the picture is the same picture, enlarged and blurred, not a flat dark field. */}
        <PortiaImage src={item.src} alt="" recordId={`${item.key}:view-blur`} priority="lazy" icon="guide" className="guide-viewer-blur" />
        <PortiaImage src={item.src} alt={item.caption || title} recordId={`${item.key}:view`} priority="lazy" icon="guide" />
      </div>
      <div className="guide-viewer-bar">
        <span className="guide-viewer-caption">{item.caption.trim() || title}</span>
        {many && <span className="guide-viewer-count">{index + 1} / {items.length}</span>}
        {many && <button type="button" onClick={() => step(-1)} aria-label="Предыдущее фото">←</button>}
        {many && <button type="button" onClick={() => step(1)} aria-label="Следующее фото">→</button>}
        <button type="button" onClick={onClose} aria-label="Закрыть">×</button>
      </div>
    </div>
  </dialog>;
}

// The one YouTube figure for «Информация» and «Справочник»: nocookie embed, id validated by normalizePortiaContent (D-09); default referrer policy, YouTube refuses embeds without a Referer.
// Owner 2026-11-25: «Информация» draws it only in the dialog of its video card, after the visitor's own click, so there it starts playing (autoplay).
export function YoutubeFigure({ videoId, title, autoplay = false }: { videoId: string; title: string; autoplay?: boolean }) {
  return <figure className="info-block-video"><iframe title={`Видео YouTube: ${title}`} loading="lazy" sandbox={embedSandbox} allow={`${autoplay ? "autoplay; " : ""}accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share`} allowFullScreen referrerPolicy="strict-origin-when-cross-origin" src={`https://www.youtube-nocookie.com/embed/${videoId}${autoplay ? "?autoplay=1" : ""}`} /><figcaption><a href={`https://www.youtube.com/watch?v=${videoId}`} target="_blank" rel="noopener noreferrer">Открыть на YouTube ↗</a></figcaption></figure>;
}
