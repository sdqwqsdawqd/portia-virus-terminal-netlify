"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type DragEvent as ReactDragEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { dossierTabs, type DossierTab } from "@/lib/editor-changes";
import { makeId } from "@/lib/editor-items";
import { isSignificantRemoval } from "@/lib/live-edit";
import { classificationOptions, scientistLogPlainText, virusStatusText, type Virus } from "@/lib/portia-content";
import { LevelPicker } from "@/components/portia-level-picker";
import { levelCopy } from "@/lib/level-copy";
import { ImageFramingEditor, type ImageFramingBox } from "@/components/portia-image-framing";
import type { ImageFraming } from "@/lib/image-framing";
import { isLocalMediaPath } from "@/lib/media-url";
import { MAX_SCIENTIST_LOGS } from "@/lib/content-limits";
import { dropPlaces, dropSlot, edgeMarker, edgeScroll, moveTarget, sameLine, type DragPoint } from "@/lib/drag-order";
import { HOLD_MS, hasPlaceToGo, holdStep, holdTargetAllowed, idleHold, type HoldState, type HoldTarget } from "@/lib/hold-gesture";
import { classificationIconFor, PortiaIcon } from "@/components/portia-icons";
import { CardTabs, cardTabsCopy, useCardTabSelection } from "@/components/portia-editor-card-tabs";
import { TRANSMISSION_CHOICES, formatTransmissionRoutes, parseTransmissionRoutes, toggleTransmissionRoute, transmissionDescription } from "@/lib/transmission-routes";
import { ROUTE_PANEL_WIDTH, routeAnchorVisible, routePanelPlacement, type RoutePanelPlace } from "@/lib/route-dropdown-position";
import { usePopoverFit } from "@/components/portia-popover-fit";

type ImagePlacement = "dossier" | "mutation" | "recycle" | "guide" | "employee";

function mediaUrlFromText(value: string) {
  const trimmed = value.trim();
  const markdown = trimmed.match(/^!\[[^\]]*\]\((https:\/\/[^\s)]+)\)$/i);
  const plain = trimmed.match(/https:\/\/[^\s<>"']+/i);
  const extracted = (markdown?.[1] ?? plain?.[0] ?? (isLocalMediaPath(trimmed) ? trimmed : "")).replace(/[),.;]+$/, "");
  if (!extracted) return trimmed;

  try {
    const url = new URL(extracted, window.location.origin);
    if ((url.hostname === "giphy.com" || url.hostname === "www.giphy.com") && url.pathname.startsWith("/gifs/")) {
      const id = url.pathname.split("/").filter(Boolean).at(-1)?.split("-").at(-1);
      if (id && /^[a-z0-9]+$/i.test(id)) return `https://media.giphy.com/media/${id}/giphy.gif`;
    }
  } catch {}

  return extracted;
}

// After a lifted element is let go the browser still fires the click of the press: it is swallowed once, so a held tab or card head does not also open or fold.
function swallowNextClick() {
  const swallow = (event: Event) => { event.stopPropagation(); event.preventDefault(); done(); };
  const timer = window.setTimeout(() => done(), 100);
  function done() {
    window.clearTimeout(timer);
    window.removeEventListener("click", swallow, { capture: true });
  }
  window.addEventListener("click", swallow, { capture: true });
}

// What was pressed, as the hold model wants to know it: a field, a link, text being edited, an action button or a nested row never starts a hold.
function holdTargetOf(target: EventTarget | null, row: HTMLElement): HoldTarget {
  const element = target instanceof Element ? target : null;
  if (!element) return { tag: "", editable: false, insideActions: false, nestedRow: false };
  const nested = element.closest("[data-sort-index]");
  return {
    tag: element.closest("input, textarea, select, a")?.tagName ?? element.tagName,
    editable: element instanceof HTMLElement && element.isContentEditable,
    insideActions: element.closest(".nested-editor-actions, .info-table-row > button, .live-tools") !== null,
    nestedRow: nested !== null && nested !== row,
  };
}

// Owner 2026-11-27 (batch 13, «чуть полегче двигать карточки и текст между собой»): one drag for every list of the editor. The row is pressed anywhere
// that is not a field, a link, text being typed or a tool (or on its handle) and lifts after DRAG_LIFT_PX (4 px) with a mouse or a pen, after HOLD_MS
// with a finger (a finger on the visible handle of a block lifts at once). The row stays in its place, dimmed; a copy of it follows the pointer, and a
// teal line shows where it will land — between rows, or beside a tile of a grid, measured by lib/drag-order.ts. Nothing moves until the drop: then the
// row lands exactly there (one change, one undo step), or nowhere after Esc. Near the edge of the box that scrolls, the list scrolls under a still
// pointer. One drag at a time: the window listeners exist only while a press lasts (there were a set per row before).
type DragSession = { row: HTMLElement; lifted: boolean; cancel: () => void };
let session: DragSession | null = null;

/**
 * The rows a lifted row may land among: its own list, or — for a «Справочник» card — the grid of the section under the pointer. A list of the live page
 * names itself on its rows (data-sort-list), so the rows of one list drawn in several places (the «Панель» of a card, a run of figures) stay one list.
 */
function dropTargetAt(row: HTMLElement, point: DragPoint, crossKind: string | null): { list: HTMLElement; rows: HTMLElement[]; head: HTMLElement | null } | null {
  const own = row.parentElement;
  if (!own) return null;
  const rowsOf = (list: HTMLElement) => Array.from(list.querySelectorAll<HTMLElement>(":scope > [data-sort-index]"));
  const key = row.dataset.sortList;
  if (crossKind) {
    // Owner 2026-11-26 (batch 11): a card goes into another section's grid, or onto its head (the end of that section).
    for (const group of Array.from(document.querySelectorAll<HTMLElement>("[data-drop-group]"))) {
      const box = group.getBoundingClientRect();
      if (point.x < box.left || point.x > box.right || point.y < box.top || point.y > box.bottom) continue;
      const list = group.querySelector<HTMLElement>(`[data-sort-group="${crossKind}"]`);
      if (!list) continue;
      const head = group.querySelector<HTMLElement>(":scope > :is(.nested-editor-head, .guide-section-head)");
      const headBox = head?.getBoundingClientRect();
      const onHead = headBox && point.y >= headBox.top && point.y <= headBox.bottom;
      if (list.hidden || onHead) return list === own ? null : { list, rows: [], head };
      return { list, rows: rowsOf(list), head: null };
    }
  }
  return { list: own, rows: key ? Array.from(document.querySelectorAll<HTMLElement>("[data-sort-list]")).filter((item) => item.dataset.sortList === key && !item.closest(".drag-ghost")) : rowsOf(own), head: null };
}

function scrollerOf(element: HTMLElement): HTMLElement | null {
  let box: HTMLElement | null = element.parentElement;
  while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  return box;
}

/**
 * The copy of the lifted row that follows the pointer: no ids, no frames of video, never wider than 560 px nor taller than 220 px (a block of a whole
 * page width would cover the place it is dropped on). It stands beside the row (so the styles of
 * its place still dress it), fixed; `origin` is where a fixed box lands at 0,0 there (a moved window shifts it).
 */
function makeGhost(row: HTMLElement): { ghost: HTMLElement; origin: DragPoint } {
  const box = row.getBoundingClientRect();
  const ghost = row.cloneNode(true) as HTMLElement;
  ghost.removeAttribute("id");
  ghost.querySelectorAll("[id]").forEach((element) => element.removeAttribute("id"));
  ghost.querySelectorAll("iframe, video").forEach((element) => element.replaceWith(document.createElement("div")));
  delete ghost.dataset.lifted;
  delete ghost.dataset.sortIndex;
  delete ghost.dataset.sortList;
  ghost.setAttribute("aria-hidden", "true");
  ghost.setAttribute("inert", "");
  ghost.classList.add("drag-ghost");
  ghost.style.width = `${Math.min(box.width, 560)}px`;
  ghost.style.height = `${Math.min(box.height, 220)}px`;
  row.after(ghost);
  const placed = ghost.getBoundingClientRect();
  return { ghost, origin: { x: placed.left, y: placed.top } };
}

