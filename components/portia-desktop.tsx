"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { findGuide, findInfo, portiaTextKey, type Broadcast, type DocumentLinks, type PortiaContent, type RecycleFile, type RichTextDocument, type Virus } from "@/lib/portia-content";
import { acceptsRoster, employeeRatings, mergeEmployeesAnswer, type PortiaEmployee } from "@/lib/portia-employees";
import { PortiaIcon, PortiaIllustration, type PortiaIllustrationName } from "@/components/portia-icons";
import { DesktopWallpaper } from "@/components/portia-wallpaper";
import { accentIds, bootSeenStorageKey, desktopSettingsStorageKey, motionModes, spiderModes } from "@/lib/accent-boot";
import { accentTokenNames, deriveAccentTokens } from "@/lib/accent-custom";
import { fitGeometry, refitGeometry, titlebarReachable, type WindowGeometry } from "@/lib/window-geometry";
import { exitedWindow, openedWindow, originOf, visibleWindowCount, windowAppears, type OpenOrigin, type WindowState } from "@/lib/window-open";
import { desktopCovered } from "@/lib/desktop-covered";
import { acceptFetchedContent, contentTagToSend, heldTagOf, isNewerAnswer, normalizeDocumentLinks, viewerKeyOf, type HeldContentTag } from "@/lib/content-sync";
import { CONTENT_CACHE_KEY, EMPLOYEES_CACHE_KEY, cacheMatchesSource, cacheMatchesViewer, clearDeviceContentCaches, deviceCacheSource, stampCacheSource } from "@/lib/device-cache";
import { networkSaveError, parseRefusedSections, SaveConflictError, SectionClosedError } from "@/lib/editor-save-status";
import { normalizePortiaContent } from "@/lib/portia-content-normalize";
import { flattenPlaceholders, guideSlotChain, infoSlotChain, isViewerShapedContent, mergePlaceholders, reconcileSelection, shownViewerLevel, simpleSlotChain } from "@/lib/level-placeholders";
import { levelCopy } from "@/lib/level-copy";
import { RedactedPlaceholder } from "@/components/portia-redacted";
import { splitEmbeddedMedia } from "@/lib/rich-text-media";
import { type RichLinkTarget } from "@/lib/rich-link";
import { RichLinkContext } from "@/components/portia-virus-card";
import { broadcastFeed, broadcastLead, broadcastTabOf, formatQuestDay, localDateKey, markQuestsSeen, parseSeenQuestIds, questPopup, type BroadcastTab } from "@/lib/broadcasts";
import { AppWindow, appMeta, minimumWindowSize, nodWindow, type AppId } from "@/components/portia-desktop-window";
import { PREVIEW_HIDE_MS, PREVIEW_SHOW_MS, TaskbarPreview, forgetWindowPicture, forgetWindowPictures, rememberWindowPicture, useTaskbarPreview } from "@/components/portia-desktop-taskbar";
import { DesktopIcon, ShortcutGridContext, StartPanelButton, alignedShortcutPositions, desktopShortcutOrder, placedShortcut, useShortcutPlacement, type DesktopShortcutId, type ShortcutPosition } from "@/components/portia-desktop-shortcuts";
import { AssistantItems } from "@/components/portia-companion-items";
import { AppDeniedPanel, AppFatalPanel, AppSkeleton, AppStaleBanner } from "@/components/portia-desktop-states";
import { accessCheckFailedText, appViewState, contentSyncFailed, contentSyncSucceeded, emptyCopy, failureFromResponse, type AppFailure, type ContentSync } from "@/lib/app-state";
import type { RetakeNotification } from "@/lib/portia-promotion-notifications";
import { nextChanceNotice, parseSeenChances, promotionChance, PROMOTION_CHANCE_POLL_MS, PROMOTION_CHANCE_STORAGE_KEY, type PromotionChance } from "@/lib/portia-promotion-chance";
import { EmbeddedDocument, GuideApp } from "@/components/portia-desktop-documents";
import { BroadcastCard, BroadcastsHeader, InfoArticle, broadcastTabs } from "@/components/portia-desktop-info";
import { FormattedText, LoadingState, RowBadges, ScientistDocument, VirusRecord } from "@/components/portia-desktop-dossier";
import { TrashFileRow, TrashHeader, TrashListHead, TrashViewer } from "@/components/portia-desktop-trash";
import { ArchiveSectionTabs, CombinationsBrowser } from "@/components/portia-desktop-combinations";
import { archiveWords, sectionCount, sectionOfVirus, sectionPlaceholders, sectionViruses, type ArchiveSection } from "@/lib/virus-combinations";
import { PortiaImage } from "@/components/portia-desktop-media";
import { newRecommendationSeed, pickSearchRecommendations, seededRandom } from "@/lib/search-recommendations";
import { infoCurrentTitle, infoNextTarget, infoOverviewVisible, infoSectionsButtonLabel, infoSectionsHitCount, revealInfoForSearch, toggleInfoExpanded, type InfoNextTarget } from "@/lib/info-phone-nav";
import { startMenuCloseReason, type StartMenuEvent } from "@/lib/start-menu";
import { resolveShortcutOverlaps, shortcutCell, shortcutPlacesOutgrowArea } from "@/lib/shortcut-layout";
import { buildSearchIndex, globalSearchKeyAction, matchSearch, normalizeSearch, searchKeyAction, searchKeyContext, searchFirstPage, searchMaxShown, searchShownCount, searchTypeFilters, filterSearchByType, type SearchItem } from "@/lib/search-index";

// Phase 24, D-20/D-22: a record window whose record became closed keeps its place and shows the block; the slot of the placeholder
// is what is remembered, never the record. A selection with an id is a normal one; the lost state counts only while the id is empty,
// so a click on any other row ends it without a second setter.
type LostSelection = { slot: string; level: number } | null;
type WindowSelection = { id: string; lost: LostSelection };
type SelectionSnapshot = { virus: WindowSelection; info: WindowSelection; guide: WindowSelection; trash: WindowSelection };
const lostOf = (selection: WindowSelection) => selection.id === "" ? selection.lost : null;
const selectionResult = (result: ReturnType<typeof reconcileSelection>, fallbackId: string): WindowSelection => {
  if (result.id || result.lostSlot) return { id: result.id, lost: result.lostSlot ? { slot: result.lostSlot, level: result.lostLevel ?? 5 } : null };
  return { id: fallbackId, lost: null };
};
const sameLost = (a: LostSelection, b: LostSelection) => a === b || (a !== null && b !== null && a.slot === b.slot && a.level === b.level);

function reconcileVirusSelection(previous: PortiaContent, next: PortiaContent, current: WindowSelection): WindowSelection {
  const result = reconcileSelection(
    { id: current.id, lostSlot: lostOf(current)?.slot ?? null },
    simpleSlotChain(previous, current.id),
    // Owner 2026-11-29: a pathogen is a record of the same list; its closed slot is in its own section's list.
    { ids: next.viruses.map((virus) => virus.id), slots: next.redaction?.slots ?? {}, placeholders: [...(next.redaction?.viruses ?? []), ...(next.redaction?.pathogens ?? [])] },
  );
  return selectionResult(result, next.viruses[0]?.id ?? "");
}

function reconcileInfoSelection(previous: PortiaContent, next: PortiaContent, current: WindowSelection): WindowSelection {
  const result = reconcileSelection(
    { id: current.id, lostSlot: lostOf(current)?.slot ?? null },
    infoSlotChain(previous, current.id),
    {
      ids: next.infoSections.flatMap((section) => [section.id, ...section.subsections.map((sub) => sub.id)]),
      slots: next.redaction?.slots ?? {},
      placeholders: [...(next.redaction?.infoSections ?? []), ...flattenPlaceholders(next.redaction?.infoSubsections)],
    },
  );
  return selectionResult(result, next.infoSections[0]?.id ?? "");
}

function reconcileGuideSelection(previous: PortiaContent, next: PortiaContent, current: WindowSelection): WindowSelection {
  const result = reconcileSelection(
    { id: current.id, lostSlot: lostOf(current)?.slot ?? null },
    guideSlotChain(previous, current.id),
    {
      ids: next.guideSections.flatMap((section) => section.cards.map((card) => card.id)),
      slots: next.redaction?.slots ?? {},
      placeholders: [...(next.redaction?.guideSections ?? []), ...flattenPlaceholders(next.redaction?.guideCards)],
    },
  );
  return selectionResult(result, "");
}

// O-3 (assumption A-4): the recycle bin names a file by its id and a recycled virus as `virus:<id>`; the slots of the answer are keyed by
// the plain record id, so the chain and the slot index are read through that one rule.
const trashRecordId = (key: string) => key.startsWith("virus:") ? key.slice(6) : key;

function reconcileTrashSelection(previous: PortiaContent, next: PortiaContent, current: WindowSelection): WindowSelection {
  const nextSlots = next.redaction?.slots ?? {};
  const slots: Record<string, string> = {};
  for (const file of next.recycleFiles) if (nextSlots[file.id]) slots[file.id] = nextSlots[file.id];
  for (const virus of next.recycledViruses ?? []) if (nextSlots[virus.id]) slots[`virus:${virus.id}`] = nextSlots[virus.id];
  const result = reconcileSelection(
    { id: current.id, lostSlot: lostOf(current)?.slot ?? null },
    simpleSlotChain(previous, trashRecordId(current.id)),
    { ids: [...next.recycleFiles.map((file) => file.id), ...(next.recycledViruses ?? []).map((virus) => `virus:${virus.id}`)], slots, placeholders: next.redaction?.recycle ?? [] },
  );
  return selectionResult(result, "");
}

// UI-SPEC section 4 (focus): when the focused row or the focused part of a record closes, the focus moves on by itself; focus
// that was somewhere else is never taken. Called before the new content is set; the returned function runs after it is drawn.
const redactionFocusZones: Record<string, { list: string; rows: string; record: string; search: string }> = {
  archive: { list: ".virus-list", rows: "button", record: ".record-view", search: ".archive-browser .search-box input" },
  info: { list: ".info-index", rows: "button", record: ".info-document", search: "" },
  guide: { list: ".guide-grid", rows: "button", record: ".guide-page", search: "" },
};

function captureRedactionFocus(): (() => void) | null {
  if (typeof document === "undefined") return null;
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || focused === document.body) return null;
  const win = focused.closest<HTMLElement>(".app-window[data-window-app]");
  const zone = win ? redactionFocusZones[win.dataset.windowApp ?? ""] : undefined;
  if (!win || !zone) return null;
  const list = focused.closest<HTMLElement>(zone.list);
  const inRecord = !list && focused.closest(zone.record) !== null;
  if (!list && !inRecord) return null;
  const following = list
    ? [...list.querySelectorAll<HTMLElement>(zone.rows)].filter((row) => row !== focused && (focused.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0)
    : [];
  return () => {
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      if (focused.isConnected) return;
      if (inRecord) { win.querySelector<HTMLElement>(".access-redacted-block")?.focus({ preventScroll: true }); return; }
      const nextRow = following.find((row) => row.isConnected);
      if (nextRow) { nextRow.focus({ preventScroll: true }); return; }
      const search = zone.search ? win.querySelector<HTMLElement>(zone.search) : null;
      if (search) { search.focus({ preventScroll: true }); return; }
      const title = win.querySelector<HTMLElement>(".window-identity");
      if (title) { if (!title.hasAttribute("tabindex")) title.setAttribute("tabindex", "-1"); title.focus({ preventScroll: true }); }
    }));
  };
}

const PortiaEditor = dynamic(
  () => import("@/components/portia-editor").then((module) => module.PortiaEditor),
  { ssr: false, loading: () => <div className="editor-empty">Загрузка редактора…</div> },
);
// Owner 2026-11-22, item 12 (26.2-09): a window that was never opened does not load its code. Each part below is mounted only inside its open
// window («Повышение», «Шаблон», the «Предметы» group of «Настройки») or after a press (the own-colour picker); a closed window unmounts it
// (AppWindow returns null), so none of them has work to do while its window is closed.
const PortiaPromotion = dynamic(
  () => import("@/components/portia-promotion").then((module) => module.PortiaPromotion),
  { ssr: false, loading: () => <div className="editor-empty is-code-loading">Загрузка…</div> },
);
const PortiaTemplateBuilder = dynamic(
  () => import("@/components/portia-template-builder").then((module) => module.PortiaTemplateBuilder),
  { ssr: false, loading: () => <div className="editor-empty is-code-loading">Загрузка…</div> },
);
const CompanionItemsSettings = dynamic(
  () => import("@/components/portia-companion-editor").then((module) => module.CompanionItemsSettings),
  { ssr: false, loading: () => <span role="status">Загрузка…</span> },
);
const CustomColorPicker = dynamic(
  () => import("@/components/custom-color-picker").then((module) => module.CustomColorPicker),
  { ssr: false, loading: () => <span role="status">Загрузка…</span> },
);

// Department documents that live elsewhere, shown inside PORTIA as app windows. Only the «Таблица» address is client code (O-1): the
// «Устав» address comes in the answer of the server and only when the level opens it (D-11); the document itself is public (SEC-07, PROJECT.md).
const embeddedApps = {
  sheet: { src: "https://docs.google.com/spreadsheets/d/1IHAdgvHB27iW4s9aJe4L0GIpYrhS_R2EonUwugZIJww/htmlview?widget=true&headers=false", external: "https://docs.google.com/spreadsheets/d/1IHAdgvHB27iW4s9aJe4L0GIpYrhS_R2EonUwugZIJww/" },
} as const;
// Must equal the window-close / window-minimize (full motion) and window-fade-out (reduced) durations in app/portia.css.
const WINDOW_CLOSE_MS = 180;
const WINDOW_MINIMIZE_MS = 320;
const WINDOW_FADE_OUT_MS = 120;
// Must equal the window-open (full motion, --motion-base) and fade-in (reduced, --motion-fast) durations in app/portia.css.
const WINDOW_OPEN_MS = 240;
const WINDOW_FADE_IN_MS = 160;
// shortcut: a poll of the per-viewer, no-store content answer, not a push channel; a visitor polls every 30 s (D-23), an editor every 10 s so edit conflicts are found fast; switch to Supabase Realtime if visitors need it within a second or the content grows large
const contentSyncMs = 30_000;
const editorContentSyncMs = 10_000;
type SaveState = "idle" | "saving" | "saved" | "error" | "conflict";
type DesktopSettings = { accent: string; wallpaper: string; iconSize: string; iconGrid: string; motion: string; spider: string; customAccent: string };

const defaultDesktopSettings: DesktopSettings = { accent: "teal", wallpaper: "radar", iconSize: "standard", iconGrid: "off", motion: "on", spider: "on", customAccent: "" };
// Every value a setting may hold; the same ids the «Настройки» groups offer.
const settingValues: Record<Exclude<keyof DesktopSettings, "customAccent">, readonly string[]> = {
  accent: [...accentIds, "custom"],
  wallpaper: ["radar", "grid", "gel", "cells", "flasks", "quiet"],
  iconSize: ["compact", "standard", "large"],
  iconGrid: ["on", "off"],
  motion: motionModes,
  spider: spiderModes,
};

const globalSearchAppIds: AppId[] = ["archive", "employees", "info", "guide", "broadcasts", "trash", "promotion", "template", "settings", "sheet", "charter"];
// The one access filter of the index: «Редактор» is gated by canEdit and is not in the list; a «Устав» closed to the viewer is left out of the
// index by searchApps below (D-11, LVL-05) while its icon stays on the desktop (a deliberate asymmetry). «Устав» is found by its name only (owner verdict 8).
const globalSearchApps = globalSearchAppIds.map((id) => ({ id, label: appMeta[id].label, path: appMeta[id].path }));

const initialWindows: Record<AppId, WindowState> = {
  archive: { open: false, minimized: false, maximized: false, z: 11 },
  employees: { open: false, minimized: false, maximized: false, z: 10 },
  search: { open: false, minimized: false, maximized: false, z: 10 },
  info: { open: false, minimized: false, maximized: false, z: 10 },
  guide: { open: false, minimized: false, maximized: false, z: 10 },
  promotion: { open: false, minimized: false, maximized: false, z: 10 },
  settings: { open: false, minimized: false, maximized: false, z: 10 },
  broadcasts: { open: false, minimized: false, maximized: false, z: 10 },
  trash: { open: false, minimized: false, maximized: false, z: 10 },
  sheet: { open: false, minimized: false, maximized: false, z: 10 },
  charter: { open: false, minimized: false, maximized: false, z: 10 },
  editor: { open: false, minimized: false, maximized: false, z: 10 },
  template: { open: false, minimized: false, maximized: false, z: 10 },
};

function createWindowGeometry(appId: AppId, cascadeIndex: number): WindowGeometry | undefined {
  if (typeof window === "undefined" || window.innerWidth <= 900) return undefined;
  const workspaceWidth = window.innerWidth;
  const workspaceHeight = window.innerHeight - 88;
  const base = {
    archive: [1040, 720],
    employees: [960, 680],
    search: [760, 590],
    info: [820, 650],
    guide: [820, 650],
    promotion: [760, 620],
    settings: [820, 650],
    broadcasts: [820, 650],
    trash: [980, 680],
    sheet: [1180, 760],
    charter: [980, 760],
    editor: [1120, 760],
    template: [1120, 760],
  }[appId];
  // Owner 2026-11-25 (big screen): on a 1920/2560 screen a fixed-px window took ~32% of the screen; the preferred size grows with the screen
  // (1 up to 1600×900, at most 1.4). «Справочник» keeps 820 px: the band framing of its sections is measured in an 820 px window (D-67).
  const scale = appId === "guide" ? 1 : Math.min(1.4, Math.max(1, Math.min(workspaceWidth / 1600, window.innerHeight / 900)));
  const preferred = [Math.round(base[0] * scale), Math.round(base[1] * scale)];
  const width = Math.min(preferred[0], workspaceWidth - 32);
  const height = Math.min(preferred[1], workspaceHeight - 24);
  const cascade = (cascadeIndex % 5) * 28;
  const x = Math.min(Math.max(12, (workspaceWidth - width) / 2 - 56 + cascade), Math.max(12, workspaceWidth - width - 12));
  const y = Math.min(Math.max(12, (workspaceHeight - height) / 2 - 28 + cascade), Math.max(12, workspaceHeight - height - 12));
  return fitGeometry({ x, y, width, height }, { width: workspaceWidth, height: workspaceHeight }, minimumWindowSize(appId));
}

function workspaceBounds() {
  const workspace = document.querySelector(".workspace")?.getBoundingClientRect();
  return { width: workspace?.width ?? window.innerWidth, height: workspace?.height ?? window.innerHeight - 88 };
}

const broadcastReadStorageKey = "portia-broadcasts-read-signature-v1";
const questSeenStorageKey = "portia-quests-seen-v1";
// The device-cache keys (CONTENT_CACHE_KEY, EMPLOYEES_CACHE_KEY) come from lib/device-cache.ts, the single source of the names that are written, read and cleared (IN-05).
// v3: every shortcut gained an explicit independent home; discard v2 coordinates that could preserve the overlapping guide.
const shortcutPositionsStorageKey = "portia-desktop-shortcuts-v3";
const taskbarOrderStorageKey = "portia-taskbar-order-v1";
const TASKBAR_BOUNCE_MS = 520;
const ASSISTANT_RECOVER_MS = 780;
// Owner 2026-11-18: rights are taken away only after this many answers in a row say so, rechecked this fast in between.
const accessLossConfirmations = 3;
const accessRecheckMs = 2500;

// A saved profile replaces its entry; an id not in the list yet is a newly added manual employee (appended).
const withEmployee = (list: PortiaEmployee[], employee: PortiaEmployee) => list.some((item) => item.id === employee.id) ? list.map((item) => item.id === employee.id ? employee : item) : [...list, employee];

// Patches only the cached list; no cache, no write, so an editor save never creates a cache from possibly partial state (D-07).
function patchEmployeesCache(patch: (employees: PortiaEmployee[]) => PortiaEmployee[]) {
  try {
    const cached = JSON.parse(window.localStorage.getItem(EMPLOYEES_CACHE_KEY) ?? "null") as { employees?: unknown } | null;
    if (!cached || !Array.isArray(cached.employees)) return;
    window.localStorage.setItem(EMPLOYEES_CACHE_KEY, JSON.stringify({ ...cached, employees: patch(cached.employees as PortiaEmployee[]) }));
  } catch {}
}

// IN-03 (Phase 25): the one place that writes the content copy, after a poll and after a save, always with the documents, the
// viewer key and the person it was cut for (D-16), so a copy can only be shown to the same level and the same person.
function writeContentCache(copy: { content: PortiaContent; revision: number; viewer: string; person: string; documents: DocumentLinks; updatedAt: string | null }) {
  try {
    window.localStorage.setItem(CONTENT_CACHE_KEY, JSON.stringify(stampCacheSource({
      content: copy.content,
      revision: copy.revision,
      viewer: copy.viewer,
      person: copy.person,
      documents: copy.documents,
      updatedAt: copy.updatedAt,
      savedAt: new Date().toISOString(),
    }, deviceCacheSource())));
  } catch {}
}

type ContentResponse = {
  content?: PortiaContent;
  revision?: number;
  updatedAt?: string | null;
  // Phase 24: who the server built this copy for, and the document links; read by later plans.
  viewer?: unknown;
  documents?: unknown;
  // Audit 2026-11-27: the tag of this copy, and the short answer to a poll that presented it.
  tag?: unknown;
  unchanged?: unknown;
};

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}, milliseconds = 6_000) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), milliseconds);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

function broadcastSignature(content: PortiaContent) {
  return JSON.stringify(content.broadcasts
    .filter((item) => item.published)
    // Quest fields join the signature only when set, so release day does not light the badge for everyone.
    .map((item) => ({ id: item.id, type: item.type, title: item.title, body: item.body, format: content.formattedText[portiaTextKey.broadcast(item.id)], ...((item.startsAt || item.endsAt || item.conditions) && { startsAt: item.startsAt, endsAt: item.endsAt, conditions: item.conditions }) })));
}

function shuffledUniqueIndices(items: string[], previousIndex = -1) {
  const seen = new Set<string>();
  const shuffled = items
    .map((item, index) => ({ item: typeof item === "string" ? item.trim() : "", index }))
    .filter(({ item }) => item && !seen.has(item) && Boolean(seen.add(item)))
    .map(({ index }) => index);
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
  }
  if (shuffled.length > 1 && shuffled[0] === previousIndex) [shuffled[0], shuffled[1]] = [shuffled[1], shuffled[0]];
  return shuffled;
}

function sliceRichText(document: RichTextDocument | undefined, start: number, end: number) {
  if (!document?.runs?.length) return undefined;
  const runs: RichTextDocument["runs"] = [];
  let offset = 0;
  document.runs.forEach((run) => {
    const runStart = offset;
    const runEnd = offset + run.text.length;
    const from = Math.max(start, runStart);
    const to = Math.min(end, runEnd);
    if (from < to) runs.push({ text: run.text.slice(from - runStart, to - runStart), ...(run.style ? { style: run.style } : {}) });
    offset = runEnd;
  });
  return { runs };
}

