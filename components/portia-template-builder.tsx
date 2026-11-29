"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { ClassificationField, DossierTabs, EditorGroup, Field } from "@/components/portia-editor-dossier";
import { CardTabs, cardTabsCopy, useCardTabSelection } from "@/components/portia-editor-card-tabs";
import {
  ActiveFormatContext,
  FloatingTextFormatPanel,
  FormattedTextarea,
  FormatLaunchButton,
  joinFormatTarget,
  type EditorPreviewSurface,
  type FormatTarget,
} from "@/components/portia-editor-rich-text";
import type { DossierTab } from "@/lib/editor-changes";
import { portiaTextKey, type PortiaContent, type RichTextDocument, type Virus } from "@/lib/portia-content";
import { VirusCardBody, type VirusCardSlot } from "@/components/portia-virus-card";
import { ImageFramingEditor } from "@/components/portia-image-framing";
import { imageFramingStyles, type ImageFraming } from "@/lib/image-framing";
import {
  addTemplateMutation,
  editTemplateText,
  editTemplateVirus,
  emptyTemplateDossier,
  hasTemplateDossierContent,
  isLocalTemplateImage,
  removeTemplateMutation,
  setTemplateImage,
  setTemplateImageFraming,
  templateDossierSnapshotKey,
  templateFieldRuns,
  templateLayout,
  templateVirusId,
  type TemplateDossier,
} from "@/lib/portia-template-dossier";
import {
  decodeLocalTemplateImage,
  downloadTemplateBlob,
  emptyTemplateText,
  isTemplatePngTooLargeError,
  mutationCaption,
  photoCaption,
  renderTemplateCardPng,
  templateCardCss,
  templateCardDocument,
  templateCardSvg,
  templateCardVariableNames,
  templateCardWidth,
  templateDefaultTitle,
  templateExportError,
  templateDownloadName,
  templateExportViolations,
  templateImageAccept,
  templateImageOpenError,
  templatePngTooLargeError,
  type TemplateCssRule,
  type TemplateImage,
} from "@/lib/portia-template-export";
import {
  emptyTemplateReport,
  hasTemplateReportContent,
  setReportImage,
  setReportImageFraming,
  templateReportSnapshotKey,
  templateReportTitle,
  type TemplateReport,
} from "@/lib/portia-template-report";
import { TemplateReportDocument, TemplateReportForm, type ReportTab } from "@/components/portia-template-report";
import { templateDossierMissing, templateReportMissing, type TemplateMissingField } from "@/lib/portia-template-required";

type ExportPhase = "idle" | "preparing" | "error" | "too-large" | "done";
// The builder shows the form or the card, never both: the card takes the full width and the form stays compact (D-55).
type BuilderView = "fields" | "preview";
type ExportFormat = "png" | "html";
// Owner 2026-11-29: «Шаблон» has two modes, the virus (the card of «База вирусов») and the research report; each keeps its own draft.
type BuilderMode = "virus" | "report";
type ExportSource = { kind: "virus"; dossier: TemplateDossier } | { kind: "report"; report: TemplateReport };

// The status line must be on screen for a moment even though building the file is instant.
const preparingMinimumMs = 400;

// The editor says "Текст и GIF можно сочетать"; a template is self-contained, so pictures are added as files only (D-24).
const textHint = "Изображения — только файлом.";
// Owner 2026-11-29: every field starts empty; the grey example says how to fill it (never in the file).
const ppuExamples = { health: "Например: 250 HP", speed: "Например: 16 studs", abilities: "Например: Рывок, кислотный плевок" } as const;

type ImageSlot = "infected" | number | "report";
const slotKey = (slot: ImageSlot) => (slot === "infected" || slot === "report" ? slot : `mutation:${slot}`);

