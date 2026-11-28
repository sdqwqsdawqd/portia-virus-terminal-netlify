/**
 * The research report of «Шаблон» (owner 2026-11-29): the second mode of the app, beside the virus template. A local draft only,
 * like the TemplateDossier: a pure value, every edit returns a new normalised object, nothing reaches a server or browser storage.
 *
 * The owner's document «Отчет об исследовании», cut to what the app needs: no creation date, no executor and no test date (the owner:
 * «имя и дату заполнять не нужно»); the report number is optional. The class fields take the values of «База вирусов» and of the virus
 * template (`classificationOptions` of lib/portia-content.ts): the danger class (Гефест…), the spread (Номос…) and the escape risk (Предупреждение…).
 */
import { classificationOptions } from "./portia-content.ts";
import { isLocalTemplateImage } from "./portia-template-dossier.ts";
import type { TemplateImage } from "./portia-template-export.ts";
import { normalizeImageFraming, type ImageFraming } from "./image-framing.ts";

/** The confidentiality stamp of the report; one of three. */
export const reportStamps = [
  { value: "public", label: "ПУБЛИЧНО" },
  { value: "confidential", label: "КОНФИДЕНЦИАЛЬНО" },
  { value: "secret", label: "СЕКРЕТНО" },
] as const;
export type ReportStamp = (typeof reportStamps)[number]["value"];

/** The three classification axes a report uses, each with the same list as the virus card. */
export type ReportClassAxis = "danger" | "spread" | "escapeRisk";

/** «Можно ли использовать как биооружие»: not answered, yes or no. */
export type ReportAnswer = "" | "yes" | "no";

export type ReportDialogueLine = { speaker: string; text: string };

export type TemplateReport = {
  number: string;
  stamp: ReportStamp;
  // 1.1 Информация о вирусе
  virusNames: string;
  virusExternal: string;
  preliminaryClass: string;
  // 2.1 Информация о тесте
  subjectName: string;
  subjectId: string;
  subjectPhysical: string;
  subjectMental: string;
  // 3.1 Отчет о тестировании
  progress: string;
  // 4.1 Заключение тестирования
  finalClass: string;
  infectionThreat: string;
  escapeThreat: string;
  usageDanger: string;
  virusDescription: string;
  bodyEffect: string;
  threats: string;
  pathogens: string;
  bioweapon: ReportAnswer;
  summary: string;
  // Optional parts, left out of the file when empty.
  rpReport: string;
  rpImage: TemplateImage | null;
  dialogue: ReportDialogueLine[];
};

export const reportShortTextMax = 160;
export const reportLongTextMax = 20_000;
export const reportDialogueMax = 80;
export const reportSpeakerMax = 80;
export const reportLineMax = 4_000;

/** The plain text fields and their length limit. */
const shortFields = ["number", "virusNames", "subjectName", "subjectId", "usageDanger", "pathogens"] as const;
const longFields = [
  "virusExternal", "subjectPhysical", "subjectMental", "progress", "virusDescription", "bodyEffect", "threats", "summary", "rpReport",
] as const;
type TextField = (typeof shortFields)[number] | (typeof longFields)[number];

/** The class fields and the axis whose list each one takes. */
export const reportClassFields = { preliminaryClass: "danger", finalClass: "danger", infectionThreat: "spread", escapeThreat: "escapeRisk" } as const satisfies Record<string, ReportClassAxis>;
type ClassField = keyof typeof reportClassFields;

const classValues = (axis: ReportClassAxis) => (classificationOptions[axis] as readonly { value: string; level?: number }[]).map((option) => option.value);

/** The level 1–3 of a class value on its axis, or undefined for a value the list does not know. */
export function reportClassLevel(axis: ReportClassAxis, value: string): number | undefined {
  return (classificationOptions[axis] as readonly { value: string; level?: number }[]).find((option) => option.value === value)?.level;
}