// The seed lives for the page load: a module-level cache read on the client only, never on the server.
let recommendationSeedOfPage: number | null = null;
/**
 * While the qualification window runs, Tab and Shift+Tab wrap inside it. The rest of the desktop is inert, so without the wrap the focus
 * would leave the page for the browser UI, the window would lose focus and the attempt would be failed on a PC (STAB-A11Y-01).
 */
function qualificationTabbables(root: HTMLElement) {
  const radios = Array.from(root.querySelectorAll<HTMLInputElement>('input[type="radio"]'));
  return Array.from(root.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, summary, [tabindex]")).filter((element) => {
    if (element.matches(":disabled") || element.tabIndex < 0 || element.closest("[inert], [hidden]") || element.getClientRects().length === 0) return false;
    if (element instanceof HTMLInputElement && element.type === "radio" && element.name) {
      const group = radios.filter((radio) => radio.name === element.name && radio.form === element.form);
      return (group.find((radio) => radio.checked) ?? group[0]) === element;
    }
    return true;
  });
}

function trapQualificationTab(event: KeyboardEvent) {
  if (event.key !== "Tab" || event.defaultPrevented) return;
  const root = document.querySelector<HTMLElement>(".promotion-window");
  if (!root) return;
  const items = qualificationTabbables(root);
  if (items.length === 0) { event.preventDefault(); return; }
  const active = document.activeElement;
  const inside = active instanceof HTMLElement && root.contains(active);
  const following = (item: HTMLElement) => !!active && active !== item && !!(active.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING);
  const preceding = (item: HTMLElement) => !!active && active !== item && !!(active.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_PRECEDING);
  if (!event.shiftKey) {
    if (inside && items.some(following)) return;
    event.preventDefault();
    items[0].focus();
  } else {
    if (inside && items.some(preceding)) return;
    event.preventDefault();
    items[items.length - 1].focus();
  }
}

// Owner 2026-11-24 (items 13 and 20): on a phone a window stands in the flow of the page. When it leaves, the shortcuts come back at once and the
// window plays its exit pinned to the rectangle it had on the screen (inline !important beats the phone layout rules), so it neither slides down
// under the shortcuts nor hides them. The window unmounts at the end of the exit and takes the pin with it; a minimised one has the pin taken off.
function pinLeavingPhoneWindow(app: string) {
  if (typeof window === "undefined" || !window.matchMedia("(max-width: 900px)").matches) return;
  const element = document.querySelector<HTMLElement>(`.app-window[data-window-app="${app}"]`);
  if (!element) return;
  const box = element.getBoundingClientRect();
  const pin: [string, string][] = [["position", "fixed"], ["top", `${Math.round(box.top)}px`], ["left", `${Math.round(box.left)}px`], ["width", `${Math.round(box.width)}px`], ["height", `${Math.round(box.height)}px`], ["min-height", "0"], ["z-index", "60"]];
  for (const [name, value] of pin) element.style.setProperty(name, value, "important");
  element.dataset.exitPinned = "true";
}
function unpinPhoneWindow(app: string) {
  const element = typeof document === "undefined" ? null : document.querySelector<HTMLElement>(`.app-window[data-window-app="${app}"][data-exit-pinned]`);
  if (!element) return;
  for (const name of ["position", "top", "left", "width", "height", "min-height", "z-index"]) element.style.removeProperty(name);
  delete element.dataset.exitPinned;
}

const subscribeNothing = () => () => {};
const pageRecommendationSeed = () => (recommendationSeedOfPage ??= newRecommendationSeed());
const serverRecommendationSeed = () => null;
// D-28: the phone layout of «Информация» (one screen at a time) follows the same 900px line as the stylesheet; the server and the first paint assume the desktop.
const infoPhoneQuery = "(max-width: 900px)";
const subscribeInfoPhone = (notify: () => void) => {
  const query = window.matchMedia(infoPhoneQuery);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
};
const infoPhoneSnapshot = () => window.matchMedia(infoPhoneQuery).matches;
const infoPhoneServerSnapshot = () => false;
// Owner 2026-11-22, items 10-11 (variant 3 «Панель»): a maximized «Справочник» window on a screen of 1000px or wider shows an open card in two columns;
// the server and the first paint assume the narrow layout.
const wideViewportQuery = "(min-width: 1000px)";
const subscribeWideViewport = (notify: () => void) => {
  const query = window.matchMedia(wideViewportQuery);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
};
const wideViewportSnapshot = () => window.matchMedia(wideViewportQuery).matches;
const wideViewportServerSnapshot = () => false;

function richTextLine(document: RichTextDocument | undefined, lines: string[], index: number) {
  const start = lines.slice(0, index).reduce((total, line) => total + line.length + 1, 0);
  return sliceRichText(document, start, start + (lines[index]?.length ?? 0));
}

