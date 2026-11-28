import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { classificationOptions } from "./portia-content.ts";
import {
  addReportDialogueLine,
  editTemplateReport,
  emptyTemplateReport,
  hasTemplateReportContent,
  normalizeTemplateReport,
  removeReportDialogueLine,
  reportClassFields,
  reportClassLevel,
  reportDialogueMax,
  reportDialogueShown,
  reportLongTextMax,
  reportShortTextMax,
  reportStampLabel,
  setReportImage,
  setReportImageFraming,
  templateReportOptional,
  templateReportSnapshotKey,
  templateReportTitle,
} from "./portia-template-report.ts";
import { templateCardCss, templateCardDocument, templateDownloadName, templateExportViolations, type TemplateCssRule, type TemplateImage } from "./portia-template-export.ts";

// Owner 2026-11-29: «Шаблон» has a second mode, «Отчёт об исследовании». These tests read the model, the sources and the style sheet; nothing renders.

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (relative: string) => readFileSync(path.join(here, "..", relative), "utf8").replace(/\r\n/g, "\n");
const tinyPng: TemplateImage = Object.freeze({ name: "a.png", mime: "image/png", dataUrl: "data:image/png;base64,iVBORw0KGgo=", width: 40, height: 20, bytes: 8 });

/* ---------------------------------------------------------------- the model */

test("a new report is empty: the stamp «КОНФИДЕНЦИАЛЬНО», the first class of each list, no answer, no dialogue, no picture", () => {
  const report = emptyTemplateReport();
  assert.equal(report.stamp, "confidential");
  assert.equal(reportStampLabel(report.stamp), "КОНФИДЕНЦИАЛЬНО");
  assert.equal(report.preliminaryClass, "Гефест");
  assert.equal(report.finalClass, "Гефест");
  assert.equal(report.infectionThreat, "Номос");
  assert.equal(report.escapeThreat, "Предупреждение");
  assert.equal(report.bioweapon, "");
  assert.deepEqual(report.dialogue, []);
  assert.equal(report.rpImage, null);
  assert.equal(hasTemplateReportContent(report), false);
  // The owner: no name of the author and no dates in the report.
  for (const gone of ["date", "createdAt", "testDate", "executor", "author"]) assert.ok(!(gone in report), gone);
});

test("the class fields take the lists of «База вирусов»: danger for both assessments, spread for infection, escape risk for escape", () => {
  assert.deepEqual(reportClassFields, { preliminaryClass: "danger", finalClass: "danger", infectionThreat: "spread", escapeThreat: "escapeRisk" });
  for (const axis of ["danger", "spread", "escapeRisk"] as const) {
    for (const option of classificationOptions[axis]) assert.equal(reportClassLevel(axis, option.value), option.level, `${axis} ${option.value}`);
  }
  assert.equal(reportClassLevel("danger", "Номос"), undefined, "a value of another axis has no level here");
});

test("normalizeTemplateReport puts any value into the report shape", () => {
  assert.deepEqual(normalizeTemplateReport(null), emptyTemplateReport());
  assert.deepEqual(normalizeTemplateReport([1, 2]), emptyTemplateReport());
  const report = normalizeTemplateReport({
    number: "12\n34",
    stamp: "top-secret",
    virusNames: 42,
    progress: "строка 1\r\nстрока 2\u0000",
    preliminaryClass: "Апейрон",
    finalClass: "Номос",
    infectionThreat: "Тезей",
    escapeThreat: "<b>",
    bioweapon: true,
    rpImage: { ...tinyPng, dataUrl: "https://example.com/a.png" },
    dialogue: [{ speaker: "Д-р Кейн", text: "Начинаем." }, "x", { speaker: 1, text: ["a"] }],
    extra: "dropped",
  });
  assert.equal(report.number, "12 34", "a short field is one line");
  assert.equal(report.stamp, "confidential", "an unknown stamp falls back");
  assert.equal(report.virusNames, "", "a non-string is empty");
  assert.equal(report.progress, "строка 1\nстрока 2", "a long field keeps its lines and loses control characters");
  assert.equal(report.preliminaryClass, "Апейрон");
  assert.equal(report.finalClass, "Гефест", "a value of another axis falls back");
  assert.equal(report.infectionThreat, "Тезей");
  assert.equal(report.escapeThreat, "Предупреждение");
  assert.equal(report.bioweapon, "");
  assert.equal(report.rpImage, null, "only a local data URL is a picture");
  assert.deepEqual(report.dialogue, [{ speaker: "Д-р Кейн", text: "Начинаем." }, { speaker: "", text: "" }, { speaker: "", text: "" }]);
  assert.ok(!("extra" in report));
  assert.equal(normalizeTemplateReport({ stamp: "secret", bioweapon: "yes" }).stamp, "secret");
  assert.equal(normalizeTemplateReport({ bioweapon: "no" }).bioweapon, "no");
});

