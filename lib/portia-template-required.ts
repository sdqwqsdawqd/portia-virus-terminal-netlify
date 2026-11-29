/**
 * Owner 2026-11-29: a «Шаблон» file is downloaded only when its mandatory fields are filled, in both modes, a photo included. These are pure
 * functions of the draft: the builder disables the download buttons while the list is not empty and shows it as «Нужно заполнить: …», each
 * item a button that opens the field (its form tab and its label). The closed-policy check of the file itself stays where it was.
 */
import type { Virus } from "./portia-content.ts";
import { isLocalTemplateImage, type TemplateDossier } from "./portia-template-dossier.ts";
import type { TemplateReport } from "./portia-template-report.ts";

/** One field still to fill: a short name for the list, the form tab it lives on and the label of the field in the form. */
export type TemplateMissingField = Readonly<{ id: string; label: string; tab: string; field: string }>;

/**
 * The virus card's classes a participant must choose. The transmission is not among them: nothing chosen there is a valid «Неизвестно»,
 * drawn so on the card and in the file.
 */
export const templateRequiredClasses = [
  ["danger", "Общий уровень опасности"], ["spread", "Распространение"], ["escapeRisk", "Угроза и риск побега"],
  ["mind", "Разум"], ["appearance", "Вид / внешность"], ["behavior", "Поведение"],
] as const satisfies readonly (readonly [keyof Virus["classification"], string])[];

const blank = (value: string) => value.trim() === "";

/**
 * The virus mode: the photo after infection, the name, the code, the status, the six classes (one item, «классификация (N)», opening the
 * first unchosen one) and the two descriptions. The PPU characteristics and the mutations stay optional.
 */
export function templateDossierMissing(dossier: TemplateDossier): TemplateMissingField[] {
  const { virus } = dossier;
  const missing: TemplateMissingField[] = [];
  if (!isLocalTemplateImage(dossier.images.infected)) missing.push({ id: "photo", label: "фото", tab: "main", field: "Фото после заражения" });
  if (blank(virus.name)) missing.push({ id: "name", label: "название", tab: "main", field: "Название" });
  if (blank(virus.code)) missing.push({ id: "code", label: "код", tab: "main", field: "Код" });
  if (blank(virus.status)) missing.push({ id: "status", label: "статус", tab: "main", field: "Статус" });
  const classes = templateRequiredClasses.filter(([key]) => blank(virus.classification[key]));
  if (classes.length > 0) missing.push({ id: "classification", label: `классификация (${classes.length})`, tab: "main", field: classes[0][1] });
  if (blank(virus.external)) missing.push({ id: "external", label: "внешние характеристики", tab: "text", field: "Внешние характеристики" });
  if (blank(virus.physiology)) missing.push({ id: "physiology", label: "физиологические характеристики", tab: "text", field: "Физиологические характеристики" });
  return missing;
}

/**
 * The report mode: the photo (the report's one picture, «Фото к РП-отчёту» in «Дополнительно»), the virus name(s), the preliminary
 * assessment, the subject's ID, both states, the course of the test, the final assessment, both threat levels, the bioweapon answer and the
 * final summary. The number, the subject's name, the other conclusion texts, the РП text and the dialogue stay optional.
 */
export function templateReportMissing(report: TemplateReport): TemplateMissingField[] {
  const missing: TemplateMissingField[] = [];
  if (!isLocalTemplateImage(report.rpImage)) missing.push({ id: "photo", label: "фото", tab: "extra", field: "Фото к РП-отчёту" });
  const text = (id: keyof TemplateReport, label: string, tab: string, field: string) => {
    if (blank(report[id] as string)) missing.push({ id, label, tab, field });
  };
  text("virusNames", "название вируса", "virus", "Название вируса(-ов)");
  text("preliminaryClass", "предварительная оценка", "virus", "Предварительная оценка");
  text("subjectId", "ID субъекта", "test", "ID номер субъекта");
  text("subjectPhysical", "физическое состояние", "test", "Физическое состояние");
  text("subjectMental", "психологическое состояние", "test", "Психологическое состояние");
  text("progress", "ход тестирования", "test", "Ход тестирования");
  text("finalClass", "итоговая оценка", "conclusion", "Итоговая оценка вируса(-ов)");
  text("infectionThreat", "угроза заражения", "conclusion", "Уровень угрозы заражения");
  text("escapeThreat", "угроза побега", "conclusion", "Уровень угрозы побега");
  if (report.bioweapon === "") missing.push({ id: "bioweapon", label: "биооружие: да или нет", tab: "conclusion", field: "Можно ли как биооружие" });
  text("summary", "итоговая сводка", "conclusion", "Итоговая сводка");
  return missing;
}