// viewerKey / viewerLevel come from the gate decision (Phase 24): the key tells which cut of the content this device may show
// (LVL-05), onAccessLost asks the gate to re-check at once when /api/content answers 401 (D-21). viewerPerson (Phase 25, D-16) is
// the nickname key of the approved request, "" for an editor or an open-site visitor; a device copy is shown only to the same person.
export function PortiaDesktop({ initialContent, viewerKey = "", viewerPerson = "", viewerLevel = null, onAccessLost }: { initialContent: PortiaContent; viewerKey?: string; viewerPerson?: string; viewerLevel?: number | null; onAccessLost?: () => void }) {
  const [content, setContent] = useState<PortiaContent>(initialContent);
  // Links of the leveled document windows the server sent with the copy (read by the document windows, plan 24-10).
  const [documents, setDocuments] = useState<DocumentLinks>({});
  const onAccessLostRef = useRef(onAccessLost);
  const viewerKeyRef = useRef(viewerKey);
  const viewerPersonRef = useRef(viewerPerson);
  useEffect(() => { onAccessLostRef.current = onAccessLost; viewerKeyRef.current = viewerKey; viewerPersonRef.current = viewerPerson; });
  // The viewer key of the copy on screen and the number of the newest request already answered (LVL-09, T-24-11).
  const knownViewerKey = useRef("");
  const contentAnsweredSeq = useRef(0);
  // False until the cached copy or the first /api/content answer arrives; until then content windows show a loader, not defaults.
  const [contentReady, setContentReady] = useState(false);
  // D-05: why the last /api/content poll failed and when data last really arrived (cache savedAt or a good answer). lastGoodRef moves on every good poll without a redraw; the state copies it when a failure starts.
  const [contentSync, setContentSync] = useState<ContentSync>({ lastGoodAt: null, failure: null, retrying: false });
  const lastGoodRef = useRef<string | null>(null);
  const retryBusy = useRef(false);
  // Only the newest /api/content request may start a failure: a late timeout must not put a stale strip over data a newer request just delivered.
  const contentRequestSeq = useRef(0);
  const [broadcastTab, setBroadcastTab] = useState<BroadcastTab>("news");
  const [canEdit, setCanEdit] = useState(false);
  const [canManageEditors, setCanManageEditors] = useState(false);
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  // The server's reason for the last refused save, shown in the editor's save status (D-12).
  const [saveError, setSaveError] = useState("");
  // D-17: the line shown after a save in which the server lifted levels to the hierarchy.
  const [saveNotice, setSaveNotice] = useState("");
  const canEditRef = useRef(false);
  useEffect(() => { canEditRef.current = canEdit; });
  // STAB-APP-09 fail-closed: "failed" means the rights could not be checked. The editor then shows «Доступ закрыт» and takes no edits, whatever the last good answer said.
  const [accessState, setAccessState] = useState<"ok" | "failed">("ok");
  const accessFailedRef = useRef(false);
  useEffect(() => { accessFailedRef.current = accessState === "failed"; });
  // An answer sent before one already applied is dropped, so a late reply never brings back a tab the newer one closed.
  const accessRequestSeq = useRef(0);
  const accessAppliedSeq = useRef(0);
  const [revision, setRevision] = useState(0);
  // Read by the async GET: the newest revision this tab knows (cache, GET or its own save) and how many saves it started.
  const knownRevision = useRef(0);
  // Audit 2026-11-27: the tag of the copy on screen; a poll presents it and an unchanged copy is answered in a few bytes.
  const heldContentTag = useRef<HeldContentTag | null>(null);
  const savesStarted = useRef(0);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [booting, setBooting] = useState(true);
  // The visitor's local day, known from the first render so dated quests never flash a wrong status; the tick keeps rolling it over at midnight (D-03, CONT-07).
  const [today, setToday] = useState(() => localDateKey(new Date()));
  const [startOpen, setStartOpen] = useState(false);
  const startButtonRef = useRef<HTMLButtonElement>(null);
  const startPanelRef = useRef<HTMLDivElement>(null);
  const [windows, setWindows] = useState<Record<AppId, WindowState>>(initialWindows);
  const [activeApp, setActiveApp] = useState<AppId>("archive");
  const [qualificationLocked, setQualificationLocked] = useState(false);
  const qualificationLockedRef = useRef(false);
  // Result of a keyboard move (shortcut or taskbar entry), read out by a polite status; the flip changes the text so a repeat is announced again.
  const [layoutAnnouncement, setLayoutAnnouncement] = useState("");
  const layoutAnnouncementFlip = useRef(false);
  const announceLayout = useCallback((message: string) => {
    layoutAnnouncementFlip.current = !layoutAnnouncementFlip.current;
    setLayoutAnnouncement(layoutAnnouncementFlip.current ? message : `${message}\u200B`);
  }, []);
  // A ref, not state: computing z inside a state updater made setWindows a side effect of it, and Strict Mode replays updaters (ROB-03).
  const topZ = useRef(20);
  const [activeVirusId, setActiveVirusId] = useState(initialContent.viruses[0]?.id ?? "");
  const [virusQuery, setVirusQuery] = useState("");
  // Owner 2026-11-29: «База вирусов» — «Вирусы · Патогены · Комбинации»; the picked combination of the third section.
  const [archiveSection, setArchiveSection] = useState<ArchiveSection>("viruses");
  const [activeCombinationId, setActiveCombinationId] = useState("");
  const [globalQuery, setGlobalQuery] = useState("");
  // D-14: the record a search result named, highlighted in its owner app until the timer or the next click there.
  const [searchHit, setSearchHit] = useState<{ appId: AppId; type: string; id: string } | null>(null);
  const [unavailableResults, setUnavailableResults] = useState<{ item: SearchItem; position: number }[]>([]);
  const [searchFocusIndex, setSearchFocusIndex] = useState(0);
  // Owner 2026-11-22, item 11: the type plaque chosen in a wide maximized search window; elsewhere the filter is «Всё».
  const [searchType, setSearchType] = useState("all");
  const [searchFocusTick, setSearchFocusTick] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchResultsRef = useRef<HTMLDivElement>(null);
  // A phone takes over Enter alone (owner verdict 3 gives the keyboard model to the desktop); SSR and the first paint assume the desktop.
  const [searchKeyScope, setSearchKeyScope] = useState<"full" | "enter-only">("full");
  // D-43: null on the server and for the first client render (they match), then the seed of this page load; a new seed comes only with a reload.
  const recommendationSeed = useSyncExternalStore(subscribeNothing, pageRecommendationSeed, serverRecommendationSeed);
  const [openLog, setOpenLog] = useState<string | null>(null);
  const [selectedInfoId, setSelectedInfoId] = useState(initialContent.infoSections[0]?.id ?? "");
  // Phase 26 (UI-08, D-14): on a phone «Информация» always shows the article; the sections list opens in the flow under a quiet bar above it.
  const infoPhone = useSyncExternalStore(subscribeInfoPhone, infoPhoneSnapshot, infoPhoneServerSnapshot);
  const wideViewport = useSyncExternalStore(subscribeWideViewport, wideViewportSnapshot, wideViewportServerSnapshot);
  const [sectionsOpen, setSectionsOpen] = useState(false);
  const infoSectionsBarRef = useRef<HTMLDivElement>(null);
  const infoSectionsButtonRef = useRef<HTMLButtonElement>(null);
  // D-29: the sections opened in the phone list; each opens and closes on its own and a content poll never touches the set.
  const [infoExpanded, setInfoExpanded] = useState<ReadonlySet<string>>(() => new Set());
  // Owner 2026-11-24 (variant «в»): on a PC the current section is open by default; its counter button opens or folds any section without
  // changing the article. An entry here overrides the default of that section; choosing an article in a section clears its entry.
  const [infoDesktopOpen, setInfoDesktopOpen] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const [guideCardId, setGuideCardId] = useState("");
  // Phase 24 (D-20): the placeholder a window was left on when its record closed; effective only while the id of that window is empty.
  const [virusLost, setVirusLost] = useState<LostSelection>(null);
  const [infoLost, setInfoLost] = useState<LostSelection>(null);
  const [guideLost, setGuideLost] = useState<LostSelection>(null);
  const [desktopSettings, setDesktopSettings] = useState<DesktopSettings>(defaultDesktopSettings);
  const [shortcutPositions, setShortcutPositions] = useState<Partial<Record<DesktopShortcutId, ShortcutPosition>>>({});
  const [shortcutPositionsLoaded, setShortcutPositionsLoaded] = useState(false);
  // UI-09: at 521–900px one JS rule places the shortcuts inside nav.desktop-icons; on the PC (owner 2026-11-21 items 29, 31) a shortcut without
  // a saved place stands in its home cell of the desktop grid (homeShortcutPositions), so «Вернуть…» puts every shortcut into its cell. ≤520px keeps its CSS grid.
  const desktopIconsRef = useRef<HTMLElement>(null);
  const shortcutPlacement = useShortcutPlacement(desktopIconsRef, desktopShortcutOrder, desktopSettings.iconSize, shortcutPositions, desktopSettings.iconGrid === "on");
  const shortcutOverlapsChecked = useRef(false);
  const [desktopSettingsLoaded, setDesktopSettingsLoaded] = useState(false);
  const [taskbarOrder, setTaskbarOrder] = useState<AppId[]>(() => Object.keys(appMeta) as AppId[]);
  const [taskbarOrderLoaded, setTaskbarOrderLoaded] = useState(false);
  const [bouncingApps, setBouncingApps] = useState<Partial<Record<AppId, boolean>>>({});
  const bounceTimers = useRef<Partial<Record<AppId, number>>>({});
  const taskbarDrag = useRef<null | { app: AppId; pointerId: number; startX: number; moved: boolean }>(null);
  const suppressTaskbarClick = useRef(false);
  // OWN-06: one preview for the taskbar; never on the phone and never while an entry is being dragged.
  const preview = useTaskbarPreview<AppId>(() => !window.matchMedia("(max-width: 900px)").matches && !taskbarDrag.current);
  // Giving the focus back to a taskbar button must not show its preview again.
  const previewFocusGuard = useRef(false);
  const [settingsSavedVisible, setSettingsSavedVisible] = useState(false);
  const [wallpaperSaveFailed, setWallpaperSaveFailed] = useState(false);
  const [accentPickerOpen, setAccentPickerOpen] = useState(false);
  const [accentDraft, setAccentDraft] = useState<string | null>(null);
  const accentDraftRef = useRef<string | null>(null);
  const customAccentButton = useRef<HTMLButtonElement>(null);
  const preloadedAssistantMedia = useRef(new Set<string>());
  const assistantMediaInFlight = useRef(new Map<string, HTMLImageElement>());
  const [activeTrashFileId, setActiveTrashFileId] = useState<string | null>(null);
  // O-3 (D-20): the recycle bin viewer left on the placeholder of a file that became closed; effective only while no file is chosen.
  const [trashLost, setTrashLost] = useState<LostSelection>(null);
  const [employees, setEmployees] = useState<PortiaEmployee[]>([]);
  const [employeesReady, setEmployeesReady] = useState(false);
  const [employeesSyncedAt, setEmployeesSyncedAt] = useState<string | null>(null);
  // STAB-APP-02: why the last roster poll failed and when a complete roster last arrived; the roster itself stays untouched by a failure.
  const [employeesSync, setEmployeesSync] = useState<ContentSync>({ lastGoodAt: null, failure: null, retrying: false });
  const employeesLastGoodRef = useRef<string | null>(null);
  const employeesRetryBusy = useRef(false);
  const [employeesProfilesRead, setEmployeesProfilesRead] = useState(true);
  const employeesRef = useRef<PortiaEmployee[]>([]);
  const profilesReadRef = useRef(true);
  const employeeEdits = useRef(0);
  // fetchEmployees has no deps and reads the last good list through these.
  useEffect(() => {
    employeesRef.current = employees;
    profilesReadRef.current = employeesProfilesRead;
  });
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  const [employeeQuery, setEmployeeQuery] = useState("");
  const [assistantTipIndex, setAssistantTipIndex] = useState(-1);
  const [assistantOffendedPhraseIndex, setAssistantOffendedPhraseIndex] = useState(-1);
  const [assistantIdlePhraseIndex, setAssistantIdlePhraseIndex] = useState(-1);
  const [assistantActivityPhraseIndex, setAssistantActivityPhraseIndex] = useState(-1);
  const [assistantAutomaticKind, setAssistantAutomaticKind] = useState<"idle" | "activity" | null>(null);
  const [assistantTipVisible, setAssistantTipVisible] = useState(false);
  const [assistantOffended, setAssistantOffended] = useState(false);
  // Vivian's reactions: annoyance 1-3 within a click streak, a parity flag that restarts the squash
  // animation without remounting her image, and a short recovery stage after a sulk.
  const [assistantMood, setAssistantMood] = useState(0);
  const [assistantSquish, setAssistantSquish] = useState(0);
  const [assistantRecovering, setAssistantRecovering] = useState(false);
  const [broadcastUnread, setBroadcastUnread] = useState(false);
  // The quest popup shows once per quest id (D-03): ids live in localStorage and in this ref, so a failed write cannot bring it back in this tab.
  const seenQuestIds = useRef<string[]>([]);
  const questReadBlocked = useRef(false);
  const [questToastItem, setQuestToastItem] = useState<{ quest: Broadcast; more: number } | null>(null);
  const [promotionRetakeToast, setPromotionRetakeToast] = useState<RetakeNotification | null>(null);
  const [promotionChanceToast, setPromotionChanceToast] = useState<PromotionChance | null>(null);
  const promotionOpenRef = useRef(false);
  const assistantTipTimer = useRef<number | null>(null);
  const assistantClickResetTimer = useRef<number | null>(null);
  const assistantCooldownTimer = useRef<number | null>(null);
  const assistantRecoverTimer = useRef<number | null>(null);
  const assistantAutomaticTimer = useRef<number | null>(null);
  const settingsSavedTimer = useRef<number | null>(null);
  const customTokens = useMemo(() => deriveAccentTokens(accentDraft ?? desktopSettings.customAccent), [accentDraft, desktopSettings.customAccent]);
  useEffect(() => {
    const assistantDocuments = [portiaTextKey.assistantOffended, portiaTextKey.assistantIdle, portiaTextKey.assistantActivity, portiaTextKey.assistantAdvice]
      .map((key) => content.formattedText[key]?.runs.map((run) => run.text).join(""))
      .filter((value): value is string => Boolean(value));
    const phrases = [content.assistantOffendedPhrase, ...(content.assistantOffendedPhrases ?? []), ...(content.assistantIdlePhrases ?? []), ...(content.assistantActivityPhrases ?? []), ...content.assistantAdvice, ...assistantDocuments];
    for (const phrase of phrases) {
      for (const segment of splitEmbeddedMedia(phrase)) {
        if (segment.kind !== "media" || !/\.gif(?:[?#]|$)/i.test(segment.url) || preloadedAssistantMedia.current.has(segment.url)) continue;
        if (preloadedAssistantMedia.current.size >= 32) return;
        preloadedAssistantMedia.current.add(segment.url);
        const image = new Image();
        image.referrerPolicy = "no-referrer";
        assistantMediaInFlight.current.set(segment.url, image);
        image.onload = image.onerror = () => { assistantMediaInFlight.current.delete(segment.url); };
        image.src = segment.url;
      }
    }
  }, [content.assistantOffendedPhrase, content.assistantOffendedPhrases, content.assistantIdlePhrases, content.assistantActivityPhrases, content.assistantAdvice, content.formattedText]);
  const exitTimers = useRef<Partial<Record<AppId, number>>>({});
  // The editor reports unsaved edits through a ref: closing is decided inside an event handler, never during render.
  const editorDirtyRef = useRef(false);
  const reportEditorDirty = useCallback((dirty: boolean) => { editorDirtyRef.current = dirty; }, []);
  const [editorCloseRequest, setEditorCloseRequest] = useState(0);
  const saveStateTimer = useRef<number | null>(null);
  const assistantClickStreak = useRef<{ startedAt: number; lastClickAt: number } | null>(null);
  const assistantAdviceBag = useRef<number[]>([]);
  const assistantAdviceSignature = useRef("");
  const assistantLastTipIndex = useRef(-1);
  const assistantOffendedBag = useRef<number[]>([]);
  const assistantOffendedSignature = useRef("");
  const assistantLastOffendedIndex = useRef(-1);
  const assistantCurrentPatience = useRef<number | null>(null);
  const assistantIdleBag = useRef<number[]>([]);
  const assistantIdleSignature = useRef("");
  const assistantLastIdleIndex = useRef(-1);
  const assistantActivityBag = useRef<number[]>([]);
  const assistantActivitySignature = useRef("");
  const assistantLastActivityIndex = useRef(-1);
  const assistantLastActivityAt = useRef(0);
  const assistantContentRef = useRef(content);
  const assistantOffendedRef = useRef(false);

  // Phase 24: the copy on screen and the three selections, read by the next answer (a ref: it is read inside async handlers). Handlers write it at once, an effect keeps it in step with clicks.
  const contentRef = useRef(content);
  const selectionRef = useRef<SelectionSnapshot>({ virus: { id: activeVirusId, lost: virusLost }, info: { id: selectedInfoId, lost: infoLost }, guide: { id: guideCardId, lost: guideLost }, trash: { id: activeTrashFileId ?? "", lost: trashLost } });
  useEffect(() => {
    contentRef.current = content;
    selectionRef.current = { virus: { id: activeVirusId, lost: virusLost }, info: { id: selectedInfoId, lost: infoLost }, guide: { id: guideCardId, lost: guideLost }, trash: { id: activeTrashFileId ?? "", lost: trashLost } };
  }, [content, activeVirusId, virusLost, selectedInfoId, infoLost, guideCardId, guideLost, activeTrashFileId, trashLost]);
  // D-20/D-22: every window keeps its record, or is left on the placeholder of its slot, or gives the record back quietly; the old copy only names the slots.
  const applySelections = useCallback((previous: PortiaContent, next: PortiaContent) => {
    const current = selectionRef.current;
    const virus = reconcileVirusSelection(previous, next, current.virus);
    const info = reconcileInfoSelection(previous, next, current.info);
    const guide = reconcileGuideSelection(previous, next, current.guide);
    const trash = reconcileTrashSelection(previous, next, current.trash);
    contentRef.current = next;
    selectionRef.current = { virus, info, guide, trash };
    setActiveVirusId(virus.id);
    setVirusLost((lost) => sameLost(lost, virus.lost) ? lost : virus.lost);
    setSelectedInfoId(info.id);
    setInfoLost((lost) => sameLost(lost, info.lost) ? lost : info.lost);
    setGuideCardId(guide.id);
    setGuideLost((lost) => sameLost(lost, guide.lost) ? lost : guide.lost);
    setActiveTrashFileId(trash.id || null);
    setTrashLost((lost) => sameLost(lost, trash.lost) ? lost : trash.lost);
  }, []);

  // The answer is cut for this viewer and sent no-store (Phase 24), but a late answer can still be older than this tab's copy; answers are ordered by request number and then by revision or viewer (uat-03-owner-broadcast-vanishes, LVL-09).
  const fetchContent = useCallback(async () => {
    const savesAtSend = savesStarted.current;
    const requestSeq = ++contentRequestSeq.current;
    // Any answer that is not an authoritative copy of the content is a failure for the stale banner (D-05); a good one, even an unchanged revision, is a success.
    let failure: AppFailure | null = null;
    let responded = false;
    let accessLost = false;
    try {
      const sentTag = contentTagToSend(heldContentTag.current, knownRevision.current, knownViewerKey.current, viewerKeyRef.current);
      const response = await fetchWithTimeout("/api/content", sentTag ? { headers: { "x-portia-content-tag": sentTag } } : {});
      responded = true;
      if (response.status === 401) {
        // D-21: the server no longer lets this device in. Nothing of the content stays, and the gate is asked at once.
        const denied = await response.json().catch(() => null) as { code?: unknown } | null;
        // IN-07: only the answer to the newest request may wipe the copies; a late 401 must not erase a copy a newer answer just saved.
        if (denied?.code === "access-required" && requestSeq === contentRequestSeq.current) {
          accessLost = true;
          clearDeviceContentCaches(() => window.localStorage);
          onAccessLostRef.current?.();
          return;
        }
      }
      if (!response.ok) { failure = failureFromResponse(response.status, false); return; }
      const payload = (await response.json()) as ContentResponse;
      if (payload.unchanged === true) {
        // The server still holds the copy on screen: a good answer with nothing to apply. Any other tag is not trusted.
        if (!sentTag || payload.tag !== sentTag) { heldContentTag.current = null; failure = "unexpected"; return; }
        if (isNewerAnswer(requestSeq, contentAnsweredSeq.current)) contentAnsweredSeq.current = requestSeq;
        return;
      }
      if (!payload.content) { failure = "unexpected"; return; }
      // T-24-11: an answer to a request sent before one already handled is dropped, whatever its viewer key.
      if (!isNewerAnswer(requestSeq, contentAnsweredSeq.current)) return;
      contentAnsweredSeq.current = requestSeq;
      const fetchedRevision = payload.revision ?? 0;
      const fetchedViewer = viewerKeyOf(payload.viewer);
      // The revision and the viewer are checked first so an unchanged poll does no work and never hands the editor a new object (SYNC-01).
      if (!acceptFetchedContent(fetchedRevision, knownRevision.current, savesAtSend, savesStarted.current, fetchedViewer, knownViewerKey.current)) {
        // The same copy as on screen (after this tab's own save, say): its tag is kept for the next poll.
        if (savesAtSend === savesStarted.current) heldContentTag.current = heldTagOf(payload.tag, fetchedRevision, fetchedViewer, knownRevision.current, knownViewerKey.current) ?? heldContentTag.current;
        return;
      }
      const fetched = normalizePortiaContent(payload.content);
      if (!fetched) { failure = "unexpected"; return; }
      knownRevision.current = fetchedRevision;
      knownViewerKey.current = fetchedViewer;
      heldContentTag.current = heldTagOf(payload.tag, fetchedRevision, fetchedViewer, fetchedRevision, fetchedViewer);
      const fetchedDocuments = normalizeDocumentLinks(payload.documents);
      setDocuments(fetchedDocuments);
      // Phase 24 (D-20, D-22, UI-SPEC section 4): the focus is read before the new copy is set, the windows are reconciled with the old copy's slots.
      const restoreFocus = captureRedactionFocus();
      applySelections(contentRef.current, fetched);
      setContent(fetched);
      restoreFocus?.();
      setRevision(fetchedRevision);
      writeContentCache({ content: fetched, revision: fetchedRevision, viewer: fetchedViewer, person: viewerPersonRef.current, documents: fetchedDocuments, updatedAt: payload.updatedAt ?? null });
    } catch (error) {
      // The last copy saved on this device keeps the terminal usable while offline; the banner only says so.
      failure = !responded ? failureFromResponse(null, error instanceof DOMException && error.name === "AbortError") : "unexpected";
    } finally {
      if (accessLost) {
        // The desktop is going away; this is neither a good copy nor a failure to show.
      } else if (failure === null) {
        const at = new Date().toISOString();
        lastGoodRef.current = at;
        setContentSync((sync) => contentSyncSucceeded(sync, at));
      } else if (requestSeq === contentRequestSeq.current) {
        const reason = failure;
        setContentSync((sync) => contentSyncFailed(sync, reason, lastGoodRef.current));
      }
      // Even a failed answer ends the wait: what is on screen then is all there is.
      setContentReady(true);
    }
  }, [applySelections]);

  // Never clears what is shown: a failed retry leaves the data and the banner time as they were.
  const retryContent = useCallback(async () => {
    if (retryBusy.current) return;
    retryBusy.current = true;
    setContentSync((sync) => ({ ...sync, retrying: true }));
    try {
      await fetchContent();
    } finally {
      retryBusy.current = false;
      setContentSync((sync) => ({ ...sync, retrying: false }));
    }
  }, [fetchContent]);

  // Owner 2026-11-18: one slow or refused answer while editing must not swap the editor for «Доступ закрыт». A loss of rights (a failed check,
  // or a refusal after the rights were granted) is applied only when accessLossConfirmations answers in a row agree; between them a quick recheck runs.
  // The server still checks every save, so keeping the last good rights for a few seconds never lets an edit through that it would refuse.
  const accessLossStreak = useRef(0);
  const accessRecheckTimer = useRef<number | null>(null);
  // The quick recheck calls the newest fetchAccess through this ref (set after each render).
  const fetchAccessRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => () => { if (accessRecheckTimer.current !== null) window.clearTimeout(accessRecheckTimer.current); }, []);
  const fetchAccess = useCallback(async (): Promise<void> => {
    const seq = ++accessRequestSeq.current;
    // True when the loss is applied now; false when it waits for a recheck.
    const confirmLoss = () => {
      accessLossStreak.current += 1;
      if (accessLossStreak.current >= accessLossConfirmations || !canEditRef.current) return true;
      if (accessRecheckTimer.current !== null) window.clearTimeout(accessRecheckTimer.current);
      accessRecheckTimer.current = window.setTimeout(() => { accessRecheckTimer.current = null; void fetchAccessRef.current(); }, accessRecheckMs);
      return false;
    };
    const markFailed = () => {
      if (seq < accessAppliedSeq.current) return;
      if (!confirmLoss()) return;
      accessAppliedSeq.current = seq;
      setAccessState("failed");
    };
    try {
      const response = await fetchWithTimeout("/api/access", { cache: "no-store" });
      // 401 and 403 are an answer: this account may not edit. Any other failure means the check itself failed.
      const denied = response.status === 401 || response.status === 403;
      if (!response.ok && !denied) { markFailed(); return; }
      const access: { canEdit?: boolean; canManageEditors?: boolean; openTabs?: unknown } = denied ? {} : await response.json();
      if (seq < accessAppliedSeq.current) return;
      if (!access.canEdit && !confirmLoss()) return;
      if (access.canEdit) accessLossStreak.current = 0;
      accessAppliedSeq.current = seq;
      setAccessState("ok");
      setCanEdit(Boolean(access.canEdit));
      setCanManageEditors(Boolean(access.canManageEditors));
      const ids = Array.isArray(access.openTabs) ? access.openTabs.filter((id): id is string => typeof id === "string") : [];
      // Same ids keep the same array, so the editor's effects do not re-run on every poll.
      setOpenTabs((current) => current.length === ids.length && current.every((id, index) => id === ids[index]) ? current : ids);
    } catch {
      markFailed();
    }
  }, []);
  useEffect(() => { fetchAccessRef.current = fetchAccess; }, [fetchAccess]);

  // Keeps the Personnel window in step with the editor without waiting for the next sync.
  const updateEmployee = useCallback((saved: PortiaEmployee) => {
    employeeEdits.current += 1;
    setEmployees((current) => withEmployee(current, saved));
    patchEmployeesCache((cached) => withEmployee(cached, saved));
  }, []);

  // A removed manual employee leaves the Personnel window and the cached roster at once.
  const removeEmployee = useCallback((id: string) => {
    employeeEdits.current += 1;
    setEmployees((current) => current.filter((employee) => employee.id !== id));
    patchEmployeesCache((cached) => cached.filter((employee) => employee.id !== id));
  }, []);

  const fetchEmployees = useCallback(async () => {
    const editsAtStart = employeeEdits.current;
    let failure: AppFailure | null = null;
    let responded = false;
    let skipped = false;
    // A degraded answer is still shown, so its snapshot time stands in when no complete roster ever arrived.
    let shownAt: string | null = null;
    try {
      const response = await fetchWithTimeout("/api/employees", {}, 15_000);
      responded = true;
      if (response.status === 401) {
        // Same as /api/content: the server no longer lets this device in. The copies go and the gate is asked at once.
        const denied = await response.json().catch(() => null) as { code?: unknown } | null;
        if (denied?.code === "access-required") {
          skipped = true;
          clearDeviceContentCaches(() => window.localStorage);
          onAccessLostRef.current?.();
          return;
        }
      }
      if (!response.ok) { failure = failureFromResponse(response.status, false); return; }
      const payload = await response.json() as { employees?: PortiaEmployee[]; syncedAt?: string | null; degraded?: boolean; profilesRead?: boolean; manualRead?: boolean };
      if (!acceptsRoster(payload)) { failure = "unavailable"; return; }
      // An editor save or delete on this device is newer than this answer; the next poll brings the server copy.
      if (employeeEdits.current !== editsAtStart) { skipped = true; return; }
      const merged = mergeEmployeesAnswer(employeesRef.current, payload, profilesReadRef.current);
      setEmployees(merged.employees);
      setEmployeesProfilesRead(merged.profilesRead);
      setEmployeesSyncedAt(payload.syncedAt ?? null);
      setSelectedEmployeeId((current) => merged.employees.some((employee) => employee.id === current) ? current : merged.employees[0]?.id ?? "");
      // A degraded answer never replaces the device cache (D-07).
      if (merged.cacheable) try { window.localStorage.setItem(EMPLOYEES_CACHE_KEY, JSON.stringify(stampCacheSource({ ...payload, viewer: viewerKeyRef.current, person: viewerPersonRef.current }, deviceCacheSource()))); } catch {}
      if (payload.degraded !== false) { failure = "unavailable"; shownAt = payload.syncedAt ?? new Date().toISOString(); }
    } catch (error) {
      // The last successful personnel snapshot remains visible on this device.
      failure = !responded ? failureFromResponse(null, error instanceof DOMException && error.name === "AbortError") : "unexpected";
    } finally {
      if (failure !== null) {
        const reason = failure;
        const at = employeesLastGoodRef.current ?? shownAt;
        setEmployeesSync((sync) => contentSyncFailed(sync, reason, at));
      } else if (!skipped) {
        const at = new Date().toISOString();
        employeesLastGoodRef.current = at;
        setEmployeesSync((sync) => contentSyncSucceeded(sync, at));
      }
      setEmployeesReady(true);
    }
  }, []);

  // Same contract as retryContent: a second click while running does nothing, a failed retry keeps the roster and the banner time.
  const retryEmployees = useCallback(async () => {
    if (employeesRetryBusy.current) return;
    employeesRetryBusy.current = true;
    setEmployeesSync((sync) => ({ ...sync, retrying: true }));
    try {
      await fetchEmployees();
    } finally {
      employeesRetryBusy.current = false;
      setEmployeesSync((sync) => ({ ...sync, retrying: false }));
    }
  }, [fetchEmployees]);

  useEffect(() => {
    const cacheTimer = window.setTimeout(() => {
      try {
        const cacheSource = deviceCacheSource();
        let cached = window.localStorage.getItem(CONTENT_CACHE_KEY);
        // A copy from another data source (or unstamped) is dropped, never shown: its revision is unrelated (owner UAT 19-14).
        if (cached && !cacheMatchesSource(JSON.parse(cached), cacheSource)) { window.localStorage.removeItem(CONTENT_CACHE_KEY); cached = null; }
        // LVL-05: a copy cut for another viewer (another level, or none recorded) is deleted before anything is shown.
        if (cached && !cacheMatchesViewer(JSON.parse(cached), viewerKeyRef.current, viewerPersonRef.current)) { window.localStorage.removeItem(CONTENT_CACHE_KEY); cached = null; }
        if (cached) {
          const parsed = JSON.parse(cached) as { content?: unknown; revision?: number; viewer?: string; documents?: unknown };
          // The cache is device-editable and may predate any field, so it gets the same normalizer as the network (D-20, D-22).
          const cachedContent = normalizePortiaContent(parsed.content);
          if (cachedContent) {
            applySelections(contentRef.current, cachedContent);
            setContent(cachedContent);
            const cachedRevision = typeof parsed.revision === "number" ? parsed.revision : 0;
            knownRevision.current = cachedRevision;
            knownViewerKey.current = typeof parsed.viewer === "string" ? parsed.viewer : "";
            setDocuments(normalizeDocumentLinks(parsed.documents));
            setRevision(cachedRevision);
            const savedAt = (parsed as { savedAt?: unknown }).savedAt;
            // A savedAt that does not parse is ignored (T-19-01): no time is better than "Invalid Date".
            if (!lastGoodRef.current && typeof savedAt === "string" && !Number.isNaN(new Date(savedAt).getTime())) lastGoodRef.current = savedAt;
            // Cached data counts as loaded for appViewState even when its time is unknown ("").
            setContentSync((sync) => sync.lastGoodAt !== null ? sync : { ...sync, lastGoodAt: lastGoodRef.current ?? "" });
            setContentReady(true);
          }
        }
        let employeeCache = window.localStorage.getItem(EMPLOYEES_CACHE_KEY);
        if (employeeCache && !cacheMatchesSource(JSON.parse(employeeCache), cacheSource)) { window.localStorage.removeItem(EMPLOYEES_CACHE_KEY); employeeCache = null; }
        // D-16: the roster copy is cut for one viewer and one person too; another one's copy is deleted before anything is shown.
        if (employeeCache && !cacheMatchesViewer(JSON.parse(employeeCache), viewerKeyRef.current, viewerPersonRef.current)) { window.localStorage.removeItem(EMPLOYEES_CACHE_KEY); employeeCache = null; }
        if (employeeCache) {
          const parsed = JSON.parse(employeeCache) as { employees?: PortiaEmployee[]; syncedAt?: string | null; profilesRead?: boolean };
          if (Array.isArray(parsed.employees)) {
            setEmployees(parsed.employees);
            // An old cache without the flag counts as read; only an explicit false means nothing was read.
            setEmployeesProfilesRead(parsed.profilesRead !== false);
            setEmployeesSyncedAt(parsed.syncedAt ?? null);
            setSelectedEmployeeId((current) => current || parsed.employees![0]?.id || "");
            // Cached roster counts as loaded; "" = its time is unknown.
            const cachedAt = typeof parsed.syncedAt === "string" && !Number.isNaN(new Date(parsed.syncedAt).getTime()) ? parsed.syncedAt : null;
            if (!employeesLastGoodRef.current) employeesLastGoodRef.current = cachedAt;
            setEmployeesSync((sync) => sync.lastGoodAt !== null ? sync : { ...sync, lastGoodAt: cachedAt ?? "" });
            setEmployeesReady(true);
          }
        }
      } catch {}
    }, 0);
    // A repeat load in this tab session skips the boot; only a boot that played to its end is recorded (D-06).
    // Reduced and off have no boot at all (D-12); a repeat in the same tab is skipped (D-13).
    const bootSeen = document.documentElement.dataset.boot === "seen";
    const bootSkipped = bootSeen || document.documentElement.dataset.motion !== "full";
    const bootTimer = window.setTimeout(() => {
      setBooting(false);
      if (!bootSkipped) try { window.sessionStorage.setItem(bootSeenStorageKey, "1"); } catch {}
    }, bootSkipped ? 0 : 1650);
    const initialFetchTimer = window.setTimeout(() => { void fetchContent(); void fetchAccess(); }, 0);
    const initialEmployeesTimer = window.setTimeout(() => void fetchEmployees(), 0);
    // /api/content is answered per viewer and no-store; the tab list is still polled separately and only for someone who may edit.
    // D-23: the next poll waits 10 s for an editor and 30 s for a visitor; the wait is read at every step because the rights arrive after mount.
    let syncTimer = 0;
    const scheduleSync = () => {
      syncTimer = window.setTimeout(() => {
        if (document.visibilityState === "visible") { void fetchContent(); if (canEditRef.current || accessFailedRef.current) void fetchAccess(); }
        scheduleSync();
      }, canEditRef.current ? editorContentSyncMs : contentSyncMs);
    };
    scheduleSync();
    const onVisible = () => { if (document.visibilityState === "visible") { void fetchContent(); if (canEditRef.current || accessFailedRef.current) void fetchAccess(); } };
    document.addEventListener("visibilitychange", onVisible);
    // Cheap: answered by the CDN, so other visitors see profile edits within minutes.
    const employeeSyncTimer = window.setInterval(fetchEmployees, 5 * 60 * 1000);
    return () => {
      window.clearTimeout(cacheTimer);
      window.clearTimeout(bootTimer);
      window.clearTimeout(initialFetchTimer);
      window.clearTimeout(initialEmployeesTimer);
      window.clearTimeout(syncTimer);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(employeeSyncTimer);
    };
  }, [applySelections, fetchAccess, fetchContent, fetchEmployees]);

  // D-23: the gate polls (every 5 s while waiting, every 60 s once let in); when it reports another viewer (level changed, editor session began or ended) the content is
  // asked for at once instead of at the next 30 s poll.
  useEffect(() => {
    if (viewerKey && viewerKey !== knownViewerKey.current) void fetchContent();
  }, [viewerKey, fetchContent]);

  // D-16: when the gate reports another level or another person, a device copy stamped for someone else is deleted before it can be
  // shown again (the gate wipes both copies on a change as well; this keeps the desktop correct on its own).
  useEffect(() => {
    if (!viewerKey) return;
    for (const key of [CONTENT_CACHE_KEY, EMPLOYEES_CACHE_KEY]) {
      try {
        const raw = window.localStorage.getItem(key);
        if (raw && !cacheMatchesViewer(JSON.parse(raw), viewerKey, viewerPerson)) window.localStorage.removeItem(key);
      } catch {}
    }
  }, [viewerKey, viewerPerson]);

  // The pictures of the minimised windows hold what one viewer saw: another viewer (or another person) in the same tab, or the end of the desktop, drops them (26.1-REVIEW-2 WR-04).
  useEffect(() => {
    forgetWindowPictures();
    return forgetWindowPictures;
  }, [viewerKey, viewerPerson]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const signature = broadcastSignature(content);
      if (signature === "[]") {
        setBroadcastUnread(false);
        return;
      }
      try { setBroadcastUnread(window.localStorage.getItem(broadcastReadStorageKey) !== signature); }
      catch { setBroadcastUnread(true); }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [content]);

  // Writes markQuestsSeen(list, storage ∪ this tab's ids, today), so storage is never overwritten with fewer ids; a failed write still keeps the ref.
  const rememberActiveQuests = useCallback(() => {
    let stored: string[] | null = null;
    try { stored = parseSeenQuestIds(window.localStorage.getItem(questSeenStorageKey)); } catch {}
    seenQuestIds.current = markQuestsSeen(content.broadcasts, [...new Set([...(stored ?? []), ...seenQuestIds.current])], today);
    if (stored) try { window.localStorage.setItem(questSeenStorageKey, JSON.stringify(seenQuestIds.current)); } catch {}
  }, [content.broadcasts, today]);

  // Reading the active quests in «Сводка» counts as seeing them; declared before the toast effect so a live update the visitor is already reading never pops up.
  const questsViewed = contentReady && windows.broadcasts.open && !windows.broadcasts.minimized && broadcastTab === "quests";
  useEffect(() => {
    if (questsViewed && today) rememberActiveQuests();
  }, [questsViewed, today, rememberActiveQuests]);

  // Recomputed on every content change (editor save, sync, cache) so a quest published while the toast is open is counted in it, and the dismissal that marks all active quests seen never hides one the toast did not show (review IN-03).
  useEffect(() => {
    if (!contentReady || booting || !today || questReadBlocked.current) return;
    let stored: string[];
    try { stored = parseSeenQuestIds(window.localStorage.getItem(questSeenStorageKey)); }
    catch {
      // shortcut: unreadable storage means no popup at all (never on every load); upgrade if visitors ask for it
      questReadBlocked.current = true;
      return;
    }
    const next = questPopup(content.broadcasts, [...new Set([...stored, ...seenQuestIds.current])], today);
    const timer = window.setTimeout(() => setQuestToastItem(next), 0);
    return () => window.clearTimeout(timer);
  }, [content.broadcasts, contentReady, booting, today]);

  useEffect(() => {
    // Stored settings are visitor-editable: keep only known values, field by field.
    const restored: Partial<DesktopSettings> = {};
    try {
      const saved: unknown = JSON.parse(window.localStorage.getItem(desktopSettingsStorageKey) ?? "{}");
      if (saved && typeof saved === "object" && !Array.isArray(saved)) {
        for (const key of Object.keys(settingValues) as (keyof typeof settingValues)[]) {
          const value = (saved as Record<string, unknown>)[key];
          if (typeof value === "string" && settingValues[key].includes(value)) restored[key] = value;
        }
        const custom = (saved as Record<string, unknown>).customAccent;
        if (typeof custom === "string" && deriveAccentTokens(custom)) restored.customAccent = custom.toLowerCase();
        // «custom» without a valid colour is untrusted input: fall back to the default accent (D-11).
        if (restored.accent === "custom" && !restored.customAccent) delete restored.accent;
      }
    } catch {}
    const restoreTimer = window.setTimeout(() => {
      setDesktopSettings((current) => ({ ...current, ...restored }));
      setDesktopSettingsLoaded(true);
    }, 0);
    return () => window.clearTimeout(restoreTimer);
  }, []);

  useEffect(() => {
    let restoreTimer: number | undefined;
    try {
      const saved = window.localStorage.getItem(shortcutPositionsStorageKey);
      const parsed = saved ? JSON.parse(saved) as Record<string, ShortcutPosition> : {};
      const allowed = new Set<DesktopShortcutId>(["search", "archive", "employees", "broadcasts", "info", "guide", "promotion", "settings", "charter", "sheet", "trash", "template"]);
      const restored = Object.fromEntries(Object.entries(parsed).filter(([key, value]) => allowed.has(key as DesktopShortcutId) && Number.isFinite(value?.x) && Number.isFinite(value?.y))) as Partial<Record<DesktopShortcutId, ShortcutPosition>>;
      restoreTimer = window.setTimeout(() => {
        setShortcutPositions(restored);
        setShortcutPositionsLoaded(true);
      }, 0);
    } catch {}
    if (!restoreTimer) restoreTimer = window.setTimeout(() => setShortcutPositionsLoaded(true), 0);
    return () => { if (restoreTimer) window.clearTimeout(restoreTimer); };
  }, []);

  useEffect(() => {
    if (!shortcutPositionsLoaded) return;
    try { window.localStorage.setItem(shortcutPositionsStorageKey, JSON.stringify(shortcutPositions)); } catch {}
  }, [shortcutPositions, shortcutPositionsLoaded]);

  // Owner 2026-11-21 item 30: once per page load, after the saved places and the settings are read back and the desktop is measured with the chosen
  // icon size, saved places that lie on each other move to the nearest free ones. The same key is rewritten only if one moved.
  // Review 3 WR-01: a saved place outside the area (a PC window smaller than the one the places were set on) is never written back: the
  // placement holds it inside and off the others for the screen only (useShortcutPlacement), and the owner's layout comes back on the big screen.
  useEffect(() => {
    if (shortcutOverlapsChecked.current || !shortcutPositionsLoaded || !desktopSettingsLoaded || !shortcutPlacement) return;
    const cell = shortcutCell(desktopSettings.iconSize);
    if (shortcutPlacement.cell.width !== cell.width || shortcutPlacement.cell.height !== cell.height) return;
    // Only on the PC layout (>900px): a page opened narrow lays its shortcuts out on the fly and must not rewrite the places set on a PC.
    if (!window.matchMedia("(min-width: 901px)").matches) {
      shortcutOverlapsChecked.current = true;
      return;
    }
    const { grid } = shortcutPlacement;
    const gridOn = desktopSettings.iconGrid === "on";
    const timer = window.setTimeout(() => {
      shortcutOverlapsChecked.current = true;
      setShortcutPositions((current) => {
        if (shortcutPlacesOutgrowArea(current, desktopShortcutOrder, cell, grid)) return current;
        const resolved = resolveShortcutOverlaps(current, desktopShortcutOrder, cell, grid, gridOn);
        const moved = desktopShortcutOrder.some((id) => current[id] && (resolved[id]?.x !== current[id]?.x || resolved[id]?.y !== current[id]?.y));
        return moved ? resolved : current;
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [shortcutPositionsLoaded, desktopSettingsLoaded, shortcutPlacement, desktopSettings.iconSize, desktopSettings.iconGrid]);

  useEffect(() => () => {
    if (assistantTipTimer.current) window.clearTimeout(assistantTipTimer.current);
    if (assistantClickResetTimer.current) window.clearTimeout(assistantClickResetTimer.current);
    if (assistantCooldownTimer.current) window.clearTimeout(assistantCooldownTimer.current);
    if (assistantRecoverTimer.current) window.clearTimeout(assistantRecoverTimer.current);
    if (assistantAutomaticTimer.current) window.clearTimeout(assistantAutomaticTimer.current);
    if (settingsSavedTimer.current) window.clearTimeout(settingsSavedTimer.current);
    Object.values(exitTimers.current).forEach((timer) => window.clearTimeout(timer));
    Object.values(bounceTimers.current).forEach((timer) => window.clearTimeout(timer));
  }, []);

  // Taskbar order: only known apps, each once; apps missing from the saved list keep their default place at the end.
  useEffect(() => {
    let saved: unknown = [];
    try { saved = JSON.parse(window.localStorage.getItem(taskbarOrderStorageKey) ?? "[]"); } catch {}
    const known = Object.keys(appMeta) as AppId[];
    const restored = Array.isArray(saved) ? [...new Set(saved.filter((id): id is AppId => known.includes(id as AppId)))] : [];
    const timer = window.setTimeout(() => {
      setTaskbarOrder([...restored, ...known.filter((id) => !restored.includes(id))]);
      setTaskbarOrderLoaded(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!taskbarOrderLoaded) return;
    try { window.localStorage.setItem(taskbarOrderStorageKey, JSON.stringify(taskbarOrder)); } catch {}
  }, [taskbarOrder, taskbarOrderLoaded]);

  useEffect(() => {
    assistantContentRef.current = content;
  }, [content]);

  useEffect(() => {
    assistantOffendedRef.current = assistantOffended;
  }, [assistantOffended]);

  useEffect(() => {
    const markActivity = () => {
      assistantLastActivityAt.current = Date.now();
    };
    const activityEvents = ["pointerdown", "pointermove", "keydown", "scroll"] as const;
    activityEvents.forEach((eventName) => window.addEventListener(eventName, markActivity, { passive: true }));

    const scheduleNextPhrase = () => {
      const current = assistantContentRef.current;
      const fixedSeconds = Math.min(3600, Math.max(1, Number(current.assistantAutoIntervalSeconds) || 60));
      const minimum = Math.min(3600, Math.max(1, Number(current.assistantAutoMinSeconds) || 45));
      const maximum = Math.min(3600, Math.max(minimum, Number(current.assistantAutoMaxSeconds) || 120));
      const delaySeconds = current.assistantAutoTimingMode === "fixed"
        ? fixedSeconds
        : Math.floor(minimum + Math.random() * (maximum - minimum + 1));

      assistantAutomaticTimer.current = window.setTimeout(() => {
        const recentActivityWindow = Math.min(15, Math.max(3, delaySeconds / 3)) * 1000;
        const kind = Date.now() - assistantLastActivityAt.current <= recentActivityWindow ? "activity" : "idle";

        if (!assistantOffendedRef.current) {
          const latest = assistantContentRef.current;
          const enabled = kind === "activity" ? latest.assistantActivityEnabled !== false : latest.assistantIdleEnabled !== false;
          if (!enabled) {
            scheduleNextPhrase();
            return;
          }
          const phrases = kind === "activity" ? latest.assistantActivityPhrases : latest.assistantIdlePhrases;
          const signatureRef = kind === "activity" ? assistantActivitySignature : assistantIdleSignature;
          const bagRef = kind === "activity" ? assistantActivityBag : assistantIdleBag;
          const lastIndexRef = kind === "activity" ? assistantLastActivityIndex : assistantLastIdleIndex;
          const signature = phrases.join("\u001f");
          if (signatureRef.current !== signature) {
            signatureRef.current = signature;
            bagRef.current = [];
            lastIndexRef.current = -1;
          }
          if (!bagRef.current.length) bagRef.current = shuffledUniqueIndices(phrases, lastIndexRef.current);
          const nextIndex = bagRef.current.shift() ?? -1;
          if (nextIndex >= 0) {
            lastIndexRef.current = nextIndex;
            if (kind === "activity") setAssistantActivityPhraseIndex(nextIndex);
            else setAssistantIdlePhraseIndex(nextIndex);
            setAssistantAutomaticKind(kind);
            setAssistantTipVisible(true);
            if (assistantTipTimer.current) window.clearTimeout(assistantTipTimer.current);
            assistantTipTimer.current = window.setTimeout(() => setAssistantTipVisible(false), 5200);
          }
        }

        scheduleNextPhrase();
      }, delaySeconds * 1000);
    };

    scheduleNextPhrase();
    return () => {
      activityEvents.forEach((eventName) => window.removeEventListener(eventName, markActivity));
      if (assistantAutomaticTimer.current) window.clearTimeout(assistantAutomaticTimer.current);
    };
  }, [content.assistantActivityEnabled, content.assistantAutoIntervalSeconds, content.assistantAutoMaxSeconds, content.assistantAutoMinSeconds, content.assistantAutoTimingMode, content.assistantIdleEnabled]);

  // Nothing is applied or saved until the stored settings are restored: writing the defaults first
  // would overwrite the visitor's choice and repaint the head script's accent and motion for a frame.
  useEffect(() => {
    if (!desktopSettingsLoaded) return;
    const root = document.documentElement;
    const accent = accentDraft ? "custom" : desktopSettings.accent;
    root.dataset.accent = accent;
    for (const name of accentTokenNames) {
      if (accent === "custom" && customTokens) root.style.setProperty(name, customTokens[name]);
      else root.style.removeProperty(name);
    }
    root.dataset.wallpaper = desktopSettings.wallpaper;
    root.dataset.iconSize = desktopSettings.iconSize;
    root.dataset.spider = desktopSettings.spider === "off" ? "off" : "on";
  }, [desktopSettings, desktopSettingsLoaded, accentDraft, customTokens]);

  // Drafts recolour live but only committed values persist (D-08).
  useEffect(() => {
    if (!desktopSettingsLoaded) return;
    try { window.localStorage.setItem(desktopSettingsStorageKey, JSON.stringify(desktopSettings)); } catch {}
  }, [desktopSettings, desktopSettingsLoaded]);

  // Same rule as the head script: full unless the visitor chose reduced or off.
  useEffect(() => {
    if (!desktopSettingsLoaded) return;
    document.documentElement.dataset.motion = desktopSettings.motion === "off" ? "off" : desktopSettings.motion === "reduced" ? "reduced" : "full";
  }, [desktopSettings, desktopSettingsLoaded]);

  // Owner 2026-11-22 item 12: a window that hides the whole desktop pauses the wallpaper, the spider and Vivian behind it (portia.css, portia-wallpaper-spider.tsx).
  const covered = desktopCovered({ windows, phone: infoPhone });
  useEffect(() => {
    if (!covered) return;
    const root = document.documentElement;
    root.dataset.desktopCovered = "true";
    return () => { delete root.dataset.desktopCovered; };
  }, [covered]);

  const showSettingsSaved = useCallback(() => {
    setSettingsSavedVisible(true);
    if (settingsSavedTimer.current) window.clearTimeout(settingsSavedTimer.current);
    settingsSavedTimer.current = window.setTimeout(() => setSettingsSavedVisible(false), 2400);
  }, []);

  const updateDesktopSettings = (patch: Partial<DesktopSettings>) => {
    if ((Object.keys(patch) as (keyof DesktopSettings)[]).every((key) => desktopSettings[key] === patch[key])) return;
    setDesktopSettings((current) => ({ ...current, ...patch }));
    showSettingsSaved();
  };

  const updateDesktopSetting = (key: keyof DesktopSettings, value: string) => updateDesktopSettings({ [key]: value });

  // E2: the wallpaper is written to the device first. If the device refuses, the previous wallpaper stays chosen and active, and the message says so.
  const chooseWallpaper = (value: string) => {
    if (value === desktopSettings.wallpaper) return;
    try { window.localStorage.setItem(desktopSettingsStorageKey, JSON.stringify({ ...desktopSettings, wallpaper: value })); }
    catch { setWallpaperSaveFailed(true); return; }
    setWallpaperSaveFailed(false);
    updateDesktopSettings({ wallpaper: value });
  };

  const previewAccent = (hex: string) => {
    accentDraftRef.current = hex;
    setAccentDraft(hex);
  };

  const commitAccentDraft = useCallback(() => {
    const draft = accentDraftRef.current;
    if (!draft) return;
    accentDraftRef.current = null;
    setAccentDraft(null);
    setDesktopSettings((current) => ({ ...current, accent: "custom", customAccent: draft.toLowerCase() }));
    showSettingsSaved();
  }, [showSettingsSaved]);

  const closeAccentPicker = () => {
    commitAccentDraft();
    setAccentPickerOpen(false);
  };

  const chooseCustomAccent = () => {
    if (accentPickerOpen) { closeAccentPicker(); return; }
    const seed = desktopSettings.customAccent || getComputedStyle(document.documentElement).getPropertyValue("--teal").trim().toLowerCase();
    if (!deriveAccentTokens(seed)) return;
    updateDesktopSettings({ accent: "custom", customAccent: seed });
    setAccentPickerOpen(true);
  };

  // A drag can end anywhere, including outside the picker: save when the pointer is released (D-08).
  useEffect(() => {
    if (!accentPickerOpen) return;
    window.addEventListener("pointerup", commitAccentDraft);
    window.addEventListener("pointercancel", commitAccentDraft);
    return () => {
      window.removeEventListener("pointerup", commitAccentDraft);
      window.removeEventListener("pointercancel", commitAccentDraft);
    };
  }, [accentPickerOpen, commitAccentDraft]);

  const resetDesktopSettings = () => {
    const alreadyDefault = Object.entries(defaultDesktopSettings).every(([key, value]) => desktopSettings[key as keyof DesktopSettings] === value);
    const shortcutsAlreadyDefault = Object.keys(shortcutPositions).length === 0;
    if (alreadyDefault && shortcutsAlreadyDefault) return;
    accentDraftRef.current = null;
    setAccentDraft(null);
    setAccentPickerOpen(false);
    setWallpaperSaveFailed(false);
    setDesktopSettings(defaultDesktopSettings);
    setShortcutPositions({});
    showSettingsSaved();
  };

  const moveDesktopShortcut = (shortcutId: DesktopShortcutId, position: ShortcutPosition) => {
    setShortcutPositions((current) => ({ ...current, [shortcutId]: position }));
  };

  // Owner 22 (renamed by owner 2026-11-21 item 28): «Выровнять ярлыки по сетке» is saved with the other settings (field iconGrid); turning it on puts every shortcut into the nearest free cell.
  const toggleIconGrid = () => {
    const turnOn = desktopSettings.iconGrid !== "on";
    updateDesktopSettings({ iconGrid: turnOn ? "on" : "off" });
    if (!turnOn) { announceLayout("Выравнивание ярлыков по сетке выключено"); return; }
    const nav = desktopIconsRef.current;
    const aligned = nav ? alignedShortcutPositions(nav, desktopShortcutOrder, shortcutPlacement) : null;
    if (aligned) setShortcutPositions(aligned);
    announceLayout("Ярлыки выровнены по сетке");
  };

  // Owner 22: «Вернуть ярлыки в изначальное положение» forgets the saved places only (the saved-places key is rewritten by the effect above); the other settings stay.
  const restoreShortcutPositions = () => {
    setShortcutPositions({});
    announceLayout("Ярлыки возвращены в изначальное положение");
  };

  // The check window says aria-modal, so the rest of the desktop must neither take focus nor be read while it runs; the focus goes back where it was afterwards.
  useEffect(() => {
    if (!qualificationLocked) return;
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    const behind = Array.from(document.querySelectorAll<HTMLElement>(".system-bar, .desktop-icons, .app-window:not(.promotion-window), .desktop-assistant, .taskbar, .start-panel, .global-format-launch, .quest-toast"));
    for (const element of behind) element.inert = true;
    document.addEventListener("keydown", trapQualificationTab);
    return () => {
      document.removeEventListener("keydown", trapQualificationTab);
      for (const element of behind) element.inert = false;
      const restoreFocus = opener && opener.isConnected ? opener : document.querySelector<HTMLElement>('.promotion-window h1, [data-taskbar-app="promotion"]');
      restoreFocus?.focus({ preventScroll: true });
    };
  }, [qualificationLocked]);

  const focusApp = (appId: AppId) => {
    if (qualificationLocked && appId !== "promotion") return;
    // Every click in a window calls this, so a window already on top keeps its z and z stays far below the format panel's 950 (EDIT-04).
    // shortcut: windows still climb by one per switch between windows; after about 930 switches in one page session they pass the panel — renumber z here if that is ever seen
    if (windows[appId].z !== topZ.current) {
      topZ.current += 1;
      const next = topZ.current;
      setWindows((state) => ({ ...state, [appId]: { ...state[appId], z: next } }));
    }
    setActiveApp(appId);
  };

  const updateQualificationLock = useCallback((locked: boolean) => {
    if (qualificationLockedRef.current === locked) return;
    qualificationLockedRef.current = locked;
    setQualificationLocked(locked);
    if (!locked) return;
    topZ.current += 1;
    const z = topZ.current;
    setStartOpen(false);
    setWindows((state) => ({
      ...state,
      promotion: { ...state.promotion, open: true, minimized: false, exiting: undefined, z },
    }));
    setActiveApp("promotion");
  }, []);

  // UAT 2026-11-16 gap 1: the PORTIA menu closes on a press or focus outside it, when the browser window loses focus and on Escape.
  // The button counts as inside, so pressing it only toggles; the keydown listener runs in the capture phase and marks Escape as handled,
  // so the quest toast (which skips handled keys) keeps its own Escape.
  useEffect(() => {
    if (!startOpen) return;
    const inside = (target: EventTarget | null) => target instanceof Node && Boolean(startPanelRef.current?.contains(target) || startButtonRef.current?.contains(target));
    const close = (event: StartMenuEvent, source?: Event) => {
      const reason = startMenuCloseReason(event);
      if (!reason) return;
      setStartOpen(false);
      if (reason === "escape") {
        source?.preventDefault();
        startButtonRef.current?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent) => close({ kind: "pointerdown", inside: inside(event.target) });
    const onFocusIn = (event: FocusEvent) => close({ kind: "focusin", inside: inside(event.target) });
    const onKeyDown = (event: KeyboardEvent) => close({ kind: "keydown", key: event.key }, event);
    const onBlur = () => close({ kind: "blur" });
    document.addEventListener("pointerdown", onPointerDown, { capture: true });
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("keydown", onKeyDown, { capture: true });
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, { capture: true });
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("keydown", onKeyDown, { capture: true });
      window.removeEventListener("blur", onBlur);
    };
  }, [startOpen]);

  // Taskbar entries are dragged with a mouse or pen; touch keeps scrolling the phone taskbar.
  // The entry follows the pointer and the order changes on release, so pointer capture is never lost to a DOM move.
  const beginTaskbarDrag = (app: AppId) => (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === "touch" || event.button !== 0) return;
    // Capture at once: the release always comes back here, even if the pointer left the button.
    event.currentTarget.setPointerCapture(event.pointerId);
    preview.hide();
    taskbarDrag.current = { app, pointerId: event.pointerId, startX: event.clientX, moved: false };
  };

  const resetTaskbarButton = (button: HTMLButtonElement) => {
    button.style.translate = "";
    button.classList.remove("is-reordering");
  };

  const moveTaskbarDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = taskbarDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    // A release we never saw (window lost focus): end the drag instead of following a free pointer.
    if (!(event.buttons & 1)) {
      taskbarDrag.current = null;
      resetTaskbarButton(event.currentTarget);
      return;
    }
    if (!drag.moved) {
      if (Math.abs(event.clientX - drag.startX) < 5) return;
      drag.moved = true;
      event.currentTarget.classList.add("is-reordering");
    }
    event.currentTarget.style.translate = `${event.clientX - drag.startX}px 0`;
  };

  const endTaskbarDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = taskbarDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    taskbarDrag.current = null;
    const button = event.currentTarget;
    resetTaskbarButton(button);
    // Pointer capture sends the click here even when the press was released off the button.
    const rect = button.getBoundingClientRect();
    const releasedOutside = event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
    if (event.type !== "pointerup" || (!drag.moved && !releasedOutside)) return;
    // The click that follows this drag must not minimise or focus the window; it fires right after
    // pointerup, so the flag only lives until the next task and can never swallow a later real click.
    suppressTaskbarClick.current = true;
    window.setTimeout(() => { suppressTaskbarClick.current = false; }, 0);
    if (!drag.moved) return;
    const others = [...(button.closest(".taskbar-apps")?.querySelectorAll<HTMLElement>("[data-taskbar-app]") ?? [])].filter((element) => element !== button);
    const before = others.find((element) => { const rect = element.getBoundingClientRect(); return event.clientX < rect.left + rect.width / 2; })?.dataset.taskbarApp as AppId | undefined;
    setTaskbarOrder((order) => {
      const without = order.filter((id) => id !== drag.app);
      const index = before ? without.indexOf(before) : without.length;
      return [...without.slice(0, index), drag.app, ...without.slice(index)];
    });
  };

  // The keyboard alternative to the taskbar drag (WCAG 2.5.7): Alt+Left / Alt+Right swaps the focused entry with its neighbour among the open ones.
  const onTaskbarKeyDown = (app: AppId) => (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!event.altKey || event.ctrlKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
    event.preventDefault();
    const open = taskbarOrder.filter((id) => windows[id].open);
    const index = open.indexOf(app);
    const step = event.key === "ArrowLeft" ? -1 : 1;
    const neighbour = open[index + step];
    if (index < 0 || !neighbour) return;
    const next = open.slice();
    next[index] = neighbour;
    next[index + step] = app;
    setTaskbarOrder((order) => [...next, ...order.filter((id) => !windows[id].open)]);
    announceLayout(`Кнопка «${appMeta[app].label}» перемещена: позиция ${next.indexOf(app) + 1} из ${next.length}`);
    // Reordering moves the DOM node and a moved node can lose the focus; give it back after the commit.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-taskbar-app="${app}"]`)?.focus());
  };

  // Dock-style: the taskbar entry hops once when its window appears.
  const bounceTaskbarEntry = (appId: AppId) => {
    const previous = bounceTimers.current[appId];
    if (previous) window.clearTimeout(previous);
    setBouncingApps((current) => ({ ...current, [appId]: true }));
    bounceTimers.current[appId] = window.setTimeout(() => {
      delete bounceTimers.current[appId];
      setBouncingApps((current) => ({ ...current, [appId]: false }));
    }, TASKBAR_BOUNCE_MS);
  };

  const openApp = (appId: AppId, origin?: OpenOrigin) => {
    if (qualificationLocked && appId !== "promotion") return;
    if (windowAppears(windows[appId])) bounceTaskbarEntry(appId);
    else if (!qualificationLocked) nodWindow(appId);
    // Re-opening a window while it closes or minimises cancels the exit and keeps it.
    const pendingExit = exitTimers.current[appId];
    if (pendingExit) {
      window.clearTimeout(pendingExit);
      delete exitTimers.current[appId];
    }
    setWindows((state) => {
      const openCount = visibleWindowCount(state);
      return { ...state, [appId]: openedWindow(state[appId], origin, workspaceBounds(), minimumWindowSize(appId), () => createWindowGeometry(appId, openCount)) };
    });
    focusApp(appId);
    setStartOpen(false);
    if (appId === "broadcasts") {
      const signature = broadcastSignature(content);
      try { window.localStorage.setItem(broadcastReadStorageKey, signature); } catch {}
      setBroadcastUnread(false);
    }
  };

  const dismissQuestToast = (openQuests: boolean) => {
    rememberActiveQuests();
    setQuestToastItem(null);
    if (openQuests) {
      setBroadcastTab("quests");
      openApp("broadcasts");
    }
  };

  const dismissPromotionRetakeToast = (openPromotion: boolean) => {
    setPromotionRetakeToast(null);
    if (openPromotion) openApp("promotion");
  };

  const dismissPromotionChanceToast = (openPromotion: boolean) => {
    setPromotionChanceToast(null);
    if (openPromotion) openApp("promotion");
  };

  // Owner 2026-11-29 (round 4): «им приходило уведомление, что им есть шанс повыситься». An approved participant's desktop reads the promotion status
  // in the background (a few seconds after the start, then every 30 minutes while the page is seen) and shows a notice once per chance on this
  // device (lib/portia-promotion-chance.ts). Nobody else asks: an editor or an open-site visitor has no viewerPerson. The open «Повышение» window
  // already says it, so no notice then.
  useEffect(() => { promotionOpenRef.current = windows.promotion.open && !windows.promotion.minimized; });
  useEffect(() => {
    if (!viewerPerson) return;
    let stopped = false;
    const look = async () => {
      if (stopped || document.visibilityState !== "visible" || promotionOpenRef.current) return;
      try {
        const response = await fetch("/api/promotion/status", { cache: "no-store" });
        if (!response.ok || stopped) return;
        const chance = promotionChance(await response.json());
        let seen: string[] = [];
        try { seen = parseSeenChances(window.localStorage.getItem(PROMOTION_CHANCE_STORAGE_KEY)); } catch {}
        const next = nextChanceNotice(seen, chance);
        if (!next.notice || stopped || promotionOpenRef.current) return;
        try { window.localStorage.setItem(PROMOTION_CHANCE_STORAGE_KEY, JSON.stringify(next.seen)); } catch {}
        setPromotionChanceToast(next.notice);
      } catch {}
    };
    const first = window.setTimeout(() => { void look(); }, 4000);
    const timer = window.setInterval(() => { void look(); }, PROMOTION_CHANCE_POLL_MS);
    return () => { stopped = true; window.clearTimeout(first); window.clearInterval(timer); };
  }, [viewerPerson]);

  // Functional update only: a late timer must never act on a stale render's windows.
  const finishExit = (appId: AppId, kind: "close" | "minimize") => {
    setWindows((state) => ({ ...state, [appId]: exitedWindow(state[appId], kind) }));
  };

  // `force` is the editor's own dialog approving the close; minimize is never guarded (the window stays mounted).
  const requestExit = (appId: AppId, kind: "close" | "minimize", force = false) => {
    if (qualificationLocked && appId === "promotion") return;
    // A repeat is ignored, but a close may overtake a minimise that is still playing.
    const exiting = windows[appId].exiting;
    if (exiting === kind || exiting === "close") return;
    // The editor's unsaved-changes dialog decides closes while it has unsaved edits.
    if (appId === "editor" && kind === "close" && !force && editorDirtyRef.current) {
      setEditorCloseRequest((count) => count + 1);
      return;
    }
    const pending = exitTimers.current[appId];
    if (pending) window.clearTimeout(pending);
    if (activeApp === appId) {
      const fallback = (Object.keys(windows) as AppId[])
        .filter((id) => id !== appId && windows[id].open && !windows[id].minimized && !windows[id].exiting)
        .sort((a, b) => windows[b].z - windows[a].z)[0];
      setActiveApp(fallback ?? "archive");
    }
    // «Уменьшены» keeps a short fade so the window visibly leaves; «Выключены» removes it at once (the timer keeps one exit path).
    const motion = document.documentElement.dataset.motion;
    const duration = motion === "off" ? 0 : motion === "reduced" ? WINDOW_FADE_OUT_MS : kind === "close" ? WINDOW_CLOSE_MS : WINDOW_MINIMIZE_MS;
    preview.hide();
    // The picture a minimised window shows in the taskbar preview is taken now, while the window is still on the screen; a closed window keeps none (26.1-REVIEW-2 WR-04).
    if (kind === "minimize") rememberWindowPicture(appId);
    else forgetWindowPicture(appId);
    pinLeavingPhoneWindow(appId);
    setWindows((state) => ({ ...state, [appId]: { ...state[appId], exiting: kind } }));
    // A timer, not animationend: in a hidden tab the animation event may never fire.
    exitTimers.current[appId] = window.setTimeout(() => {
      delete exitTimers.current[appId];
      finishExit(appId, kind);
      unpinPhoneWindow(appId);
    }, duration);
  };

  const closeApp = (appId: AppId) => requestExit(appId, "close");

  const minimizeApp = (appId: AppId) => requestExit(appId, "minimize");

  // Shrinking the browser shrinks a window larger than the workspace; a window carried off the screen stays (OWN-06), the taskbar marks it.
  useEffect(() => {
    const refit = () => {
      if (window.innerWidth <= 900) return;
      const bounds = workspaceBounds();
      setWindows((state) => Object.fromEntries((Object.keys(state) as AppId[]).map((id) => {
        const geometry = state[id].geometry;
        return [id, geometry ? { ...state[id], geometry: refitGeometry(geometry, bounds, minimumWindowSize(id)) } : state[id]];
      })) as Record<AppId, WindowState>);
    };
    window.addEventListener("resize", refit);
    return () => window.removeEventListener("resize", refit);
  }, []);

  const toggleMaximize = (appId: AppId) => {
    if (qualificationLocked && appId === "promotion") return;
    setWindows((state) => ({ ...state, [appId]: { ...state[appId], maximized: !state[appId].maximized } }));
    focusApp(appId);
  };

  // OWN-06: the actions of the taskbar preview. The window that is out of reach is brought back before it is maximized,
  // so that leaving the maximized state does not drop it behind the edge again.
  const returnTaskbarFocus = (app: AppId) => {
    previewFocusGuard.current = true;
    document.querySelector<HTMLElement>(`[data-taskbar-app="${app}"]`)?.focus();
    previewFocusGuard.current = false;
  };

  const maximizeFromPreview = (app: AppId) => {
    preview.hide();
    const state = windows[app];
    const button = document.querySelector<HTMLElement>(`[data-taskbar-app="${app}"]`);
    if (qualificationLocked && app === "promotion") { focusApp(app); return; }
    const bounds = workspaceBounds();
    setWindows((current) => {
      const geometry = current[app].geometry;
      if (!geometry || titlebarReachable(geometry, bounds)) return current;
      return { ...current, [app]: { ...current[app], geometry: fitGeometry(geometry, bounds, minimumWindowSize(app)) } };
    });
    if (state.minimized || state.exiting) {
      if (button) openApp(app, originOf(button, "taskbar")); else openApp(app);
      setWindows((current) => ({ ...current, [app]: { ...current[app], maximized: true } }));
    } else if (!state.maximized) toggleMaximize(app);
    else { focusApp(app); }
    returnTaskbarFocus(app);
  };

  const closeFromPreview = (app: AppId) => { preview.hide(); closeApp(app); };

  const updateWindowGeometry = (appId: AppId, geometry: WindowGeometry) => {
    setWindows((state) => ({ ...state, [appId]: { ...state[appId], geometry } }));
  };

  const saveContent = async (next: PortiaContent, baseRevision: number) => {
    // An earlier «СОХРАНЕНО» timer must not flip a newer request back to idle mid-save.
    if (saveStateTimer.current !== null) window.clearTimeout(saveStateTimer.current);
    // Polls sent before this save may answer with the copy it replaces.
    savesStarted.current += 1;
    setSaveError("");
    // D-17: the line of the previous save is gone as soon as a new one starts.
    setSaveNotice("");
    setSaveState("saving");
    try {
      // Up to MAX_CONTENT_BODY_BYTES (4 MB, lib/content-limits.ts) plus auth and upsert: aborting after the server committed would turn the retry into a false conflict.
      let response: Response;
      try {
        response = await fetchWithTimeout("/api/content", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ content: next, revision: baseRevision }),
        }, 30_000);
      } catch (error) {
        // UI E3: no answer at all is told apart from a refusal; the draft stays in the fields.
        setSaveError(networkSaveError);
        throw error;
      }
      if (response.status === 409) {
        // The server is authoritative after a conflict: a cached revision ahead of it (row reset, fresh project) would otherwise drop every poll for good.
        knownRevision.current = -1;
        setSaveState("conflict");
        // D-09: the editor needs the other side's copy and revision for «Загрузить их версию» and «Заменить своей».
        void fetchContent();
        throw new SaveConflictError();
      }
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: unknown } | null;
        if (typeof body?.error === "string") setSaveError(body.error);
        // A refusal usually means the tab list changed: read it now instead of at the next poll (D-15).
        if (response.status === 403) void fetchAccess();
        // D-10: a refusal of some sections lets the editor save the others; the API answer is unchanged.
        const refusedSections = response.status === 403 ? parseRefusedSections(body) : null;
        if (refusedSections) throw new SectionClosedError(refusedSections, typeof body?.error === "string" ? body.error : "section closed");
        throw new Error("save failed");
      }
      const payload = (await response.json()) as { revision?: number; levelsRaised?: unknown };
      const savedRevision = payload.revision ?? baseRevision + 1;
      knownRevision.current = savedRevision;
      setContent(next);
      setGuideCardId((current) => findGuide(next.guideSections, current)?.card ? current : "");
      setRevision(savedRevision);
      writeContentCache({ content: next, revision: savedRevision, viewer: knownViewerKey.current, person: viewerPersonRef.current, documents, updatedAt: new Date().toISOString() });
      // D-17 (LVL-08): the server lifted levels that broke the hierarchy and saved that copy; say how many, and read the copy it kept.
      const levelsRaised = payload.levelsRaised;
      if (typeof levelsRaised === "number" && Number.isInteger(levelsRaised) && levelsRaised > 0) {
        setSaveNotice(levelCopy.savedRaised(levelsRaised));
        knownRevision.current = -1;
        void fetchContent();
      }
      setSaveState("saved");
      saveStateTimer.current = window.setTimeout(() => setSaveState("idle"), 4000);
      return savedRevision;
    } catch (error) {
      setSaveState((current) => current === "conflict" ? current : "error");
      throw error;
    }
  };

  // Phase 24 (D-20): a window left on a closed record shows the block, not the first record; the lost state counts only while the id is empty.
  const virusLostShown = activeVirusId === "" ? virusLost : null;
  const infoLostShown = selectedInfoId === "" ? infoLost : null;
  const guideLostShown = guideCardId === "" ? guideLost : null;
  // Owner 2026-11-29: the list of the section on show (viruses or pathogens); «Комбинации» draw their own list.
  const virusSection = archiveSection === "pathogens" ? "pathogens" : "viruses";
  // Owner 2026-11-29 (round 2): a pathogen is not a virus — the section says its own words (lib/virus-combinations.ts).
  const virusWords = archiveWords[virusSection];
  // Owner 2026-11-29 (round 2): the same foot under the list of every section.
  const archiveFooter = <div className="browser-footer"><span><i className="status-dot" />СИНХРОНИЗИРОВАНО</span><span>РЕВИЗИЯ {String(revision).padStart(2, "0")}</span></div>;
  const sectionRecords = sectionViruses(content.viruses, virusSection);
  const activeVirus = virusLostShown ? undefined : sectionRecords.find((virus) => virus.id === activeVirusId) ?? sectionRecords[0];
  const filteredViruses = sectionRecords.filter((virus) => normalizeSearch(`${virus.name} ${virus.code} ${virus.status}`).includes(normalizeSearch(virusQuery)));
  const virusListbox = contentReady && filteredViruses.length > 0;
  // Phase 24, D-08: closed records stand where they were, drawn from the server marker only. A search drops them (they have no name or code).
  const virusSearching = normalizeSearch(virusQuery) !== "";
  const virusRows = virusSearching ? mergePlaceholders(filteredViruses, undefined) : mergePlaceholders(sectionRecords, sectionPlaceholders(content.redaction, virusSection));
  const virusRecordCount = sectionCount(content, virusSection);
  // D-05: the dossier area shows the stale strip only while last-good records are on screen; the other apps join in 19-08.
  // One appViewState rule for every app (D-05..D-08); the window bodies below only choose what to draw.
  const contentBase = { denied: false, ready: contentReady, hasData: contentSync.lastGoodAt !== null, failure: contentSync.failure };
  // Closed records still stand in the list as placeholders, so a copy of placeholders only is "not empty": the window then says there is nothing open.
  const archiveView = appViewState({ ...contentBase, count: archiveSection === "combinations" ? sectionCount(content, "combinations") : virusRecordCount });
  const infoView = appViewState({ ...contentBase, count: content.infoSections.length + (content.redaction?.infoSections.length ?? 0) });
  const guideView = appViewState({ ...contentBase, count: content.guideSections.length + (content.redaction?.guideSections.length ?? 0) });
  const broadcastsView = appViewState({ ...contentBase, count: content.broadcasts.length });
  const trashView = appViewState({ ...contentBase, count: content.recycleFiles.length + (content.recycledViruses?.length ?? 0) + (content.redaction?.recycle.length ?? 0) });
  const employeesView = appViewState({ denied: false, ready: employeesReady, hasData: employeesSync.lastGoodAt !== null, count: employees.length, failure: employeesSync.failure });
  const contentStaleBanner = contentSync.lastGoodAt !== null ? <AppStaleBanner lastGoodAt={contentSync.lastGoodAt} retrying={contentSync.retrying} onRetry={() => void retryContent()} /> : null;
  const contentFatal = (illustration: PortiaIllustrationName) => contentSync.failure ? <AppFatalPanel failure={contentSync.failure} retrying={contentSync.retrying} onRetry={() => void retryContent()} illustration={illustration} /> : null;
  const selectedInfoEntry = infoLostShown ? null : findInfo(content.infoSections, selectedInfoId)
    ?? (content.infoSections[0] ? { section: content.infoSections[0], subsection: null } : null);
  // A closed subsection stands in its open section; with no open article the desktop opens that section so the placeholder is on screen.
  const infoLostParentId = infoLostShown
    ? Object.entries(content.redaction?.infoSubsections ?? {}).find(([, nodes]) => nodes.some((node) => node.slot === infoLostShown.slot))?.[0] ?? ""
    : "";
  const infoRows = mergePlaceholders(content.infoSections, content.redaction?.infoSections);
  const infoNoOpen = content.infoSections.length === 0 && !infoLostShown;
  const selectedInfo = selectedInfoEntry?.section;
  const selectedSubsection = selectedInfoEntry?.subsection ?? null;
  // Any card chosen, or the back arrow, ends a lost selection (D-20); a search result sets the id itself and so ends it too.
  const openGuideCard = (id: string) => { setGuideCardId(id); setGuideLost(null); };
  const infoWindowElement = () => document.querySelector<HTMLElement>('.app-window[data-window-app="info"]');
  // D-15: the focus goes back to РАЗДЕЛЫ. The bar is scrolled back only when its top is above the screen (a long list was scrolled through),
  // instantly when motion is off or reduced; a bar already on screen never moves the page.
  const returnToInfoSections = () => {
    window.requestAnimationFrame(() => {
      const bar = infoSectionsBarRef.current;
      if (bar && bar.getBoundingClientRect().top < 0) {
        const motion = document.documentElement.dataset.motion;
        bar.scrollIntoView({ block: "start", behavior: motion === "off" || motion === "reduced" ? "auto" : "smooth" });
      }
      infoSectionsButtonRef.current?.focus({ preventScroll: true });
    });
  };
  // D-15: picking an article in the phone list shows it under the bar and closes the list; the article itself never leaves the screen.
  const pickInfoArticle = (id: string) => {
    setSelectedInfoId(id);
    setSectionsOpen(false);
    returnToInfoSections();
  };
  const closeInfoSections = () => {
    setSectionsOpen(false);
    returnToInfoSections();
  };
  // D-15: Escape on the button or inside the open list closes it; the handled key is not heard by the notices behind (defaultPrevented).
  const onInfoSectionsKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || !infoPhone || !sectionsOpen) return;
    event.preventDefault();
    closeInfoSections();
  };
  // D-31: «Далее» stays inside the section and swaps the article in place; the new article starts with the focus on its heading.
  const goInfoNext = (target: InfoNextTarget) => {
    setSelectedInfoId(target.id);
    window.requestAnimationFrame(() => infoWindowElement()?.querySelector<HTMLElement>(".info-document h1")?.focus());
  };
  const infoNext = infoPhone && selectedInfo ? infoNextTarget(content.infoSections, selectedSubsection?.id ?? selectedInfo.id) : null;
  // D-14: the bar names the current article (the first section by default); the button reads РАЗДЕЛЫ ▾, or ▴ while the list is open.
  const infoSectionsTitle = selectedInfo ? infoCurrentTitle(content.infoSections, selectedSubsection?.id ?? selectedInfo.id) : "";
  // D-11, LVL-05: a «Устав» closed to this viewer is not an app of the index and not a target of a search result; its icon stays.
  const charterClosed = content.redaction?.apps?.charter ?? null;
  const searchApps = useMemo(() => charterClosed ? globalSearchApps.filter((app) => app.id !== "charter") : globalSearchApps, [charterClosed]);
  const trashFiles = content.recycleFiles;
  const activeTrashFile = trashFiles.find((file) => file.id === activeTrashFileId) ?? null;
  const recycledViruses = useMemo(() => content.recycledViruses ?? [], [content.recycledViruses]);
  const trashOrder = useMemo(() => {
    const valid = new Set([
      ...content.recycleFiles.map((file) => `file:${file.id}`),
      ...recycledViruses.map((virus) => `virus:${virus.id}`),
    ]);
    return [...new Set([
      ...(content.recycleOrder ?? []).filter((key) => valid.has(key)),
      ...content.recycleFiles.map((file) => `file:${file.id}`),
      ...recycledViruses.map((virus) => `virus:${virus.id}`),
    ])];
  }, [content.recycleFiles, content.recycleOrder, recycledViruses]);
  const activeTrashVirus = activeTrashFileId?.startsWith("virus:")
    ? recycledViruses.find((virus) => virus.id === activeTrashFileId.slice(6)) ?? null
    : null;
  // O-3: a closed file or virus is a row on its own place of the order; the counter of the window counts the rows, placeholders too.
  const trashRows = mergePlaceholders(trashOrder, content.redaction?.recycle);
  const trashLostShown = !activeTrashFileId ? trashLost : null;
  const closeTrashFile = () => { setActiveTrashFileId(null); setTrashLost(null); };
  const filteredEmployees = employees.filter((employee) => normalizeSearch(`${employee.nickname} ${employee.callsign} ${employee.title} ${employee.rank}`).includes(normalizeSearch(employeeQuery)));
  const selectedEmployee = employees.find((employee) => employee.id === selectedEmployeeId) ?? employees[0] ?? null;
  // Owner 2026-11-22 item 8: on a phone the list is one strip of tabs; the chosen tab scrolls into the strip.
  const personnelListRef = useRef<HTMLDivElement>(null);
  const selectedEmployeeKey = selectedEmployee?.id ?? "";
  useEffect(() => {
    if (!infoPhone || !selectedEmployeeKey) return;
    personnelListRef.current?.querySelector<HTMLElement>(":scope > button.active")?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: document.documentElement.dataset.motion === "full" ? "smooth" : "auto" });
  }, [infoPhone, selectedEmployeeKey]);

  const openTrashFile = (file: RecycleFile) => {
    setActiveTrashFileId(file.id);
  };

  const openTrashVirus = (virus: Virus) => setActiveTrashFileId(`virus:${virus.id}`);

  const activateAssistant = () => {
    if (assistantOffended) return;
    setAssistantAutomaticKind(null);

    const now = window.performance.now();
    const previousStreak = assistantClickStreak.current;
    const newStreak = !previousStreak || now - previousStreak.lastClickAt > 1250;
    const streak = newStreak
      ? { startedAt: now, lastClickAt: now }
      : { startedAt: previousStreak.startedAt, lastClickAt: now };

    if (newStreak) {
      const variants = (content.assistantPatienceVariants?.length ? content.assistantPatienceVariants : [content.assistantPatienceSeconds || 3])
        .map((value) => Math.min(60, Math.max(1, Number(value) || 3)));
      assistantCurrentPatience.current = variants[Math.floor(Math.random() * variants.length)] ?? 3;
    }

    assistantClickStreak.current = streak;
    if (assistantClickResetTimer.current) window.clearTimeout(assistantClickResetTimer.current);
    assistantClickResetTimer.current = window.setTimeout(() => {
      assistantClickStreak.current = null;
      setAssistantMood(0);
    }, 1250);

    const patienceMilliseconds = (assistantCurrentPatience.current ?? 3) * 1000;
    if (now - streak.startedAt >= patienceMilliseconds) {
      assistantClickStreak.current = null;
      assistantCurrentPatience.current = null;
      if (assistantClickResetTimer.current) window.clearTimeout(assistantClickResetTimer.current);
      const offendedPhrases = content.assistantOffendedPhrases?.length
        ? content.assistantOffendedPhrases
        : [content.assistantOffendedPhrase || "Я обиделась. Дайте мне немного времени."];
      const offendedSignature = offendedPhrases.join("\u001f");
      if (assistantOffendedSignature.current !== offendedSignature) {
        assistantOffendedSignature.current = offendedSignature;
        assistantOffendedBag.current = [];
        assistantLastOffendedIndex.current = -1;
      }
      if (!assistantOffendedBag.current.length) assistantOffendedBag.current = shuffledUniqueIndices(offendedPhrases, assistantLastOffendedIndex.current);
      const nextOffendedIndex = assistantOffendedBag.current.shift() ?? 0;
      assistantLastOffendedIndex.current = nextOffendedIndex;
      setAssistantOffendedPhraseIndex(nextOffendedIndex);
      assistantOffendedRef.current = true;
      setAssistantMood(0);
      setAssistantRecovering(false);
      setAssistantOffended(true);
      setAssistantTipVisible(true);
      if (assistantTipTimer.current) window.clearTimeout(assistantTipTimer.current);
      if (assistantCooldownTimer.current) window.clearTimeout(assistantCooldownTimer.current);
      assistantCooldownTimer.current = window.setTimeout(() => {
        assistantOffendedRef.current = false;
        setAssistantOffended(false);
        setAssistantTipVisible(false);
        // She glances back over her shoulder before turning round (must match vivian-recover in portia.css).
        setAssistantRecovering(true);
        assistantRecoverTimer.current = window.setTimeout(() => setAssistantRecovering(false), ASSISTANT_RECOVER_MS);
      }, 10000);
      return;
    }

    // Annoyance grows through the streak: the closer to her patience limit, the harder she squashes.
    setAssistantMood(Math.min(3, 1 + Math.floor((3 * (now - streak.startedAt)) / patienceMilliseconds)));
    setAssistantSquish((count) => count + 1);

    const tips = content.assistantAdvice ?? [];
    const signature = tips.join("\u001f");
    if (assistantAdviceSignature.current !== signature) {
      assistantAdviceSignature.current = signature;
      assistantAdviceBag.current = [];
      assistantLastTipIndex.current = -1;
    }
    if (assistantAdviceBag.current.length === 0) {
      assistantAdviceBag.current = shuffledUniqueIndices(tips, assistantLastTipIndex.current);
    }
    const nextTipIndex = assistantAdviceBag.current.shift() ?? -1;
    assistantLastTipIndex.current = nextTipIndex;
    if (nextTipIndex < 0) {
      // No usable tip: no bubble, no placeholder text (D-12).
      setAssistantTipIndex(-1);
      setAssistantTipVisible(false);
      return;
    }
    setAssistantTipIndex(nextTipIndex);
    setAssistantTipVisible(true);
    if (assistantTipTimer.current) window.clearTimeout(assistantTipTimer.current);
    assistantTipTimer.current = window.setTimeout(() => setAssistantTipVisible(false), 5200);
  };

  // Ctrl/Cmd+K opens the search and focuses its field; an open search only takes the focus (owner verdict 3). The latest closure is kept in a ref so the listener is bound once.
  const focusSearchRef = useRef<() => void>(() => {});
  useEffect(() => {
    focusSearchRef.current = () => {
      const visible = windows.search.open && !windows.search.minimized && !windows.search.exiting;
      if (visible) focusApp("search");
      else openApp("search");
      setSearchFocusTick((tick) => tick + 1);
    };
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || qualificationLockedRef.current) return;
      if (window.matchMedia("(max-width: 900px)").matches) return;
      const action = globalSearchKeyAction(event);
      if (action !== "focus-input") return;
      event.preventDefault();
      focusSearchRef.current();
    };
    window.document.addEventListener("keydown", onKeyDown);
    return () => window.document.removeEventListener("keydown", onKeyDown);
  }, []);
  useEffect(() => {
    if (searchFocusTick) searchInputRef.current?.focus();
  }, [searchFocusTick]);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 900px)");
    const update = () => setSearchKeyScope(query.matches ? "enter-only" : "full");
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  // The same seed on a changed list re-picks over the new list: a removed line leaves, no new random draw happens.
  const shownRecommendations = useMemo(() => recommendationSeed === null ? [] : pickSearchRecommendations(content.searchRecommendations, seededRandom(recommendationSeed)), [content.searchRecommendations, recommendationSeed]);

  // D-13: the index is rebuilt from the content on screen by one pure allowlist function, so a record the next poll removes leaves the results with it.
  // A roster that failed with no last-good copy stays out of the index; the degraded line says so.
  const rosterOutOfSearch = employeesSync.failure !== null && employeesSync.lastGoodAt === null;
  const searchIndex = useMemo(() => buildSearchIndex({
    apps: searchApps,
    viruses: content.viruses,
    employees: rosterOutOfSearch ? [] : employees,
    infoSections: content.infoSections,
    guideSections: content.guideSections,
    broadcasts: content.broadcasts,
    recycleFiles: content.recycleFiles,
    recycledViruses,
  }), [content, employees, recycledViruses, rosterOutOfSearch, searchApps]);
  const searchResults = useMemo(() => matchSearch(searchIndex, globalQuery), [searchIndex, globalQuery]);
  // Owner 2026-11-22, item 11 («Глобальный поиск», approved): plaques and the filter exist only in a wide maximized window; a filter whose type
  // is no longer found, or any filter outside that window, is «Всё», so a hidden filter never hides results.
  const searchWide = windows.search.maximized && wideViewport;
  // Owner 2026-11-22, item 11 (variant 2 «Главная новость»): a wide maximized «Сводка» with 2+ records — the first large on the left, the rest in 2 columns.
  const broadcastList = broadcastFeed(content.broadcasts, broadcastTab, today);
  const broadcastSplit = windows.broadcasts.maximized && wideViewport && broadcastList.length > 1 ? broadcastLead(broadcastList) : null;
  const searchFilters = useMemo(() => searchTypeFilters(searchResults), [searchResults]);
  const activeSearchType = searchWide && searchFilters.some((filter) => filter.type === searchType) ? searchType : "all";
  const searchShown = useMemo(() => filterSearchByType(searchResults, activeSearchType), [searchResults, activeSearchType]);
  // Owner 2026-11-18 (round 2): 10 rows first, «Показать ещё» up to 25; the query changing folds the list again.
  const [searchExpanded, setSearchExpanded] = useState(false);
  const searchFocusAfterExpand = useRef(false);

  const isSearchHit = (type: string, id: string) => searchHit?.type === type && searchHit.id === id;
  const hitClass = (type: string, id: string) => isSearchHit(type, id) ? " search-hit" : "";
  const hitAttrs = (type: string, id: string) => isSearchHit(type, id) ? { "data-search-hit": "true", "aria-current": "true" as const } : {};
  // D-16: the closed РАЗДЕЛЫ button counts the sections that hold a hit, by the same test as the highlight of the rows.
  const infoSectionsLabel = infoSectionsButtonLabel(sectionsOpen, infoSectionsHitCount(content.infoSections, (id) => isSearchHit("info", id)));

  // D-14: scroll the named record to the middle, then drop the highlight after 2400ms or at the next click or focus inside its app.
  useEffect(() => {
    if (!searchHit) return;
    const startedAt = window.performance.now();
    const selector = `.app-window[data-window-app="${searchHit.appId}"]`;
    const clear = () => setSearchHit(null);
    const timer = window.setTimeout(clear, 2400);
    // Opening the app focuses it; only a later click or focus counts as the visitor moving on.
    const onInteract = (event: Event) => {
      if (window.performance.now() - startedAt < 400) return;
      if (event.target instanceof Element && event.target.closest(selector)) clear();
    };
    document.addEventListener("pointerdown", onInteract, true);
    document.addEventListener("focusin", onInteract, true);
    let frame = 0;
    let tries = 0;
    let marked: Element | null = null;
    const reveal = () => {
      const appWindow = document.querySelector(selector);
      if (searchHit.type === "app") {
        // An application has no record inside it: its own window carries the mark.
        if (appWindow) { appWindow.setAttribute("data-search-hit", "true"); marked = appWindow; }
        return;
      }
      const target = appWindow?.querySelector('[data-search-hit="true"]');
      if (target) {
        target.scrollIntoView({ block: "center", behavior: document.documentElement.dataset.motion === "full" ? "smooth" : "auto" });
        return;
      }
      tries += 1;
      if (tries < 12) frame = window.requestAnimationFrame(reveal);
    };
    frame = window.requestAnimationFrame(reveal);
    return () => {
      window.clearTimeout(timer);
      window.cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", onInteract, true);
      document.removeEventListener("focusin", onInteract, true);
      marked?.removeAttribute("data-search-hit");
    };
  }, [searchHit]);

  const searchOwnerApp = (result: SearchItem): AppId => result.type === "virus" ? "archive" : result.type === "employee" ? "employees" : result.type === "info" ? "info" : result.type === "guide" ? "guide" : result.type === "broadcast" ? "broadcasts" : result.type === "file" ? "trash" : (result.id as AppId);

  // The record may be gone between the search and the click (a poll replaced the content): the app still opens, nothing is selected.
  const searchTargetExists = (result: SearchItem) => {
    if (result.type === "virus") return content.viruses.some((item) => item.id === result.id);
    if (result.type === "employee") return employees.some((item) => item.id === result.id);
    if (result.type === "info") return findInfo(content.infoSections, result.id) !== null;
    if (result.type === "guide") return Boolean(findGuide(content.guideSections, result.id)?.card);
    if (result.type === "broadcast") return content.broadcasts.some((item) => item.id === result.id && item.published);
    if (result.type === "file") return result.id.startsWith("virus:") ? recycledViruses.some((item) => item.id === result.id.slice(6)) : content.recycleFiles.some((item) => item.id === result.id);
    return searchApps.some((app) => app.id === result.id);
  };

  // D-14: the search window is never closed, minimised or made modal here; only the owner app opens and the record is marked.
  const openSearchResult = (result: SearchItem, position = 0) => {
    const owner = searchOwnerApp(result);
    if (qualificationLocked && owner !== "promotion") return;
    if (!searchTargetExists(result)) {
      setSearchHit(null);
      setUnavailableResults([{ item: result, position }]);
      openApp(owner);
      return;
    }
    setUnavailableResults([]);
    if (result.type === "virus") {
      setVirusQuery("");
      const found = content.viruses.find((item) => item.id === result.id);
      if (found) setArchiveSection(sectionOfVirus(found));
      setActiveVirusId(result.id);
      setOpenLog(null);
      openApp("archive");
      setSearchHit({ appId: "archive", type: "virus", id: result.id });
    } else if (result.type === "employee") {
      setEmployeeQuery("");
      setSelectedEmployeeId(result.id);
      openApp("employees");
      setSearchHit({ appId: "employees", type: "employee", id: result.id });
    } else if (result.type === "info") {
      setSelectedInfoId(result.id);
      if (infoPhone) {
        // D-16: the hit opens its article under a closed list (the bar names it, the button counts it);
        // D-32: its section is opened in the list data, so the list shows the hit when the visitor opens it.
        setSectionsOpen(false);
        const expand = revealInfoForSearch(content.infoSections, result.id)?.expand ?? null;
        if (expand) setInfoExpanded((current) => current.has(expand) ? current : new Set(current).add(expand));
      }
      openApp("info");
      setSearchHit({ appId: "info", type: "info", id: result.id });
    } else if (result.type === "guide") {
      setGuideCardId(result.id);
      openApp("guide");
      setSearchHit({ appId: "guide", type: "guide", id: result.id });
    } else if (result.type === "broadcast") {
      const found = content.broadcasts.find((item) => item.id === result.id);
      if (found) setBroadcastTab(broadcastTabOf(found.type));
      openApp("broadcasts");
      setSearchHit({ appId: "broadcasts", type: "broadcast", id: result.id });
    } else if (result.type === "app") {
      openApp(result.id as AppId);
      setSearchHit({ appId: result.id as AppId, type: "app", id: result.id });
    } else {
      setActiveTrashFileId(result.id);
      openApp("trash");
      setSearchHit({ appId: "trash", type: "file", id: result.id });
    }
  };

  // A vanished record leaves its row for a moment as «Запись недоступна», in the place it had; the next input, click or a few seconds remove it.
  const searchRows = useMemo(() => {
    const rows = searchShown.slice(0, searchShownCount(searchShown.length, searchExpanded)).map((item) => ({ item, unavailable: false }));
    for (const { item, position } of unavailableResults) {
      if (!searchShown.some((result) => result.key === item.key)) rows.splice(Math.min(position, rows.length), 0, { item, unavailable: true });
    }
    return rows;
  }, [searchShown, searchExpanded, unavailableResults]);
  const searchHidden = Math.min(searchShown.length, searchMaxShown) - searchFirstPage;
  const expandSearch = () => { searchFocusAfterExpand.current = true; setSearchExpanded(true); setSearchFocusIndex(searchFirstPage); };
  // The first newly shown row takes the focus after the click (the button that was clicked has just left the page).
  useEffect(() => {
    if (!searchExpanded || !searchFocusAfterExpand.current) return;
    searchFocusAfterExpand.current = false;
    searchResultsRef.current?.querySelectorAll<HTMLElement>(".global-result[data-result-index]")[searchFirstPage]?.focus();
  }, [searchExpanded]);
  useEffect(() => {
    if (!unavailableResults.length) return;
    const timer = window.setTimeout(() => setUnavailableResults([]), 3200);
    return () => window.clearTimeout(timer);
  }, [unavailableResults]);

  const searchRoving = searchKeyScope === "full";
  const searchActiveIndex = Math.min(searchFocusIndex, Math.max(searchRows.length - 1, 0));
  const focusSearchResult = (index: number) => {
    const rows = searchResultsRef.current?.querySelectorAll<HTMLElement>(".global-result[data-result-index]");
    if (!rows?.length) return;
    rows[Math.min(Math.max(index, 0), rows.length - 1)]?.focus();
  };

  // One handler for the whole search window: the pure searchKeyAction decides, this only carries it out (owner verdict 3).
  const onSearchKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing) return;
    const target = event.target as HTMLElement;
    const resultElement = target.closest<HTMLElement>(".global-result[data-result-index]");
    const inInput = target === searchInputRef.current;
    if (!inInput && !resultElement && event.key !== "Escape") return;
    const index = resultElement ? Number(resultElement.dataset.resultIndex) : -1;
    const action = searchKeyAction(searchKeyContext(event, { inInput: !resultElement, query: globalQuery, index, count: searchRows.length, scope: searchKeyScope }));
    if (!action) return;
    event.preventDefault();
    if (action === "focus-input") searchInputRef.current?.focus();
    else if (action === "next") focusSearchResult(resultElement ? index + 1 : 0);
    else if (action === "prev") focusSearchResult(resultElement ? index - 1 : searchRows.length - 1);
    else if (action === "clear") { setGlobalQuery(""); setSearchExpanded(false); setUnavailableResults([]); setSearchFocusIndex(0); searchInputRef.current?.focus(); }
    else if (action === "close") closeApp("search");
    else {
      const at = resultElement ? index : 0;
      const row = searchRows[at];
      if (row && !row.unavailable) openSearchResult(row.item, at);
    }
  };

  const idlePhrases = content.assistantIdlePhrases?.length
    ? content.assistantIdlePhrases
    : ["Вы давно ничего не делали. Я всё ещё здесь."];
  const activityPhrases = content.assistantActivityPhrases?.length
    ? content.assistantActivityPhrases
    : ["Вижу, работа идёт. Продолжайте в том же духе."];
  const assistantMessageHeading = assistantOffended
    ? "ВИВЬЯН // ОБИДЕЛАСЬ"
    : assistantAutomaticKind === "idle"
      ? "ВИВЬЯН // ВЫ ЗДЕСЬ?"
      : assistantAutomaticKind === "activity"
        ? "ВИВЬЯН // НАБЛЮДЕНИЕ"
        : "ВИВЬЯН // СОВЕТ";
  const assistantMessageText = assistantOffended
    ? (content.assistantOffendedPhrases?.[assistantOffendedPhraseIndex] ?? content.assistantOffendedPhrase)
    : assistantAutomaticKind === "idle"
      ? (idlePhrases[assistantIdlePhraseIndex] ?? idlePhrases[0])
      : assistantAutomaticKind === "activity"
        ? (activityPhrases[assistantActivityPhraseIndex] ?? activityPhrases[0])
        : assistantTipIndex >= 0
          ? content.assistantAdvice[assistantTipIndex]
          : undefined;
  // Derived, not stored: a tip removed by the 10 s content poll closes the bubble on the next render (D-13).
  const assistantSpeaking = assistantTipVisible && typeof assistantMessageText === "string" && assistantMessageText.trim() !== "";
  const assistantMessageDocument = assistantOffended
    ? richTextLine(content.formattedText[portiaTextKey.assistantOffended], content.assistantOffendedPhrases ?? [content.assistantOffendedPhrase], Math.max(0, assistantOffendedPhraseIndex))
    : assistantAutomaticKind === "idle"
      ? richTextLine(content.formattedText[portiaTextKey.assistantIdle], idlePhrases, Math.max(0, assistantIdlePhraseIndex))
      : assistantAutomaticKind === "activity"
        ? richTextLine(content.formattedText[portiaTextKey.assistantActivity], activityPhrases, Math.max(0, assistantActivityPhraseIndex))
        : assistantTipIndex >= 0
          ? richTextLine(content.formattedText[portiaTextKey.assistantAdvice], content.assistantAdvice, assistantTipIndex)
          : undefined;
  // OWN-06: a window whose title bar is out of reach is marked on its taskbar button.
  const watchesReach = typeof document !== "undefined" && Object.values(windows).some((state) => state.open && !state.minimized && !state.maximized && Boolean(state.geometry));
  const taskbarBounds = watchesReach ? workspaceBounds() : { width: 0, height: 0 };
  const outOfReach = (app: AppId) => {
    const state = windows[app];
    if (!state.geometry || taskbarBounds.width <= 0) return false;
    return state.open && !state.minimized && !state.maximized && !state.exiting && !titlebarReachable(state.geometry, taskbarBounds);
  };
  // Owner 2026-11-27: a link between articles opens its page the way a search result does (the «Информация» or «Справочник» window, the page picked).
  const openRichLink = (target: RichLinkTarget) => openSearchResult({ key: `${target.kind}:${target.id}`, id: target.id, type: target.kind, title: "", meta: "", body: "" });
  return (
    <RichLinkContext.Provider value={openRichLink}>
      <BootScreen visible={booting} level={viewerLevel} />
      {questToastItem && <QuestToast quest={questToastItem.quest} more={questToastItem.more} document={content.formattedText[portiaTextKey.broadcast(questToastItem.quest.id)]} onDismiss={dismissQuestToast} />}
      {promotionRetakeToast && <PromotionRetakeToast onDismiss={dismissPromotionRetakeToast} />}
      {promotionChanceToast && !promotionRetakeToast && <PromotionChanceToast kind={promotionChanceToast.kind} onDismiss={dismissPromotionChanceToast} />}
      <div className={`desktop${qualificationLocked ? " is-qualification-locked" : ""}`} id="desktop">
        {desktopSettingsLoaded && <DesktopWallpaper kind={desktopSettings.wallpaper} />}
        <header className="system-bar">
          <div className="system-brand"><img className="portia-mark" src="/assets/portia-logo.png" alt="" draggable={false} /><span>PORTIA</span><span className="system-division">PORTIA OS</span></div>
          <div className="system-status" aria-label="Состояние системы"><span className="status-item"><i className="status-dot" />В СЕТИ</span><TaskbarClock onDay={setToday} /></div>
        </header>

        <main className={`workspace${windows[activeApp].open && !windows[activeApp].minimized ? " mobile-app-open" : ""}`} style={shortcutPlacement ? { "--shortcut-content-height": `${shortcutPlacement.contentHeight}px` } as React.CSSProperties : undefined}>
          <nav className="desktop-icons" ref={desktopIconsRef} aria-label="Рабочий стол PORTIA" style={desktopSettingsLoaded && shortcutPositionsLoaded ? undefined : { visibility: "hidden" }}>
            <ShortcutGridContext.Provider value={desktopSettings.iconGrid === "on"}>
            <DesktopIcon app="search" onOpen={openApp} position={shortcutPositions.search} placed={placedShortcut(shortcutPlacement, "search")} onMove={moveDesktopShortcut} onAnnounce={announceLayout} />
            <DesktopIcon app="archive" onOpen={openApp} position={shortcutPositions.archive} placed={placedShortcut(shortcutPlacement, "archive")} onMove={moveDesktopShortcut} onAnnounce={announceLayout} />
            <DesktopIcon app="employees" onOpen={openApp} position={shortcutPositions.employees} placed={placedShortcut(shortcutPlacement, "employees")} onMove={moveDesktopShortcut} onAnnounce={announceLayout} />
            <DesktopIcon app="broadcasts" onOpen={openApp} position={shortcutPositions.broadcasts} placed={placedShortcut(shortcutPlacement, "broadcasts")} onMove={moveDesktopShortcut} onAnnounce={announceLayout} badge={broadcastUnread} />
            <DesktopIcon app="info" onOpen={openApp} position={shortcutPositions.info} placed={placedShortcut(shortcutPlacement, "info")} onMove={moveDesktopShortcut} onAnnounce={announceLayout} />
            <DesktopIcon app="guide" onOpen={openApp} position={shortcutPositions.guide} placed={placedShortcut(shortcutPlacement, "guide")} onMove={moveDesktopShortcut} onAnnounce={announceLayout} />
            <DesktopIcon app="promotion" onOpen={openApp} position={shortcutPositions.promotion} placed={placedShortcut(shortcutPlacement, "promotion")} onMove={moveDesktopShortcut} onAnnounce={announceLayout} />
            <DesktopIcon app="template" onOpen={openApp} position={shortcutPositions.template} placed={placedShortcut(shortcutPlacement, "template")} onMove={moveDesktopShortcut} onAnnounce={announceLayout} />
            <DesktopIcon app="settings" onOpen={openApp} position={shortcutPositions.settings} placed={placedShortcut(shortcutPlacement, "settings")} onMove={moveDesktopShortcut} onAnnounce={announceLayout} />
            <DesktopIcon app="charter" onOpen={openApp} position={shortcutPositions.charter} placed={placedShortcut(shortcutPlacement, "charter")} onMove={moveDesktopShortcut} onAnnounce={announceLayout} />
            <DesktopIcon app="sheet" onOpen={openApp} position={shortcutPositions.sheet} placed={placedShortcut(shortcutPlacement, "sheet")} onMove={moveDesktopShortcut} onAnnounce={announceLayout} />
            <DesktopIcon app="trash" onOpen={openApp} position={shortcutPositions.trash} placed={placedShortcut(shortcutPlacement, "trash")} onMove={moveDesktopShortcut} onAnnounce={announceLayout} className="desktop-icon-trash" />
            </ShortcutGridContext.Provider>
          </nav>

          {qualificationLocked && <div className="qualification-focus-backdrop" aria-hidden="true"><span>ИДЁТ КВАЛИФИКАЦИОННАЯ ПРОВЕРКА</span></div>}

          <AppWindow app="archive" state={windows.archive} active={activeApp === "archive"} onFocus={focusApp} onMinimize={minimizeApp} onMaximize={toggleMaximize} onClose={closeApp} onGeometry={updateWindowGeometry} className="archive-window" meta={levelCopy.archiveMeta(contentReady ? shownViewerLevel(content, viewerLevel) : viewerLevel)}>
            <ArchiveSectionTabs value={archiveSection} onChange={(section) => { setArchiveSection(section); setVirusQuery(""); setOpenLog(null); }} />
            {archiveSection === "combinations" ? <CombinationsBrowser
              combinations={content.combinations ?? []}
              records={content.viruses}
              placeholders={content.redaction?.combinations}
              picked={activeCombinationId}
              onPick={setActiveCombinationId}
              loading={archiveView === "loading" ? { list: <AppSkeleton shape="archive" />, record: <AppSkeleton shape="document" /> } : archiveView === "fatal" ? { list: null, record: contentFatal("microscopeGuide") } : undefined}
              detailTop={archiveView === "stale" ? contentStaleBanner : undefined}
              footer={archiveFooter}
            /> : <div className="archive-grid">
              <aside className="archive-browser" aria-label={virusWords.list}>
                <div className="browser-heading"><div><h1>{virusWords.title}</h1></div><span className="record-count">{String(virusRecordCount).padStart(2, "0")}</span></div>
                <label className="search-box"><span aria-hidden="true">⌕</span><span className="sr-only">{virusWords.searchLabel}</span><input value={virusQuery} onChange={(event) => setVirusQuery(event.target.value)} type="search" placeholder={virusWords.search} /></label>
                <div className="browser-labels" aria-hidden="true"><span>{virusWords.labels[0]}</span><span>{virusWords.labels[1]}</span></div>
                {/* Loading and the empty message are not options, so the container is a listbox only while it holds rows; no wrapper, the phone layout is a flex row. */}
                <div className="virus-list" role={virusListbox ? "listbox" : undefined} aria-label={virusListbox ? virusWords.records : undefined}>
                  {archiveView === "loading" ? <AppSkeleton shape="archive" /> : <>
                  {virusRows.map((row) => {
                    if (row.kind === "redacted") return <RedactedPlaceholder key={row.slot} variant="row" level={row.requiredLevel} index={String(row.position + 1).padStart(2, "0")} listItem={virusListbox} />;
                    const virus = row.item;
                    return (
                    <button key={virus.id} type="button" role="option" aria-selected={virus.id === activeVirus?.id} className={`virus-row${virus.id === activeVirus?.id ? " active" : ""}${hitClass("virus", virus.id)}`} {...hitAttrs("virus", virus.id)} onClick={() => { setActiveVirusId(virus.id); setOpenLog(null); }}>
                      <span className="row-index">{String(row.position + 1).padStart(2, "0")}</span>
                      <span className="row-main"><strong>{virus.name}</strong><small>{virus.code}</small><RowBadges virus={virus} /></span>
                      <span className="row-status">{virus.status}</span>
                    </button>
                    );
                  })}
                  {!filteredViruses.length && sectionRecords.length > 0 && <div className="list-empty">{virusWords.noMatch}</div>}
                  {virusRecordCount === 0 && <div className="list-empty">{virusWords.empty.heading}</div>}
                  </>}
                </div>
                {archiveFooter}
              </aside>
              <article className="record-view" aria-live="polite">
                {archiveView === "stale" && contentStaleBanner}
                {archiveView === "loading" ? <AppSkeleton shape="document" /> : archiveView === "fatal" ? contentFatal("microscopeGuide") : archiveView === "empty" ? <div className="record-empty empty-state"><PortiaIllustration name="microscopeGuide" /><strong>{virusWords.empty.heading}</strong><span>{virusWords.empty.body}</span></div> : virusLostShown ? <RedactedPlaceholder variant="block" level={virusLostShown.level} /> : !activeVirus ? <div className="record-empty empty-state"><PortiaIllustration name="microscopeGuide" /><strong>{virusWords.noOpen.heading}</strong><span>{virusWords.noOpen.body}</span></div> : openLog ? <ScientistDocument key={openLog} virus={activeVirus} logId={openLog} viewerLevel={shownViewerLevel(content, viewerLevel)} onBack={() => setOpenLog(null)} /> : <VirusRecord virus={activeVirus} formattedText={content.formattedText} viewerLevel={shownViewerLevel(content, viewerLevel)} onOpenLog={setOpenLog} />}
              </article>
            </div>}
          </AppWindow>

          <AppWindow app="employees" state={windows.employees} active={activeApp === "employees"} onFocus={focusApp} onMinimize={minimizeApp} onMaximize={toggleMaximize} onClose={closeApp} onGeometry={updateWindowGeometry} className="utility-window personnel-window" meta={`${employees.length} ПРОФИЛЕЙ`}>
            <div className="personnel-app">
              <aside className="personnel-index">
                <header><h1>Сотрудники</h1></header>
                <label className="search-box"><span aria-hidden="true">⌕</span><span className="sr-only">Поиск сотрудника</span><input type="search" value={employeeQuery} onChange={(event) => setEmployeeQuery(event.target.value)} placeholder="Ник, позывной, звание" /></label>
                <div className="personnel-list" ref={personnelListRef}>
                  {employeesView === "loading" ? <AppSkeleton shape="employees" /> : <>
                  {filteredEmployees.map((employee, index) => <button key={employee.id} type="button" className={`${employee.id === selectedEmployee?.id ? "active" : ""}${hitClass("employee", employee.id)}`} aria-current={employee.id === selectedEmployee?.id ? "true" : undefined} {...hitAttrs("employee", employee.id)} onClick={() => setSelectedEmployeeId(employee.id)}><span>{String(index + 1).padStart(2, "0")}</span><strong>{employee.nickname}</strong>{employee.source === "manual" && <small className="manual-mark">ВНЕ ТАБЛИЦЫ</small>}<small>{[employee.callsign, employee.title, employee.rank].filter(Boolean).join(" · ")}</small></button>)}
                  {!filteredEmployees.length && employees.length > 0 && <div className="list-empty">Сотрудники не найдены</div>}
                  </>}
                </div>
                <footer>СИНХРОНИЗАЦИЯ: {employeesSyncedAt ? new Date(employeesSyncedAt).toLocaleString("ru-RU") : "ОЖИДАНИЕ"}</footer>
              </aside>
              <article className="personnel-profile">
                {employeesView === "stale" && employeesSync.lastGoodAt !== null && <AppStaleBanner lastGoodAt={employeesSync.lastGoodAt} retrying={employeesSync.retrying} onRetry={() => void retryEmployees()} />}
                {employeesView === "loading" ? <AppSkeleton shape="document" /> : employeesView === "fatal" && employeesSync.failure ? <AppFatalPanel failure={employeesSync.failure} retrying={employeesSync.retrying} onRetry={() => void retryEmployees()} illustration="flaskEmpty" /> : employeesView === "empty" || !selectedEmployee ? <div className="editor-empty empty-state"><PortiaIllustration name="flaskEmpty" /><strong>{emptyCopy.employees.heading}</strong><span>{emptyCopy.employees.body}</span></div> : <div className="personnel-profile-body content-fade" key={selectedEmployee.id}>
                  <header className="personnel-profile-head">
                    <div className="personnel-avatar-stage">
                      <figure className="personnel-full-avatar">{selectedEmployee.robloxFullAvatarUrl ? <PortiaImage src={selectedEmployee.robloxFullAvatarUrl} alt={`Roblox-аватар ${selectedEmployee.nickname} в полный рост`} recordId={`${selectedEmployee.id}:avatar`} priority="hero" icon="employees" className="is-fill" /> : <div className="personnel-full-avatar-empty"><span>ROBLOX</span><small>АВАТАРА ПОКА НЕТ</small></div>}</figure>
                      {selectedEmployee.robloxUserId ? <a className="personnel-portrait" href={`https://www.roblox.com/users/${selectedEmployee.robloxUserId}/profile`} target="_blank" rel="noreferrer" aria-label={`Профиль Roblox: ${selectedEmployee.nickname}`} title={`Профиль Roblox: ${selectedEmployee.nickname}`}><PortiaImage src={selectedEmployee.photoUrl || selectedEmployee.robloxAvatarUrl} alt={`Портрет ${selectedEmployee.nickname}`} recordId={`${selectedEmployee.id}:portrait`} priority="hero" icon="employees" className="is-fill is-compact is-icon-only" /></a> : <figure className="personnel-portrait"><PortiaImage src={selectedEmployee.photoUrl || selectedEmployee.robloxAvatarUrl} alt={`Портрет ${selectedEmployee.nickname}`} recordId={`${selectedEmployee.id}:portrait`} priority="hero" icon="employees" className="is-fill is-compact is-icon-only" /></figure>}
                    </div>
                    <div className="personnel-profile-identity"><h2>{selectedEmployee.nickname}</h2>{selectedEmployee.source === "manual" && <small className="manual-mark">ВНЕ ТАБЛИЦЫ</small>}<p className="personnel-callsign">{selectedEmployee.callsign || "Без позывного"}</p></div>
                    {/* Owner 2026-11-28 space audit (step 12): the title, the rank and the scores stand in the head, at the right of the name on a PC. */}
                    <dl className="personnel-stats"><div><dt>ЗВАНИЕ</dt><dd>{selectedEmployee.title || "Не указано"}</dd></div><div><dt>РАНГ</dt><dd>{selectedEmployee.rank || "Не указан"}</dd></div></dl>
                    {employeesProfilesRead && <dl className="personnel-stats personnel-ratings">{employeeRatings.map(({ key, label }) => <div key={key}><dt>{label}</dt><dd>{selectedEmployee[key] == null ? "—" : `${selectedEmployee[key]} / 10`}</dd></div>)}</dl>}
                  </header>
                  <section className="personnel-biography"><span>БИОГРАФИЯ</span><p>{employeesProfilesRead ? selectedEmployee.biography || "Биография сотрудника пока не заполнена." : "Профиль временно не загрузился."}</p></section>
                </div>}
              </article>
            </div>
          </AppWindow>

          <AppWindow app="search" state={windows.search} active={activeApp === "search"} onFocus={focusApp} onMinimize={minimizeApp} onMaximize={toggleMaximize} onClose={closeApp} onGeometry={updateWindowGeometry} className="global-search-window" meta="ГЛОБАЛЬНЫЙ ПОИСК">
            <div className={`global-search-app${searchWide ? " is-wide" : ""}`} onKeyDown={onSearchKeyDown}>
              <header className="global-search-header"><h1 className="sr-only">Глобальный поиск</h1></header>
              <label className="global-search-box"><span aria-hidden="true">⌕</span><span className="sr-only">Глобальный поиск</span><input ref={searchInputRef} value={globalQuery} onChange={(event) => { setGlobalQuery(event.target.value); setSearchExpanded(false); setUnavailableResults([]); setSearchFocusIndex(0); }} type="search" placeholder="Введите название, код или тему" /><kbd>Ctrl K</kbd></label>
              {shownRecommendations.length > 0 && <div className="search-recommendations" aria-label="Рекомендации поиска"><span>РЕКОМЕНДАЦИИ</span><div>{shownRecommendations.map((index) => { const item = content.searchRecommendations[index]; return <button key={`${item}-${index}`} type="button" onClick={() => { setGlobalQuery(item); setSearchExpanded(false); setUnavailableResults([]); setSearchFocusIndex(0); }}><FormattedText text={item} document={richTextLine(content.formattedText[portiaTextKey.searchRecommendations], content.searchRecommendations, index)} /></button>; })}</div></div>}
              {searchWide && contentReady && <div className="search-type-filters" role="group" aria-label="Фильтр результатов">{searchFilters.map((filter) => <button key={filter.type} type="button" aria-pressed={filter.type === activeSearchType} onClick={() => { setSearchType(filter.type); setSearchExpanded(false); setUnavailableResults([]); setSearchFocusIndex(0); }}>{filter.label} · {filter.count}</button>)}</div>}
              <div className="global-search-summary"><span>{!contentReady ? "Ищем…" : globalQuery ? `Результаты для «${globalQuery}»` : "Доступные записи"}</span>{contentReady && <strong>{String(searchShown.length).padStart(2, "0")}</strong>}</div>
              <div className="global-search-results" ref={searchResultsRef} aria-busy={!contentReady}>
                {!contentReady ? <>
                <span className="sr-only" role="status">Ищем…</span>
                {[0, 1, 2].map((slot) => <div key={slot} className="global-result global-result-skeleton skeleton-block" aria-hidden="true" />)}
                </> : <>
                {searchRows.map(({ item: result, unavailable }, index) => (
                  <button key={result.key} type="button" className={`global-result${unavailable ? " is-unavailable" : ""}`} data-result-index={index} aria-disabled={unavailable || undefined} tabIndex={searchRoving ? (index === searchActiveIndex ? 0 : -1) : undefined} onFocus={() => setSearchFocusIndex(index)} onClick={() => { if (!unavailable) openSearchResult(result, index); }}>
                    <span className="global-result-mark">{result.type === "virus" ? (result.pathogen ? "PTG" : "VIS") : result.type === "employee" ? "EMP" : result.type === "info" ? "INF" : result.type === "guide" ? "REF" : result.type === "file" ? "FILE" : result.type === "app" ? "APP" : "MSG"}</span>
                    <span className="global-result-main"><span className="global-result-heading"><strong>{result.title || "БЕЗ НАЗВАНИЯ"}</strong><small>{result.meta}</small></span><span className="global-result-preview">{result.body}</span></span>
                    {unavailable && <span className="global-result-status" role="status">Запись недоступна</span>}
                  </button>
                ))}
                {!searchRows.length && <div className="global-search-empty empty-state"><PortiaIllustration name="microscopeGuide" /><strong>Совпадений нет</strong><span>Измените запрос или выберите рекомендацию.</span></div>}
                </>}
              </div>
              {contentReady && !searchExpanded && searchHidden > 0 && <button type="button" className="global-search-more" onClick={expandSearch}>Показать ещё {searchHidden}</button>}
              {contentReady && searchExpanded && searchShown.length > searchMaxShown && <p className="global-search-more-note">Уточните запрос, чтобы увидеть остальные</p>}
            </div>
          </AppWindow>

          <AppWindow app="info" state={windows.info} active={activeApp === "info"} onFocus={focusApp} onMinimize={minimizeApp} onMaximize={toggleMaximize} onClose={closeApp} onGeometry={updateWindowGeometry} className="utility-window info-window" meta="АРХИВ ЗНАНИЙ">
            {infoView === "loading" ? <div className="app-state-body"><AppSkeleton shape="info" /></div>
              : infoView === "fatal" ? <div className="app-state-body">{contentFatal("flaskEmpty")}</div>
              : infoView === "empty" ? <div className="app-state-body"><div className="empty-state"><PortiaIllustration name="flaskEmpty" /><strong>{emptyCopy.info.heading}</strong><span>{emptyCopy.info.body}</span></div></div>
              : <div className="info-library" data-sections-open={infoPhone ? String(sectionsOpen) : undefined}>
              {infoPhone && infoRows.length > 0 ? <div className="info-sections-bar" ref={infoSectionsBarRef}>
                <button type="button" ref={infoSectionsButtonRef} className="secondary-control" onKeyDown={onInfoSectionsKeyDown} aria-expanded={sectionsOpen} aria-controls="info-sections-list" aria-label={infoSectionsLabel.ariaLabel} onClick={() => setSectionsOpen((open) => !open)}>{infoSectionsLabel.word} <span aria-hidden="true">{infoSectionsLabel.glyph}</span>{infoSectionsLabel.count}</button>
                <span className="info-sections-current">{infoSectionsTitle}</span>
              </div> : null}
              <nav className="info-index" aria-label="Разделы информации" id="info-sections-list" onKeyDown={onInfoSectionsKeyDown}>{infoRows.map((row) => {
                // D-10: a closed section is one static line in its place, with no marker and no state; its number is its place in the full list.
                if (row.kind === "redacted") return <RedactedPlaceholder key={row.slot} variant="index" level={row.requiredLevel} index={String(row.position + 1).padStart(2, "0")} />;
                const section = row.item;
                const index = row.position;
                // The subsection group and its marker count the placeholders too (D-10).
                const subRows = mergePlaceholders(section.subsections, content.redaction?.infoSubsections?.[section.id]);
                const hasSubsections = subRows.length > 0;
                const open = infoPhone ? infoExpanded.has(section.id) : infoDesktopOpen.get(section.id) ?? section.id === (selectedInfo?.id ?? infoLostParentId);
                const toggleSubsections = () => infoPhone ? setInfoExpanded((expanded) => toggleInfoExpanded(expanded, section.id)) : setInfoDesktopOpen((current) => new Map(current).set(section.id, !open));
                const chooseInDesktop = (id: string) => { setInfoDesktopOpen((current) => { if (!current.has(section.id)) return current; const next = new Map(current); next.delete(section.id); return next; }); setSelectedInfoId(id); };
                // On a phone a section with subsections only opens its group; an article is chosen from a row of the group.
                const current = infoPhone ? !hasSubsections && section.id === selectedInfo?.id : section.id === selectedInfo?.id && !selectedSubsection;
                return (
                  <div key={section.id}>
                    {/* Owner 2026-11-24 (variant «в»): the title opens the article, the counter is a button of its own that opens or folds the subsections. */}
                    <div className="info-section-row">
                      <button type="button" className={`${current ? "active" : ""}${hitClass("info", section.id)}`} {...hitAttrs("info", section.id)} data-info-id={infoPhone && hasSubsections ? undefined : section.id} aria-expanded={infoPhone && hasSubsections ? open : undefined} onClick={() => !infoPhone ? chooseInDesktop(section.id) : hasSubsections ? toggleSubsections() : pickInfoArticle(section.id)}><small>{String(index + 1).padStart(2, "0")}</small><span>{section.title}</span></button>
                      {hasSubsections ? <button type="button" className="info-sub-toggle" aria-expanded={open} aria-controls={`info-subsections-${section.id}`} aria-label={`Подразделы: ${subRows.length}, ${open ? "скрыть" : "показать"}`} onClick={toggleSubsections}><em className="info-sub-marker" aria-hidden="true">{open ? "▾" : "▸"} {subRows.length}</em></button> : null}
                    </div>
                    {open && hasSubsections ? <div className="info-subsections" id={`info-subsections-${section.id}`}>{infoPhone && infoOverviewVisible(section) ? <button type="button" className={section.id === selectedInfo?.id && !selectedSubsection ? "active" : ""} data-info-id={section.id} onClick={() => pickInfoArticle(section.id)}><small>{String(index + 1).padStart(2, "0")}</small><span>Обзор раздела</span></button> : null}{subRows.map((subRow) => {
                      if (subRow.kind === "redacted") return <RedactedPlaceholder key={subRow.slot} variant="index" level={subRow.requiredLevel} index={`${String(index + 1).padStart(2, "0")}.${subRow.position + 1}`} />;
                      const sub = subRow.item;
                      return <button key={sub.id} type="button" className={`${sub.id === selectedSubsection?.id ? "active" : ""}${hitClass("info", sub.id)}`} {...hitAttrs("info", sub.id)} data-info-id={sub.id} title={sub.title || "БЕЗ НАЗВАНИЯ"} onClick={() => infoPhone ? pickInfoArticle(sub.id) : chooseInDesktop(sub.id)}><small>{String(index + 1).padStart(2, "0")}.{subRow.position + 1}</small><span>{sub.title || "БЕЗ НАЗВАНИЯ"}</span></button>;
                    })}</div> : null}
                  </div>
                );
              })}</nav>
              <article className="info-document">{infoView === "stale" && contentStaleBanner}{infoLostShown ? <RedactedPlaceholder variant="block" level={infoLostShown.level} /> : infoNoOpen ? <div className="empty-state"><PortiaIllustration name="flaskEmpty" /><strong>{levelCopy.sectionsNoOpen.heading}</strong><span>{levelCopy.sectionsNoOpen.body}</span></div> : selectedInfo ? <InfoArticle key={selectedSubsection?.id ?? selectedInfo.id} section={selectedInfo} subsection={selectedSubsection} formattedText={content.formattedText} phone={infoPhone} next={infoNext} onNext={goInfoNext} /> : null}</article>
            </div>}
          </AppWindow>

          <AppWindow app="guide" state={windows.guide} active={activeApp === "guide"} onFocus={focusApp} onMinimize={minimizeApp} onMaximize={toggleMaximize} onClose={closeApp} onGeometry={updateWindowGeometry} className="utility-window guide-window" meta="СПРАВОЧНИК">
            {guideView === "loading" ? <div className="app-state-body"><AppSkeleton shape="guide" /></div>
              : guideView === "fatal" ? <div className="app-state-body">{contentFatal("microscopeGuide")}</div>
              : <GuideApp sections={content.guideSections} formattedText={content.formattedText} openCardId={guideCardId} wide={windows.guide.maximized && wideViewport} onOpenCard={openGuideCard} placeholders={{ sections: content.redaction?.guideSections ?? [], cards: content.redaction?.guideCards ?? {} }} lostLevel={guideLostShown?.level ?? null} hitId={searchHit?.type === "guide" ? searchHit.id : ""} banner={guideView === "stale" ? contentStaleBanner : null} />}
          </AppWindow>

          <AppWindow app="promotion" state={windows.promotion} active={activeApp === "promotion"} onFocus={focusApp} onMinimize={minimizeApp} onMaximize={toggleMaximize} onClose={closeApp} onGeometry={updateWindowGeometry} className="utility-window promotion-window" meta="Повышение" locked={qualificationLocked}>
            <PortiaPromotion visible={activeApp === "promotion" && !windows.promotion.minimized} onRetakeReady={setPromotionRetakeToast} onQualificationLockChange={updateQualificationLock} onOpenTemplate={() => openApp("template")} />
          </AppWindow>

          {/* Owner 2026-11-18: «Шаблон» is a window of its own; like every window it unmounts when closed, so closing it ends the draft (the builder asks first when nothing was downloaded). */}
          <AppWindow app="template" state={windows.template} active={activeApp === "template"} onFocus={focusApp} onMinimize={minimizeApp} onMaximize={toggleMaximize} onClose={closeApp} onGeometry={updateWindowGeometry} className="utility-window template-window" meta="Шаблон досье">
            <AfterOpenAnimation><PortiaTemplateBuilder standalone wide={windows.template.maximized && wideViewport} onClose={() => closeApp("template")} /></AfterOpenAnimation>
          </AppWindow>

          <AppWindow app="broadcasts" state={windows.broadcasts} active={activeApp === "broadcasts"} onFocus={focusApp} onMinimize={minimizeApp} onMaximize={toggleMaximize} onClose={closeApp} onGeometry={updateWindowGeometry} className="utility-window broadcasts-window" meta="КАНАЛ СТАНЦИИ">
            <div className="broadcasts-app">
              <BroadcastsHeader />
              {broadcastsView === "stale" && contentStaleBanner}
              {broadcastsView === "loading" ? <AppSkeleton shape="broadcasts" /> : broadcastsView === "fatal" ? contentFatal("flaskEmpty") : <>
              <div className="editor-tabs broadcast-tabs">
                {broadcastTabs.map(([tab, label]) => <button key={tab} type="button" className={broadcastTab === tab ? "active" : ""} aria-pressed={broadcastTab === tab} onClick={() => setBroadcastTab(tab)}>{label} {broadcastFeed(content.broadcasts, tab, today).length}</button>)}
              </div>
              {broadcastSplit ? <div className="broadcast-grid has-lead">
                <div className="broadcast-lead">{broadcastSplit.lead && <BroadcastCard item={broadcastSplit.lead} today={today} formattedText={content.formattedText} hit={isSearchHit("broadcast", broadcastSplit.lead.id)} lead />}</div>
                <div className="broadcast-rest">{broadcastSplit.rest.map((item) => <BroadcastCard key={item.id} item={item} today={today} formattedText={content.formattedText} hit={isSearchHit("broadcast", item.id)} />)}</div>
              </div> : <div className="broadcast-grid">
                {broadcastList.map((item) => <BroadcastCard key={item.id} item={item} today={today} formattedText={content.formattedText} hit={isSearchHit("broadcast", item.id)} />)}
                {!broadcastList.length && <div className="broadcast-empty empty-state"><PortiaIllustration name="flaskEmpty" /><strong>{emptyCopy[broadcastTab].heading}</strong><span>{emptyCopy[broadcastTab].body}</span></div>}
              </div>}</>}
            </div>
          </AppWindow>

          {(["sheet", "charter"] as const).map((app) => <AppWindow key={app} app={app} state={windows[app]} active={activeApp === app} onFocus={focusApp} onMinimize={minimizeApp} onMaximize={toggleMaximize} onClose={closeApp} onGeometry={updateWindowGeometry} className="utility-window document-window" meta="ДОКУМЕНТ ОТДЕЛА">
            {app === "sheet"
              ? <EmbeddedDocument src={embeddedApps.sheet.src} external={embeddedApps.sheet.external} title={appMeta.sheet.label} />
              : charterClosed
                ? <RedactedPlaceholder variant="block" level={charterClosed.requiredLevel} />
                : documents.charter
                  ? <EmbeddedDocument src={documents.charter.src} external={documents.charter.external} title={appMeta.charter.label} />
                  : contentSync.failure ? contentFatal("flaskEmpty") : <AppSkeleton shape="document" />}
          </AppWindow>)}
          <AppWindow app="trash" state={windows.trash} active={activeApp === "trash"} onFocus={focusApp} onMinimize={minimizeApp} onMaximize={toggleMaximize} onClose={closeApp} onGeometry={updateWindowGeometry} className="utility-window trash-window" meta={`ФАЙЛОВ ${String(trashRows.length).padStart(2, "0")}`}>
            <div className={`trash-app${activeTrashFile || activeTrashVirus || trashLostShown ? " is-viewing" : ""}`}>
              <TrashHeader />
              {trashView === "stale" && contentStaleBanner}
              {trashView === "loading" ? <AppSkeleton shape="trash" /> : trashView === "fatal" ? contentFatal("flaskEmpty") : <div className="trash-layout">
                <div className="trash-files">
                  <TrashListHead />
                  {trashRows.map((row) => {
                    if (row.kind === "redacted") return <RedactedPlaceholder key={row.slot} variant="row" level={row.requiredLevel} index={String(row.position + 1).padStart(2, "0")} />;
                    const key = row.item;
                    if (key.startsWith("virus:")) {
                      const virus = recycledViruses.find((item) => item.id === key.slice(6));
                      return virus ? <TrashFileRow key={key} entry={{ type: "virus", virus }} active={activeTrashFileId === `virus:${virus.id}`} hitClass={hitClass("file", `virus:${virus.id}`)} hitProps={hitAttrs("file", `virus:${virus.id}`)} onOpen={() => openTrashVirus(virus)} /> : null;
                    }
                    const file = trashFiles.find((item) => item.id === key.slice(5));
                    return file ? <TrashFileRow key={key} entry={{ type: "file", file }} active={activeTrashFileId === file.id} hitClass={hitClass("file", file.id)} hitProps={hitAttrs("file", file.id)} onOpen={() => openTrashFile(file)} /> : null;
                  })}
                  {trashView === "empty" && <div className="editor-empty empty-state"><PortiaIllustration name="flaskEmpty" /><strong>{emptyCopy.trash.heading}</strong><span>{emptyCopy.trash.body}</span></div>}
                </div>
                {trashLostShown && <div className="trash-viewer doc-open"><div className="trash-viewer-head"><div /><button type="button" onClick={closeTrashFile} aria-label="Закрыть файл">×</button></div><div className="trash-viewer-body"><RedactedPlaceholder variant="block" level={trashLostShown.level} /></div></div>}
                {activeTrashVirus && <TrashViewer key={activeTrashVirus.id} entry={{ type: "virus", virus: activeTrashVirus }} formattedText={content.formattedText} viruses={[...content.viruses, ...recycledViruses]} viewerLevel={shownViewerLevel(content, viewerLevel)} onClose={closeTrashFile} />}
                {activeTrashFile && <TrashViewer key={activeTrashFile.id} entry={{ type: "file", file: activeTrashFile }} formattedText={content.formattedText} viruses={[...content.viruses, ...recycledViruses]} viewerLevel={shownViewerLevel(content, viewerLevel)} onClose={closeTrashFile} />}
              </div>}
            </div>
          </AppWindow>

          <AppWindow app="settings" state={windows.settings} active={activeApp === "settings"} onFocus={focusApp} onMinimize={minimizeApp} onMaximize={toggleMaximize} onClose={closeApp} onGeometry={updateWindowGeometry} className="utility-window settings-window" meta="НАСТРОЙКИ">
            <div className="settings-app">
              <header><h1 className="sr-only">Настройки рабочего стола</h1></header>
              <SettingGroup title="Цвет интерфейса" values={[['teal','Portia'],['ice','Холодный'],['amber','Янтарный'],['red','Тревога']]} current={desktopSettings.accent} onSelect={(value) => { closeAccentPicker(); updateDesktopSetting("accent", value); }}>
                <button type="button" ref={customAccentButton} title="Свой" className={desktopSettings.accent === "custom" ? "selected" : ""} aria-pressed={desktopSettings.accent === "custom"} onClick={chooseCustomAccent} onKeyDown={(event) => {
                  // The picker opens without taking the focus, so Escape is also heard on the button that opened it; the focus is already there.
                  if (event.key === "Escape" && accentPickerOpen) { event.preventDefault(); closeAccentPicker(); }
                }}><i className="swatch custom" style={customTokens ? { background: customTokens["--teal"] } : undefined} /><span>Свой</span></button>
                {accentPickerOpen && <div className="accent-picker" onKeyDown={(event) => {
                  if (event.key !== "Escape") return;
                  // preventDefault marks Escape as handled so the document-level quest-notice listener skips it; focus returns to «Свой» because the picker unmounts.
                  event.preventDefault(); closeAccentPicker(); customAccentButton.current?.focus();
                }} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) commitAccentDraft(); }}>
                  <CustomColorPicker key="accent" group="accent" title="Свой цвет интерфейса" color={desktopSettings.customAccent} onChange={previewAccent} onClose={closeAccentPicker} />
                </div>}
              </SettingGroup>
              <SettingGroup title="Фон рабочего стола" values={[['radar','Паутина'],['grid','Спирали ДНК'],['gel','Гель'],['cells','Клетки'],['flasks','Лабораторные колбы'],['quiet','Чистый']]} current={desktopSettings.wallpaper} onSelect={chooseWallpaper}>{wallpaperSaveFailed && <p className="setting-hint" role="alert">Фон не сохранён. Остался прежний.</p>}</SettingGroup>
              {/* Owner 2026-11-21 item 28: one order for the groups — appearance, then motion, then the desktop, then the rest. */}
              <SettingGroup title="Паук" values={[['on','Показывать'],['off','Скрыть']]} current={desktopSettings.spider} onSelect={(value) => updateDesktopSetting("spider", value)} />
              <SettingGroup title="Анимации" values={[['on','Включены'],['reduced','Уменьшены'],['off','Выключены']]} current={desktopSettings.motion} onSelect={(value) => updateDesktopSetting("motion", value)}><p className="setting-hint">Системная настройка движения не учитывается.</p></SettingGroup>
              <SettingGroup title="Размер ярлыков" values={[['compact','Компактный'],['standard','Стандартный'],['large','Крупный']]} current={desktopSettings.iconSize} onSelect={(value) => updateDesktopSetting("iconSize", value)} />
              <SettingsCategory title="Ярлыки рабочего стола" className="icon-layout-options">
                <button type="button" className={desktopSettings.iconGrid === "on" ? "selected" : ""} aria-pressed={desktopSettings.iconGrid === "on"} onClick={toggleIconGrid}><span>Выровнять ярлыки по сетке</span></button>
                <button type="button" onClick={restoreShortcutPositions}><span>Вернуть ярлыки в изначальное положение</span></button>
              </SettingsCategory>
              {/* Owner 2026-11-18: things for Вивьян and for the spider; pictures of this device only, never uploaded. */}
              <SettingsCategory title="Предметы" className="companion-settings-buttons"><CompanionItemsSettings /></SettingsCategory>
              <SettingsCategory title="Содержимое сайта" sectionClassName="content-control-entry" className="content-control-actions">
                <button type="button" disabled={!canEdit} onClick={() => openApp("editor")}>ОТКРЫТЬ РЕДАКТОР</button><a href="/owner-login">{canEdit ? "УПРАВЛЕНИЕ ВХОДОМ" : "ВОЙТИ В РЕДАКТОР"}</a>
                {!canEdit && <p className="setting-hint">Войдите в разрешённый аккаунт редактора.</p>}
              </SettingsCategory>
              <div className="settings-footer"><button className="factory-reset" type="button" onClick={resetDesktopSettings}>СБРОСИТЬ ДО ЗАВОДСКИХ</button><span className={`settings-saved-status${settingsSavedVisible ? " is-visible" : ""}`} role="status" aria-live="polite">Настройки сохранены</span></div>
              <SettingsAbout />
            </div>
          </AppWindow>

          <AppWindow app="editor" state={windows.editor} active={activeApp === "editor"} onFocus={focusApp} onMinimize={minimizeApp} onMaximize={toggleMaximize} onClose={closeApp} onGeometry={updateWindowGeometry} className="editor-window" meta="ДОСТУП ВЛАДЕЛЬЦА">
            {accessState === "failed" && !canEdit ? <div className="app-state-body"><AppDeniedPanel detail={accessCheckFailedText} /></div> : canEdit ? <PortiaEditor accessFailed={accessState === "failed"} content={content} revision={revision} saveState={saveState} canManageEditors={canManageEditors} openTabs={openTabs} active={activeApp === "editor" && !windows.editor.minimized} minimized={windows.editor.minimized} onDirtyChange={reportEditorDirty} closeRequest={editorCloseRequest} onCloseApproved={() => requestExit("editor", "close", true)} onSave={saveContent} onEmployeeSaved={updateEmployee} onEmployeeRemoved={removeEmployee} saveError={saveError} contentIncomplete={isViewerShapedContent(content)} saveNotice={saveNotice} /> : <div className="editor-empty">У этого аккаунта нет доступа к редактору.</div>}
          </AppWindow>
        </main>

        <div className={`desktop-assistant${assistantSpeaking ? " is-speaking" : ""}${assistantOffended ? " is-offended" : ""}${assistantRecovering ? " is-recovering" : ""}`} data-mood={assistantMood || undefined} data-squish={assistantSquish ? (assistantSquish % 2 ? "a" : "b") : undefined} data-auto={assistantAutomaticKind ?? undefined}>
          {assistantSpeaking && <div className="assistant-bubble" role="status"><span>{assistantMessageHeading}</span><FormattedText className="assistant-formatted-text" text={assistantMessageText} document={assistantMessageDocument} trimLeadingBlankLines eagerMedia /></div>}
          <span className="assistant-figure"><button className="assistant-button" type="button" onClick={activateAssistant} onContextMenu={(event) => event.preventDefault()} aria-disabled={assistantOffended} aria-label="Получить совет Вивьян"><img src="/assets/portia-assistant.png" alt="" draggable={false} /></button><AssistantItems /></span>
          <span className="assistant-label">ВИВЬЯН // ПОМОЩНИК</span>
        </div>

        <footer className="taskbar">
          <button className="start-button" ref={startButtonRef} type="button" onClick={(event) => {
            const opening = !startOpen;
            setStartOpen(opening);
            // Opened from the keyboard: focus moves to the first menu button, because the menu closes when focus leaves it.
            if (opening && event.detail === 0) window.requestAnimationFrame(() => startPanelRef.current?.querySelector("button")?.focus());
          }} aria-expanded={startOpen}><img className="portia-mark" src="/assets/portia-logo.png" alt="" draggable={false} /><span>PORTIA</span></button>
          <div className="taskbar-apps" role="toolbar" aria-label="Открытые программы">
            {taskbarOrder.filter((app) => windows[app].open).map((app) => <span key={app} className="taskbar-entry" onPointerEnter={(event) => {
              if (event.pointerType === "touch") return;
              preview.show(app, preview.shown ? 0 : PREVIEW_SHOW_MS);
            }} onPointerLeave={(event) => {
              if (event.pointerType === "touch") return;
              // WR-06 (26.1 review): a preview that holds the keyboard focus (РАЗВЕРНУТЬ, ЗАКРЫТЬ) stays; the blur of the entry hides it when the focus leaves.
              if (event.currentTarget.querySelector(".taskbar-preview")?.contains(document.activeElement)) return;
              preview.hide(PREVIEW_HIDE_MS);
            }} onFocus={(event) => {
              if (!previewFocusGuard.current && event.target.matches(":focus-visible")) preview.show(app);
            }} onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) preview.hide();
            }} onKeyDown={(event) => {
              if (event.key !== "Escape" || preview.shown !== app) return;
              event.stopPropagation();
              preview.hide();
              returnTaskbarFocus(app);
            }}><button data-taskbar-app={app} data-unreachable={outOfReach(app) ? "true" : undefined} aria-describedby={outOfReach(app) ? `taskbar-unreachable-${app}` : undefined} className={`taskbar-app${activeApp === app && !windows[app].minimized ? " active" : ""}${bouncingApps[app] ? " is-bouncing" : ""}`} type="button" onKeyDown={onTaskbarKeyDown(app)} onPointerDown={beginTaskbarDrag(app)} onPointerMove={moveTaskbarDrag} onPointerUp={endTaskbarDrag} onPointerCancel={endTaskbarDrag} onLostPointerCapture={endTaskbarDrag} onClick={(event) => {
              if (suppressTaskbarClick.current) { suppressTaskbarClick.current = false; return; }
              preview.hide();
              // A window on its way out comes back, like a minimised one.
              if (windows[app].minimized || windows[app].exiting) openApp(app, originOf(event.currentTarget, "taskbar"));
              else if (activeApp === app) minimizeApp(app);
              else focusApp(app);
            }}><span className="mini-app-icon"><PortiaIcon name={appMeta[app].icon} /></span><span>{appMeta[app].label}</span></button>
              {outOfReach(app) && <span className="sr-only" id={`taskbar-unreachable-${app}`}>Окно за краем экрана</span>}
              {preview.shown === app && <TaskbarPreview app={app} label={appMeta[app].label} icon={appMeta[app].icon} geometry={windows[app].maximized ? undefined : windows[app].geometry} bounds={workspaceBounds()} minimized={windows[app].minimized} onMaximize={() => maximizeFromPreview(app)} onClose={() => closeFromPreview(app)} onDismiss={() => { preview.hide(); returnTaskbarFocus(app); }} />}
            </span>)}
          </div>
          <span className="sr-only" role="status" aria-live="polite">{layoutAnnouncement}</span>
        </footer>

        {startOpen && <div className="start-panel" ref={startPanelRef}>
          <div className="start-panel-brand"><img className="portia-mark" src="/assets/portia-logo.png" alt="" draggable={false} /><div><strong>PORTIA OS</strong></div></div>
          <StartPanelButton icon="search" label="Глобальный поиск" onClick={() => openApp("search")} />
          <StartPanelButton icon="virus" label="База вирусов" onClick={() => openApp("archive")} />
          <StartPanelButton icon="employees" label="Сотрудники" onClick={() => openApp("employees")} />
          <StartPanelButton icon="promotion" label="Повышение" onClick={() => openApp("promotion")} />
          <StartPanelButton icon="template" label="Шаблон" onClick={() => openApp("template")} />
          <StartPanelButton icon="settings" label="Настройки" onClick={() => openApp("settings")} />
        </div>}

      </div>
    </RichLinkContext.Provider>
  );
}