test("texts are cut at their limits and the dialogue at 80 lines", () => {
  const long = "я".repeat(reportLongTextMax + 50);
  const report = normalizeTemplateReport({ subjectId: "E".repeat(500), summary: long, dialogue: Array.from({ length: 200 }, () => ({ speaker: "А", text: "Б" })) });
  assert.equal(report.subjectId.length, reportShortTextMax);
  assert.equal(Array.from(report.summary).length, reportLongTextMax);
  assert.equal(report.dialogue.length, reportDialogueMax);
  assert.equal(addReportDialogueLine(report), report, "no line beyond the limit");
});

test("edits work on a copy and return a normalised report", () => {
  const start = emptyTemplateReport();
  const next = editTemplateReport(start, (draft) => { draft.subjectName = "Субъект 7"; draft.finalClass = "Протей"; draft.escapeThreat = "Неизвестно"; });
  assert.equal(start.subjectName, "", "the old draft is untouched");
  assert.equal(next.subjectName, "Субъект 7");
  assert.equal(next.finalClass, "Протей");
  assert.equal(next.escapeThreat, "Предупреждение", "an invented class is refused");
  assert.equal(hasTemplateReportContent(next), true);
  assert.equal(hasTemplateReportContent(editTemplateReport(start, (draft) => { draft.stamp = "secret"; })), true, "a changed stamp is content");
  assert.equal(hasTemplateReportContent(editTemplateReport(start, (draft) => { draft.bioweapon = "no"; })), true, "an answer is content");
  assert.equal(hasTemplateReportContent(editTemplateReport(start, (draft) => { draft.summary = "   \n "; })), false, "blank text is not");
});

test("dialogue lines are added and removed by position; a wrong index changes nothing", () => {
  let report = addReportDialogueLine(addReportDialogueLine(emptyTemplateReport()));
  report = editTemplateReport(report, (draft) => { draft.dialogue[0] = { speaker: "Д-р Ли", text: "Пульс?" }; draft.dialogue[1] = { speaker: "Д-р Кейн", text: "Норма." }; });
  assert.equal(removeReportDialogueLine(report, 5), report);
  assert.equal(removeReportDialogueLine(report, -1), report);
  assert.deepEqual(removeReportDialogueLine(report, 0).dialogue, [{ speaker: "Д-р Кейн", text: "Норма." }]);
  assert.equal(hasTemplateReportContent(addReportDialogueLine(emptyTemplateReport())), true, "a line, even empty, is a change to keep");
});

test("the РП picture accepts only a local raster, a replacement drops the old crop", () => {
  const empty = emptyTemplateReport();
  assert.equal(setReportImage(empty, { ...tinyPng, dataUrl: "javascript:alert(1)" }), empty);
  assert.equal(setReportImageFraming(empty, { x: 10, y: 10, zoom: 120 }), empty, "nothing to crop");
  const withImage = setReportImage(empty, tinyPng);
  assert.equal(withImage.rpImage?.dataUrl, tinyPng.dataUrl);
  const framed = setReportImageFraming(withImage, { x: 10, y: 20, zoom: 150 });
  assert.ok(framed.rpImage?.framing, "the crop is kept");
  assert.equal(setReportImage(framed, tinyPng).rpImage?.framing, undefined);
  assert.equal(setReportImage(framed, null).rpImage, null);
  assert.equal(hasTemplateReportContent(withImage), true);
});

test("the snapshot key changes with every text, choice, line and picture", () => {
  const base = emptyTemplateReport();
  const key = templateReportSnapshotKey(base);
  assert.equal(templateReportSnapshotKey(emptyTemplateReport()), key, "stable");
  const variants = [
    editTemplateReport(base, (draft) => { draft.progress = "x"; }),
    editTemplateReport(base, (draft) => { draft.stamp = "public"; }),
    editTemplateReport(base, (draft) => { draft.infectionThreat = "Абраксас"; }),
    editTemplateReport(base, (draft) => { draft.bioweapon = "yes"; }),
    addReportDialogueLine(base),
    setReportImage(base, tinyPng),
  ];
  const keys = new Set([key, ...variants.map(templateReportSnapshotKey)]);
  assert.equal(keys.size, variants.length + 1);
});