function beginRowDrag(options: { row: HTMLElement; zone: HTMLElement; button: HTMLButtonElement; event: PointerEvent; onHandle: boolean; read: () => { index: number; onMove: (from: number, to: number) => void; onMoveAcross?: (groupId: string, toIndex: number) => void; itemId?: string } }) {
  const { row, zone, button, event, onHandle, read } = options;
  session?.cancel();
  const pointerId = event.pointerId;
  // a finger on the visible handle lifts at once, like a mouse: the handle never scrolls the page (touch-action: none)
  let hold: HoldState = holdStep(idleHold, { type: "down", x: event.clientX, y: event.clientY, at: event.timeStamp, pointerType: onHandle ? "mouse" : event.pointerType });
  let pointer = { x: event.clientX, y: event.clientY };
  let ghost: HTMLElement | null = null;
  let origin: DragPoint = { x: 0, y: 0 };
  let markerOrigin: DragPoint = { x: 0, y: 0 };
  let marker: HTMLElement | null = null;
  let grab = { x: 0, y: 0 };
  let drop: { kind: "move"; to: number } | { kind: "across"; groupId: string; toIndex: number } | null = null;
  let frame = 0;
  let scroller: HTMLElement | null = null;
  const parent = row.parentElement;
  const crossKind = read().onMoveAcross && read().itemId && parent?.dataset.sortGroup ? parent.dataset.sortGroup : null;
  const refuse = (inner: Event) => { if (inner.cancelable) inner.preventDefault(); };
  // While pressed, the browser neither selects the words of the row nor starts its own drag of a picture (that ended the press before).
  document.addEventListener("selectstart", refuse);
  document.addEventListener("dragstart", refuse);
  const timer = window.setTimeout(() => {
    hold = holdStep(hold, { type: "tick", at: hold.at + HOLD_MS });
    if (hold.phase === "lifted") lift();
  }, HOLD_MS);
  const place = () => {
    if (!ghost || !marker) return;
    ghost.style.transform = `translate(${pointer.x - grab.x - origin.x}px, ${pointer.y - grab.y - origin.y}px)`;
    const target = dropTargetAt(row, pointer, crossKind);
    drop = null;
    marker.hidden = true;
    if (!target) return;
    const { index, itemId } = read();
    if (target.head || !target.rows.length) {
      if (target.list === parent || !itemId) return;
      // the head or an empty grid of another section: the card lands at its end; the whole place is lit
      const box = (target.head ?? target.list).getBoundingClientRect();
      drop = { kind: "across", groupId: target.list.dataset.groupId ?? target.head?.parentElement?.dataset.dropGroup ?? "", toIndex: target.head ? Number.MAX_SAFE_INTEGER : 0 };
      if (!drop.groupId) { drop = null; return; }
      Object.assign(marker.style, { left: `${box.left - markerOrigin.x}px`, top: `${box.top - markerOrigin.y}px`, width: `${box.width}px`, height: `${box.height}px` });
      marker.dataset.shape = "box";
      marker.hidden = false;
      return;
    }
    const gap = parseFloat(getComputedStyle(target.list).rowGap) || 8;
    // Owner 2026-11-27 (batch 14): only the places where the row would really land (lib/drag-order.ts dropPlaces): its own lane (the text column or
    // the gallery of the «Панель»), a run of photos (data-sort-run) as one place for a row that is not one of its photos.
    const runOf = (item: HTMLElement) => (item.parentElement?.hasAttribute("data-sort-run") ? item.parentElement : null);
    const candidates = target.rows.map((item) => ({ box: item.getBoundingClientRect(), index: Number(item.dataset.sortIndex), lane: item.parentElement, run: runOf(item), item }));
    if (candidates.some((candidate) => !Number.isInteger(candidate.index))) return;
    const places = target.list === parent
      ? dropPlaces(candidates, { lane: parent, run: runOf(row) }, (run) => run.parentElement)
      : candidates.map((candidate) => ({ box: candidate.box, before: candidate.index, after: candidate.index + 1, lane: candidate.lane }));
    const found = dropSlot(places.map((item) => item.box), pointer, gap, places.map((item) => item.lane));
    if (!found) return;
    // The place is read from the nearest row's own index: a «Панель» card shows some of its blocks in another column, an article its figures in runs.
    const place = found.before ? places[found.nearest].before : places[found.nearest].after;
    // A photo put right before or after a run of photos joins that run: the line stands at the run's edge, where it will be drawn.
    let shown = found.marker;
    if (runOf(row) && !candidates.find((candidate) => candidate.index === places[found.nearest].before)?.run) {
      const near = candidates.find((candidate) => candidate.run && candidate.item !== row && (candidate.index === place - 1 || candidate.index === place));
      if (near) {
        const sideways = candidates.some((other) => other !== near && other.item !== row && other.run === near.run && sameLine(near.box, other.box));
        shown = edgeMarker(near.box, near.index === place, sideways, gap);
      }
    }
    if (target.list === parent) {
      const to = moveTarget(index, place);
      if (to === null) return;
      drop = { kind: "move", to };
    } else {
      const groupId = target.list.dataset.groupId;
      if (!groupId) return;
      drop = { kind: "across", groupId, toIndex: place };
    }
    const { left, top, width, height } = shown;
    Object.assign(marker.style, { left: `${left - markerOrigin.x}px`, top: `${top - markerOrigin.y}px`, width: `${width}px`, height: `${height}px` });
    marker.dataset.shape = shown.horizontal ? "row" : "column";
    marker.hidden = false;
  };
  const scroll = () => {
    if (scroller) {
      const box = scroller.getBoundingClientRect();
      const speed = edgeScroll(pointer.y, box.top, box.bottom);
      if (speed) { scroller.scrollBy(0, speed); place(); }
    } else {
      // 56px: the system bar; 44px: the taskbar (window mode only).
      const speed = edgeScroll(pointer.y, 56, window.innerHeight - 44);
      if (speed) { window.scrollBy(0, speed); place(); }
    }
    frame = requestAnimationFrame(scroll);
  };
  function lift() {
    if (current.lifted) return;
    current.lifted = true;
    window.clearTimeout(timer);
    window.getSelection()?.removeAllRanges();
    const box = row.getBoundingClientRect();
    // the copy is held where the row was pressed, kept inside the copy when it is narrower or lower than the row
    grab = { x: Math.min(pointer.x - box.left, Math.min(box.width, 560) - 24), y: Math.min(pointer.y - box.top, Math.min(box.height, 220) - 16) };
    row.dataset.lifted = "true";
    button.dataset.dragging = "true";
    button.dataset.dragId = makeId("drag");
    ({ ghost, origin } = makeGhost(row));
    marker = document.createElement("div");
    marker.className = "drag-drop-marker";
    marker.hidden = true;
    // beside the copy and under it, in the same place; where a fixed box lands at 0,0 there is measured, as for the copy
    Object.assign(marker.style, { left: "0px", top: "0px", width: "1px", height: "1px" });
    ghost.before(marker);
    marker.hidden = false;
    const zero = marker.getBoundingClientRect();
    markerOrigin = { x: zero.left, y: zero.top };
    marker.hidden = true;
    document.documentElement.dataset.rowDrag = "true";
    window.addEventListener("touchmove", refuse, { passive: false });
    document.addEventListener("contextmenu", refuse);
    try { zone.setPointerCapture(pointerId); } catch {}
    scroller = scrollerOf(row);
    place();
    frame = requestAnimationFrame(scroll);
  }
  const end = (dropIt: boolean) => {
    window.clearTimeout(timer);
    cancelAnimationFrame(frame);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("blur", onBlur);
    window.removeEventListener("touchmove", refuse);
    document.removeEventListener("selectstart", refuse);
    document.removeEventListener("dragstart", refuse);
    document.removeEventListener("contextmenu", refuse);
    if (zone.hasPointerCapture(pointerId)) zone.releasePointerCapture(pointerId);
    const landing = dropIt && current.lifted ? drop : null;
    // the drop is written while the button still carries the drag's id: one drag, one undo step (editKeyFor)
    if (landing?.kind === "move") read().onMove(read().index, landing.to);
    if (landing?.kind === "across") read().onMoveAcross?.(landing.groupId, landing.toIndex);
    ghost?.remove();
    marker?.remove();
    delete row.dataset.lifted;
    delete button.dataset.dragging;
    delete button.dataset.dragId;
    delete document.documentElement.dataset.rowDrag;
    if (session === current) session = null;
  };
  function onMove(inner: PointerEvent) {
    if (inner.pointerId !== pointerId) return;
    pointer = { x: inner.clientX, y: inner.clientY };
    hold = holdStep(hold, { type: "move", x: inner.clientX, y: inner.clientY, at: inner.timeStamp, pressed: inner.buttons !== 0 });
    // let go outside the page with no release heard, or a finger that moved early (a scroll): the press ends
    if (hold.phase === "idle" || hold.phase === "cancelled") { end(false); return; }
    if (hold.phase === "lifted") { lift(); place(); }
  }
  function onUp(inner: PointerEvent) {
    if (inner.pointerId !== pointerId) return;
    pointer = { x: inner.clientX, y: inner.clientY };
    if (current.lifted) { place(); swallowNextClick(); }
    end(true);
  }
  function onCancel(inner: PointerEvent) { if (inner.pointerId === pointerId) end(false); }
  function onKey(inner: KeyboardEvent) { if (inner.key === "Escape" && current.lifted) { inner.preventDefault(); inner.stopPropagation(); end(false); } }
  function onBlur() { end(false); }
  const current: DragSession = { row, lifted: false, cancel: () => end(false) };
  session = current;
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("blur", onBlur);
}