const sizeLabel = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} МБ` : `${Math.max(1, Math.round(bytes / 1024))} КБ`);

/**
 * A picture slot in the place and with the markup of the editor's ImageEditorField, but local only: there is no address field,
 * no upload and no GIF (D-24). A refused file shows an error and changes neither the text nor the previous picture.
 */
function TemplateImageField({ label, placement, image, error, busy, onFile, onRemove, onFrame }: {
  label: string;
  placement: "dossier" | "mutation";
  image: TemplateImage | null;
  error: boolean;
  busy: boolean;
  onFile: (file: File | undefined) => void;
  onRemove: () => void;
  onFrame: (framing: ImageFraming | undefined) => void;
}) {
  const titleId = useId();
  const actionId = useId();
  const hint = image ? `Выбрано: ${image.name}, ${image.width}×${image.height}, ${sizeLabel(image.bytes)}.` : null;
  return <div className={`editor-field wide image-editor-field image-placement-${placement}`}>
    <span id={titleId}>{label}</span>
    <label className="editor-dropzone" aria-disabled={busy || undefined} onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; }} onDrop={(event) => { event.preventDefault(); onFile(event.dataTransfer.files?.[0]); }}>
      <input className="sr-only" type="file" accept={templateImageAccept} disabled={busy} aria-labelledby={`${titleId} ${actionId}`} data-testid="template-image-input" onChange={(event) => { onFile(event.target.files?.[0]); event.currentTarget.value = ""; }} />
      <strong id={actionId}>ВЫБРАТЬ ФАЙЛ С КОМПЬЮТЕРА</strong>
      <small>Перетащите · PNG, JPEG, WebP · до 5 МБ</small>
    </label>
    {hint && <small className="editor-media-hint">{hint}</small>}
    {error && <span className="editor-media-error" role="alert">{templateImageOpenError}</span>}
    {image && <figure className={`editor-image-preview ${placement}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a local data URL; next/image cannot optimise it */}
      <img src={image.dataUrl} alt={`Предпросмотр: ${label}`} />
    </figure>}
    {image && <ImageFramingEditor src={image.dataUrl} framing={image.framing} box="tile" label={label} onChange={onFrame} />}
    {image && <button type="button" className="secondary-control" disabled={busy} onClick={onRemove}>Убрать изображение</button>}
  </div>;
}

/* ---------------------------------------------------------------- preview of the card, sections 01-05 */

/**
 * The formatting of every card field, each fragment passed through the model's style filter (colour and background as hex only, size and
 * weight from a short list). The shared card draws these documents exactly as the archive draws the stored ones.
 */
function cardFormattedText(dossier: TemplateDossier): PortiaContent["formattedText"] {
  const { virus } = dossier;
  const formattedText: PortiaContent["formattedText"] = {};
  const put = (key: string, text: string) => { formattedText[key] = { runs: templateFieldRuns(dossier, key, text) }; };
  put(portiaTextKey.virus(templateVirusId, "external"), virus.external);
  put(portiaTextKey.virus(templateVirusId, "ppu-health"), virus.ppu.health);
  put(portiaTextKey.virus(templateVirusId, "ppu-speed"), virus.ppu.speed);
  put(portiaTextKey.virus(templateVirusId, "ppu-abilities"), virus.ppu.abilities);
  put(portiaTextKey.virus(templateVirusId, "physiology"), virus.physiology);
  virus.mutations.forEach((mutation, index) => put(portiaTextKey.mutation(templateVirusId, index), mutation.description));
  return formattedText;
}

/** One picture place of the card, in the archive's markup (figure.subject-media with its caption) but from a local slot only. */
function templateMedia(images: TemplateDossier["images"], slot: VirusCardSlot): ReactNode {
  const image = slot.kind === "infected" ? images.infected : images.mutations[slot.index] ?? null;
  if (!isLocalTemplateImage(image)) {
    // The archive's empty place without its logo: the logo is loaded from the site and a template stays self-contained.
    return <figure className="subject-media media-empty"><div><span>ВИЗУАЛЬНЫЙ МАТЕРИАЛ</span><strong>ОЖИДАЕТ ЗАГРУЗКИ</strong><small>{slot.label}</small></div></figure>;
  }
  const alt = slot.kind === "infected" ? photoCaption : slot.alt.trim() === "" ? mutationCaption : slot.alt;
  const styles = imageFramingStyles(image.framing);
  // Owner 2026-11-25: the archive's picture rule — the whole picture, never enlarged, over its own blurred copy; a chosen part covers the box.
  // Owner 2026-11-29: the blurred copy is an <img> of its own, not the archive's `--subject-blur: url(…)` — a url() in the markup is refused by
  // the file's closed policy, so a template with a photo could not be downloaded.
  return <figure className="subject-media has-blur">
    {/* eslint-disable-next-line @next/next/no-img-element -- a local data URL; next/image cannot optimise it */}
    <img className="template-media-blur" src={image.dataUrl} alt="" aria-hidden="true" />
    <span className={styles.frame ? "portia-image is-loaded is-fill" : "portia-image is-loaded is-fill is-whole"} data-framing={styles.frame ? "true" : undefined} style={styles.frame}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a local data URL; next/image cannot optimise it */}
      <img src={image.dataUrl} alt={alt} width={image.width} height={image.height} style={styles.image} />
    </span>
    <figcaption>{slot.label}</figcaption>
  </figure>;
}

/**
 * The template as the archive's own card (D-55): the same VirusCardBody as the public dossier, fed by the model's draft only. The preview
 * and the hidden frame the files are made from render this one component, so the files cannot differ from what the participant sees.
 */