// D-15: the level in the check line is the one of the gate decision, in Arabic digits; no decision, no number.
const bootLines = (level: number | null) => ["ПОДКЛЮЧЕНИЕ К АРХИВУ… OK", levelCopy.bootCheck(level), "ЗАГРУЗКА ДОСЬЕ… OK", "ТЕРМИНАЛ PORTIA ГОТОВ"];

function BootScreen({ visible, level }: { visible: boolean; level: number | null }) {
  // The spider waits on its thread until its PNG is decoded, so it descends instead of popping in late.
  const [markReady, setMarkReady] = useState(false);
  const markRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    // Loaded before hydration: React never sees that load event.
    if (!markRef.current?.complete) return;
    const timer = window.setTimeout(() => setMarkReady(true), 0);
    return () => window.clearTimeout(timer);
  }, []);
  return <div className={`boot-screen${visible ? "" : " boot-complete"}`} aria-hidden={!visible}><div className={`boot-core${markReady ? " is-ready" : ""}`}>
    <span className="boot-thread" />
    <img ref={markRef} className="portia-mark" src="/assets/portia-logo.png" alt="" draggable={false} fetchPriority="high" onLoad={() => setMarkReady(true)} onError={() => setMarkReady(true)} />
    <span>PORTIA OS</span><strong>Запуск лабораторного терминала</strong>
    <div className="boot-lines">{bootLines(level).map((line, index) => <p key={line} style={{ animationDelay: `${200 + index * 280}ms` }}>{line}</p>)}</div>
  </div></div>;
}