// owner 2026-11-20 (OWN-09): the row itself is held to drag; the button is the keyboard and screen reader way (arrows), and over a block of text — where
// a press must stay a press into the text — it is the visible grip (owner 2026-11-27, batch 13). The button carries data-dragging and data-drag-id for
// the whole drag, so editKeyFor folds the drop into one undo step.
export function OrderDragHandle({ index, onMove, label, itemId, onMoveAcross }: { index: number; onMove: (from: number, to: number) => void; label: string; itemId?: string; onMoveAcross?: (groupId: string, toIndex: number) => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const latest = useRef({ index, onMove, onMoveAcross, itemId });
  useEffect(() => { latest.current = { index, onMove, onMoveAcross, itemId }; });
  const placed = useRef<{ index: number; left: number; top: number } | null>(null);
  // Has the row anywhere to go (26.1-15)? A row alone in its list has nowhere: it is marked data-sort-alone (no open hand) and does not start a drag,
  // so a click on it still does what it did.
  function movable() {
    const row = button.current?.closest<HTMLElement>("[data-sort-index]");
    const parent = row?.parentElement;
    if (!row || !parent) return false;
    // a list of the live page drawn in several places (a strip of photos, a run of figures) counts all its rows
    const key = row.dataset.sortList;
    const rows = key ? Array.from(document.querySelectorAll<HTMLElement>("[data-sort-list]")).filter((item) => item.dataset.sortList === key) : parent.querySelectorAll(":scope > [data-sort-index]");
    const kind = parent.dataset.sortGroup;
    const crossesLists = Boolean(latest.current.onMoveAcross && latest.current.itemId && kind);
    return hasPlaceToGo({
      rows: rows.length,
      crossesLists,
      sameKindLists: crossesLists ? document.querySelectorAll(`[data-sort-group="${kind}"]`).length : 0,
      otherDropGroups: crossesLists ? Array.from(document.querySelectorAll<HTMLElement>("[data-drop-group]")).filter((card) => card.dataset.dropGroup !== parent.dataset.groupId).length : 0,
    });
  }
  // Per-handle FLIP: every row whose index changed slides itself (along both axes, tiles sit in grids), so the dropped row and its displaced neighbours all animate.
  useLayoutEffect(() => {
    const row = button.current?.closest<HTMLElement>("[data-sort-index]");
    if (row) { if (movable()) delete row.dataset.sortAlone; else row.dataset.sortAlone = "true"; }
    if (!row || row.offsetParent === null) { placed.current = null; return; }
    const { offsetLeft: left, offsetTop: top } = row;
    const previous = placed.current;
    placed.current = { index, left, top };
    if (!previous || previous.index === index || (previous.left === left && previous.top === top)) return;
    // Mirrors the CSS motion switch, which cannot clamp Web Animations started from script.
    const motion = document.documentElement.dataset.motion;
    if (motion === "reduced" || motion === "off") return;
    const easing = getComputedStyle(document.documentElement).getPropertyValue("--ease-out").trim() || "ease-out";
    row.animate([{ transform: `translate(${previous.left - left}px, ${previous.top - top}px)` }, { transform: "none" }], { duration: 160, easing });
  });

  useEffect(() => {
    const row = button.current?.closest<HTMLElement>("[data-sort-index]") ?? null;
    const zone = row?.querySelector<HTMLElement>(":scope > .nested-editor-head") ?? row;
    if (!row || !zone) return;
    const onPress = (event: PointerEvent) => {
      // A second finger or a right-click must not start a drag; a field, a link, text being typed or a tool keeps its press.
      if (!event.isPrimary || event.button !== 0 || !button.current || !holdTargetAllowed(holdTargetOf(event.target, row)) || !movable()) return;
      const onHandle = event.target instanceof Element && event.target.closest(".order-drag-handle") === button.current;
      beginRowDrag({ row, zone, button: button.current, event, onHandle, read: () => latest.current });
    };
    // WR-05 (26.1 review): Chromium and WebKit decide at touchstart whether a touch sequence can be cancelled, from the touchmove listeners that exist THEN,
    // so the zone carries a standing non-passive one that refuses the scroll only while its row is lifted. A press that is not lifted scrolls as before.
    // Not verified on a physical phone: devices stay BLOCKED until a phase proves them.
    const refuseScrollWhileLifted = (event: TouchEvent) => { if (session?.row === row && session.lifted && event.cancelable) event.preventDefault(); };
    zone.addEventListener("touchmove", refuseScrollWhileLifted, { passive: false });
    zone.addEventListener("pointerdown", onPress);
    return () => {
      zone.removeEventListener("touchmove", refuseScrollWhileLifted);
      zone.removeEventListener("pointerdown", onPress);
      // the row of a drag that is going on is gone (a removed card): the drag ends with it
      if (session?.row === row) session.cancel();
    };
  }, []);

  return <button
    ref={button}
    className="order-drag-handle"
    type="button"
    aria-label={`Изменить порядок: ${label}`}
    aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
    onKeyDown={(event) => {
      // Left and right say the same as up and down: tabs and table columns are read sideways.
      const step = event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : 0;
      if (!step) return;
      event.preventDefault();
      onMove(index, index + step);
    }}
  ><svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true" focusable="false">{[3, 8, 13].map((y) => <g key={y}><circle cx="2.5" cy={y} r="1.4" fill="currentColor" /><circle cx="7.5" cy={y} r="1.4" fill="currentColor" /></g>)}</svg></button>;
}

export function ArchivedVirusEditor({ virus, uploadState, uploadMessage, onUpload, onChange, onRemoveMutation, onRestore, onDelete, dossierChanged, restoreBlocked }: {
  restoreBlocked: boolean;
  virus: Virus;
  uploadState: "idle" | "uploading" | "error";
  uploadMessage?: string;
  onUpload: (file: File, onUploaded: (url: string) => void) => void;
  onChange: (updater: (virus: Virus) => void) => void;
  onRemoveMutation: (index: number) => void;
  onRestore: () => void;
  onDelete: () => void;
  dossierChanged: DossierTab[];
}) {
  const [dossierTab, setDossierTab] = useState<DossierTab>("main");
  const cardTabs = useCardTabSelection();
  return <div className="editor-form virus-editor-form etab-detail">
    <p className="editor-guidance">{virus.kind === "pathogen" ? "Полная запись патогена в Корзине." : "Полная запись вируса в Корзине."}</p>
    <DossierTabs active={dossierTab} changed={dossierChanged} onSelect={setDossierTab} />
    {dossierTab === "main" && <EditorGroup title="Основные данные">
      <Field label="Название"><input value={virus.name} onChange={(event) => onChange((item) => { item.name = event.target.value; })} /></Field>
      <LevelPicker name={`level-virus-${virus.id}`} value={virus.level} onChange={(level) => onChange((item) => { item.level = level; })} />
      <Field label="Код"><input value={virus.code} onChange={(event) => onChange((item) => { item.code = event.target.value; })} /></Field>
      <Field label="Статус"><input value={virus.status} onChange={(event) => onChange((item) => { item.status = virusStatusText(event.target.value); })} /></Field>
      <ImageEditorField label="Фото или GIF после заражения" value={virus.infectedImage} placement="dossier" maxHint="На странице: во всю ширину колонки" removeLabel="Убрать фото" uploadState={uploadState} uploadMessage={uploadMessage} framing={virus.infectedImageFraming} framingBox="natural" onFramingChange={(frame) => onChange((item) => { if (frame) item.infectedImageFraming = frame; else delete item.infectedImageFraming; })} onChange={(value) => onChange((item) => { item.infectedImage = value; })} onUpload={(file) => onUpload(file, (url) => onChange((item) => { item.infectedImage = url; }))} />
    </EditorGroup>}
    {dossierTab === "text" && <EditorGroup title="Описание" stack>
      <Field label="Внешние характеристики" wide><textarea value={virus.external} onChange={(event) => onChange((item) => { item.external = event.target.value; })} /></Field>
      <Field label="Описание" wide><textarea value={virus.physiology} onChange={(event) => onChange((item) => { item.physiology = event.target.value; })} /></Field>
      <Field label="Последствия заражения" wide><textarea value={virus.aftermath ?? ""} onChange={(event) => onChange((item) => { const text = event.target.value; if (text) item.aftermath = text; else delete item.aftermath; })} /></Field>
    </EditorGroup>}
    {dossierTab === "text" && <EditorGroup title="Характеристики PPU" stack>
      {(["health", "speed", "abilities"] as const).map((key) => <Field key={key} label={{ health: "Здоровье", speed: "Скорость", abilities: "Способности" }[key]} wide><textarea value={virus.ppu[key]} onChange={(event) => onChange((item) => { item.ppu[key] = event.target.value; })} /></Field>)}
    </EditorGroup>}
    {dossierTab === "main" && <EditorGroup title="Классификация">
      {([
        ["danger", "Общий уровень опасности"], ["spread", "Распространение"], ["transmission", "Способ распространения"],
        ["escapeRisk", "Угроза и риск побега"], ["mind", "Разум"], ["appearance", "Вид / внешность"], ["behavior", "Поведение"],
      ] as [keyof Virus["classification"], string][]).map(([key, label]) => <ClassificationField key={key} label={label} classificationKey={key} value={virus.classification[key]} onChange={(value) => onChange((item) => { item.classification[key] = value; })} />)}
    </EditorGroup>}
    {dossierTab === "mutations" && <EditorGroup title="Мутации" stack>
      <CardTabs label={cardTabsCopy.mutations} items={virus.mutations.map((mutation, index) => ({ id: String(index), title: mutation.name }))} activeId={cardTabs.active(`${virus.id}:mutations`, Object.keys(virus.mutations))} onSelect={(id) => cardTabs.select(`${virus.id}:mutations`, id)}
        add={{ onAdd: () => onChange((item) => { item.mutations.push({ name: "НОВАЯ МУТАЦИЯ", description: "", image: "" }); }), disabled: false, label: cardTabsCopy.addMutation }} />
      {virus.mutations.map((mutation, index) => String(index) === cardTabs.active(`${virus.id}:mutations`, Object.keys(virus.mutations)) && <div className="nested-editor-card" key={`${virus.id}-mutation-${index}`}>
        <div className="nested-editor-head"><strong>МУТАЦИЯ {String(index + 1).padStart(2, "0")}</strong><RemoveWithQuestion significant={isSignificantRemoval({ kind: "mutation", virusId: virus.id, index }, { recycledViruses: [virus] })} name={`мутацию «${mutation.name || "Без названия"}»`} disabled={uploadState === "uploading"} onRemove={() => onRemoveMutation(index)} /></div>
        <Field label="Название"><input value={mutation.name} onChange={(event) => onChange((item) => { item.mutations[index].name = event.target.value; })} /></Field>
        <Field label="Описание" wide><textarea value={mutation.description} onChange={(event) => onChange((item) => { item.mutations[index].description = event.target.value; })} /></Field>
        <ImageEditorField label="Изображение или GIF мутации" value={mutation.image} placement="mutation" maxHint="На странице: максимум 420 × 360 px" removeLabel="Убрать фото" uploadState={uploadState} uploadMessage={uploadMessage} framing={mutation.imageFraming} framingBox="natural" onFramingChange={(frame) => onChange((item) => { const target = item.mutations[index]; if (!target) return; if (frame) target.imageFraming = frame; else delete target.imageFraming; })} onChange={(value) => onChange((item) => { item.mutations[index].image = value; })} onUpload={(file) => onUpload(file, (url) => onChange((item) => { const target = item.mutations[index]; if (target) target.image = url; }))} />
      </div>)}
    </EditorGroup>}
    {dossierTab === "logs" && <EditorGroup title="Записи учёных" stack>
      {virus.scientistLogs.length === 0 && <p className="editor-guidance">{levelCopy.logsEmptyEditor}</p>}
      <CardTabs label={cardTabsCopy.logs} items={virus.scientistLogs.map((log) => ({ id: log.id, title: log.title }))} activeId={cardTabs.active(`${virus.id}:logs`, virus.scientistLogs.map((log) => log.id))} onSelect={(id) => cardTabs.select(`${virus.id}:logs`, id)}
        add={{ onAdd: () => onChange((item) => { item.scientistLogs.push({ id: makeId("log"), title: `ЗАПИСЬ ${String(item.scientistLogs.length + 1).padStart(2, "0")}`, scientist: "ИМЯ УЧЁНОГО", lockedLevel: 1, content: [""] }); }), disabled: virus.scientistLogs.length >= MAX_SCIENTIST_LOGS, label: cardTabsCopy.addLog, note: `${virus.scientistLogs.length} / ${MAX_SCIENTIST_LOGS}` }} />
      {virus.scientistLogs.map((log, index) => log.id === cardTabs.active(`${virus.id}:logs`, virus.scientistLogs.map((item) => item.id)) && <div className="nested-editor-card" key={log.id}>
        <div className="nested-editor-head"><strong>ЗАПИСЬ {String(index + 1).padStart(2, "0")}</strong><RemoveWithQuestion significant={isSignificantRemoval({ kind: "log", virusId: virus.id, logId: log.id }, { recycledViruses: [virus] })} name={`запись «${log.title || "Без названия"}»`} onRemove={() => onChange((item) => { item.scientistLogs.splice(index, 1); })} /></div>
        <Field label="Название"><input value={log.title} onChange={(event) => onChange((item) => { item.scientistLogs[index].title = event.target.value; })} /></Field>
        <Field label="Псевдоним учёного"><input value={log.scientist} onChange={(event) => onChange((item) => { item.scientistLogs[index].scientist = event.target.value; })} /></Field>
        <LevelPicker name={`level-log-${log.id}`} value={log.lockedLevel} onChange={(level) => onChange((item) => { item.scientistLogs[index].lockedLevel = level; })} />
        <Field label="Текст записи" wide><textarea value={scientistLogPlainText(log)} onChange={(event) => onChange((item) => { item.scientistLogs[index].content = event.target.value.split(/\n\s*\n/); item.scientistLogs[index].richContent = { runs: [{ text: event.target.value }] }; })} /></Field>
      </div>)}
    </EditorGroup>}
    <div className="archive-virus-actions"><button className="secondary-control" type="button" disabled={restoreBlocked} title={restoreBlocked ? "Раздел «База вирусов» для вас закрыт" : undefined} onClick={onRestore}>ВОССТАНОВИТЬ В БАЗУ</button><button className="danger-control" type="button" onClick={onDelete}>УДАЛИТЬ НАВСЕГДА</button></div>
  </div>;
}

// `tabs` is optional: without it every dossier tab is shown, as the site editor does. The template builder passes the tabs without the scientist records.
export function DossierTabs({ active, changed, onSelect, tabs }: { active: DossierTab; changed: DossierTab[]; onSelect: (id: DossierTab) => void; tabs?: readonly DossierTab[] }) {
  return <nav className="editor-tabs dossier-tabs" aria-label="Разделы досье">
    {dossierTabs.filter(([id]) => !tabs || tabs.includes(id)).map(([id, label]) => {
      const unsaved = changed.includes(id);
      return <button key={id} type="button" className={active === id ? "active" : ""} aria-label={unsaved ? `${label}, есть несохранённые правки` : undefined} onClick={() => onSelect(id)}>
        {label}{unsaved && <i className="tab-dot" aria-hidden="true" />}
      </button>;
    })}
  </nav>;
}

// Review 3 WR-03: the room in the coordinates of the layout viewport, the ones getBoundingClientRect and position: fixed use. The width is the
// layout viewport's; the height ends at the bottom of what is visible (visualViewport.offsetTop + height, in the same coordinates), so a panel
// opening down stops above the phone keyboard. Pinch zoom no longer shifts the panel onto the button.
function routeViewport() {
  const page = document.documentElement;
  const visual = window.visualViewport;
  return { width: page.clientWidth, height: visual ? Math.min(page.clientHeight, visual.offsetTop + visual.height) : page.clientHeight };
}

// One write of the panel's place: the top edge for both sides (review 3 WR-03), never a CSS bottom.
function writeRoutePanelPlace(node: HTMLElement, place: RoutePanelPlace) {
  node.style.top = `${place.top}px`;
  node.style.bottom = "auto";
  node.style.left = `${place.left}px`;
  node.style.width = `${place.width}px`;
  node.style.maxHeight = `${place.maxHeight}px`;
  node.dataset.side = place.side;
}

// The ancestors that clip the button (the scrolling form, the window): when the button leaves one of them, the panel has nothing to hang on and closes.
function scrollingAncestors(node: HTMLElement): HTMLElement[] {
  const found: HTMLElement[] = [];
  for (let at = node.parentElement; at && at !== document.body && at !== document.documentElement; at = at.parentElement) {
    const style = getComputedStyle(at);
    if (style.display !== "contents" && /auto|scroll|hidden|clip|overlay/.test(`${style.overflowX} ${style.overflowY}`)) found.push(at);
  }
  return found;
}

// The focusable element that follows the button in the page, the panel's own checkboxes left out.
function nextTabStop(button: HTMLElement, panel: HTMLElement): HTMLElement | null {
  const stops = [...document.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, [tabindex]")]
    .filter((node) => node.tabIndex >= 0 && !(node as HTMLButtonElement).disabled && !panel.contains(node) && node.getClientRects().length > 0);
  const at = stops.indexOf(button);
  return at < 0 ? null : stops[at + 1] ?? null;
}

// OWN-03 (owner 2026-11-20; clarification 12, 26.1-15): the routes of transmission are several, so the field is a compact drop-down: one line with the chosen routes,
// and on a press a panel of checkboxes. The value stays the one canonical string of lib/transmission-routes.ts; the choices, their exclusive «Неизвестно» and
// the string itself are that module's, not ours.
export function TransmissionRoutesField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const labelId = useId();
  const valueId = useId();
  const panelId = useId();
  const footId = useId();
  const panel = useRef<HTMLDivElement>(null);
  // Owner 2026-11-21, item 32: the panel is a layer over the page, drawn into document.body, never a child of the scrolling form, so opening it
  // changes neither the layout nor the scroll bars of the window. Review 3 WR-05 (owner's choice): always document.body; no caller of the field
  // stands in a <dialog>. A field put into a <dialog> one day needs its own host there (the top layer, and a transformed dialog moves fixed children).
  // The foot of the panel says the route under the pointer or in focus (item 18). Item 32: the pointed route is a ref and the text is written into the
  // foot directly, so moving the pointer over the rows renders nothing; React draws the foot empty and never touches its text.
  const foot = useRef<HTMLParagraphElement>(null);
  const pointed = useRef<string | null>(null);
  const hintFor = (name: string | null) => transmissionDescription(name ?? "") ?? "Наведите на путь";
  const describe = (name: string | null) => {
    pointed.current = name;
    if (foot.current) foot.current.textContent = hintFor(name ?? parseTransmissionRoutes(value)[0] ?? null);
  };
  const selected = parseTransmissionRoutes(value);
  // Owner 2026-12-02: nothing chosen is nothing checked; the button says «Не указан». The value itself stays as it is, and a stored «Неизвестно»
  // of the old list reads as nothing (lib/transmission-routes.ts).
  // Owner 2026-12-02 (round 11): the editor sees what is actually stored — an unfilled field says «Не указан», while the card reads it as «Не распространяется».
  const shown = parseTransmissionRoutes(value);
  const known = new Set(TRANSMISSION_CHOICES.map((choice) => choice.name));
  const extras = selected.filter((item) => !known.has(item));
  // The button and the panel are one drop-down for the press and the focus, though the panel lives elsewhere in the page.
  const inside = (node: Node | null) => !!node && (!!root.current?.contains(node) || !!panel.current?.contains(node));
  // On opening and after every change of the value the foot is filled before the paint: the pointed route, or else the first chosen one.
  useLayoutEffect(() => {
    if (open && foot.current) foot.current.textContent = transmissionDescription(pointed.current ?? parseTransmissionRoutes(value)[0] ?? "") ?? "Наведите на путь";
  }, [open, value]);
  // Owner items 18 and 32: placed before the paint by the button's rectangle (position: fixed), down or up, never past the edge of the screen.
  // Then it follows the button: any scroll (of any ancestor, heard in the capture phase) or resize asks for ONE animation frame; the frame reads the
  // button once and writes the panel's style once, with no render. A button scrolled out of its form closes the panel. The listeners leave with it.
  // Review 3 WR-02: a resize of the button (one more chosen route wraps to a new line) or of the panel (a row of «Убрать» gone, a new width) asks
  // for the same frame, and that frame measures the panel's own height again, so the panel never covers the grown button or picks a side by an old height.
  useLayoutEffect(() => {
    const node = panel.current;
    const button = toggle.current;
    if (!open || !node || !button) return;
    // The panel's own height, without the cap written last time (the cap shrinks the list inside it).
    const measure = () => { node.style.maxHeight = "none"; return node.offsetHeight; };
    let natural = measure();
    const clips = scrollingAncestors(button);
    writeRoutePanelPlace(node, routePanelPlacement(button.getBoundingClientRect(), { width: ROUTE_PANEL_WIDTH, height: natural }, routeViewport()));
    let frame = 0;
    let resized = false;
    const onFrame = () => {
      frame = 0;
      const anchor = button.getBoundingClientRect();
      if (!routeAnchorVisible(anchor, clips.map((clip) => clip.getBoundingClientRect()))) { setOpen(false); return; }
      if (resized) { resized = false; natural = measure(); }
      writeRoutePanelPlace(node, routePanelPlacement(anchor, { width: ROUTE_PANEL_WIDTH, height: natural }, routeViewport()));
    };
    const observer = new ResizeObserver(() => {
      resized = true;
      if (frame === 0) frame = requestAnimationFrame(onFrame);
    });
    observer.observe(button);
    observer.observe(node);
    const schedule = (event: Event) => {
      if (event.target instanceof Node && node.contains(event.target)) return;
      if (frame === 0) frame = requestAnimationFrame(onFrame);
    };
    const options = { capture: true, passive: true } as const;
    window.addEventListener("scroll", schedule, options);
    window.addEventListener("resize", schedule, options);
    window.visualViewport?.addEventListener("resize", schedule, options);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", schedule, options);
      window.removeEventListener("resize", schedule, options);
      window.visualViewport?.removeEventListener("resize", schedule, options);
      cancelAnimationFrame(frame);
    };
  }, [open]);
  // A press anywhere outside closes the panel; a press inside it (on the button or in the panel) never does.
  useEffect(() => {
    if (!open) return;
    const onOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!root.current?.contains(target) && !panel.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onOutside);
    return () => document.removeEventListener("pointerdown", onOutside);
  }, [open]);
  // The panel stands at the end of document.body, so Tab is carried by hand: from the button into the first checkbox, from the first back to the button,
  // and from the last on to whatever follows the button in the page, closing the panel on the way out.
  const carryTab = (event: ReactKeyboardEvent) => {
    const box = panel.current;
    const button = toggle.current;
    if (!box || !button) return;
    const stops = [...box.querySelectorAll<HTMLElement>("input, button")];
    if (stops.length === 0) return;
    if (event.target === button && !event.shiftKey) { event.preventDefault(); stops[0].focus(); }
    else if (event.target === stops[0] && event.shiftKey) { event.preventDefault(); button.focus(); }
    else if (event.target === stops[stops.length - 1] && !event.shiftKey) { event.preventDefault(); setOpen(false); (nextTabStop(button, box) ?? button).focus(); }
  };
  return <div className="route-dropdown classification-editor-field" ref={root}
    onKeyDown={(event) => { if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); toggle.current?.focus(); } else if (event.key === "Tab" && open) carryTab(event); }}
    onBlur={(event) => { if (open && event.relatedTarget && !inside(event.relatedTarget as Node)) setOpen(false); }}>
    <span className="route-dropdown-label" id={labelId}>{label}</span>
    <div className="route-dropdown-anchor">
      <button type="button" className="route-dropdown-toggle" ref={toggle} aria-haspopup="true" aria-expanded={open} aria-controls={open ? panelId : undefined} aria-labelledby={`${labelId} ${valueId}`} onClick={() => { pointed.current = null; setOpen((was) => !was); }}>
        <span className="route-dropdown-value" id={valueId}>
          {/* Owner 2026-12-02: «Неизвестно» is retired, so an unfilled field says «Не указан» and waits — the visitor's card leaves the cell out. */}
          {shown.length === 0 && <span className="route-dropdown-empty">Не указан</span>}
          {shown.map((name) => {
            const icon = classificationIconFor(name);
            return <span className="route-dropdown-chosen" key={name}>{icon && <PortiaIcon name={icon} className="route-icon" />}{name}</span>;
          })}
        </span>
        <span className="route-dropdown-chevron" aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      {open && createPortal(<div className="route-dropdown-panel" id={panelId} role="group" aria-labelledby={labelId} ref={panel} data-floating-layer="" onMouseLeave={() => describe(null)}>
        <div className="route-dropdown-list">
          {TRANSMISSION_CHOICES.map((choice) => {
            const icon = classificationIconFor(choice.name);
            return <label key={choice.name} className="route-option" onMouseEnter={() => describe(choice.name)}>
              <input type="checkbox" checked={shown.includes(choice.name)} aria-describedby={footId} onFocus={() => describe(choice.name)} onChange={() => onChange(toggleTransmissionRoute(value, choice.name))} />
              {icon && <PortiaIcon name={icon} className="route-icon" />}
              <span className="route-option-text"><strong>{choice.name}</strong></span>
            </label>;
          })}
          {extras.map((extra) => <div key={extra} className="route-option route-extra">
            <span className="route-option-text"><strong>{extra}</strong></span>
            <button type="button" className="secondary-control" onClick={() => onChange(formatTransmissionRoutes(selected.filter((item) => item !== extra)))}>Убрать</button>
          </div>)}
        </div>
        <p className="route-dropdown-foot" id={footId} ref={foot} />
      </div>, document.body)}
    </div>
  </div>;
}