function TemplateCard({ dossier, label, exporting = false }: { dossier: TemplateDossier; label?: string; exporting?: boolean }) {
  const code = dossier.virus.code.trim();
  return <article className={exporting ? "record-view template-card-preview template-export-card" : "record-view template-card-preview"} aria-label={label}>
    <VirusCardBody
      virus={dossier.virus}
      formattedText={cardFormattedText(dossier)}
      media={(slot) => templateMedia(dossier.images, slot)}
      embedMedia={false}
      emptyText={emptyTemplateText}
      staticRoutes
      footer={["PORTIA / SCIENCE REPORTS", code === "" ? "ШАБЛОН" : `ШАБЛОН ${code}`]}
    />
  </article>;
}

function TemplatePreview({ dossier }: { dossier: TemplateDossier }) {
  return <TemplateCard dossier={dossier} label="Предпросмотр шаблона" />;
}

/** Owner 2026-11-29: the preview of the mode in use — the virus card or the research report. */
function ModePreview({ mode, dossier, report }: { mode: BuilderMode; dossier: TemplateDossier; report: TemplateReport }) {
  return mode === "virus" ? <TemplatePreview dossier={dossier} /> : <TemplateReportDocument report={report} label="Предпросмотр отчёта" />;
}

/* ---------------------------------------------------------------- the card as a file (D-55) */

type CardCapture = Readonly<{ html: string; xhtml: string; css: string; title: string }>;

/** The style rules of the site's own style sheets (same origin only), with the @media / @container wrapper of each; the module keeps the card's. */
function readSiteStyleRules(): TemplateCssRule[] {
  const rules: TemplateCssRule[] = [];
  const visit = (list: CSSRuleList, wrapper: string | undefined) => {
    for (const rule of Array.from(list)) {
      if (rule instanceof CSSStyleRule) {
        rules.push({ selector: rule.selectorText, declarations: rule.style.cssText, ...(wrapper === undefined ? {} : { wrapper }) });
      } else if ("cssRules" in rule) {
        const header = /^(@[a-z-]+[^{]*)\{/i.exec(rule.cssText)?.[1].trim() ?? "";
        if (/^@(?:media|container)\s/i.test(header)) {
          if (wrapper === undefined) visit((rule as CSSGroupingRule).cssRules, header);
        } else if (/^@layer\b/i.test(header)) visit((rule as CSSGroupingRule).cssRules, wrapper);
      }
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      if (sheet.href !== null && new URL(sheet.href, window.location.href).origin !== window.location.origin) continue;
      visit(sheet.cssRules, undefined);
    } catch {
      // A sheet the browser will not let us read is skipped; the card's own rules live in the site's own sheets.
    }
  }
  return rules;
}

/** Takes the card the frame holds: its markup (HTML for the page, XHTML for the PNG), the card's CSS and the computed values of its variables. */
function captureCard(frame: HTMLElement | null, title: string): CardCapture {
  const article = frame?.firstElementChild;
  if (!article) throw new Error("the card was not drawn");
  const rules = readSiteStyleRules();
  const computed = getComputedStyle(document.documentElement);
  const names = new Set([...templateCardVariableNames(rules), "--paper", "--ink", "--doc"]);
  const variables: Record<string, string> = {};
  for (const name of names) variables[name] = computed.getPropertyValue(name);
  return { html: article.outerHTML, xhtml: new XMLSerializer().serializeToString(article), css: templateCardCss(rules, variables), title };
}

/** The height the page really has at the card's width, measured in a hidden frame of the same size (the page's own media queries apply there, not the phone's). */
async function measureCardPage(page: string): Promise<number> {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.inert = true;
  frame.style.cssText = `position:fixed;top:0;left:-12000px;width:${templateCardWidth}px;height:200px;border:0;visibility:hidden;pointer-events:none`;
  const loaded = new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("the page did not load")), 15_000);
    frame.onload = () => { window.clearTimeout(timer); resolve(); };
  });
  frame.srcdoc = page;
  document.body.append(frame);
  try {
    await loaded;
    const doc = frame.contentDocument;
    if (!doc) throw new Error("the page cannot be read");
    await Promise.all(Array.from(doc.images).map((image) => image.decode().catch(() => undefined)));
    // The card itself ends where the file ends; the document's own scroll height can be taller in some engines (an empty tail in the raster).
    const card = doc.body.firstElementChild;
    return Math.ceil(card ? card.getBoundingClientRect().bottom : doc.documentElement.scrollHeight);
  } finally {
    frame.remove();
  }
}