/** A new report: the stamp «КОНФИДЕНЦИАЛЬНО» and the first value of each class list, as a new virus of the editor has. */
export function emptyTemplateReport(): TemplateReport {
  return {
    number: "",
    stamp: "confidential",
    virusNames: "",
    virusExternal: "",
    preliminaryClass: classValues("danger")[0],
    subjectName: "",
    subjectId: "",
    subjectPhysical: "",
    subjectMental: "",
    progress: "",
    finalClass: classValues("danger")[0],
    infectionThreat: classValues("spread")[0],
    escapeThreat: classValues("escapeRisk")[0],
    usageDanger: "",
    virusDescription: "",
    bodyEffect: "",
    threats: "",
    pathogens: "",
    bioweapon: "",
    summary: "",
    rpReport: "",
    rpImage: null,
    dialogue: [],
  };
}

// The C0 controls but the tab and the line break, and DEL; a pasted text keeps its lines.
const controlCharacters = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

function cleanText(value: unknown, max: number, multiline: boolean): string {
  if (typeof value !== "string") return "";
  let text = value.replace(/\r\n?/g, "\n").replace(controlCharacters, "");
  if (!multiline) text = text.replace(/\n/g, " ");
  return Array.from(text).slice(0, max).join("");
}

/**
 * Puts any value into the report shape: unknown keys are dropped, every text is a string within its limit, the stamp and the classes are
 * values of their lists (else the default), the answer is "", "yes" or "no", the picture is a validated local one, at most 80 lines of dialogue.
 */
export function normalizeTemplateReport(value: unknown): TemplateReport {
  const raw = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const report = emptyTemplateReport();
  for (const field of shortFields) report[field] = cleanText(raw[field], reportShortTextMax, false);
  for (const field of longFields) report[field] = cleanText(raw[field], reportLongTextMax, true);
  if (reportStamps.some((stamp) => stamp.value === raw.stamp)) report.stamp = raw.stamp as ReportStamp;
  for (const [field, axis] of Object.entries(reportClassFields) as [ClassField, ReportClassAxis][]) {
    if (typeof raw[field] === "string" && classValues(axis).includes(raw[field] as string)) report[field] = raw[field] as string;
  }
  if (raw.bioweapon === "yes" || raw.bioweapon === "no") report.bioweapon = raw.bioweapon;
  if (isLocalTemplateImage(raw.rpImage)) report.rpImage = { ...raw.rpImage, framing: normalizeImageFraming(raw.rpImage.framing) };
  if (Array.isArray(raw.dialogue)) {
    report.dialogue = raw.dialogue.slice(0, reportDialogueMax).map((line) => {
      const item = line && typeof line === "object" ? (line as Record<string, unknown>) : {};
      return { speaker: cleanText(item.speaker, reportSpeakerMax, false), text: cleanText(item.text, reportLineMax, true) };
    });
  }
  return report;
}

/** Copies the parts an edit may change; the immutable picture object is shared. */
function cloneReport(report: TemplateReport): TemplateReport {
  return { ...report, dialogue: report.dialogue.map((line) => ({ ...line })) };
}

/** A change to the report: `update` works on a copy, the result is normalised. */
export function editTemplateReport(report: TemplateReport, update: (next: TemplateReport) => void): TemplateReport {
  const next = cloneReport(report);
  update(next);
  return normalizeTemplateReport(next);
}

/** One more empty line of the dialogue, under the last; nothing beyond 80 lines. */
export function addReportDialogueLine(report: TemplateReport): TemplateReport {
  if (report.dialogue.length >= reportDialogueMax) return report;
  return editTemplateReport(report, (next) => { next.dialogue.push({ speaker: "", text: "" }); });
}

/** Removes one line; an index outside the list returns the report unchanged. */
export function removeReportDialogueLine(report: TemplateReport, index: number): TemplateReport {
  if (!Number.isInteger(index) || index < 0 || index >= report.dialogue.length) return report;
  return editTemplateReport(report, (next) => { next.dialogue.splice(index, 1); });
}