export function ClassificationField({ label, classificationKey, value, onChange, emptyLabel }: {
  label: string;
  classificationKey: keyof Virus["classification"];
  value: string;
  onChange: (value: string) => void;
  /** Owner 2026-11-29 («Шаблон»): the field may stay unchosen; this is the text of the empty first option. */
  emptyLabel?: string;
}) {
  const labelId = useId();
  if (classificationKey === "transmission") return <TransmissionRoutesField label={label} value={value} onChange={onChange} />;
  const options = classificationOptions[classificationKey] as readonly { value: string; level?: number }[];
  const selected = options.find((option) => option.value === value);
  const level = selected?.level;

  return <div className="editor-field classification-editor-field">
    <span id={labelId}>{label}</span>
    <div className={`classification-select-wrap${level ? ` level-${level}` : ""}`}>
      {/* Owner 2026-11-28 space audit (step 4): the level is read once — on the plate beside the choice, as in the live editor; a variant is its name.
          Owner 2026-11-29 (round 3): every variant shows its level as the dossier's cell does — its badge and its colour (green, yellow, red) — in the
          list and in the chosen value; a native select cannot draw that, so this is the editor's own compact list. */}
      <LevelSelect labelId={labelId} value={value} options={options} emptyLabel={emptyLabel} onChange={onChange} />
      {level ? <strong>УРОВЕНЬ {level}</strong> : <strong className="neutral">{emptyLabel !== undefined && value === "" ? "—" : "МЕТОД"}</strong>}
    </div>
  </div>;
}

