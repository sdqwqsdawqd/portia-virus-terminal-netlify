"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { defaultImageFraming, imageFramingLimits, imageFramingStep, imageFramingStyles, normalizeImageFraming, type ImageFraming } from "@/lib/image-framing";
import { coverFractions, frameAspectFor, frameFromHandle, framingFromDrag, framingFromKey, framingFromWindow, framingWithZoom, settleFraming, stageLayout, type FrameHandle, type FrameKind, type Rect, type Size, type StageLayout } from "@/lib/image-framing-crop";

// D-66/D-67 (20-56, replaces the three sliders of D-63 / 20-53): under a picture field of the editor stands a compact block «Видимая часть»: a small preview of what the site
// shows, in a frame of the proportions of its place, and the button «Изменить». The button opens the dialog «Видимая часть» (a native <dialog> in the top layer, like ConfirmDialog):
// the whole picture dimmed, a light frame with the proportions of the place, the picture bright inside the frame, one slider «Масштаб», «Во весь кадр», «Как было», «Отмена», «Применить».
// The picture is moved under the frame by the pointer or by the arrow keys of the element «Положение картинки» (steps of 5). The preview is the picture of the site (the same `.portia-image`
// frame and the same imageFramingStyles); it does not import PortiaImage: the template builder shares the editor's picture field, and its import graph may hold no desktop module
// (portia-template-builder.test). Geometry lives in lib/image-framing-crop.ts. Every value that leaves the dialog goes through normalizeImageFraming: the default frame is never stored.
// The captions are short (D-56) and live here, not in the editor file (D-58).

/** The place of the site the picture is shown in: a band across a «Справочник» section, a 4:3 card cover, the picture as it lies (dossier, mutation, «Информация», «Корзина»),
 *  or a free frame whose proportions the editor drags (a photo block of a «Справочник» card, owner 2026-11-18). */
export type ImageFramingBox = FrameKind;

const subscribeResize = (notify: () => void) => {
  window.addEventListener("resize", notify);
  return () => window.removeEventListener("resize", notify);
};
const readViewportWidth = () => window.innerWidth;
const serverViewportWidth = () => 1440;

// The preview of a picture that lies whole fits this box; a band takes the width of the block (up to the cap in the style sheet), a cover is 4:3.
const bigPreviewBox: Size = { width: 200, height: 112 };
// Owner 2026-11-26 (polish): the compact picture popover of the live mode keeps a small preview of the visible part.
const smallPreviewBox: Size = { width: 96, height: 56 };

function previewStyle(box: ImageFramingBox, aspect: number, natural: Size | undefined, small = false): React.CSSProperties {
  const naturalPreviewBox = small ? smallPreviewBox : bigPreviewBox;
  if (box === "free") {
    const fit = Math.min(naturalPreviewBox.width / aspect, naturalPreviewBox.height);
    return { width: fit * aspect, height: fit };
  }
  if (box !== "natural") return { aspectRatio: String(aspect) };
  const fit = natural ? Math.min(naturalPreviewBox.width / natural.width, naturalPreviewBox.height / natural.height) : 0;
  return natural ? { width: natural.width * fit, height: natural.height * fit } : { width: naturalPreviewBox.height * (4 / 3), height: naturalPreviewBox.height };
}

export function ImageFramingEditor({ src, framing, box, label, small = false, placeAspect, onChange }: {
  src: string;
  framing: ImageFraming | undefined;
  box: ImageFramingBox;
  /** Owner 2026-11-26 (batch 11): the proportions (width / height) of the box the picture is shown in on the page, measured there. Given, the frame
   *  has exactly them (a fixed frame, like a cover), so what the editor frames is what the visitor's box shows. */
  placeAspect?: number;
  /** The label of the picture field: read after the caption, so that several blocks on one page differ for a screen reader. */
  label: string;
  /** Owner 2026-11-26 (polish): a small preview, for the compact picture popover of the live mode. */
  small?: boolean;
  onChange: (framing: ImageFraming | undefined) => void;
}) {
  // A new address is a new picture: the size, the open dialog and the preview start over.
  const fixed = placeAspect && Number.isFinite(placeAspect) && placeAspect > 0 ? placeAspect : undefined;
  // A measured place is a fixed frame: no free proportions are kept or stored (the box of the page decides them).
  const shown = fixed && framing?.ratio !== undefined ? { x: framing.x, y: framing.y, zoom: framing.zoom } : framing;
  return <FramingBlock key={src} src={src} framing={shown} box={fixed ? "tile" : box} fixedAspect={fixed} label={label} small={small} onChange={onChange} />;
}