/* ---------------------------------------------------------------- what the document shows */

test("the four sections are always there; the number, «РП-отчёт» and «Сводка разговоров» only when filled", () => {
  const empty = emptyTemplateReport();
  assert.deepEqual(templateReportOptional(empty), { number: false, rp: false, dialogue: false });
  const blankLines = editTemplateReport(addReportDialogueLine(empty), (draft) => { draft.dialogue[0] = { speaker: "  ", text: "\n" }; draft.rpReport = "   "; draft.number = " "; });
  assert.deepEqual(templateReportOptional(blankLines), { number: false, rp: false, dialogue: false }, "blank optional parts are left out");
  assert.deepEqual(reportDialogueShown(blankLines), []);
  const full = editTemplateReport(addReportDialogueLine(empty), (draft) => { draft.number = "17"; draft.rpReport = "Ход РП"; draft.dialogue[0] = { speaker: " Д-р Ли ", text: "Начнём. " }; });
  assert.deepEqual(templateReportOptional(full), { number: true, rp: true, dialogue: true });
  assert.deepEqual(reportDialogueShown(full), [{ speaker: "Д-р Ли", text: "Начнём." }]);
  assert.equal(templateReportOptional(setReportImage(empty, tinyPng)).rp, true, "a picture alone makes the РП part");
});

test("the title and the file name come from the optional number", () => {
  assert.equal(templateReportTitle(emptyTemplateReport()), "Отчёт об исследовании");
  const numbered = editTemplateReport(emptyTemplateReport(), (draft) => { draft.number = " 0451 "; });
  assert.equal(templateReportTitle(numbered), "Отчёт об исследовании №0451");
  assert.equal(templateDownloadName(templateReportTitle(numbered), "png"), "Отчёт об исследовании №0451.png");
  const tricky = editTemplateReport(emptyTemplateReport(), (draft) => { draft.number = "../../a:b"; });
  assert.equal(templateDownloadName(templateReportTitle(tricky), "html"), "Отчёт об исследовании №....ab.html");
});

/* ---------------------------------------------------------------- the file */

/** The rules of app/portia.css whose selectors name the report's parts (top level and @container), as a browser reports them. */
function reportRules(): TemplateCssRule[] {
  const css = read("app/portia.css");
  const rules: TemplateCssRule[] = [];
  for (const match of css.matchAll(/^(\.(?:template-report|report-)[^{\n]*)\{([^}]*)\}/gm)) rules.push({ selector: match[1].trim(), declarations: match[2].trim() });
  const container = /@container \(max-width: 640px\) \{\n([\s\S]*?)\n\}/.exec(css.slice(css.indexOf(".report-stamp")));
  assert.ok(container, "the report's narrow rules are in an @container block");
  for (const match of container[1].matchAll(/^\s*([^{\n]+)\{([^}]*)\}/gm)) rules.push({ selector: match[1].trim(), declarations: match[2].trim(), wrapper: "@container (max-width: 640px)" });
  return rules;
}

test("every rule of the report's document reaches the file; the form's rules do not", () => {
  const rules = reportRules();
  const css = templateCardCss(rules, {});
  for (const selector of [".report-stamp", ".report-stamp.is-secret", ".report-fields", ".report-cell.is-wide", ".report-cell span,.report-label", ".report-pair", ".report-summary", ".report-rp.has-photo", ".report-dialogue", ".report-line strong", ".template-report .record-header h2"]) {
    assert.ok(css.includes(`${selector}{`), `${selector} is in the file`);
  }
  assert.ok(css.includes("@container (max-width: 640px){.report-fields,.report-pair,.report-rp.has-photo{grid-template-columns:minmax(0, 1fr)}}"));
  // Owner 2026-11-29: the document has no contents plate any more.
  assert.ok(!read("app/portia.css").includes(".report-contents"), "no contents plate");
  for (const formOnly of [".report-choice", ".report-dialogue-row", ".report-add-line", ".report-textarea"]) assert.ok(!css.includes(formOnly), `${formOnly} stays on the site`);
});