/**
 * Owner 2026-11-29 (round 3): the drop-down of one classification axis. The button shows the chosen variant with its badge in its level's colour; a
 * press (or ↓, Enter, Space) opens the list over the page (drawn into document.body like the routes' panel, so no scrolling form clips it); ↑ ↓ walk
 * it, Enter or a press takes a variant, Escape, Tab or a press outside closes it.
 */
function LevelSelect({ labelId, value, options, emptyLabel, onChange }: { labelId: string; value: string; options: readonly { value: string; level?: number }[]; emptyLabel?: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const [lit, setLit] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const items = [...(emptyLabel !== undefined ? [{ value: "", level: undefined as number | undefined, label: emptyLabel }] : []), ...options.map((option) => ({ ...option, label: option.value }))];
  const chosen = items.find((item) => item.value === value);
  const show = () => { setLit(Math.max(0, items.findIndex((item) => item.value === value))); setOpen(true); };
  const close = (focus = true) => { setOpen(false); if (focus) button.current?.focus(); };
  const take = (next: string) => { if (next !== value) onChange(next); close(); };
  useLayoutEffect(() => {
    const node = list.current;
    const anchor = button.current;
    if (!open || !node || !anchor) return;
    const place = () => {
      const rect = anchor.getBoundingClientRect();
      if (!routeAnchorVisible(rect, scrollingAncestors(anchor).map((clip) => clip.getBoundingClientRect()))) { setOpen(false); return; }
      node.style.maxHeight = "none";
      const width = Math.max(rect.width + 80, 220);
      writeRoutePanelPlace(node, routePanelPlacement(rect, { width, height: node.offsetHeight }, routeViewport()));
    };
    place();
    const options = { capture: true, passive: true } as const;
    const onScroll = (event: Event) => { if (!(event.target instanceof Node && node.contains(event.target))) place(); };
    window.addEventListener("scroll", onScroll, options);
    window.addEventListener("resize", place, options);
    const outside = (event: PointerEvent) => { const target = event.target as Node; if (!node.contains(target) && !anchor.contains(target)) setOpen(false); };
    document.addEventListener("pointerdown", outside, true);
    return () => { window.removeEventListener("scroll", onScroll, options); window.removeEventListener("resize", place, options); document.removeEventListener("pointerdown", outside, true); };
  }, [open]);
  const keys = (event: ReactKeyboardEvent) => {
    if (!open) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); show(); }
      return;
    }
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
    else if (event.key === "Tab") close(false);
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setLit((at) => Math.max(0, Math.min(items.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)))); }
    else if (event.key === "Home" || event.key === "End") { event.preventDefault(); setLit(event.key === "Home" ? 0 : items.length - 1); }
    else if ((event.key === "Enter" || event.key === " ") && items[lit]) { event.preventDefault(); take(items[lit].value); }
  };
  const face = (item: { value: string; level?: number; label: string } | undefined) => {
    const icon = item?.value ? classificationIconFor(item.value) : undefined;
    return <>{icon && <PortiaIcon name={icon} className="level-select-icon" />}<span className="level-select-text">{item?.label ?? (value || "—")}</span></>;
  };
  return <>
    <button ref={button} type="button" role="combobox" className={`level-select-button${chosen?.level ? ` level-${chosen.level}` : ""}${chosen?.value ? "" : " is-empty"}`} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined}
      aria-labelledby={labelId} aria-activedescendant={open ? `${listId}-${lit}` : undefined} onClick={() => (open ? close() : show())} onKeyDown={keys}>
      {face(chosen)}<span className="level-select-chevron" aria-hidden="true">{open ? "▴" : "▾"}</span>
    </button>
    {open && createPortal(<div ref={list} id={listId} className="level-select-list" role="listbox" aria-labelledby={labelId} data-floating-layer="">
      {items.map((item, index) => <div key={item.value || "empty"} id={`${listId}-${index}`} role="option" aria-selected={item.value === value}
        className={`level-select-option${item.level ? ` level-${item.level}` : ""}${item.value ? "" : " is-empty"}${index === lit ? " is-lit" : ""}`}
        onPointerEnter={() => setLit(index)} onMouseDown={(event) => event.preventDefault()} onClick={() => take(item.value)}>
        {face(item)}{item.level ? <small>УРОВЕНЬ {item.level}</small> : null}
      </div>)}
    </div>, document.body)}
  </>;
}