function FramingBlock({ src, framing, box, fixedAspect, label, small, onChange }: { src: string; framing: ImageFraming | undefined; box: ImageFramingBox; fixedAspect?: number; label: string; small: boolean; onChange: (framing: ImageFraming | undefined) => void }) {
  const titleId = useId();
  const fieldId = useId();
  const changeRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [natural, setNatural] = useState<Size | undefined>();
  const viewportWidth = useSyncExternalStore(subscribeResize, readViewportWidth, serverViewportWidth);
  const current = normalizeImageFraming(framing);
  const aspect = fixedAspect ?? frameAspectFor(box, { image: natural, viewportWidth, ratio: current?.ratio });
  const reportSize = useCallback((size: Size) => setNatural((previous) => (previous && previous.width === size.width && previous.height === size.height ? previous : size)), []);

  // The focus goes back to «Изменить» once the dialog is gone (while it is open the page is inert).
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open) changeRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  return <div className={`image-framing image-framing-${box}`} role="group" aria-labelledby={`${titleId} ${fieldId}`}>
    <div className="image-framing-head">
      <strong id={titleId} className="image-framing-title">Видимая часть</strong>
      <button ref={changeRef} type="button" className="secondary-control image-framing-change" aria-haspopup="dialog" onClick={() => setOpen(true)}>Изменить</button>
    </div>
    <span id={fieldId} className="sr-only">{label}</span>
    <div className={`image-framing-preview ${box}`} style={previewStyle(box, aspect, natural, small)}>
      <FramedPreview src={src} framing={current} fill onSize={reportSize} />
    </div>
    {open && <FramingDialog src={src} label={label} box={box} fixedAspect={fixedAspect} initial={current} natural={natural} onSize={reportSize} viewportWidth={viewportWidth}
      onApply={(next) => { onChange(next); setOpen(false); }} onCancel={() => setOpen(false)} />}
  </div>;
}

/** The picture as the site draws it: a quiet skeleton until it loads, then the frame clips it and the numbers of the frame place it. Remounted per address. */
function FramedPreview({ src, framing, fill, onSize }: { src: string; framing: ImageFraming | undefined; fill: boolean; onSize: (size: Size) => void }) {
  const [loaded, setLoaded] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);
  const styles = imageFramingStyles(framing);
  const settle = useCallback((image: HTMLImageElement) => {
    if (!image.naturalWidth || !image.naturalHeight) return;
    setLoaded(true);
    onSize({ width: image.naturalWidth, height: image.naturalHeight });
  }, [onSize]);
  // An image that finished loading before React attached `onLoad` (a cached one) reports itself here.
  useEffect(() => { if (imageRef.current?.complete) settle(imageRef.current); }, [settle]);
  return <span className={`portia-image ${loaded ? "is-loaded" : "is-loading"}${fill ? " is-fill" : ""}`} data-framing={styles.frame ? "true" : undefined} style={styles.frame}>
    {!loaded && <span className="portia-image-skeleton" aria-hidden="true" />}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img ref={imageRef} src={src} alt="" style={styles.image} loading="lazy" decoding="async" referrerPolicy="no-referrer" onLoad={(event) => settle(event.currentTarget)} />
  </span>;
}