test("a report page in the shape the document draws passes the closed policy; an outside address in it is caught", () => {
  const markup = `<article class="record-view template-card-preview template-report template-export-card"><div class="record-body"><header class="record-header"><div><span class="record-code">ОТЧЁТ ОБ ИССЛЕДОВАНИИ №7</span><h2>Информационный документ</h2></div><div class="report-stamp is-secret">СЕКРЕТНО</div></header><div class="record-document"><section class="dossier-section report-section"><div class="section-kicker"><span>1.1</span>ИНФОРМАЦИЯ О ВИРУСЕ</div><div class="report-fields"><div class="class-cell danger level-1"><span>Предварительная оценка</span><strong><svg viewBox="0 0 24 24" class="class-badge"><path d="M1 1h2"></path></svg>Гефест</strong><small>УРОВЕНЬ 1</small></div></div><p class="lead-copy report-copy">см. https://example.com</p></section><figure class="subject-media report-photo"><span class="portia-image is-loaded is-fill"><img src="data:image/png;base64,iVBORw0KGgo=" alt="Фото к РП-отчёту" width="40" height="20"></span></figure></div></div></article>`;
  const page = templateCardDocument(markup, templateCardCss(reportRules(), {}), "Отчёт об исследовании №7");
  assert.deepEqual(templateExportViolations(page, "html"), [], "a typed address is neutralised as text");
  assert.ok(page.includes("<title>Отчёт об исследовании №7</title>"));
  assert.deepEqual(templateExportViolations(page.replace("data:image/png;base64,iVBORw0KGgo=", "https://example.com/a.png"), "html").length > 0, true);
});

/* ---------------------------------------------------------------- the sources */

test("the report component draws the optional parts only when filled, uses the editor's fields and the virus card's class cells", () => {
  const source = read("components/portia-template-report.tsx");
  assert.match(source, /import \{ ClassificationField, EditorGroup, Field \} from "@\/components\/portia-editor-dossier";/);
  assert.match(source, /import \{ classificationIconFor, PortiaIcon \} from "@\/components\/portia-icons";/);
  assert.match(source, /\{optional\.rp && <ReportSection index="4\.2"/);
  assert.match(source, /\{optional\.dialogue && <ReportSection index="4\.3"/);
  // Owner 2026-11-29: the compact header — the title and its kind in one line, the number only when given.
  assert.match(source, /<h2>Отчёт об исследовании<span className="report-kind"><span className="report-dot"> · <\/span>Информационный документ<\/span><\/h2>\{optional\.number && <span className="record-code report-number">№\{number\}<\/span>\}/);
  for (const index of ["1.1", "2.1", "3.1", "4.1"]) assert.ok(source.includes(`<ReportSection index="${index}"`), index);
  assert.match(source, /className=\{`class-cell \$\{tone\}\$\{level \? ` level-\$\{level\}` : ""\}`\}/, "the class cell of the virus card");
  assert.match(source, /`record-view template-card-preview template-report/, "the archive's paper card");
  assert.doesNotMatch(source, /\b(?:fetch|localStorage|sessionStorage|indexedDB|XMLHttpRequest|WebSocket)\b/);
  assert.doesNotMatch(source, /Дата|Исполнительное лицо/, "no dates and no executor");
});

test("the builder: a «Режим» switch, both drafts kept, the export frame draws the mode being downloaded", () => {
  const builder = read("components/portia-template-builder.tsx");
  assert.match(builder, /<div className="template-view template-mode" role="group"/);
  assert.match(builder, /aria-pressed=\{mode === "virus"\}[^\n]*>Вирус</);
  assert.match(builder, /aria-pressed=\{mode === "report"\}[^\n]*>Отчёт об исследовании</);
  assert.match(builder, /const \[report, setReport\] = useState<TemplateReport>\(\(\) => emptyTemplateReport\(\)\);/);
  assert.match(builder, /<div className="editor-form virus-editor-form" hidden=\{mode !== "virus"\}>/, "the virus form stays mounted");
  assert.match(builder, /<TemplateReportForm report=\{report\} busy=\{busy\} hidden=\{mode !== "report"\}/, "the report form stays mounted");
  assert.match(builder, /exportSource\.kind === "virus" \? <TemplateCard dossier=\{exportSource\.dossier\} exporting \/> : <TemplateReportDocument report=\{exportSource\.report\} exporting \/>/);
  assert.match(builder, /if \(virusDirty \|\| reportDirty\) \{/, "closing asks while either draft is not downloaded");
});