type ConfirmAction = { label: string; tone: "primary" | "secondary" | "danger"; onClick: () => void; autoFocus?: boolean; disabled?: boolean };

// A native modal dialog lives in the top layer: above the transformed editor window, the taskbar and the boot screen,
// with focus trapped and the page inert. Never use window.confirm for new prompts: embedded browsers answer it "no" unseen.
/**
 * Owner 2026-11-26: «Удалить» of the form. A significant removal (isSignificantRemoval, lib/live-edit.ts — the rule of the form and the live mode) asks
 * first, focus on «ОТМЕНА», Escape closes; a small one goes at once (↶ / Ctrl+Z brings it back). ConfirmRemoveButton of the live seam draws this one too.
 */
export function RemoveWithQuestion({ significant, name, label = "Удалить", ariaLabel, disabled, onRemove }: { significant: boolean; name: string; label?: string; ariaLabel?: string; disabled?: boolean; onRemove: () => void }) {
  const [asked, setAsked] = useState(false);
  return <>
    <button type="button" aria-label={ariaLabel} disabled={disabled} onClick={() => (significant ? setAsked(true) : onRemove())}>{label}</button>
    {asked && <ConfirmDialog
      title="Удалить?"
      text={`Удалить вместе с содержимым: ${name}.`}
      onCancel={() => setAsked(false)}
      actions={[
        { label: "УДАЛИТЬ", tone: "danger", onClick: () => { setAsked(false); onRemove(); } },
        { label: "ОТМЕНА", tone: "secondary", autoFocus: true, onClick: () => setAsked(false) },
      ]}
    />}
  </>;
}

