"use client";

import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { ClassificationField, EditorGroup, Field } from "@/components/portia-editor-dossier";
import { classificationIconFor, PortiaIcon } from "@/components/portia-icons";
import { imageFramingStyles } from "@/lib/image-framing";
import { emptyTemplateText } from "@/lib/portia-template-export";
import {
  addReportDialogueLine,
  editTemplateReport,
  removeReportDialogueLine,
  reportAnswerLabel,
  reportClassFields,
  reportClassLevel,
  reportDialogueMax,
  reportDialogueShown,
  reportLineMax,
  reportLongTextMax,
  reportShortTextMax,
  reportSpeakerMax,
  reportStampLabel,
  reportStamps,
  templateReportOptional,
  type ReportAnswer,
  type ReportClassAxis,
  type TemplateReport,
} from "@/lib/portia-template-report";
import { isLocalTemplateImage } from "@/lib/portia-template-dossier";

/**
 * Owner 2026-11-29: the second mode of «Шаблон», «Отчёт об исследовании». The form is made of the editor's own fields (groups, fields, the
 * classification picker of «База вирусов»); the document is the archive's paper card (record-view, section kickers, class cells with their
 * icons and level colours). Like the virus template it reads and writes nothing but the draft it is given.
 */

type ReportUpdate = (current: TemplateReport) => TemplateReport;

/* ---------------------------------------------------------------- the form */

export type ReportTab = "virus" | "test" | "conclusion" | "extra";
/** Owner 2026-11-29: every field starts empty; a class is chosen by the participant, the select says so until then. */
const reportPickEmpty = "— выберите —";
const reportTabs: readonly [ReportTab, string][] = [["virus", "Сведения"], ["test", "Тест"], ["conclusion", "Заключение"], ["extra", "Фото и РП"]];