// Non-modal corner notification: the owner asked for a side toast instead of a window (G-03.2-2b).
function QuestToast({ quest, more, document, onDismiss }: { quest: Broadcast; more: number; document?: RichTextDocument; onDismiss: (openQuests: boolean) => void }) {
  const titleId = useId();

  // The notice never takes focus, so Escape is heard on the document; handled keys, typing and modal dialogs keep their Escape.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select"))) return;
      if (window.document.querySelector("dialog[open]")) return;
      onDismiss(false);
    };
    window.document.addEventListener("keydown", onKeyDown);
    return () => window.document.removeEventListener("keydown", onKeyDown);
  }, [onDismiss]);

  return (
    <aside className="portia-dialog quest-toast" aria-labelledby={titleId}>
      <span role="status" className="sr-only">Новый квест: {quest.title || "БЕЗ НАЗВАНИЯ"}</span>
      <div>
        <div className="quest-toast-head">
          <span className="quest-toast-eyebrow">НОВЫЙ КВЕСТ</span>
          <button type="button" className="quest-toast-close corner-close" aria-label="Закрыть уведомление" onClick={() => onDismiss(false)}>×</button>
        </div>
        <h2 id={titleId}>{quest.title || "БЕЗ НАЗВАНИЯ"}</h2>
        {(quest.startsAt || quest.endsAt) && <div className="broadcast-dates">{quest.startsAt && <span>Начало: {formatQuestDay(quest.startsAt)}</span>}{quest.endsAt && <span>Окончание: {formatQuestDay(quest.endsAt)}</span>}</div>}
        {quest.conditions && <div className="broadcast-conditions"><b>УСЛОВИЯ</b><p>{quest.conditions}</p></div>}
        <FormattedText className="quest-toast-body" text={quest.body} document={document} />
        {more > 0 && <p className="quest-toast-more">Ещё активных квестов: {more}</p>}
        <div className="portia-dialog-actions">
          <button type="button" className="primary-control" onClick={() => onDismiss(true)}>ОТКРЫТЬ КВЕСТЫ</button>
        </div>
      </div>
    </aside>
  );
}