/**
 * Participant-only "Создать шаблон" builder (D-52, D-23, D-24). The form is the site editor's virus card made of the editor's own
 * shared components (tabs, groups, fields, formatted text and the format panel) without the scientist records. The draft is a
 * TemplateDossier kept in React state; every edit goes through the model's functions, so nothing here can reach the site, the
 * archive, an upload or browser storage. The finished work leaves only as a downloaded HTML or PNG file.
 */
export function PortiaTemplateBuilder({ onClose, standalone = false, wide = false }: { onClose: () => void; standalone?: boolean; /** Owner 2026-11-22, item 11: the «Шаблон» window is maximized on a screen of 1000px or wider. */ wide?: boolean }) {
  const [mode, setMode] = useState<BuilderMode>("virus");
  const [report, setReport] = useState<TemplateReport>(() => emptyTemplateReport());
  const [dossier, setDossier] = useState<TemplateDossier>(() => emptyTemplateDossier());
  const [dossierTab, setDossierTab] = useState<DossierTab>("main");
  const cardTabs = useCardTabSelection();
  const [reportTab, setReportTab] = useState<ReportTab>("virus");
  const [view, setView] = useState<BuilderView>("fields");
  const layout = templateLayout({ wide, view });
  const [formatTarget, setFormatTarget] = useState<FormatTarget | null>(null);
  const [formatterOpen, setFormatterOpen] = useState(false);
  const [previewSurface, setPreviewSurface] = useState<EditorPreviewSurface | null>(null);
  const [phase, setPhase] = useState<ExportPhase>("idle");
  const [lastFormat, setLastFormat] = useState<ExportFormat>("html");
  const [exportedKeys, setExportedKeys] = useState<Record<BuilderMode, string | null>>({ virus: null, report: null });
  const [confirmClose, setConfirmClose] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const stayRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  // The draft being exported: while it is set, the hidden frame draws the card the files are made from (D-55).
  const [exportSource, setExportSource] = useState<ExportSource | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const exportingRef = useRef(false);
  const readingRef = useRef(false);
  const [reading, setReading] = useState(false);
  const [imageErrors, setImageErrors] = useState<Record<string, boolean>>({});
  const idPrefix = useId();

  useEffect(() => { headingRef.current?.focus(); }, []);
  useEffect(() => { if (confirmClose) stayRef.current?.focus(); }, [confirmClose]);

  const virus = dossier.virus;
  const virusDirty = hasTemplateDossierContent(dossier) && templateDossierSnapshotKey(dossier) !== exportedKeys.virus;
  const reportDirty = hasTemplateReportContent(report) && templateReportSnapshotKey(report) !== exportedKeys.report;
  // The toolbar speaks of the draft of the mode in use; closing asks while either draft is not downloaded.
  const hasContent = mode === "virus" ? hasTemplateDossierContent(dossier) : hasTemplateReportContent(report);
  const dirty = mode === "virus" ? virusDirty : reportDirty;
  // Owner 2026-11-29: a file leaves only with its mandatory fields filled, a photo included; the list says what is left.
  const missing = mode === "virus" ? templateDossierMissing(dossier) : templateReportMissing(report);
  const ready = hasContent && missing.length === 0;
  // Nothing may be downloaded, replaced, removed or left while a file is being read or built.
  const busy = phase === "preparing" || reading;

  // A new edit makes a previous "done" or "error" status stale, but never clears the typed text.
  const change = (updater: (current: TemplateDossier) => TemplateDossier) => {
    setDossier(updater);
    setPhase((current) => (current === "preparing" ? current : "idle"));
  };
  const changeReport = (updater: (current: TemplateReport) => TemplateReport) => {
    setReport(updater);
    setPhase((current) => (current === "preparing" ? current : "idle"));
  };
  const updateVirus = (update: (next: Virus) => void) => change((current) => editTemplateVirus(current, update));
  const changeText = (key: string, value: string, document: RichTextDocument, apply: (next: TemplateDossier, text: string) => void) =>
    change((current) => editTemplateText(current, key, value, document, apply));

  const activateFormatter = (target: FormatTarget) => setFormatTarget((previous) => joinFormatTarget(previous, target));
  const closeFormatter = () => { setFormatTarget(null); setFormatterOpen(false); };
  // The format panel keeps a target in the tab being hidden; leaving it open could write old text back.
  const selectDossierTab = (id: DossierTab) => {
    if (id === "logs") return;
    setDossierTab(id);
    closeFormatter();
  };
  // The form stays mounted while the card is shown (the draft, the open tab and the typed text are kept); the format panel closes as on a tab change.
  const selectView = (next: BuilderView) => {
    if (next === view) return;
    closeFormatter();
    setView(next);
    requestAnimationFrame(() => toolbarRef.current?.scrollIntoView({ block: "nearest" }));
  };
  // Owner 2026-11-29: a mode change keeps both drafts; the status of the other draft's download does not carry over.
  const selectMode = (next: BuilderMode) => {
    if (next === mode || busy) return;
    closeFormatter();
    setMode(next);
    setPhase("idle");
  };
  const removeMutation = (index: number) => {
    if (busy) return;
    // A delete shifts the later mutations' index keys, so it closes the format panel; the slot errors are tied to those indexes and go with it.
    closeFormatter();
    setImageErrors({});
    change((current) => removeTemplateMutation(current, index));
  };

  const chooseImage = async (slot: ImageSlot, file: File | undefined) => {
    if (!file || exportingRef.current || readingRef.current) return;
    const key = slotKey(slot);
    readingRef.current = true;
    setReading(true);
    setImageErrors((current) => ({ ...current, [key]: false }));
    try {
      const decoded = await decodeLocalTemplateImage(file);
      if (slot === "report") changeReport((current) => setReportImage(current, decoded));
      else change((current) => setTemplateImage(current, slot, decoded));
    } catch {
      // The text and a previously accepted picture stay exactly as they were.
      setImageErrors((current) => ({ ...current, [key]: true }));
    } finally {
      readingRef.current = false;
      setReading(false);
    }
  };

  const removeImage = (slot: ImageSlot) => {
    if (busy) return;
    setImageErrors((current) => ({ ...current, [slotKey(slot)]: false }));
    if (slot === "report") changeReport((current) => setReportImage(current, null));
    else change((current) => setTemplateImage(current, slot, null));
  };

  const runExport = async (format: ExportFormat) => {
    if (exportingRef.current || readingRef.current || !ready) return;
    exportingRef.current = true;
    // The file is built from this snapshot, so edits made while it is being prepared never mix versions.
    const snapshot: ExportSource = mode === "virus" ? { kind: "virus", dossier } : { kind: "report", report };
    const snapshotKey = snapshot.kind === "virus" ? templateDossierSnapshotKey(snapshot.dossier) : templateReportSnapshotKey(snapshot.report);
    // The virus file is named after the virus (OWN-12), the report after its title «Отчёт об исследовании №…».
    const fileName = snapshot.kind === "virus" ? snapshot.dossier.virus.name : templateReportTitle(snapshot.report);
    setLastFormat(format);
    setPhase("preparing");
    setConfirmClose(false);
    const minimumShown = new Promise<void>((resolve) => window.setTimeout(resolve, preparingMinimumMs));
    // A file that breaks the closed policy is never downloaded; the draft stays as it is.
    const ensureClean = (text: string, mode: "html" | "svg") => {
      if (templateExportViolations(text, mode).length > 0) throw new Error(templateExportError);
    };
    try {
      let card: CardCapture;
      try {
        flushSync(() => setExportSource(snapshot));
        card = captureCard(frameRef.current, fileName.trim() === "" ? templateDefaultTitle : fileName.trim());
      } finally {
        setExportSource(null);
      }
      const page = templateCardDocument(card.html, card.css, card.title);
      ensureClean(page, "html");
      let content: string | Blob = page;
      if (format === "png") {
        const height = await measureCardPage(page);
        const svg = templateCardSvg(card.xhtml, card.css, templateCardWidth, height);
        ensureClean(svg, "svg");
        content = await renderTemplateCardPng(svg, height);
      }
      await minimumShown;
      // D-61: downloadTemplateBlob throws only before the browser has the file; once it returns the file is handed over, so "done" is
      // set whatever the cleanup after the click did, and the error below can only mean that no file was passed.
      downloadTemplateBlob(content, templateDownloadName(fileName, format));
      setExportedKeys((current) => ({ ...current, [snapshot.kind]: snapshotKey }));
      setPhase("done");
    } catch (error) {
      // A failure also waits out the minimum, so the status is never skipped and the result is announced after it.
      await minimumShown;
      setPhase(isTemplatePngTooLargeError(error) ? "too-large" : "error");
    } finally {
      exportingRef.current = false;
    }
  };

  // The confirmation is modal inside this view: Tab and Shift+Tab cycle over its two buttons and leaving it puts the focus back on the control that opened it.
  const dismissConfirm = () => {
    setConfirmClose(false);
    requestAnimationFrame(() => (backRef.current ?? headingRef.current)?.focus());
  };
  const trapConfirmTab = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Tab") return;
    const buttons = Array.from(confirmRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? []);
    if (buttons.length === 0) return;
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !buttons.includes(active as HTMLElement))) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (active === last || !buttons.includes(active as HTMLElement))) { event.preventDefault(); first.focus(); }
  };

  const requestClose = () => {
    if (busy) return;
    if (virusDirty || reportDirty) {
      closeFormatter();
      setConfirmClose(true);
    } else onClose();
  };

  // Owner 2026-11-29: an item of «Нужно заполнить» opens its field — the form view, the field's tab, then the focus on the field itself.
  const openMissing = (item: TemplateMissingField) => {
    closeFormatter();
    if (mode === "virus") setDossierTab(item.tab as DossierTab);
    else setReportTab(item.tab as ReportTab);
    if (layout.showViewToggle) setView("fields");
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const form = toolbarRef.current?.parentElement?.querySelector(mode === "virus" ? ".virus-editor-form" : ".report-editor-form");
      const field = Array.from(form?.querySelectorAll<HTMLElement>(".editor-field") ?? []).find((element) => element.querySelector("span")?.textContent?.trim() === item.field);
      if (!field) return;
      field.scrollIntoView({ block: "center" });
      field.querySelector<HTMLElement>("input, select, textarea, [contenteditable=\"true\"], button")?.focus({ preventScroll: true });
    }));
  };
  const requiredHint = "Заполните обязательные поля.";
  const status = busy
    ? "Готовим файл…"
    : phase === "done" ? "Файл скачан на устройство." : "";

  return <div
    className={`template-builder promotion-app${standalone ? " is-standalone" : ""}${wide ? " is-wide" : ""}`}
    onKeyDown={(event) => { if (event.key === "Escape" && confirmClose) { event.stopPropagation(); dismissConfirm(); } }}
  >
    <div className="template-shell">
      <header className="template-header">
        <div>
          <span className="promotion-eyebrow">{standalone ? "ШАБЛОН // ДОСЬЕ" : "ПОВЫШЕНИЕ // ЗАДАНИЕ"}</span>
          <h1 ref={headingRef} tabIndex={-1}>Шаблон досье</h1>
        </div>
        {/* Owner 2026-11-18: the standalone app has no «Закрыть шаблон» button; its window closes with the cross. */}
        {!standalone && <button ref={backRef} type="button" className="promotion-action template-back" onClick={requestClose} disabled={busy}>Вернуться к повышению</button>}
      </header>
      <p className="template-note">Скачайте файл и отправьте проверяющему вне сайта.</p>

      {confirmClose && <section ref={confirmRef} onKeyDown={trapConfirmTab} className="template-confirm" role="alertdialog" aria-modal="true" aria-labelledby={`${idPrefix}-confirm-title`} aria-describedby={`${idPrefix}-confirm-text`}>
        <strong id={`${idPrefix}-confirm-title`}>Черновик ещё не скачан</strong>
        <p id={`${idPrefix}-confirm-text`}>{standalone ? "Если закрыть сейчас, набранное будет потеряно." : "Если вернуться сейчас, набранное будет потеряно."}</p>
        <div className="template-confirm-actions">
          <button ref={stayRef} type="button" className="promotion-action" onClick={dismissConfirm}>Остаться и скачать</button>
          <button type="button" className="promotion-action template-discard" onClick={onClose}>{standalone ? "Закрыть без скачивания" : "Вернуться без скачивания"}</button>
        </div>
      </section>}

      <ActiveFormatContext.Provider value={{ key: formatTarget?.key ?? null, surface: previewSurface, phonePanelOpen: formatterOpen && window.matchMedia("(max-width: 900px)").matches }}>
      <div className="template-grid" inert={confirmClose || undefined}>
        <div ref={toolbarRef} className="template-toolbar">
          {/* Owner 2026-11-29: the two modes of «Шаблон», words of the in-window tabs like «Вид». */}
          <div className="template-view template-mode" role="group" aria-labelledby={`${idPrefix}-mode`}>
            <span id={`${idPrefix}-mode`}>Режим</span>
            <button type="button" aria-pressed={mode === "virus"} disabled={busy} onClick={() => selectMode("virus")}>Вирус</button>
            <button type="button" aria-pressed={mode === "report"} disabled={busy} onClick={() => selectMode("report")}>Отчёт об исследовании</button>
          </div>
          {layout.showViewToggle && <div className="template-view" role="group" aria-labelledby={`${idPrefix}-view`}>
            <span id={`${idPrefix}-view`}>Вид</span>
            <button type="button" aria-pressed={view === "fields"} onClick={() => selectView("fields")}>Поля</button>
            <button type="button" aria-pressed={view === "preview"} onClick={() => selectView("preview")}>Предпросмотр</button>
          </div>}
          <div className="template-actions">
            <button type="button" className="promotion-action" disabled={!ready || busy} title={ready ? undefined : requiredHint} aria-describedby={`${idPrefix}-hint`} onClick={() => { void runExport("png"); }}>Скачать PNG</button>
            <button type="button" className="promotion-action" disabled={!ready || busy} title={ready ? undefined : requiredHint} aria-describedby={`${idPrefix}-hint`} onClick={() => { void runExport("html"); }}>Скачать HTML</button>
            {phase === "error" && <button type="button" className="promotion-action" disabled={busy} onClick={() => { void runExport(lastFormat); }}>Повторить скачивание</button>}
          </div>
          {missing.length === 0
            ? <p id={`${idPrefix}-hint`} className="template-hint">{dirty ? "Текущий черновик ещё не скачан." : "Текущий черновик уже скачан."}</p>
            : <p id={`${idPrefix}-hint`} className="template-required">
              <span>Нужно заполнить:</span>{" "}
              {missing.map((item, index) => <span key={item.id}><button type="button" className="template-required-item" onClick={() => openMissing(item)}>{item.label}</button>{index < missing.length - 1 ? ", " : ""}</span>)}
            </p>}
          <p className="template-status" role="status" aria-live="polite">{status}</p>
          {phase === "error" && <p className="promotion-error" role="alert">{templateExportError}</p>}
          {phase === "too-large" && <p className="promotion-error" role="alert">{templatePngTooLargeError}</p>}
        </div>
        <div className="template-form" aria-label="Поля шаблона" role="group" hidden={!layout.showForm}>
          <FormatLaunchButton target={formatTarget} open={formatterOpen} onToggle={() => setFormatterOpen((current) => !current)} />

          <div className="editor-form virus-editor-form" hidden={mode !== "virus"}>
            <DossierTabs active={dossierTab} changed={[]} onSelect={selectDossierTab} tabs={["main", "text", "mutations"]} />
            {dossierTab === "main" && <EditorGroup title="Основные данные">
              <Field label="Название"><input value={virus.name} maxLength={120} autoComplete="off" onChange={(event) => updateVirus((next) => { next.name = event.target.value; })} /></Field>
              <Field label="Код"><input value={virus.code} maxLength={40} autoComplete="off" placeholder="Например: VX-07" onChange={(event) => updateVirus((next) => { next.code = event.target.value; })} /></Field>
              <Field label="Статус"><input value={virus.status} maxLength={80} autoComplete="off" placeholder="Например: Изучается" onChange={(event) => updateVirus((next) => { next.status = event.target.value; })} /></Field>
              <TemplateImageField label="Фото после заражения" placement="dossier" image={dossier.images.infected} error={imageErrors.infected === true} busy={busy} onFile={(file) => { void chooseImage("infected", file); }} onRemove={() => removeImage("infected")} onFrame={(framing) => change((current) => setTemplateImageFraming(current, "infected", framing))} />
            </EditorGroup>}

            {dossierTab === "text" && <EditorGroup title="Описание">
              <FormattedTextarea area="lead" label="Внешние характеристики" placeholder="Например: Серо-зелёная слизь, светится в темноте" value={virus.external} document={dossier.formattedText[portiaTextKey.virus(templateVirusId, "external")]} formatKey={portiaTextKey.virus(templateVirusId, "external")} hint={textHint} onActivate={activateFormatter} onChange={(value, document) => changeText(portiaTextKey.virus(templateVirusId, "external"), value, document, (next, text) => { next.virus.external = text; })} />
              <FormattedTextarea area="lead" label="Физиологические характеристики" placeholder="Например: Встраивается в нервную ткань носителя" value={virus.physiology} document={dossier.formattedText[portiaTextKey.virus(templateVirusId, "physiology")]} formatKey={portiaTextKey.virus(templateVirusId, "physiology")} hint={textHint} onActivate={activateFormatter} onChange={(value, document) => changeText(portiaTextKey.virus(templateVirusId, "physiology"), value, document, (next, text) => { next.virus.physiology = text; })} />
            </EditorGroup>}

            {dossierTab === "text" && <EditorGroup title="Характеристики PPU">
              {(["health", "speed", "abilities"] as const).map((key) => (
                <FormattedTextarea area="metric" key={key} label={{ health: "Здоровье", speed: "Скорость", abilities: "Способности" }[key]} placeholder={ppuExamples[key]} value={virus.ppu[key]} document={dossier.formattedText[portiaTextKey.virus(templateVirusId, `ppu-${key}`)]} formatKey={portiaTextKey.virus(templateVirusId, `ppu-${key}`)} hint={textHint} onActivate={activateFormatter} onChange={(value, document) => changeText(portiaTextKey.virus(templateVirusId, `ppu-${key}`), value, document, (next, text) => { next.virus.ppu[key] = text; })} />
              ))}
            </EditorGroup>}

            {dossierTab === "main" && <EditorGroup title="Классификация">
              {([
                ["danger", "Общий уровень опасности"], ["spread", "Распространение"], ["escapeRisk", "Угроза и риск побега"],
                ["transmission", "Способ распространения"], ["mind", "Разум"], ["appearance", "Вид / внешность"], ["behavior", "Поведение"],
              ] as [keyof Virus["classification"], string][]).map(([key, label]) => (
                <ClassificationField key={key} label={label} classificationKey={key} value={virus.classification[key]} emptyLabel="— выберите —" onChange={(value) => updateVirus((next) => { next.classification[key] = value; })} />
              ))}
            </EditorGroup>}

            {dossierTab === "mutations" && <EditorGroup title="Мутации" stack>
              <CardTabs label={cardTabsCopy.mutations} items={virus.mutations.map((mutation, index) => ({ id: String(index), title: mutation.name }))} activeId={cardTabs.active("template:mutations", Object.keys(virus.mutations))} onSelect={(id) => { closeFormatter(); cardTabs.select("template:mutations", id); }}
                add={{ onAdd: () => { closeFormatter(); change(addTemplateMutation); }, disabled: false, label: cardTabsCopy.addMutation }} />
              {virus.mutations.map((mutation, index) => String(index) === cardTabs.active("template:mutations", Object.keys(virus.mutations)) && (
                <div className="nested-editor-card" key={index}>
                  <div className="nested-editor-head"><strong>МУТАЦИЯ {String(index + 1).padStart(2, "0")}</strong><button type="button" disabled={busy} onClick={() => removeMutation(index)}>Удалить</button></div>
                  <Field label="Название"><input value={mutation.name} maxLength={120} autoComplete="off" placeholder="Например: Кислотная железа" onChange={(event) => updateVirus((next) => { const item = next.mutations[index]; if (item) item.name = event.target.value; })} /></Field>
                  <FormattedTextarea area="mutation" label="Описание" placeholder="Например: Выделяет кислоту при угрозе" value={mutation.description} document={dossier.formattedText[portiaTextKey.mutation(templateVirusId, index)]} formatKey={portiaTextKey.mutation(templateVirusId, index)} hint={textHint} onActivate={activateFormatter} onChange={(value, document) => changeText(portiaTextKey.mutation(templateVirusId, index), value, document, (next, text) => { const item = next.virus.mutations[index]; if (item) item.description = text; })} />
                  <TemplateImageField label="Изображение мутации" placement="mutation" image={dossier.images.mutations[index] ?? null} error={imageErrors[slotKey(index)] === true} busy={busy} onFile={(file) => { void chooseImage(index, file); }} onRemove={() => removeImage(index)} onFrame={(framing) => change((current) => setTemplateImageFraming(current, index, framing))} />
                </div>
              ))}
            </EditorGroup>}
          </div>

          {/* Owner 2026-11-29: the report's form stays mounted beside the virus form, so a mode change keeps its open section too. */}
          <TemplateReportForm report={report} busy={busy} hidden={mode !== "report"} tab={reportTab} onTab={setReportTab} onChange={changeReport}
            photo={<TemplateImageField label="Фото к РП-отчёту" placement="dossier" image={report.rpImage} error={imageErrors.report === true} busy={busy} onFile={(file) => { void chooseImage("report", file); }} onRemove={() => removeImage("report")} onFrame={(framing) => changeReport((current) => setReportImageFraming(current, framing))} />} />
        </div>
        {wide ? <div className="template-wide-pane"><ModePreview mode={mode} dossier={dossier} report={report} /></div> : layout.showPreview && <ModePreview mode={mode} dossier={dossier} report={report} />}
      </div>
      </ActiveFormatContext.Provider>
      {formatterOpen && formatTarget && createPortal(<FloatingTextFormatPanel key={formatTarget.key} target={formatTarget} previewSurface={previewSurface} onPreviewSurface={setPreviewSurface} onUpdate={setFormatTarget} onBatch={(_id, run) => run()} onClose={() => setFormatterOpen(false)} positionStorageKey={null} />, document.getElementById("desktop") ?? document.body)}
    </div>
    {exportSource && <div ref={frameRef} className="template-export-frame" aria-hidden="true" inert>
      {exportSource.kind === "virus" ? <TemplateCard dossier={exportSource.dossier} exporting /> : <TemplateReportDocument report={exportSource.report} exporting />}
    </div>}
  </div>;
}