/** A text area as tall as its text: CSS `field-sizing: content`, and the scroll height where a browser lacks it. */
function GrowingTextarea({ value, onChange, maxLength, tall = false, ...rest }: { value: string; onChange: (value: string) => void; maxLength: number; tall?: boolean; "aria-label"?: string; placeholder?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || (typeof CSS !== "undefined" && CSS.supports("field-sizing", "content"))) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight + 2}px`;
  }, [value]);
  return <textarea ref={ref} className={tall ? "report-textarea is-tall" : "report-textarea"} value={value} maxLength={maxLength} onChange={(event) => onChange(event.target.value)} {...rest} />;
}

/** A row of a few words to choose one of (the stamp, yes / no); `clearable` lets a second press take the choice back. */
function ReportChoice<T extends string>({ label, options, value, onSelect, clearable = false }: { label: string; options: readonly (readonly [T, string])[]; value: T | ""; onSelect: (value: T | "") => void; clearable?: boolean }) {
  const labelId = useId();
  return <div className="editor-field report-choice-field" role="group" aria-labelledby={labelId}>
    <span id={labelId}>{label}</span>
    <div className="report-choice">
      {options.map(([option, text]) => <button key={option} type="button" aria-pressed={value === option} onClick={() => onSelect(value === option && clearable ? "" : option)}>{text}</button>)}
    </div>
  </div>;
}

export function TemplateReportForm({ report, busy, hidden, photo, tab, onTab, onChange }: {
  report: TemplateReport;
  /** Owner 2026-11-29: the open section is the builder's, so an item of «Нужно заполнить» can open the section of its field. */
  tab: ReportTab;
  onTab: (tab: ReportTab) => void;
  busy: boolean;
  hidden: boolean;
  /** The picture slot of the РП-отчёт, drawn by the builder with its own local image field. */
  photo: ReactNode;
  onChange: (update: ReportUpdate) => void;
}) {
  const edit = (update: (next: TemplateReport) => void) => onChange((current) => editTemplateReport(current, update));
  const short = (label: string, key: "number" | "virusNames" | "subjectName" | "subjectId" | "usageDanger" | "pathogens", placeholder?: string) =>
    <Field label={label}><input value={report[key]} maxLength={reportShortTextMax} autoComplete="off" placeholder={placeholder} onChange={(event) => edit((next) => { next[key] = event.target.value; })} /></Field>;
  const long = (label: string, key: "virusExternal" | "subjectPhysical" | "subjectMental" | "progress" | "virusDescription" | "bodyEffect" | "threats" | "summary" | "rpReport", placeholder: string, tall = false) =>
    <Field label={label} wide><GrowingTextarea value={report[key]} maxLength={reportLongTextMax} tall={tall} placeholder={placeholder} onChange={(value) => edit((next) => { next[key] = value; })} /></Field>;
  const pick = (label: string, key: keyof typeof reportClassFields) =>
    <ClassificationField label={label} classificationKey={reportClassFields[key]} value={report[key]} emptyLabel={reportPickEmpty} onChange={(value) => edit((next) => { next[key] = value; })} />;

  return <div className="editor-form report-editor-form" hidden={hidden}>
    <nav className="editor-tabs dossier-tabs" aria-label="Разделы отчёта">
      {reportTabs.map(([id, label]) => <button key={id} type="button" className={tab === id ? "active" : ""} aria-current={tab === id ? "true" : undefined} onClick={() => onTab(id)}>{label}</button>)}
    </nav>

    {tab === "virus" && <EditorGroup title="Документ">
      {short("Номер отчёта", "number", "Необязательно, например: 0451")}
      <ReportChoice label="Гриф" options={reportStamps.map((stamp) => [stamp.value, stamp.label] as const)} value={report.stamp} onSelect={(value) => { if (value !== "") edit((next) => { next.stamp = value; }); }} />
    </EditorGroup>}
    {tab === "virus" && <EditorGroup title="1.1 Информация о вирусе">
      {short("Название вируса(-ов)", "virusNames")}
      {pick("Предварительная оценка", "preliminaryClass")}
      {long("Внешнее описание вируса(-ов)", "virusExternal", "Например: Серо-зелёная слизь, светится в темноте")}
    </EditorGroup>}

    {tab === "test" && <EditorGroup title="2.1 Информация о тесте">
      {short("Ф.И.О. субъекта", "subjectName")}
      {short("ID номер субъекта", "subjectId", "Например: E3405741687")}
      {long("Физическое состояние", "subjectPhysical", "Например: Удовлетворительное")}
      {long("Психологическое состояние", "subjectMental", "Например: Спокоен, на вопросы отвечает")}
    </EditorGroup>}
    {tab === "test" && <EditorGroup title="3.1 Отчёт о тестировании">
      {long("Ход тестирования", "progress", "Например: 09:00 — введение образца, затем наблюдение", true)}
    </EditorGroup>}

    {tab === "conclusion" && <EditorGroup title="4.1 Заключение тестирования">
      {pick("Итоговая оценка вируса(-ов)", "finalClass")}
      {pick("Уровень угрозы заражения", "infectionThreat")}
      {pick("Уровень угрозы побега", "escapeThreat")}
      {short("Опасность применения", "usageDanger", "Например: Высокая")}
      {short("Наличие патогенов", "pathogens", "Например: Не выявлено")}
      <ReportChoice<Exclude<ReportAnswer, "">> label="Можно ли как биооружие" options={[["yes", "Да"], ["no", "Нет"]]} value={report.bioweapon} clearable onSelect={(value) => edit((next) => { next.bioweapon = value; })} />
      {long("Описание вируса", "virusDescription", "Например: Ретровирус, поражает нервную ткань")}
      {long("Влияние на организм", "bodyEffect", "Например: Жар, судороги, потеря речи")}
      {long("Угрозы и свойства", "threats", "Например: Передаётся при контакте, боится холода")}
      {long("Итоговая сводка", "summary", "Например: Опасен, хранить в контуре 3")}
    </EditorGroup>}

    {/* Owner 2026-11-29: the report's photo is mandatory (lib/portia-template-required.ts); the РП text stays optional. */}
    {tab === "extra" && <EditorGroup title="Фото и РП-отчёт">
      {photo}
      {long("Текст РП-отчёта · необязательно", "rpReport", "Например: Субъект пытался открыть шлюз", true)}
    </EditorGroup>}
    {tab === "extra" && <EditorGroup title="Сводка разговоров · необязательно" stack>
      {report.dialogue.map((line, index) => <div className="report-dialogue-row" key={index}>
        <label className="editor-field"><span className="sr-only">Кто говорит, реплика {index + 1}</span><input value={line.speaker} maxLength={reportSpeakerMax} autoComplete="off" placeholder="Например: Д-р Ли" onChange={(event) => edit((next) => { const item = next.dialogue[index]; if (item) item.speaker = event.target.value; })} /></label>
        <label className="editor-field"><span className="sr-only">Текст реплики {index + 1}</span><GrowingTextarea value={line.text} maxLength={reportLineMax} placeholder="Например: Как вы себя чувствуете?" onChange={(value) => edit((next) => { const item = next.dialogue[index]; if (item) item.text = value; })} /></label>
        <button type="button" className="secondary-control" disabled={busy} aria-label={`Удалить реплику ${index + 1}`} onClick={() => onChange((current) => removeReportDialogueLine(current, index))}>Удалить</button>
      </div>)}
      <button type="button" className="secondary-control report-add-line" disabled={busy || report.dialogue.length >= reportDialogueMax} onClick={() => onChange(addReportDialogueLine)}>+ Добавить реплику</button>
    </EditorGroup>}
  </div>;
}

/* ---------------------------------------------------------------- the document (preview and file) */

const empty = <em className="formatted-empty">{emptyTemplateText}</em>;
const shown = (value: string): ReactNode => (value.trim() === "" ? empty : value.trim());

function ReportSection({ index, title, children }: { index: string; title: string; children: ReactNode }) {
  return <section className="dossier-section report-section"><div className="section-kicker"><span>{index}</span>{title}</div>{children}</section>;
}

function ReportCell({ label, value, wide = false }: { label: string; value: string; wide?: boolean }) {
  return <div className={wide ? "report-cell is-wide" : "report-cell"}><span>{label}</span><strong>{shown(value)}</strong></div>;
}

/** A class of the report as the virus card draws it: the label, the icon and the name in the level's colour, «УРОВЕНЬ N» under them. */
function ReportClassCell({ label, axis, value }: { label: string; axis: ReportClassAxis; value: string }) {
  const level = reportClassLevel(axis, value);
  const badge = classificationIconFor(value);
  const tone = axis === "escapeRisk" ? "escape" : axis;
  return <div className={`class-cell ${tone}${level ? ` level-${level}` : ""}`}><span>{label}</span><strong>{badge && <PortiaIcon name={badge} className="class-badge" />}{shown(value)}</strong>{level && <small>УРОВЕНЬ {level}</small>}</div>;
}

function ReportText({ label, value }: { label: string; value: string }) {
  return <div className="report-text"><span className="report-label">{label}</span><p className="lead-copy report-copy">{shown(value)}</p></div>;
}

export function TemplateReportDocument({ report, label, exporting = false }: { report: TemplateReport; label?: string; exporting?: boolean }) {
  const optional = templateReportOptional(report);
  const dialogue = reportDialogueShown(report);
  const number = report.number.trim();
  const stamp = reportStampLabel(report.stamp);
  const image = isLocalTemplateImage(report.rpImage) ? report.rpImage : null;
  const styles = imageFramingStyles(image?.framing);
  return <article className={`record-view template-card-preview template-report${exporting ? " template-export-card" : ""}`} aria-label={label}>
    <div className="record-body">
      {/* Owner 2026-11-29: one compact line — the title «Отчёт об исследовании · Информационный документ», the optional number, the stamp on the right. */}
      <header className="record-header report-header">
        <div><h2>Отчёт об исследовании<span className="report-kind"><span className="report-dot"> · </span>Информационный документ</span></h2>{optional.number && <span className="record-code report-number">№{number}</span>}</div>
        <div className={`report-stamp is-${report.stamp}`}>{stamp}</div>
      </header>
      <div className="record-document">
        <ReportSection index="1.1" title="ИНФОРМАЦИЯ О ВИРУСЕ">
          <div className="report-fields">
            <ReportCell label="Название вируса(-ов)" value={report.virusNames} wide />
            <ReportClassCell label="Предварительная оценка" axis="danger" value={report.preliminaryClass} />
          </div>
          <ReportText label="Внешнее описание вируса(-ов)" value={report.virusExternal} />
        </ReportSection>

        <ReportSection index="2.1" title="ИНФОРМАЦИЯ О ТЕСТЕ">
          <div className="report-fields">
            <ReportCell label="Ф.И.О. субъекта" value={report.subjectName} wide />
            <ReportCell label="ID номер субъекта" value={report.subjectId} />
          </div>
          <div className="report-pair">
            <ReportText label="Физическое состояние субъекта" value={report.subjectPhysical} />
            <ReportText label="Психологическое состояние субъекта" value={report.subjectMental} />
          </div>
        </ReportSection>

        <ReportSection index="3.1" title="ОТЧЁТ О ТЕСТИРОВАНИИ">
          <ReportText label="Ход тестирования" value={report.progress} />
        </ReportSection>

        <ReportSection index="4.1" title="ЗАКЛЮЧЕНИЕ ТЕСТИРОВАНИЯ">
          <div className="report-fields">
            <ReportClassCell label="Итоговая оценка вируса(-ов)" axis="danger" value={report.finalClass} />
            <ReportClassCell label="Уровень угрозы заражения" axis="spread" value={report.infectionThreat} />
            <ReportClassCell label="Уровень угрозы побега" axis="escapeRisk" value={report.escapeThreat} />
            <ReportCell label="Опасность применения" value={report.usageDanger} />
            <ReportCell label="Наличие патогенов" value={report.pathogens} />
            <div className={`report-cell report-answer${report.bioweapon ? ` is-${report.bioweapon}` : ""}`}><span>Можно ли использовать как биооружие</span><strong>{report.bioweapon ? reportAnswerLabel(report.bioweapon).toUpperCase() : empty}</strong></div>
          </div>
          <div className="report-pair">
            <ReportText label="Описание вируса" value={report.virusDescription} />
            <ReportText label="Влияние на организм" value={report.bodyEffect} />
          </div>
          <ReportText label="Угрозы и свойства" value={report.threats} />
          <div className="report-summary"><ReportText label="Итоговая сводка" value={report.summary} /></div>
        </ReportSection>

        {optional.rp && <ReportSection index="4.2" title="РП-ОТЧЁТ">
          <div className={image ? "report-rp has-photo" : "report-rp"}>
            {report.rpReport.trim() !== "" && <p className="lead-copy report-copy">{report.rpReport.trim()}</p>}
            {image && <figure className="subject-media report-photo">
              <span className="portia-image is-loaded is-fill" data-framing={styles.frame ? "true" : undefined} style={styles.frame}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a local data URL; next/image cannot optimise it */}
                <img src={image.dataUrl} alt="Фото к РП-отчёту" width={image.width} height={image.height} style={styles.image} />
              </span>
              <figcaption>Фото к РП-отчёту</figcaption>
            </figure>}
          </div>
        </ReportSection>}

        {optional.dialogue && <ReportSection index="4.3" title="СВОДКА РАЗГОВОРОВ">
          <div className="report-dialogue">{dialogue.map((line, index) => <p className="report-line" key={index}>{line.speaker !== "" && <strong>{line.speaker}:</strong>}{line.speaker !== "" && line.text !== "" ? " " : null}{line.text}</p>)}</div>
        </ReportSection>}

        <footer className="record-footer"><span>PORTIA / SCIENCE REPORTS</span><span>{optional.number ? `ОТЧЁТ №${number} · ${stamp}` : `ОТЧЁТ · ${stamp}`}</span></footer>
      </div>
    </div>
  </article>;
}