function PromotionRetakeToast({ onDismiss }: { onDismiss: (openPromotion: boolean) => void }) {
  const titleId = useId();
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select"))) return;
      if (window.document.querySelector("dialog[open]")) return;
      onDismiss(false);
    };
    window.document.addEventListener("keydown", onKeyDown);
    return () => window.document.removeEventListener("keydown", onKeyDown);
  }, [onDismiss]);
  return <aside className="portia-dialog quest-toast promotion-retake-toast" aria-labelledby={titleId}>
    <span role="status" className="sr-only">Повторная квалификационная проверка доступна.</span>
    <div><div className="quest-toast-head"><span className="quest-toast-eyebrow">ПОВТОРНАЯ ПРОВЕРКА ДОСТУПНА</span><button type="button" className="quest-toast-close corner-close" aria-label="Закрыть уведомление" onClick={() => onDismiss(false)}>×</button></div><h2 id={titleId}>Можно подать новый запрос</h2><p className="quest-toast-body">Срок ожидания завершён.</p><div className="portia-dialog-actions"><button type="button" className="primary-control" onClick={() => onDismiss(true)}>ОТКРЫТЬ ПОВЫШЕНИЕ</button></div></div>
  </aside>;
}

/** Owner 2026-11-29 (round 4): the notice of a chance to be promoted — the toast of the retake, its own words. */
function PromotionChanceToast({ kind, onDismiss }: { kind: PromotionChance["kind"]; onDismiss: (openPromotion: boolean) => void }) {
  const titleId = useId();
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select"))) return;
      if (window.document.querySelector("dialog[open]")) return;
      onDismiss(false);
    };
    window.document.addEventListener("keydown", onKeyDown);
    return () => window.document.removeEventListener("keydown", onKeyDown);
  }, [onDismiss]);
  const body = kind === "qualification" ? "Можно пройти квалификационную проверку." : "Можно запросить задания для следующего звания.";
  return <aside className="portia-dialog quest-toast promotion-retake-toast" aria-labelledby={titleId}>
    <span role="status" className="sr-only">Вам доступно повышение.</span>
    <div><div className="quest-toast-head"><span className="quest-toast-eyebrow">ЕСТЬ ШАНС ПОВЫСИТЬСЯ</span><button type="button" className="quest-toast-close corner-close" aria-label="Закрыть уведомление" onClick={() => onDismiss(false)}>×</button></div><h2 id={titleId}>Вам доступно повышение</h2><p className="quest-toast-body">{body}</p><div className="portia-dialog-actions"><button type="button" className="primary-control" onClick={() => onDismiss(true)}>ОТКРЫТЬ ПОВЫШЕНИЕ</button></div></div>
  </aside>;
}