export function ConfirmDialog({ title, text, actions, onCancel }: { title: string; text: string; actions: ConfirmAction[]; onCancel: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const textId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    // showModal focuses the first button; the safe action has to win instead.
    dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="portia-dialog"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={textId}
      onClose={() => onCancel()}
      onClick={(event) => { if (event.target === event.currentTarget) onCancel(); }}
    >
      <div>
        <h2 id={titleId}>{title}</h2>
        <p id={textId}>{text}</p>
        <div className="portia-dialog-actions">
          {actions.map((action) => (
            <button key={action.label} type="button" className={`${action.tone}-control`} autoFocus={action.autoFocus} data-autofocus={action.autoFocus || undefined} disabled={action.disabled} onClick={action.onClick}>{action.label}</button>
          ))}
        </div>
      </div>
    </dialog>
  );
}

export function EditorGroup({ title, children, stack = false }: { title: string; children: React.ReactNode; stack?: boolean }) {
  return <section className={`editor-group${stack ? " stack" : ""}`}><h2>{title}</h2><div className="editor-field-grid">{children}</div></section>;
}

export function Field({ label, children, wide = false, error, errorId }: { label: string; children: React.ReactNode; wide?: boolean; error?: string; errorId?: string }) {
  // The error line is hidden from the label's name so it is not read twice; the input's aria-describedby still reads it.
  return <label className={`editor-field${wide ? " wide" : ""}${error ? " is-invalid" : ""}`}><span>{label}</span>{children}{error && <small id={errorId} className="editor-field-error" aria-hidden="true">{error}</small>}</label>;
}

export function ImageEditorField({ label, value, placement, maxHint, removeLabel, compact = false, uploadState = "idle", uploadMessage = "", framing, framingBox, framingAspect, onFramingChange, onChange, onUpload }: {
  label: string;
  value: string;
  placement: ImagePlacement;
  maxHint: string;
  // When set and the field holds an image, a button with this text clears it.
  removeLabel?: string;
    showPreview?: boolean;
  // Owner 2026-11-26 (polish): the picture popover of the live mode — the link and a small «Файл…» in one row, the drop hint a short line (the
  // whole field takes a dropped file), a small preview of the visible part, «Убрать фото» beside the link. Every function of the full field stays.
  compact?: boolean;
  uploadState?: "idle" | "uploading" | "error";
  // Server or network refusal text, shown under the field; the value itself is never touched on refusal.
  uploadMessage?: string;
  // D-63: the visible part of the picture. The block «Видимая часть» shows under the preview when the picture opened and a handler is given.
  // A new, cleared or uploaded address drops the frame: it belonged to the old picture.
  framing?: ImageFraming;
  framingBox?: ImageFramingBox;
  /** Owner 2026-11-26 (batch 11): the measured proportions of the picture's box on the page (live mode); the frame takes them. */
  framingAspect?: number;
  onFramingChange?: (framing: ImageFraming | undefined) => void;
  onChange: (value: string) => void;
  onUpload?: (file: File) => void;
}) {
  const [failedPreviewUrl, setFailedPreviewUrl] = useState("");
  const previewFailed = Boolean(value) && failedPreviewUrl === value;

  // Shown only where a file was picked, so a refusal is not repeated under every image field on the page.
  const [picked, setPicked] = useState(false);
  const uploading = uploadState === "uploading";

  // A typed, pasted or cleared address that differs from the current one takes the frame of the old picture with it.
  const changeAddress = (next: string) => {
    if (next !== value && framing && onFramingChange) onFramingChange(undefined);
    onChange(next);
  };
  // An upload brings a new address through the parent: the value the file was picked on is remembered, and the first different value drops the frame.
  const addressAtPick = useRef<string | null>(null);
  useEffect(() => {
    if (addressAtPick.current === null || addressAtPick.current === value) return;
    addressAtPick.current = null;
    if (framing && onFramingChange) onFramingChange(undefined);
  }, [value, framing, onFramingChange]);
  useEffect(() => { if (uploadState === "error") addressAtPick.current = null; }, [uploadState]);

  const receiveFile = (file: File | undefined) => {
    // Audit 2026-11-27: a file while another uploads goes to the editor, which keeps the first and answers «Загрузка уже идёт».
    if (uploading) { if (file && onUpload) { setPicked(true); onUpload(file); } return; }
    if (file) setPicked(true);
    if (file && onUpload) addressAtPick.current = value;
    if (file && onUpload) onUpload(file);
  };
  const refusal = picked && uploadState !== "idle" ? uploadMessage : "";
  const [over, setOver] = useState(false);
  const addressInput = <input value={value} inputMode="url" autoCapitalize="none" spellCheck={false} placeholder="Прямая HTTPS-ссылка на изображение или .gif" onChange={(event) => changeAddress(event.target.value)} onBlur={(event) => changeAddress(mediaUrlFromText(event.currentTarget.value))} onPaste={(event) => { const text = event.clipboardData.getData("text"); const url = mediaUrlFromText(text); if (url && url !== text) { event.preventDefault(); changeAddress(url); } }} />;
  const fileInput = <input className="sr-only" type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(event) => { receiveFile(event.target.files?.[0]); event.currentTarget.value = ""; }} />;
  const framingEditor = value && !previewFailed && framingBox && onFramingChange ? <ImageFramingEditor src={value} framing={framing} box={framingBox} label={label} small={compact} placeAspect={framingAspect} onChange={onFramingChange} /> : null;

  if (compact) {
    const files = (event: ReactDragEvent) => Array.from(event.dataTransfer.types).includes("Files");
    return <div
      className={`editor-field wide image-editor-field is-compact image-placement-${placement}`}
      data-drop-over={over || undefined}
      // the field takes the file itself: the picture place around the popover must not upload it a second time
      onDragOver={onUpload ? (event) => { if (!files(event)) return; event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = "copy"; setOver(true); } : undefined}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false); }}
      onDrop={onUpload ? (event) => { if (!files(event)) return; event.preventDefault(); event.stopPropagation(); setOver(false); receiveFile(event.dataTransfer.files?.[0]); } : undefined}
    >
      <span>{label}</span>
      <div className="image-editor-row">
        {addressInput}
        {onUpload && <label className="secondary-control image-editor-file" aria-disabled={uploading || undefined}>{fileInput}{uploading ? "Загружаем…" : "Файл…"}</label>}
        {value && removeLabel && <button type="button" className="secondary-control image-editor-remove" onClick={() => changeAddress("")}>{removeLabel}</button>}
      </div>
      <small className="editor-media-hint">{onUpload ? "Или перетащите файл · до 4 МБ · " : ""}Tenor: <b>media.tenor.com</b></small>
      {refusal && <span className="editor-media-error" role="alert">{refusal}</span>}
      {framingEditor}
      {value && previewFailed && <span className="editor-media-error">Не удалось открыть. Нужна прямая HTTPS-ссылка на файл.</span>}
    </div>;
  }

  // Owner 2026-11-26 (batch 11): one way to add or replace a picture in the whole editor — the small «ФОТО ▾» / «ЗАМЕНИТЬ ▾» (the look of «ВИДЯТ
  // ВСЕ ▾») opening the compact panel (the link, «Файл…», a dropped file, «Видимая часть», «Убрать фото»). A form keeps a small preview of the
  // picture beside it and takes a file dropped anywhere on the field; the big dropzone and the large preview are gone.
  return <ImageFormField label={label} value={value} placement={placement} previewFailed={previewFailed} onPreviewError={() => setFailedPreviewUrl(value)} uploading={uploading} refusal={refusal} onDropFile={onUpload ? receiveFile : undefined}>
    <ImageEditorField label={label} value={value} placement={placement} maxHint={maxHint} removeLabel={removeLabel ?? "Убрать фото"} showPreview={false} compact uploadState={uploadState} uploadMessage={uploadMessage} framing={framing} framingBox={framingBox} onFramingChange={onFramingChange} onChange={onChange} onUpload={onUpload} />
  </ImageFormField>;
}

/** The words of the one picture control of the editor (owner 2026-11-26, batch 11). Short, as the hints of the editor are (D-56). */
export const photoCopy = { add: "Фото", replace: "Заменить", uploading: "Загружаем…", done: "Готово", preview: "Предпросмотр" } as const;

/**
 * The small popover panel of the editor's in-place tools: under its button, pulled back inside the window near an edge (lib/popover-fit), closed by
 * Escape, by «Готово» and by a press outside its control (a layer the field inside opens over the page — data-floating-layer — counts as inside).
 */