/** Tab and Shift+Tab go round the five stops of the dialog (D-66, STAB-A11Y-01): past the last one the browser would hand the focus to its own interface (or leave it where it is),
 *  so the dialog takes it to the first, and the other way round. The page behind a modal dialog is inert, so nothing outside can take the focus. */
function keepFocusInside(event: React.KeyboardEvent<HTMLDialogElement>) {
  const dialog = event.currentTarget;
  const stops = Array.from(dialog.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [tabindex="0"]'));
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (!first || !last) return;
  const active = document.activeElement;
  const inside = !!active && dialog.contains(active);
  if (event.shiftKey ? !inside || active === first : !inside || active === last) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

type Drag = { pointerId: number; startX: number; startY: number; framing: ImageFraming; layout: StageLayout };

// Owner 2026-11-18: the frame is also resized by its handles. A place with its own proportions (band, cover, a dossier picture) keeps them, so its four
// corners and four edges change only the zoom; a free frame changes its proportions as well.
const frameHandles: FrameHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
/** The ratio of a free frame survives the helpers of the crop module, which know only x, y and zoom. */
const keepRatio = (framing: ImageFraming, ratio: number | undefined): ImageFraming => (ratio === undefined ? framing : { ...framing, ratio });

function FramingDialog({ src, label, box, fixedAspect, initial, natural, onSize, viewportWidth, onApply, onCancel }: {
  src: string;
  label: string;
  box: ImageFramingBox;
  fixedAspect?: number;
  initial: ImageFraming | undefined;
  natural: Size | undefined;
  onSize: (size: Size) => void;
  viewportWidth: number;
  onApply: (framing: ImageFraming | undefined) => void;
  onCancel: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const stopDragRef = useRef<(() => void) | null>(null);
  const titleId = useId();
  const labelId = useId();
  // The state of the window is its own: the draft of the editor changes only on «Применить».
  const [draft, setDraft] = useState<ImageFraming>(initial ?? { ...defaultImageFraming });
  const [stage, setStage] = useState<Size | undefined>();
  // While a handle is dragged the picture stands still and the frame follows the pointer; the framing is computed when the handle is let go.
  const [resizing, setResizing] = useState<{ image: Rect; frame: Rect } | null>(null);

  const aspect = fixedAspect ?? frameAspectFor(box, { image: natural, viewportWidth, ratio: draft.ratio });
  const cover = natural ? coverFractions(natural, aspect) : undefined;
  const layout = natural && stage ? stageLayout({ image: natural, frameAspect: aspect, framing: draft, stage }) : undefined;
  const shown = resizing ?? (layout ? { image: layout.image, frame: layout.frame } : undefined);
  // Owner 2026-11-26 (batch 11): an axis the picture fills exactly at this zoom cannot move; the dialog says so and how to free it, and the pointer shows
  // which ways the picture goes.
  const stuck = layout && !resizing ? (!layout.canMoveX && !layout.canMoveY ? "both" : !layout.canMoveX ? "x" : !layout.canMoveY ? "y" : null) : null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    stageRef.current?.focus();
  }, []);

  // The stage is as big as the style sheet makes it; the layout follows its size (a window resize, a phone turned around).
  useLayoutEffect(() => {
    const element = stageRef.current;
    if (!element) return;
    const read = () => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      setStage((previous) => (width <= 0 || height <= 0 ? previous : previous && previous.width === width && previous.height === height ? previous : { width, height }));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => { if (imageRef.current?.complete && imageRef.current.naturalWidth) onSize({ width: imageRef.current.naturalWidth, height: imageRef.current.naturalHeight }); }, [onSize]);
  useEffect(() => () => stopDragRef.current?.(), []);

  // «Как было» is off while the draft still holds the frame the window opened with (a missing frame counts as the whole picture).
  const start = initial ?? defaultImageFraming;
  const unchanged = draft.x === start.x && draft.y === start.y && draft.zoom === start.zoom && draft.ratio === start.ratio;

  const setZoom = (zoom: number) => setDraft((previous) => keepRatio(cover ? framingWithZoom(previous, zoom, cover) : { ...previous, zoom }, previous.ratio));
  const apply = () => onApply(normalizeImageFraming(keepRatio(cover ? settleFraming(draft, cover) : draft, draft.ratio)));

  const onHandlePointerDown = (handle: FrameHandle) => (event: React.PointerEvent<HTMLSpanElement>) => {
    if (!layout || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.preventDefault();
    event.stopPropagation();
    stopDragRef.current?.();
    const pointerId = event.pointerId;
    const start = { x: event.clientX, y: event.clientY };
    const image = layout.image;
    const frame0 = layout.frame;
    const keepAspect = box !== "free";
    // The zoom limit: the frame never shows less than a third of the share it covers at 100%.
    const minWidth = keepAspect ? (layout.cover.fw / 3) * image.width : 0;
    const minHeight = keepAspect ? (layout.cover.fh / 3) * image.height : 0;
    let last: Rect = frame0;
    setResizing({ image, frame: frame0 });
    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      last = frameFromHandle(frame0, image, handle, { dx: moveEvent.clientX - start.x, dy: moveEvent.clientY - start.y }, keepAspect, minWidth, minHeight);
      setResizing({ image, frame: last });
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      stopDragRef.current = null;
      setResizing(null);
    };
    const end = (endEvent: PointerEvent) => {
      if (endEvent.pointerId !== pointerId) return;
      if (last !== frame0) setDraft(framingFromWindow(image, last, box));
      stop();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    stopDragRef.current = stop;
  };

  const onStageKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!event.key.startsWith("Arrow")) return;
    // The arrows belong to the picture here, not to the window of the editor or the desktop behind the dialog.
    event.preventDefault();
    event.stopPropagation();
    if (layout) setDraft(keepRatio(framingFromKey(draft, event.key, layout), draft.ratio));
  };

  const onStagePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!layout || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.preventDefault();
    stageRef.current?.focus();
    stopDragRef.current?.();
    const drag: Drag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, framing: draft, layout };
    dragRef.current = drag;
    // Capture keeps the stream of events on the stage; where it is refused the listeners of the browser window carry the drag as well.
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* the window listeners below are enough */ }
    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== drag.pointerId) return;
      setDraft(keepRatio(framingFromDrag(drag.framing, { dx: moveEvent.clientX - drag.startX, dy: moveEvent.clientY - drag.startY }, drag.layout), drag.framing.ratio));
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      dragRef.current = null;
      stopDragRef.current = null;
    };
    const end = (endEvent: PointerEvent) => { if (endEvent.pointerId === drag.pointerId) stop(); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    stopDragRef.current = stop;
  };

  // Owner 2026-11-26 (the «Заменить» → «Видимая часть» glitch): the dialog is drawn into document.body. Opened from a picture of the site in the live
  // editor it stood inside that picture's own element (a «Справочник» photo, a dossier picture), whose picture rules (`.guide-photo img { max-width: 100%;
  // max-height: … }`) reached its two images: the picture was squeezed into the stage, stretched on zoom and no longer followed the frame. It is a modal
  // in the top layer either way; marked as a floating layer, so a press in it does not close the popover it was opened from.
  return createPortal(<dialog
    ref={dialogRef}
    className="portia-dialog image-framing-dialog"
    data-floating-layer=""
    aria-modal="true"
    aria-labelledby={`${titleId} ${labelId}`}
    // Esc (and the back gesture of a phone) is «Отмена»: handled here, so that the shortcuts of the desktop behind the dialog do not hear it.
    onCancel={(event) => { event.preventDefault(); onCancel(); }}
    onKeyDown={(event) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); }
      else if (event.key === "Tab") keepFocusInside(event);
    }}
  >
    <div>
      <div className="image-framing-dialog-head">
        <h2 id={titleId}>Видимая часть</h2>
        <p id={labelId}>{label}</p>
      </div>
      <div
        ref={stageRef}
        className="image-framing-stage"
        role="slider"
        tabIndex={0}
        aria-label="Положение картинки"
        aria-valuemin={imageFramingLimits.position.min}
        aria-valuemax={imageFramingLimits.position.max}
        aria-valuenow={Math.round(draft.x)}
        aria-valuetext={`по горизонтали ${Math.round(draft.x)} %, по вертикали ${Math.round(draft.y)} %`}
        data-step={imageFramingStep}
        data-moves={stuck === "both" ? "none" : stuck === "x" ? "y" : stuck === "y" ? "x" : "xy"}
        onKeyDown={onStageKeyDown}
        onPointerDown={onStagePointerDown}
      >
        {!layout && <span className="portia-image-skeleton" aria-hidden="true" />}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img ref={imageRef} className="image-framing-dim" src={src} alt="" draggable={false} decoding="async" referrerPolicy="no-referrer" onLoad={(event) => { if (event.currentTarget.naturalWidth) onSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight }); }}
          style={shown ? { left: shown.image.x, top: shown.image.y, width: shown.image.width, height: shown.image.height } : { visibility: "hidden" }} />
        {shown && <div className={`image-framing-window${resizing ? " is-resizing" : ""}`} style={{ left: shown.frame.x, top: shown.frame.y, width: shown.frame.width, height: shown.frame.height }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="image-framing-lit" src={src} alt="" aria-hidden="true" draggable={false} decoding="async" referrerPolicy="no-referrer"
            style={{ left: shown.image.x - shown.frame.x, top: shown.image.y - shown.frame.y, width: shown.image.width, height: shown.image.height }} />
          {frameHandles.map((handle) => <span key={handle} className={`image-framing-handle is-${handle}`} aria-hidden="true" onPointerDown={onHandlePointerDown(handle)} />)}
        </div>}
      </div>
      <p className="image-framing-stuck" aria-live="polite">{stuck === "both" ? "Чтобы двигать, увеличьте масштаб" : stuck === "x" ? "Вбок — только при большем масштабе" : stuck === "y" ? "Вверх-вниз — только при большем масштабе" : ""}</p>
      <div className="image-framing-zoom">
        <svg className="image-framing-zoom-icon small" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="6" y="7" width="12" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M6.5 15l3.5-3.5 2.5 2.5 2-2 3 3" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>
        <input type="range" aria-label="Масштаб" min={imageFramingLimits.zoom.min} max={imageFramingLimits.zoom.max} step={imageFramingStep} value={draft.zoom} aria-valuetext={`${draft.zoom} %`} onChange={(event) => setZoom(Number(event.target.value))} />
        <svg className="image-framing-zoom-icon large" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M3.5 16.5l5-5 4 4 3-3 5 5" fill="none" stroke="currentColor" strokeWidth="1.6" /><circle cx="16.5" cy="9" r="1.6" fill="currentColor" /></svg>
        <output className="image-framing-zoom-value" aria-hidden="true">{draft.zoom} %</output>
      </div>
      <div className="portia-dialog-actions image-framing-actions">
        {/* Owner 2026-12-02 («не можешь вернуться к тому, что было ранее»): two ways back, both plain. «Во весь кадр» shows the whole picture
            (the frame of the old «Сбросить»); «Как было» returns the frame the picture had when the window opened, and is off while nothing moved. */}
        <button type="button" className="secondary-control image-framing-reset" onClick={() => setDraft({ ...defaultImageFraming, ...(draft.ratio !== undefined ? { ratio: draft.ratio } : {}) })}>Во весь кадр</button>
        <button type="button" className="secondary-control image-framing-revert" aria-disabled={unchanged || undefined} onClick={() => { if (!unchanged) setDraft(initial ?? { ...defaultImageFraming }); }}>Как было</button>
        <button type="button" className="secondary-control" onClick={onCancel}>Отмена</button>
        <button type="button" className="primary-control" onClick={apply}>Применить</button>
      </div>
    </div>
  </dialog>, document.body);
}