/** Owner 2026-11-21 item 28: one markup for every group of «Настройки» — the heading, then one row of options and actions; `className` marks only the row content, `sectionClassName` only the place of the group in the pane. */
/**
 * Owner 2026-11-25: «Шаблон» opened with a crackle — the builder mounted in the middle of the window's open animation and its first render (about
 * 90 ms) dropped frames of it. Its content is mounted once the animation is over (the window stays empty until then) and appears as it is —
 * no animation of its own (owner 2026-11-25: «тряска»).
 * A minimised window stays mounted, so a restore does not wait again.
 */
const clockFormat = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/**
 * Owner 2026-11-25: «иконки подлагивают через какое-то время». The seconds lived in the root desktop, so every second re-rendered every window,
 * shortcut and start button (a 50–60 ms task in dev); an icon animation that met such a tick froze for a few frames. The clock now ticks in its
 * own small component; the desktop re-renders only when the day changes (setToday bails out on the same string).
 */
function TaskbarClock({ onDay }: { onDay: (day: string) => void }) {
  const [clock, setClock] = useState("--:--:--");
  useEffect(() => {
    const tick = () => { const now = new Date(); setClock(clockFormat.format(now)); onDay(localDateKey(now)); };
    tick();
    // Owner 2026-11-22 item 12: a hidden tab shows no clock, so it skips its seconds and catches up in onVisible.
    const clockTimer = window.setInterval(() => { if (!document.hidden) tick(); }, 1000);
    const onVisible = () => { if (document.visibilityState === "visible") tick(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearInterval(clockTimer); document.removeEventListener("visibilitychange", onVisible); };
  }, [onDay]);
  return <time>{clock}</time>;
}

function AfterOpenAnimation({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const motion = document.documentElement.dataset.motion;
    const delay = motion === "off" ? 0 : motion === "reduced" ? WINDOW_FADE_IN_MS : WINDOW_OPEN_MS;
    const timer = window.setTimeout(() => setReady(true), delay);
    return () => window.clearTimeout(timer);
  }, []);
  return ready ? <>{children}</> : <div className="template-pending" aria-busy="true" />;
}