/** Puts a validated local picture into the РП slot (or clears it); a replaced picture has no crop to inherit. Anything else changes nothing. */
export function setReportImage(report: TemplateReport, image: TemplateImage | null): TemplateReport {
  if (image !== null && !isLocalTemplateImage(image)) return report;
  return { ...cloneReport(report), rpImage: image === null ? null : { ...image, framing: undefined } };
}

/** The crop of the РП picture; without a picture there is nothing to crop. */
export function setReportImageFraming(report: TemplateReport, framing: ImageFraming | undefined): TemplateReport {
  if (!report.rpImage) return report;
  return { ...cloneReport(report), rpImage: { ...report.rpImage, framing: normalizeImageFraming(framing) } };
}

/* ---------------------------------------------------------------- what the file shows */

/** The dialogue lines that say something; a line with neither a speaker nor a text is left out. */
export function reportDialogueShown(report: TemplateReport): ReportDialogueLine[] {
  return report.dialogue
    .map((line) => ({ speaker: line.speaker.trim(), text: line.text.trim() }))
    .filter((line) => line.speaker !== "" || line.text !== "");
}

/** The optional parts of the document: each is drawn only when it holds something (the owner: an empty optional section is left out). */
export function templateReportOptional(report: TemplateReport): { number: boolean; rp: boolean; dialogue: boolean } {
  return {
    number: report.number.trim() !== "",
    rp: report.rpReport.trim() !== "" || report.rpImage !== null,
    dialogue: reportDialogueShown(report).length > 0,
  };
}

/** The sections of the document and their contents line, in order; the two optional ones only when filled. */
export function templateReportSections(report: TemplateReport): { index: string; title: string }[] {
  const optional = templateReportOptional(report);
  return [
    { index: "1.1", title: "Информация о вирусе" },
    { index: "2.1", title: "Информация о тесте" },
    { index: "3.1", title: "Отчёт о тестировании" },
    { index: "4.1", title: "Заключение тестирования" },
    ...(optional.rp ? [{ index: "4.2", title: "РП-отчёт" }] : []),
    ...(optional.dialogue ? [{ index: "4.3", title: "Сводка разговоров" }] : []),
  ];
}

export const reportStampLabel = (stamp: ReportStamp) => reportStamps.find((item) => item.value === stamp)?.label ?? reportStamps[1].label;
export const reportAnswerLabel = (answer: ReportAnswer) => (answer === "yes" ? "Да" : answer === "no" ? "Нет" : "");

/** «Отчёт об исследовании №…»; without a number the plain title. The title of the HTML page and the stem of the file name. */
export function templateReportTitle(report: TemplateReport): string {
  const number = report.number.trim();
  return number === "" ? "Отчёт об исследовании" : `Отчёт об исследовании №${number}`;
}

/* ---------------------------------------------------------------- content and snapshot */

const textValues = (report: TemplateReport) => [...shortFields, ...longFields].map((field: TextField) => report[field]);
const choiceValues = (report: TemplateReport) => [report.stamp, report.preliminaryClass, report.finalClass, report.infectionThreat, report.escapeThreat, report.bioweapon];

/** True once something was provided: a visible character, a changed stamp, class or answer, a dialogue line or a picture. */
export function hasTemplateReportContent(report: TemplateReport): boolean {
  const defaults = choiceValues(emptyTemplateReport());
  return textValues(report).some((value) => value.trim() !== "")
    || choiceValues(report).some((value, index) => value !== defaults[index])
    || report.dialogue.length > 0
    || report.rpImage !== null;
}

const imageKey = (image: TemplateImage | null) => (image === null ? null : [image.name, image.bytes, image.width, image.height, image.dataUrl.length, image.dataUrl.slice(-48), normalizeImageFraming(image.framing) ?? null]);

/** A stable value that changes with every text, choice, line or picture change; tells a downloaded report from a changed one. */
export function templateReportSnapshotKey(report: TemplateReport): string {
  return JSON.stringify([textValues(report), choiceValues(report), report.dialogue.map((line) => [line.speaker, line.text]), imageKey(report.rpImage)]);
}
