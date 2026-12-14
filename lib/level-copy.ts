// Phase 24: every Russian string of the access-level surfaces (UI-SPEC Copywriting Contract), in one place. Long strings
// live here and not in components: lib/phase20-hints-inventory.test.ts keeps long Cyrillic text out of components/*.tsx.
// The SEC-07 document texts are deliberately not here (they belong to the document windows, plan 24-05).
import type { LeveledAppId } from "./portia-content.ts";

const redactedWord = "ЗАСЕКРЕЧЕНО";
const redactedNeed = (level: number) => `нужен допуск ${level}`;

export const levelCopy = {
  redactedWord,
  redactedNeed,
  // U+00B7 with a space on each side.
  redacted: (level: number) => `${redactedWord} · ${redactedNeed(level)}`,
  archiveNoOpen: { heading: "Доступных записей нет", body: "Все записи базы требуют более высокого допуска." },
  sectionsNoOpen: { heading: "Доступных разделов нет", body: "Все разделы требуют более высокого допуска." },
  currentLevelPlaque: "ТЕКУЩИЙ УРОВЕНЬ ДОСТУПА",
  bootCheck: (level: number | null) => (level === null ? "ПРОВЕРКА ДОПУСКА… OK" : `ПРОВЕРКА ДОПУСКА… УРОВЕНЬ ${level}`),
  logLevel: (level: number) => `УРОВЕНЬ ${level}`,
  archivePath: (level: number) => `PORTIA / АРХИВ / УРОВЕНЬ ${level}`,
  docDenied: (current: number, required: number) => `Текущий уровень: ${current}. Для чтения этого документа требуется уровень ${required}.`,
  pickerLegend: "Нужен допуск",
  pickerOption: (level: number) => `Допуск ${level}`,
  // UAT 2026-11-16 gap 6: the closed picker is one small button that says who sees the record.
  pickerSummary: (level: number) => (level <= 1 ? "Видят все" : level >= 5 ? "Видят только допуск 5" : `Видят с допуска ${level}`),
  parentHint: (level: number) => `Не ниже раздела: ${level}`,
  parentTitle: (level: number) => `не ниже раздела: ${level}`,
  raisedSubsections: (level: number, count: number) => `Уровень подразделов поднят до ${level}: изменено ${count}.`,
  raisedCards: (level: number, count: number) => `Уровень карточек поднят до ${level}: изменено ${count}.`,
  savedRaised: (count: number) => `Уровни приведены к иерархии: изменено ${count}.`,
  // Phase 25, D-13 / D-14: «change the address of a picture» after a level was raised. Pressed by the editor, never automatic.
  // Owner 2026-11-27 (batch 14, «уведомление слишком большое»): a short one-line note and a small action; the whole sentence stays for a screen reader.
  imageRewriteButton: "Сменить адрес фото",
  imageRewriteShort: "Старая ссылка на фото ещё открывается",
  imageRewriteOffer: "Уровень поднят. Сохранённая раньше ссылка на картинку продолжит открываться, пока адрес не сменён.",
  imageRewriteDone: (count: number) => `Адрес картинки сменён: ${count}. Старый файл удалится после сохранения.`,
  imageRewriteExternal: (count: number) => `Внешние ссылки не меняются: ${count}.`,
  imageRewriteFailed: "Не удалось сменить адрес картинки. Повторите.",
  imageRetireKept: "Старый файл оставлен: на него ещё ссылается сохранённая запись.",
  // RLS25-18: a fresh file another editor uploaded is kept by the database (RLS25-14) until it is a day old.
  imageRetireNotYours: "Старый файл оставлен: его недавно загрузил другой редактор.",
  logsEmptyEditor: "Записей учёных нет. Карточку можно сохранить без них.",
  editorIncomplete: {
    heading: "Содержимое загружено не полностью.",
    body: "Сохранение отключено, чтобы не стереть скрытые записи. Обновите страницу.",
  },
  putRefused: "Сохранение отклонено: в данных есть закрытые записи. Обновите страницу и повторите.",
  appsGroup: "Приложения",
  // Editor rework (owner 2026-12-14): beside «Кто видит раздел …» the caption of the app's own choice names it as a choice too.
  appLabels: { charter: "Кто видит «Устав»" } satisfies Record<LeveledAppId, string>,
} as const;