export function PopoverPanel({ onClose, children, doneLabel = photoCopy.done }: { onClose: () => void; children: ReactNode; doneLabel?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  usePopoverFit(ref, true);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      const element = event.target instanceof Element ? event.target : event.target.parentElement;
      if (element?.closest("[data-floating-layer]")) return;
      if (!ref.current?.parentElement?.contains(event.target)) onClose();
    };
    window.document.addEventListener("pointerdown", outside);
    return () => window.document.removeEventListener("pointerdown", outside);
  }, [onClose]);
  return <div ref={ref} className="live-popover" role="group" onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } }}>
    {children}
    <button type="button" className="secondary-control live-popover-done" onClick={onClose}>{doneLabel}</button>
  </div>;
}

/**
 * Owner 2026-11-26 (batch 11): THE picture control of the editor, the same on every tab and in every place — a small toggle in the look of the
 * level control «ВИДЯТ ВСЕ ▾» that says «ФОТО ▾» (no picture yet) or «ЗАМЕНИТЬ ▾», and the compact panel `panel` under it.
 */
export function PhotoControl({ value, label, uploading = false, open, onOpenChange, panel, className }: { value: string; label?: string; uploading?: boolean; open: boolean; onOpenChange: (open: boolean) => void; panel: ReactNode; className?: string }) {
  const panelId = useId();
  return <span className={`photo-control${className ? ` ${className}` : ""}`}>
    <button type="button" className="photo-toggle" aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => onOpenChange(!open)}>
      {uploading ? photoCopy.uploading : label ?? (value ? photoCopy.replace : photoCopy.add)} <span aria-hidden="true">{open ? "▴" : "▾"}</span>
    </button>
    {open && <span id={panelId} className="photo-control-panel"><PopoverPanel onClose={() => onOpenChange(false)}>{panel}</PopoverPanel></span>}
  </span>;
}

/** A picture field of a form: its label, a small preview of the picture, and the one picture control beside it; a file dropped on the field uploads. */
function ImageFormField({ label, value, placement, previewFailed, onPreviewError, uploading, refusal, onDropFile, children }: { label: string; value: string; placement: ImagePlacement; previewFailed: boolean; onPreviewError: () => void; uploading: boolean; refusal: string; onDropFile?: (file: File | undefined) => void; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState(false);
  const files = (event: ReactDragEvent) => Array.from(event.dataTransfer.types).includes("Files");
  return <div
    className={`editor-field wide image-editor-field image-form-field image-placement-${placement}`}
    data-drop-over={over || undefined}
    onDragOver={onDropFile ? (event) => { if (!files(event)) return; event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setOver(true); } : undefined}
    onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false); }}
    onDrop={onDropFile ? (event) => { if (!files(event)) return; event.preventDefault(); setOver(false); onDropFile(event.dataTransfer.files?.[0]); } : undefined}
  >
    <span>{label}</span>
    <div className="image-form-row">
      {/* Owner 2026-11-27 (batch 14): the control is a small chip on the corner of the preview, not a button beside it. */}
      {value && !previewFailed ? <span className="image-form-thumb">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <figure className={`editor-image-preview is-thumb ${placement}`}><img src={value} alt={`${photoCopy.preview}: ${label}`} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={onPreviewError} /></figure>
        <PhotoControl value={value} uploading={uploading} open={open} onOpenChange={setOpen} panel={children} />
      </span> : <PhotoControl value={value} uploading={uploading} open={open} onOpenChange={setOpen} panel={children} />}
    </div>
    {!open && refusal && <span className="editor-media-error" role="alert">{refusal}</span>}
    {value && previewFailed && <span className="editor-media-error">Не удалось открыть. Нужна прямая HTTPS-ссылка на файл.</span>}
  </div>;
}

// Two table columns swap, so a column header is held and dropped on the other header (or moved with ArrowLeft/ArrowRight) instead of sorting live.
// owner 2026-11-20 (OWN-09): no ≡ handle; the header cell itself is held 400 ms like a row, the button is the keyboard and screen reader way.
export function ColumnSwapHandle({ label, onSwap }: { label: string; onSwap: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const onSwapRef = useRef(onSwap);
  useEffect(() => { onSwapRef.current = onSwap; });
  useEffect(() => {
    const cell = button.current?.closest<HTMLElement>("[data-column]") ?? null;
    const head = cell?.closest<HTMLElement>(".info-table-head") ?? null;
    if (!cell || !head) return;
    // The cell stands inside a block card that is itself a sortable row; that card is its owner, not a nested row.
    const owner = cell.closest<HTMLElement>("[data-sort-index]") ?? cell;
    let state: HoldState = idleHold;
    let timer: number | null = null;
    let pressedId = -1;
    let captured = false;
    let endLift: (() => void) | null = null;
    const otherCell = (x: number, y: number) => {
      const found = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-column]") ?? null;
      return found && found !== cell && found.closest(".info-table-head") === head ? found : null;
    };
    const clear = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
      state = idleHold;
      if (button.current) delete button.current.dataset.dragging;
      delete cell.dataset.lifted;
      head.querySelectorAll("[data-drop-target]").forEach((item) => item.removeAttribute("data-drop-target"));
      endLift?.();
      endLift = null;
      if (captured && cell.hasPointerCapture(pressedId)) cell.releasePointerCapture(pressedId);
      captured = false;
    };
    const lift = () => {
      if (!button.current || cell.dataset.lifted) return;
      // A lift by a move must not leave the 400 ms timer behind.
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
      cell.dataset.lifted = "true";
      // "column", not "true": editKeyFor folds only row drags into one step, and a column swap is a single change on drop.
      button.current.dataset.dragging = "column";
      try { cell.setPointerCapture(pressedId); captured = true; } catch {}
      const refuse = (event: Event) => { if (event.cancelable) event.preventDefault(); };
      window.getSelection()?.removeAllRanges();
      window.addEventListener("touchmove", refuse, { passive: false });
      document.addEventListener("selectstart", refuse);
      document.addEventListener("dragstart", refuse);
      document.addEventListener("contextmenu", refuse);
      endLift = () => {
        window.removeEventListener("touchmove", refuse);
        document.removeEventListener("selectstart", refuse);
        document.removeEventListener("dragstart", refuse);
        document.removeEventListener("contextmenu", refuse);
      };
    };
    const onPress = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0 || !holdTargetAllowed(holdTargetOf(event.target, owner))) return;
      clear();
      pressedId = event.pointerId;
      state = holdStep(idleHold, { type: "down", x: event.clientX, y: event.clientY, at: event.timeStamp, pointerType: event.pointerType });
      timer = window.setTimeout(() => {
        timer = null;
        state = holdStep(state, { type: "tick", at: state.at + HOLD_MS });
        if (state.phase === "lifted") lift();
      }, HOLD_MS);
    };
    // Gated by the phase of the hold, not by the lift timer: the timer is cleared at the lift, and the drag must go on after it.
    const onTrack = (event: PointerEvent) => {
      if (!event.isPrimary || state.phase === "idle") return;
      state = holdStep(state, { type: "move", x: event.clientX, y: event.clientY, at: event.timeStamp, pressed: event.buttons !== 0 });
      if (state.phase === "idle" || state.phase === "cancelled") { clear(); return; }
      if (state.phase === "lifted") lift();
      if (state.phase !== "lifted") return;
      const over = otherCell(event.clientX, event.clientY);
      head.querySelectorAll("[data-column]").forEach((item) => item.toggleAttribute("data-drop-target", item === over));
    };
    const onRelease = (event: PointerEvent) => {
      if (!event.isPrimary) return;
      const dropped = state.phase === "lifted" && event.type === "pointerup" ? otherCell(event.clientX, event.clientY) : null;
      const swallow = holdStep(state, { type: event.type === "pointercancel" ? "cancel" : "up" }).suppressClick;
      clear();
      if (swallow) swallowNextClick();
      if (dropped) onSwapRef.current();
    };
    cell.addEventListener("pointerdown", onPress);
    window.addEventListener("blur", clear);
    window.addEventListener("pointermove", onTrack);
    window.addEventListener("pointerup", onRelease);
    window.addEventListener("pointercancel", onRelease);
    return () => {
      cell.removeEventListener("pointerdown", onPress);
      window.removeEventListener("blur", clear);
      window.removeEventListener("pointermove", onTrack);
      window.removeEventListener("pointerup", onRelease);
      window.removeEventListener("pointercancel", onRelease);
      clear();
    };
  }, []);
  return <button
    ref={button}
    className="order-drag-handle column-swap-handle"
    type="button"
    aria-label={`Переставить столбец «${label}»`}
    aria-keyshortcuts="ArrowLeft ArrowRight"
    onKeyDown={(event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      onSwap();
    }}
  ><span aria-hidden="true">≡</span></button>;
}