function SettingsCategory({ title, children, className, sectionClassName }: { title: string; children: React.ReactNode; className?: string; sectionClassName?: string }) {
  return <section className={`settings-section${sectionClassName ? ` ${sectionClassName}` : ""}`}><h2>{title}</h2><div className={`setting-options${className ? ` ${className}` : ""}`}>{children}</div></section>;
}

/** Owner 2026-11-22 item 1 (variant A, 26.2-02): what the app is and the links to the policy, at the very bottom of «Настройки» (moved from the system bar).
    Not a settings group: no heading and no row of options. The pages open in a new tab, so the desktop stays as it is. */
function SettingsAbout() {
  return <section className="settings-about" aria-label="О приложении">
    <p><strong>PORTIA</strong> — некоммерческое веб-приложение игрового сообщества: вымышленный архив вирусов, справочник, заявки на доступ и редактор. Вход через Google — только для входа в аккаунт.</p>
    <p className="settings-about-links"><a href="/privacy" target="_blank" rel="noopener noreferrer">Конфиденциальность</a><a href="/terms" target="_blank" rel="noopener noreferrer">Условия</a><a href="mailto:anuargovni@gmail.com">anuargovni@gmail.com</a></p>
  </section>;
}

/** Owner 2026-11-22 item 7 (26.2-02): the two rows that become a 2-3 column grid on a phone; their one-line labels may be cut, so the button keeps the full name in its title. */
const settingRowClass: Record<string, string> = { "Цвет интерфейса": "color-options", "Фон рабочего стола": "wallpaper-options" };

function SettingGroup({ title, values, current, onSelect, children }: { title: string; values: [string, string][]; current: string; onSelect: (value: string) => void; children?: React.ReactNode }) {
  const rowClass = settingRowClass[title];
  return <SettingsCategory title={title} className={rowClass}>{values.map(([value, label]) => <button key={value} type="button" title={rowClass ? label : undefined} className={current === value ? "selected" : ""} aria-pressed={current === value} onClick={() => onSelect(value)}>{title === "Цвет интерфейса" && <i className={`swatch ${value}`} />}<span>{label}</span></button>)}{children}</SettingsCategory>;
}

