"use client";

import { BotSettingsPanel } from "@/components/portia-bot-settings";
import { CalcWindow, MutationCalcEditor, VirusCalcEditor, calcCopy } from "@/components/portia-virus-calc";
import { CombinationCalculator, calculatorCopy } from "@/components/portia-editor-calculator";
import { memo, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type DragEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type UIEvent } from "react";
import { createPortal } from "react-dom";
import { AccessGateScreen, type AccessGateFormState } from "@/components/portia-access-gate-screen";
import { GuideApp, GuidePhotoViewer } from "@/components/portia-desktop-documents";
import { RowBadges, ScientistDocument, VirusRecord } from "@/components/portia-desktop-dossier";
import { BroadcastCard, BroadcastsHeader, InfoArticle, broadcastTabs } from "@/components/portia-desktop-info";
import { TrashFileRow, TrashHeader, TrashListHead, TrashViewer, type TrashEntry } from "@/components/portia-desktop-trash";
import { ClassificationField, ConfirmDialog, ImageEditorField, OrderDragHandle, PhotoControl, PopoverPanel, RemoveWithQuestion } from "@/components/portia-editor-dossier";
import { FormattedTextarea, findFormatField, formatFieldCaret, placeFormatFieldCaret, setQuickActions, textOffsetAtPoint, type FormatTarget } from "@/components/portia-editor-rich-text";
import { classificationIconFor, PortiaIcon } from "@/components/portia-icons";
import { LevelPicker } from "@/components/portia-level-picker";
import { LevelPreview } from "@/components/portia-level-preview";
import { LiveEditContext, type LiveEditApi } from "@/components/portia-live-edit";
import { announceRemoval } from "@/components/portia-editor-removed-toast";
import { EmbeddedMediaStrip, FormattedText } from "@/components/portia-virus-card";
import { accessGateLayout } from "@/lib/access-gate-view";
import { broadcastLead, localDateKey, type BroadcastTab } from "@/lib/broadcasts";
import type { ImageFraming } from "@/lib/image-framing";
import {
  accessPreviewStates, applyLiveAdd, applyLiveCards, applyLivePhotoInText, applyLiveBodyPhotoInText, applyLiveChoice, applyLiveDate, applyLiveFlag, applyLiveFraming, applyLiveImage, applyLiveLogText, applyLiveMove, applyLivePhrase, applyLiveRemove, applyLiveSettings, applyLiveTableSwap, applyLiveText, isSignificantRemoval, liveAddBlocked, liveAddKinds, liveAppForTab, liveBroadcastFeed, liveDateError, liveCommitDecision, liveCommitSucceeded, liveFormatKey, liveNewId, livePhraseLines, livePhraseSlices, liveRecycleKeys, liveRemovedKeys, liveSettingsOk, liveTextKey, LIVE_PHRASE_GROUPS, LIVE_SEAM_TABS,
  type AccessPreviewId, type LiveAddKind, type LiveApp, type LivePhraseGroup, type LiveCardsTarget, type LiveChoiceTarget, type LiveContainer, type LiveDateTarget, type LiveFlagTarget, type LiveImageTarget, type LiveList, type LiveRemovable, type LiveSettingsPatch, type LiveTarget,
} from "@/lib/live-edit";
import { combinationsHidingRecord, makeId, moveGuideCard, removeVirusForever } from "@/lib/editor-items";
import { moveGuideCardAcross } from "@/lib/guide-card-move";
import { linkPagesOf } from "@/lib/link-pages";
import { copyInfoSection, copyInfoSubsection } from "@/lib/info-copy";
import { filterInfoIndex, infoPageLevels, levelChipText } from "@/lib/info-index-filter";
import { parseYoutubeId } from "@/lib/portia-content-normalize";
import { MUTATION_MARK_VALUES, classificationOptions, findGuide, findInfo, MAX_DERIVED_FROM, VIRUS_STATUS_PRESETS, virusStatusText, type PortiaContent, type RichTextDocument, type Virus, type VirusCombination } from "@/lib/portia-content";
import { ArchiveEmpty, ArchiveSectionTabs, CombinationsBrowser, VirusPicker, type CombinationEdit } from "@/components/portia-desktop-combinations";
import { catalogNames, MAX_VIRUS_CATALOG_NAME_LENGTH, pathogenCatalogNames, virusNameKey } from "@/lib/virus-catalog";
import { applyCatalogMigration, catalogMigrationPlan } from "@/lib/virus-catalog-migrate";
import { addCatalogName, addCombination, addCombinationPhrase, archiveWords, removeCatalogName, renameCatalogName, combinationSourcedChoices, findCombination, moveCombination, moveCombinationCard, removeCombination, sectionViruses, type ArchiveSection, type CatalogKind } from "@/lib/virus-combinations";
import { TRANSMISSION_SEPARATOR, parseTransmissionRoutes } from "@/lib/transmission-routes";

// LIVE-01..05 (26.1-10): the seam of the live editing mode. The editor shows the visitor's own app on the draft; here lives everything that edits it.
// The visitor's components ask components/portia-live-edit.tsx for these tools; they exist only inside the provider that LiveSurface sets.
// The seam keeps no content of its own: every change of the draft goes through the bridge the editor hands over (changeDraft, changeFormattedText),
// so «Сохранить», «Отменить» and the undo steps are the editor's own, and switching the mode off or on loses nothing (LIVE-03).
// All Russian texts of the mode are in liveCopy (D-58), each short (D-56).

export const liveCopy = {
  toggle: "ЖИВОЙ РЕЖИМ",
  // Owner 2026-11-25 (UX-10): the hover hint says what the mode does.
  toggleOffHint: "Править прямо на странице посетителя",
  toggleOnHint: "Вернуться к полям формы",
  untitled: "Без названия",
  /** Owner 2026-11-27: a link between articles, set on the selected words of a text («Информация», «Справочник»). */
  link: "Ссылка",
  linkHint: "Выделите слова в тексте",
  linkRemove: "Убрать ссылку",
  linkNone: "Нет страниц",
  /** «Информация» (owner 2026-11-27): the editor's search over its contents, the copy of a page, the level chip's hint. */
  indexSearch: "Найти в разделах",
  indexSearchClear: "Очистить поиск",
  indexNothing: "Ничего не найдено",
  copyPage: (title: string) => `Сделать копию: «${title}»`,
  levelChip: (text: string) => (text === "все" ? "Видят все" : `Видят с допуска ${text.replace("+", "")}`),
  addLabel: "Добавить:",
  /** «Информация» (owner 2026-11-26, batch 11): the bar at the top of an article names the page it adds to. */
  // Editor rework (owner 2026-12-14): the bar stands at the end of the article (portia-desktop-info.tsx); `title` stays for the hint.
  addTo: (title: string) => `В конец «${title}»:`,
  // Owner 2026-11-26 (batch 9): the quick choices of a virus's status; any other word is still typed in the plate itself.
  /** Owner 2026-11-29 (round 2): the quick choices of the status, in capitals (lib/portia-content.ts). */
  statusPresets: VIRUS_STATUS_PRESETS,
  statusPick: "Выбрать статус",
  addGroup: "Добавить элемент",
  kinds: { section: "Раздел", card: "Карточку", heading: "Заголовок", text: "Текст", table: "Таблицу", photo: "Фото", video: "Видео", callout: "Врезку", cards: "Карточки", row: "Строку", subsection: "Подраздел", news: "Новость", quest: "Квест", mutation: "Мутацию", log: "Запись учёного", file: "Файл", phrase: "Фразу", virus: "Вирус" } satisfies Record<LiveAddKind, string>,
  full: "Больше нельзя",
  targets: {
    "guide-section-title": "Название раздела",
    "guide-card-title": "Название карточки",
    "guide-heading": "Заголовок",
    "guide-callout-label": "Подпись врезки",
    "guide-photo-caption": "Подпись фото",
    "guide-table-key": "Название строки",
    "guide-table-value": "Значение строки",
    "guide-video-url": "Ссылка на видео",
    "guide-block-text": "Текст",
    "info-section-title": "Название раздела",
    "info-section-body": "Текст раздела",
    "info-subsection-title": "Название подраздела",
    "info-block-text": "Текст",
    "info-heading": "Заголовок",
    "info-table-key": "Название строки",
    "info-table-value": "Значение строки",
    "info-video-url": "Ссылка на видео",
    "broadcast-title": "Заголовок",
    "broadcast-body": "Текст",
    "broadcast-conditions": "Условия",
    "virus-name": "Название вируса",
    "virus-code": "Код вируса",
    "virus-status": "Статус вируса",
    "virus-text": "Текст",
    "mutation-name": "Название мутации",
    "mutation-description": "Описание мутации",
    "log-title": "Название записи",
    "log-scientist": "Псевдоним учёного",
    "log-text": "Текст записи",
    "recycle-file-name": "Имя файла",
    "recycle-file-location": "Исходное расположение",
    "recycle-file-text": "Текст файла",
    "assistant-phrase": "Фраза помощника",
    "promo-rules": "Правила для кандидата",
    "promo-question-text": "Текст вопроса",
    "promo-question-option": "Текст варианта",
    "promo-task-text": "Текст задания",
  } satisfies Record<LiveTarget["kind"], string>,
  placeholders: {
    "guide-section-title": "Название раздела",
    "guide-card-title": "Название карточки",
    "guide-heading": "Заголовок",
    "guide-callout-label": "Подпись",
    "guide-photo-caption": "Подпись к фото",
    "guide-table-key": "Название",
    "guide-table-value": "Значение",
    "guide-video-url": "Ссылка на видео",
    "guide-block-text": "Нажмите, чтобы написать",
    "info-section-title": "Название раздела",
    "info-section-body": "Нажмите, чтобы написать",
    "info-subsection-title": "Название подраздела",
    "info-block-text": "Нажмите, чтобы написать",
    "info-heading": "Заголовок",
    "info-table-key": "Название",
    "info-table-value": "Значение",
    "info-video-url": "Ссылка на видео",
    "broadcast-title": "Заголовок",
    "broadcast-body": "Нажмите, чтобы написать",
    "broadcast-conditions": "Условия квеста",
    "virus-name": "Название вируса",
    "virus-code": "Код",
    "virus-status": "Статус",
    "virus-text": "Нажмите, чтобы написать",
    "mutation-name": "Название мутации",
    "mutation-description": "Нажмите, чтобы написать",
    "log-title": "Название записи",
    "log-scientist": "Псевдоним",
    "log-text": "Нажмите, чтобы написать",
    "recycle-file-name": "Имя файла",
    "recycle-file-location": "Расположение",
    "recycle-file-text": "Нажмите, чтобы написать",
    "assistant-phrase": "Нажмите, чтобы написать",
    "promo-rules": "Нажмите, чтобы написать",
    "promo-question-text": "Текст вопроса",
    "promo-question-option": "Вариант",
    "promo-task-text": "Текст задания",
  } satisfies Record<LiveTarget["kind"], string>,
  /** «Повышение» (26.1-16): the texts of the tools of its seam; the texts of the candidate's view are the code of the site and are not here. */
  promo: {
    transition: "Переход",
    saving: "Сохраняем изменения…",
    notSaved: "Изменения не сохранены. Проверьте данные.",
    conflictKept: "Данные изменились. Текст остался в поле.",
    refused: "Не сохранено: проверьте текст и варианты.",
    refusedTask: "Не сохранено: текст не пустой.",
    answerError: "Проверьте варианты и ответ.",
    bankError: "Банк не создан. Попробуйте ещё раз.",
    rulesNoBank: "Сначала добавьте вопрос.",
    rulesNoMigration: "Правила недоступны: миграция ждёт владельца.",
    off: "Выключен",
    switchOff: "Выключить",
    switchOn: "Включить",
    answer: "Ответ…",
    orderSaved: "Порядок сохранён.",
    questionsEmpty: "Вопросов пока нет.",
    tasksEmpty: "Заданий пока нет.",
    addQuestion: { single: "Один ответ", multiple: "Несколько", "free-text": "Свободный" },
    addQuestionLabel: "Добавить вопрос:",
    addTask: "Задание",
    removeQuestion: "Удалить вопрос",
    removeTask: "Удалить задание",
  },
  dateStart: "Начало",
  dateEnd: "Окончание",
  datePublished: "Дата публикации",
  dateError: "Окончание раньше начала",
  flagPublished: "Показывать посетителям",
  flagImportant: "Важно",
  draft: "Черновик",
  broadcastsEmpty: "Записей пока нет",
  infoIndex: "Разделы информации",
  infoSubsections: (count: number) => `Подразделов: ${count}`,
  // Editor rework (owner 2026-12-14): the toggle of a section in the list says what its number counts («▾ 1» alone was a riddle).
  infoSubsectionsShort: (count: number) => `подр. ${count}`,
  infoEmpty: "Разделов пока нет",
  virusesTitle: "База вирусов",
  /** Owner 2026-11-26 (batch 11): the new virus is made from the editor's bar, top left, as «+ ДОБАВИТЬ РАЗДЕЛ» on the other tabs. */
  virusCreate: "+ СОЗДАТЬ ВИРУС",
  /** Owner 2026-11-29: the sections «Патогены» and «Комбинации» of «База вирусов». */
  pathogenCreate: "+ СОЗДАТЬ ПАТОГЕН",
  combinationCreate: "+ СОЗДАТЬ КОМБИНАЦИЮ",
  derivedAdd: "+ ДОБАВИТЬ",
  derivedAddLabel: "Добавить источник патогена",
  derivedRemove: "Убрать из «Получен из»",
  pathogensTitle: "База патогенов",
  pathogensList: "Список патогенов",
  pathogensEmpty: "Патогенов пока нет",
  pathogenPick: "Выберите патоген в списке",
  pathogenNew: { name: "НОВЫЙ ПАТОГЕН", code: "PTG-" },
  combinationShot: "Результат комбинации",
  /** Owner 2026-11-29 (round 2): the owner's catalog of virus names of «Комбинации». */
  catalog: {
    open: (count: number) => `КАТАЛОГ ИМЁН · ${count}`,
    code: (count: number) => `КОМБИНАЦИИ · КАТАЛОГ · ${count}`,
    title: "Каталог имён",
    owner: "Имена для карт и «Получен из».",
    kinds: {
      virus: { title: "ВИРУСЫ", addLabel: "Новое имя вируса", addPlaceholder: "Новый вирус" },
      pathogen: { title: "ПАТОГЕНЫ", addLabel: "Новое имя патогена", addPlaceholder: "Новый патоген" },
    } satisfies Record<CatalogKind, { title: string; addLabel: string; addPlaceholder: string }>,
    readOnly: "Только чтение: меняет владелец.",
    add: "+ ДОБАВИТЬ",
    name: "Имя каталога",
    remove: "Убрать из каталога",
    inBase: "есть в базе",
    done: "ГОТОВО",
    taken: "Такое имя уже есть",
  },
  virusesList: "Список вирусов",
  // Owner 2026-11-28 (editor on phones): the list first, a record full width, and the way back to the list.
  phoneBack: "Назад",
  phoneBackToList: "Назад к списку",
  virusesLabels: ["СУБЪЕКТ", "СТАТУС"],
  virusesRecords: "Записи вирусов",
  virusesEmpty: "Вирусов пока нет",
  virusesSearch: "Поиск по имени или коду",
  virusesSearchLabel: "Поиск по базе",
  virusesNoMatch: "Совпадений нет",
  recycle: "В КОРЗИНУ",
  recycleHint: "Переместить в корзину",
  /** Owner 2026-11-29 (round 3): a virus, a pathogen or a combination deleted at once, never to the bin — always after this question. */
  forever: "УДАЛИТЬ НАВСЕГДА",
  foreverTitle: "Удалить навсегда?",
  foreverText: (name: string) => `${name}. Это нельзя отменить после сохранения.`,
  /** Security review 2026-11-29 (M-1): the cards naming a deleted record keep their entries; the server then shows them «███». */
  foreverHidden: (count: number) => ` В ${count} ${count % 10 === 1 && count % 100 !== 11 ? "комбинации" : "комбинациях"} это имя станет скрытым.`,
  foreverConfirm: "УДАЛИТЬ НАВСЕГДА",
  mutationShot: "Скриншот мутации",
  virusPick: "Выберите вирус в списке",
  infectedAdd: "Изображение",
  infectedLabel: "Фото после заражения",
  choiceEmpty: "Не указан",
  trashEmpty: "Корзина пуста",
  assistantTitle: "Вивьян",
  assistantGroups: { advice: "Советы", offended: "Фразы обиды", idle: "Фразы бездействия", activity: "Фразы активности" } satisfies Record<LivePhraseGroup, string>,
  assistantHeadings: { advice: "ВИВЬЯН // СОВЕТ", offended: "ВИВЬЯН // ОБИДЕЛАСЬ", idle: "ВИВЬЯН // ВЫ ЗДЕСЬ?", activity: "ВИВЬЯН // НАБЛЮДЕНИЕ" } satisfies Record<LivePhraseGroup, string>,
  assistantEmpty: "Фраз пока нет",
  assistantAdd: { advice: "Совет", offended: "Фразу обиды", idle: "Фразу бездействия", activity: "Фразу активности" } satisfies Record<LivePhraseGroup, string>,
  timing: "Время показа",
  timingGroup: "Время показа фраз",
  timingIdle: "Фразы при долгом бездействии",
  timingActivity: "Фразы во время активности",
  timingMode: "Когда показывать фразы",
  timingFixed: "Через одинаковое время",
  timingRandom: "Через случайное время",
  timingInterval: "Интервал, секунд",
  timingMin: "Минимум, секунд",
  timingMax: "Максимум, секунд",
  timingPatience: "Терпение, секунд — через запятую",
  timingWrong: "Секунды: 1–3600, минимум не выше максимума",
  timingPatienceWrong: "Числа больше нуля, через запятую",
  richEmpty: "Нажмите, чтобы написать",
  lists: { "guide-sections": "раздел", "guide-cards": "карточка", "guide-blocks": "блок", "info-sections": "раздел", "info-subsections": "подраздел", "info-blocks": "блок", "info-table-rows": "строка", viruses: "вирус", mutations: "мутация", recycle: "файл" } satisfies Record<LiveList["kind"], string>,
  removeLabel: "Удалить",
  removeTitle: "Удалить?",
  removeText: (label: string) => `Удалить вместе с содержимым: ${label}.`,
  removeConfirm: "УДАЛИТЬ",
  removeCancel: "ОТМЕНА",
  removeNames: { "guide-section": "раздел", "guide-card": "карточку", "guide-block": "блок", "guide-table-row": "строку", "info-section": "раздел", "info-subsection": "подраздел", "info-block": "блок", "info-table-row": "строку", broadcast: "запись", mutation: "мутацию", log: "запись", "recycle-file": "файл", "recycled-virus": "вирус", "assistant-phrase": "фразу" } satisfies Record<LiveRemovable["kind"], string>,
  imageAdd: "Добавить фото",
  sectionPhoto: "Фото раздела",
  imageReplace: "Заменить",
  imageRemove: "Убрать фото",
  imageRemoveNow: "Убрать фото (↶ вернёт)",
  imageHint: "Видимая часть настраивается ниже",
  imageUploading: "Загружаем…",
  done: "Готово",
  videoLabel: "Ссылка на YouTube",
  videoPlaceholder: "https://www.youtube.com/watch?v=…",
  videoOk: "Видео распознано",
  videoNeed: "Нужна ссылка на YouTube",
  cardsPick: "Выбрать карточки",
  cardsGroup: "Карточки блока",
  cardsFull: "Выбрано 24",
  cardsOrder: "Порядок",
  cardsUp: "Выше",
  cardsDrop: "Убрать",
  cardSection: "Раздел карточки",
  addCardTile: "Добавить карточку",
  /** «Информация» (owner 2026-11-26): the window itself, no form. */
  slotOpen: "Добавить блок сюда",
  photoInText: "Фото сюда",
  photoInTextHint: "Фото после строки с курсором",
  slotClose: "Скрыть",
  dropPhoto: "Перетащите файл — добавится фото",
  tableSwap: "Поменять столбцы",
  /** Owner 2026-11-27 (batch 13): every level of a tab stands in the editor's bar under the tabs, each named by what it sets. */
  levelOf: {
    // Editor rework (owner 2026-12-14): the caption says what the choice beside it is about («Видят все» alone read like a second copy).
    infoSection: (title: string) => `Кто видит раздел «${title}»`,
    infoSubsection: (title: string) => `Кто видит подраздел «${title}»`,
    guideSection: (title: string) => `Раздел «${title}»`,
    guideCard: (title: string) => `Карточка «${title}»`,
    virus: (title: string) => `Вирус «${title}»`,
    pathogen: (title: string) => `Патоген «${title}»`,
    combination: (title: string) => `Комбинация «${title}»`,
  },
  /** «Доступ» (26.1-19): the preview of the visitor's gate screens. */
  access: {
    surface: "Экран посетителя",
    states: "Состояние экрана",
    stateLabels: { checking: "Проверка", form: "Форма", "form-error": "Ошибка формы", pending: "Ожидание", approved: "Одобрено", rejected: "Отклонено", revoked: "Отозвано", error: "Ошибка связи" } satisfies Record<AccessPreviewId, string>,
    note: "Тексты экранов — часть сайта",
    submitNote: "Просмотр: заявка не отправляется",
    views: "Что показать",
    viewGate: "Экран входа",
    viewLevel: "Сайт глазами уровня",
  },
} as const;

/** Everything the editor hands the live mode: the draft and the ways to change it, the format panel, the upload, and the choices the tabs keep. */
export type LiveEditorBridge = {
  draft: PortiaContent;
  changeDraft: (updater: (next: PortiaContent) => void) => void;
  changeFormattedText: (key: string, value: string, document: RichTextDocument, write: (next: PortiaContent, value: string) => void) => void;
  activateFormatter: (target: FormatTarget) => void;
  closeFormatterFor: (...keys: string[]) => void;
  uploadImage: (file: File, onUploaded: (url: string) => void) => Promise<void>;
  uploadState: "idle" | "uploading" | "error";
  uploadMessage: string;
  guideSection: string;
  setGuideSection: (id: string) => void;
  infoSection: string;
  setInfoSection: (id: string) => void;
  /** «Информация» (owner 2026-11-27): the page picked in the contents (a section or a subsection); the editor keeps it, so its bar shows that page's level. */
  infoPage: string;
  setInfoPage: (id: string) => void;
  virusId: string;
  setVirusId: (id: string) => void;
  recycledVirusId: string;
  setRecycledVirusId: (id: string) => void;
  recycleFileId: string;
  setRecycleFileId: (id: string) => void;
  broadcastTab: BroadcastTab;
  setBroadcastTab: (tab: BroadcastTab) => void;
  /** «База вирусов»: asks the editor's «ПЕРЕМЕСТИТЬ В КОРЗИНУ» question for this virus. */
  recycleVirus?: (id: string) => void;
  /** Owner 2026-11-29 (round 2): the editor is the owner (the server's canManageEditors) — only the owner edits the catalog of virus names. */
  catalogOwner?: boolean;
  /** «Справочник» (owner 2026-11-27, batch 13): what the page shows — the open card, else the section in view; the editor's bar shows its level. */
  setGuidePage: (id: string) => void;
};

/** LIVE-01: the live mode of the open tab. `toggle` is the button for the action bar, null on a tab without a live mode. */
export function useLiveMode(tab: string, onSwitch?: () => void): { on: boolean; toggle: ReactNode } {
  const [enabled, setEnabled] = useState<string[]>([]);
  const app = liveAppForTab(tab);
  // Owner 2026-11-26 (direction «B»): a tab that is always the site itself has no form and no switch.
  const always = (LIVE_ALWAYS_TABS as readonly string[]).includes(tab);
  const on = app !== null && (always || enabled.includes(tab));
  // a tab with its own seam (26.1-16: «Повышение») draws the button in its own bar; here it would be a second one among the common buttons
  const seamTab = (LIVE_SEAM_TABS as readonly string[]).includes(tab);
  const toggle = app === null || seamTab || always ? null : <LiveModeToggle on={on} onToggle={() => {
    onSwitch?.();
    setEnabled((current) => (current.includes(tab) ? current.filter((id) => id !== tab) : [...current, tab]));
  }} />;
  return { on, toggle };
}

/** Owner 2026-11-26 (direction «B», «База вирусов», then «Справочник», then «Информация»): the tabs whose editing surface is always the visitor's page — no form, no «ЖИВОЙ РЕЖИМ». */
export const LIVE_ALWAYS_TABS = ["viruses", "guide", "info"] as const;

export function LiveModeToggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return <button type="button" className="secondary-control live-toggle" aria-pressed={on} title={on ? liveCopy.toggleOnHint : liveCopy.toggleOffHint} onClick={onToggle}>{liveCopy.toggle}</button>;
}

/** LIVE-02: the visitor's own view of the tab's app on the draft, inside the provider of the live tools. */
export function LiveSurface({ tab, bridge }: { tab: string; bridge: LiveEditorBridge }) {
  const app = liveAppForTab(tab);
  if (app === "guide") return <GuideSurface bridge={bridge} />;
  if (app === "info") return <InfoSurface bridge={bridge} />;
  if (app === "broadcasts") return <BroadcastsSurface bridge={bridge} />;
  if (app === "viruses") return <VirusesSurface bridge={bridge} />;
  if (app === "recycle") return <RecycleSurface bridge={bridge} />;
  if (app === "assistant") return <AssistantSurface bridge={bridge} />;
  return null;
}

/**
 * Item 25 (owner 2026-11-25): the live mode shows the layouts the visitor has now. A visitor gets the wide ones («Панель» of «Справочника», the lead of
 * «Сводки») in a maximized window on a screen of 1000px or wider; the live surface has no window of its own, so it takes them when it is itself that wide
 * (the editor maximized on a wide screen), and the normal ones otherwise.
 */
export const LIVE_WIDE_MIN = 1000;
function useWideSurface(): [boolean, (node: HTMLDivElement | null) => void] {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    if (!node || typeof ResizeObserver === "undefined") return;
    // The observer reports the first size as soon as it starts watching, then every change.
    const observer = new ResizeObserver(() => setWide(node.getBoundingClientRect().width >= LIVE_WIDE_MIN));
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return [wide, setNode];
}

/**
 * Owner 2026-11-26 («Справочник», direction «B»): the guide takes the visitor's «Панель» exactly when the visitor would — the window maximized on a
 * screen of 1000px or wider (`windows.guide.maximized && wideViewport`), so a normal editor window shows the normal card page of the same width.
 */
function useWideWindow(): [boolean, (node: HTMLDivElement | null) => void] {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    if (!node || typeof ResizeObserver === "undefined") return;
    // maximizing the window changes the surface's size, so the observer hears it
    const observer = new ResizeObserver(() => {
      const frame = node.closest(".app-window");
      setWide(frame ? frame.classList.contains("is-maximized") && window.innerWidth >= LIVE_WIDE_MIN : node.getBoundingClientRect().width >= LIVE_WIDE_MIN);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return [wide, setNode];
}

/**
 * «Справочник» as the visitor sees it (owner 2026-11-26, direction «B»: always, no form): the sections and their tiles, a tile opens its card page.
 * A section tab or «+ ДОБАВИТЬ РАЗДЕЛ» of the editor's bar brings that section into view; a section or a card added on the page is shown at once
 * (a new card opens with its title ready to type); the tile of the card just left stays marked in the grid.
 */
function GuideSurface({ bridge }: { bridge: LiveEditorBridge }) {
  const [openCardId, setOpenCardId] = useState("");
  const [lastCardId, setLastCardId] = useState("");
  const [wide, surfaceRef] = useWideWindow();
  // what to bring into view once it is drawn: a section (by the bar or the page), or the title of a card just added
  const [reveal, setReveal] = useState<{ kind: "section" | "card"; id: string; type: boolean } | null>(null);
  const [shownSection, setShownSection] = useState(bridge.guideSection);
  if (shownSection !== bridge.guideSection) {
    setShownSection(bridge.guideSection);
    setOpenCardId("");
    setReveal({ kind: "section", id: bridge.guideSection, type: false });
  }
  const openCard = (id: string) => {
    if (!id && openCardId) setLastCardId(openCardId);
    setOpenCardId(id);
  };
  useEffect(() => {
    if (!reveal) return;
    const frame = requestAnimationFrame(() => {
      if (reveal.kind === "section") {
        const section = window.document.getElementById(`guide-grid-${reveal.id}`)?.closest("section");
        section?.scrollIntoView({ block: "start" });
        if (reveal.type) section?.querySelector<HTMLElement>(".guide-section-title .live-editable")?.focus();
      } else {
        const title = window.document.querySelector<HTMLElement>(".live-surface[data-live-app=guide] .guide-page h1 .live-editable");
        title?.focus();
        if (title) window.getSelection()?.selectAllChildren(title);
      }
      setReveal(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [reveal]);
  // Owner 2026-11-27 (batch 13): the editor's bar shows the level of what the page shows — the open card, else the section in view (by the scroll,
  // or the section last pressed in).
  const [inView, setInView] = useState("");
  const setGuidePage = bridge.setGuidePage;
  useEffect(() => { setGuidePage(openCardId || inView); }, [setGuidePage, openCardId, inView]);
  const followScroll = (event: UIEvent<HTMLDivElement>) => {
    const scroller = event.target;
    if (!(scroller instanceof HTMLElement) || !scroller.classList.contains("guide-app") || openCardId) return;
    const top = scroller.getBoundingClientRect().top + 48;
    const shown = Array.from(scroller.querySelectorAll<HTMLElement>(":scope > [data-drop-group]")).find((section) => section.getBoundingClientRect().bottom > top);
    if (shown?.dataset.dropGroup) setInView(shown.dataset.dropGroup);
  };
  const followPress = (event: ReactPointerEvent<HTMLDivElement>) => {
    const section = event.target instanceof Element ? event.target.closest<HTMLElement>(".guide-app > [data-drop-group]") : null;
    if (section?.dataset.dropGroup) setInView(section.dataset.dropGroup);
  };
  const live = createLiveApi("guide", bridge, { onAdded: (kind, id) => {
    if (kind === "section") { bridge.setGuideSection(id); setShownSection(id); setInView(id); setOpenCardId(""); setReveal({ kind: "section", id, type: true }); }
    if (kind === "card") { setOpenCardId(id); setReveal({ kind: "card", id, type: true }); }
  } });
  return <div className={`live-surface${wide ? " is-wide" : ""}`} data-live-app="guide" ref={surfaceRef} onScrollCapture={followScroll} onPointerDownCapture={followPress}>
    <LiveEditContext.Provider value={live}>
      <GuideApp sections={bridge.draft.guideSections} formattedText={bridge.draft.formattedText} openCardId={openCardId} onOpenCard={openCard} hitId={openCardId ? "" : lastCardId} wide={wide} />
    </LiveEditContext.Provider>
  </div>;
}

const noNext = () => undefined;

/**
 * «Информация»: the article on show — the picked page while it lies in the section the editor has open, else that section, else the picked one, else
 * the first section; a vanished id (a removed section) falls through. The page and the editor's bar (InfoPageLevel) read the same answer.
 */
function infoShownEntry(sections: PortiaContent["infoSections"], picked: string, sectionId: string) {
  const fromPick = findInfo(sections, picked);
  const fromEditor = findInfo(sections, sectionId);
  return (fromPick && (!fromEditor || fromPick.section.id === fromEditor.section.id) ? fromPick : fromEditor) ?? fromPick ?? (sections[0] ? { section: sections[0], subsection: null } : null);
}

/**
 * Owner 2026-11-27: the level of the page «Информация» has open (a section or a subsection) stands at the top left of the editor's bar, where the section
 * tabs and «+ ДОБАВИТЬ РАЗДЕЛ» were — the one place the level is set (it is no longer drawn under the article title). The section's picker still raises
 * its subsections and says so in its notice.
 */
export function InfoPageLevel({ sections, page, section, level, apps }: { sections: PortiaContent["infoSections"]; page: string; section: string; level: (id: string, caption: string) => ReactNode; apps?: () => ReactNode }) {
  const entry = infoShownEntry(sections, page, section);
  // Owner 2026-11-27 (batch 13): the level of «Устав» stands here too, the second control of the row, not under the contents.
  return <div className="live-tools live-level-tools etab-level">
    {entry && level(entry.subsection?.id ?? entry.section.id, entry.subsection ? liveCopy.levelOf.infoSubsection(entry.subsection.title || liveCopy.untitled) : liveCopy.levelOf.infoSection(entry.section.title || liveCopy.untitled))}
    {apps?.()}
  </div>;
}

/**
 * Owner 2026-11-27 (batch 13): «Справочник» — who sees what the page shows stands in the editor's bar, where the section tabs were: the open card, else
 * the section in view (the first one before the page reports). Each is named, so the row says which section or card it sets.
 */
export function GuidePageLevel({ sections, page, level }: { sections: PortiaContent["guideSections"]; page: string; level: (id: string, caption: string) => ReactNode }) {
  const found = findGuide(sections, page) ?? (sections[0] ? { section: sections[0], card: null } : null);
  if (!found) return null;
  const caption = found.card ? liveCopy.levelOf.guideCard(found.card.title || liveCopy.untitled) : liveCopy.levelOf.guideSection(found.section.title || liveCopy.untitled);
  return <div className="live-tools live-level-tools etab-level">{level(found.card?.id ?? found.section.id, caption)}</div>;
}

/** Owner 2026-11-27 (batch 13): «База вирусов» — who sees the virus on show stands in the editor's bar beside «+ СОЗДАТЬ ВИРУС», not in the dossier header. */
/** Owner 2026-11-29: the level of the record of the section on show — a virus, a pathogen or a combination («Вирусы · Патогены · Комбинации»). */
export function VirusPageLevel({ viruses, id, level, combinations, combinationLevel }: { viruses: Virus[]; id: string; level: (virus: Virus, caption: string) => ReactNode; combinations?: VirusCombination[]; combinationLevel?: (combination: VirusCombination, caption: string) => ReactNode }) {
  const view = useArchiveView();
  // Owner 2026-12-03: the calculator has no level — it is the editor's own tool, a visitor never gets it.
  if (view.calculator) return null;
  // Owner 2026-11-29 (round 2): the catalog of names has no level of its own.
  if (view.section === "combinations" && view.catalog) return null;
  if (view.section === "combinations") {
    const list = combinations ?? [];
    const combination = list.find((item) => item.id === view.combinationId) ?? list[0];
    if (!combination || !combinationLevel) return null;
    return <div className="live-tools live-level-tools etab-level">{combinationLevel(combination, liveCopy.levelOf.combination(combination.name || liveCopy.untitled))}</div>;
  }
  const list = sectionViruses(viruses, view.section);
  const virus = list.find((item) => item.id === id) ?? list[0];
  if (!virus) return null;
  const caption = view.section === "pathogens" ? liveCopy.levelOf.pathogen(virus.name || liveCopy.untitled) : liveCopy.levelOf.virus(virus.name || liveCopy.untitled);
  return <div className="live-tools live-level-tools etab-level">{level(virus, caption)}</div>;
}

/**
 * Owner 2026-11-29: the section «База вирусов» shows and the combination picked in it. The page and the editor's bar (the create button and the level)
 * read the same answer; one editor runs at a time, so it is one small store of this module, not the draft (nothing of it is saved).
 */
// Owner 2026-12-03: `calculator` — the editor's own tab «Калькулятор» of «База вирусов» is open (components/portia-editor-calculator.tsx).
type ArchiveView = { section: ArchiveSection; combinationId: string; catalog: boolean; calculator: boolean };
let archiveView: ArchiveView = { section: "viruses", combinationId: "", catalog: false, calculator: false };
const archiveListeners = new Set<() => void>();
function setArchiveView(patch: Partial<ArchiveView>) {
  archiveView = { ...archiveView, ...patch };
  for (const listener of archiveListeners) listener();
}
const watchArchiveView = (listener: () => void) => { archiveListeners.add(listener); return () => { archiveListeners.delete(listener); }; };
const readArchiveView = () => archiveView;
function useArchiveView(): ArchiveView {
  return useSyncExternalStore(watchArchiveView, readArchiveView, readArchiveView);
}
const indexNumber = (index: number) => String(index + 1).padStart(2, "0");

/**
 * «Информация» as the visitor sees it: the table of contents on the left, the article on the right (InfoArticle, the visitor's own component, inside the
 * provider). Owner 2026-11-26 (direction «B»): always, no form — the window fills the editor under its bar; what the form did is on the page: the
 * level of the page on show and of «Устав» in the editor's bar (owner 2026-11-27, InfoPageLevel), blocks added between others, a file dropped on a bar.
 */
function InfoSurface({ bridge }: { bridge: LiveEditorBridge }) {
  // Owner 2026-11-27: the picked page is the editor's (bridge.infoPage), so the level in its bar is the level of the page on show.
  const picked = bridge.infoPage;
  const setPicked = bridge.setInfoPage;
  const sections = bridge.draft.infoSections;
  const entry = infoShownEntry(sections, picked, bridge.infoSection);
  // Item 25: as on the site (owner 2026-11-24, variant «в»), the counter of the subsections is a button of its own; a section folded or opened by it keeps that until another is picked.
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map());
  const phone = usePhoneLayout();
  const [phoneView, setPhoneView] = useState<PhoneView>("list");
  const select = (id: string, sectionId: string) => {
    if (phone) { setPhoneView("detail"); phoneViewTop(); }
    setPicked(id);
    bridge.setInfoSection(sectionId);
    setToggled((current) => { if (!current.has(sectionId)) return current; const next = new Map(current); next.delete(sectionId); return next; });
  };
  // A section or subsection the bar adds is put on show at once with its title ready to type, and the editor's own selection follows.
  const [typeTitle, setTypeTitle] = useState("");
  const [addedBlock, setAddedBlock] = useState("");
  const live = createLiveApi("info", bridge, { onAdded: (kind, id, container) => {
    if (kind === "section") { select(id, id); setTypeTitle(id); }
    else if (kind === "subsection" && (container.kind === "info-index" || container.kind === "info-section")) { select(id, container.sectionId); setTypeTitle(id); }
    // Owner 2026-11-26 (batch 11): a block added from the bar at the top of the article (it ends the article) or from a «+» is scrolled into view.
    else if (container.kind === "info-subsection") setAddedBlock(id);
  } });
  const shownId = entry?.subsection?.id ?? entry?.section.id ?? "";
  const documentRef = useRef<HTMLElement>(null);
  // Owner 2026-11-27: a search over the contents (titles and texts); a matching section shows its matching subsections, opened. The site is not filtered.
  const [query, setQuery] = useState("");
  const found = filterInfoIndex(sections, query);
  // «Сделать копию» of the page on show: the copy stands right after it and is opened (one undo step brings the list back).
  const copyPage = (sectionId: string, subsectionId: string | null) => {
    const id = makeId("info");
    bridge.changeDraft((next) => { if (subsectionId) copyInfoSubsection(next, subsectionId, id); else copyInfoSection(next, sectionId, id); });
    select(id, subsectionId ? sectionId : id);
  };
  // Another article starts at its top, as in the visitor's window; a new one has its title selected to type over.
  useEffect(() => { if (documentRef.current) documentRef.current.scrollTop = 0; }, [shownId]);
  useEffect(() => {
    if (!addedBlock) return;
    const frame = requestAnimationFrame(() => { showAdded(documentRef.current, addedBlock); setAddedBlock(""); });
    return () => cancelAnimationFrame(frame);
  }, [addedBlock]);
  useEffect(() => {
    if (!typeTitle || typeTitle !== shownId) return;
    const frame = requestAnimationFrame(() => {
      const title = documentRef.current?.querySelector<HTMLElement>("h1 .live-editable");
      title?.focus();
      if (title) window.getSelection()?.selectAllChildren(title);
      setTypeTitle("");
    });
    return () => cancelAnimationFrame(frame);
  }, [typeTitle, shownId]);
  return <div className="live-surface" data-live-app="info" data-phone-view={phone ? phoneView : undefined}>
    <LiveEditContext.Provider value={live}>
      <div className="info-library">
        <nav className="info-index" aria-label={liveCopy.infoIndex} id="info-sections-list">
          {/* Owner 2026-11-27: «Добавить: Раздел · Подраздел» heads the contents (above the first section), not under the list; «Подраздел» adds to the section on show. */}
          <label className="search-box live-index-search"><span aria-hidden="true">⌕</span><span className="sr-only">{liveCopy.indexSearch}</span><input type="search" value={query} placeholder={liveCopy.indexSearch} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape" && query) { event.stopPropagation(); setQuery(""); } }} />{query ? <button type="button" className="live-index-search-clear" aria-label={liveCopy.indexSearchClear} onClick={() => setQuery("")}><span aria-hidden="true">×</span></button> : null}</label>
          {live.addBar({ kind: "info-index", sectionId: entry?.section.id ?? "" })}
          {found?.size === 0 ? <p className="live-index-nothing">{liveCopy.indexNothing}</p> : null}
          {sections.map((section, index) => {
            const matches = found?.get(section.id);
            if (found && !matches) return null;
            const current = section.id === entry?.section.id;
            const open = matches?.size ? true : toggled.get(section.id) ?? current;
            const count = section.subsections.length;
            const levels = infoPageLevels(section);
            const chip = (level: Parameters<typeof levelChipText>[0]) => <em className="live-level-chip" data-level={level} title={liveCopy.levelChip(levelChipText(level))}>{levelChipText(level)}</em>;
            const copy = (sub: { id: string; title: string } | null) => <span className="live-tools live-remove-wrap live-copy-wrap"><button type="button" className="live-remove live-copy" aria-label={liveCopy.copyPage((sub ? sub.title : section.title) || liveCopy.untitled)} title={liveCopy.copyPage((sub ? sub.title : section.title) || liveCopy.untitled)} onClick={() => copyPage(section.id, sub?.id ?? null)}><span aria-hidden="true">⧉</span></button></span>;
            // A section is a row of the order list, and so is each of its subsections; the keyboard button stands inside the row, the × beside the button.
            const order = live.order({ kind: "info-sections" }, index, section.title);
            return <div key={section.id} className="live-index-row" {...order.rowProps}>
              {order.handle}
              <div className="info-section-row">
                <button type="button" className={current && !entry?.subsection ? "active" : ""} data-info-id={section.id} onClick={() => select(section.id, section.id)}>
                  <small>{indexNumber(index)}</small><span>{section.title || liveCopy.untitled} {chip(levels.section)}</span>
                </button>
                {count ? <button type="button" className="info-sub-toggle" aria-expanded={open} aria-controls={`live-info-subsections-${section.id}`} aria-label={liveCopy.infoSubsections(count)} onClick={() => setToggled((map) => new Map(map).set(section.id, !open))}><em className="info-sub-marker" aria-hidden="true">{open ? "▾" : "▸"} {liveCopy.infoSubsectionsShort(count)}</em></button> : null}
              </div>
              {current && !entry?.subsection ? copy(null) : null}
              {live.remove({ kind: "info-section", sectionId: section.id }, section.title)}
              {open && count ? <div className="info-subsections" id={`live-info-subsections-${section.id}`}>{section.subsections.map((sub, subIndex) => {
                if (matches?.size && !matches.has(sub.id)) return null;
                const subOrder = live.order({ kind: "info-subsections", sectionId: section.id }, subIndex, sub.title);
                return <div key={sub.id} className="live-index-row" {...subOrder.rowProps}>
                  {subOrder.handle}
                  <button type="button" className={sub.id === entry?.subsection?.id ? "active" : ""} data-info-id={sub.id} title={sub.title || liveCopy.untitled} onClick={() => select(sub.id, section.id)}>
                    <small>{indexNumber(index)}.{subIndex + 1}</small><span>{sub.title || liveCopy.untitled}</span>{chip(levels.subsections.get(sub.id) ?? levels.section)}
                  </button>
                  {sub.id === entry?.subsection?.id ? copy(sub) : null}
                  {live.remove({ kind: "info-subsection", sectionId: section.id, subsectionId: sub.id }, sub.title)}
                </div>;
              })}</div> : null}
            </div>;
          })}
        </nav>
        <article className="info-document" ref={documentRef}>
          {phone && phoneView === "detail" && <PhoneBackBar onBack={() => { setPhoneView("list"); phoneViewTop(); }} />}
          {entry ? <InfoArticle key={entry.subsection?.id ?? entry.section.id} section={entry.section} subsection={entry.subsection} formattedText={bridge.draft.formattedText} phone={false} next={null} onNext={noNext} /> : <p className="guide-section-empty">{liveCopy.infoEmpty}</p>}
        </article>
      </div>
    </LiveEditContext.Provider>
  </div>;
}

/** «Сводка» as the visitor sees it: the header, the tabs «Новости» / «Квесты» and the feed of cards (BroadcastCard) in the visitor's order by dates, here with the entries not yet shown to visitors too. */
function BroadcastsSurface({ bridge }: { bridge: LiveEditorBridge }) {
  const [today] = useState(() => localDateKey(new Date()));
  const tab = bridge.broadcastTab;
  // An entry the bar adds comes with its tab, so it is on show at once.
  const live = createLiveApi("broadcasts", bridge, { onAdded: (kind) => bridge.setBroadcastTab(kind === "news" ? "news" : "quests") });
  const items = liveBroadcastFeed(bridge.draft.broadcasts, tab, today);
  // Item 25: a wide surface with 2+ records shows the visitor's «Главная новость» (broadcastLead): the first large on the left, the rest in two columns.
  const [wide, surfaceRef] = useWideSurface();
  const split = wide && items.length > 1 ? broadcastLead(items) : null;
  return <div className={`live-surface${wide ? " is-wide" : ""}`} data-live-app="broadcasts" ref={surfaceRef}>
    <LiveEditContext.Provider value={live}>
      <div className="broadcasts-app">
        <BroadcastsHeader />
        <div className="editor-tabs broadcast-tabs">
          {broadcastTabs.map(([id, label]) => <button key={id} type="button" className={tab === id ? "active" : ""} aria-pressed={tab === id} onClick={() => bridge.setBroadcastTab(id)}>{label} {liveBroadcastFeed(bridge.draft.broadcasts, id, today).length}</button>)}
        </div>
        {split ? <div className="broadcast-grid has-lead">
          <div className="broadcast-lead">{split.lead && <BroadcastCard item={split.lead} today={today} formattedText={bridge.draft.formattedText} lead />}</div>
          <div className="broadcast-rest">{split.rest.map((item) => <BroadcastCard key={item.id} item={item} today={today} formattedText={bridge.draft.formattedText} />)}</div>
        </div> : <div className="broadcast-grid">
          {items.map((item) => <BroadcastCard key={item.id} item={item} today={today} formattedText={bridge.draft.formattedText} />)}
          {!items.length && <div className="broadcast-empty empty-state"><span>{liveCopy.broadcastsEmpty}</span></div>}
        </div>}
        {live.addBar({ kind: "broadcasts" })}
      </div>
    </LiveEditContext.Provider>
  </div>;
}

/**
 * Owner 2026-11-28 (editor on phones): below 600px «База вирусов» and «Информация» show the list first; a press on a row opens the record over the
 * whole width with «← Назад» above it, and «Назад» brings the list back. Above 600px both stand side by side as before (no mark is set).
 */
const PHONE_LAYOUT = "(max-width: 600px)";
const watchPhoneLayout = (change: () => void) => {
  const query = window.matchMedia(PHONE_LAYOUT);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
};
export function usePhoneLayout() {
  return useSyncExternalStore(watchPhoneLayout, () => window.matchMedia(PHONE_LAYOUT).matches, () => false);
}
type PhoneView = "list" | "detail";
/** The new half starts at the top of the page: the window's tabs and the record (or the list) are seen at once. */
const phoneViewTop = () => window.requestAnimationFrame(() => window.scrollTo({ top: 0 }));
function PhoneBackBar({ onBack }: { onBack: () => void }) {
  return <div className="guide-back-bar live-phone-back"><button type="button" aria-label={liveCopy.phoneBackToList} onClick={onBack}><span aria-hidden="true">←</span><span className="guide-back-label">{liveCopy.phoneBack}</span></button></div>;
}

// The editor sees every level (shownViewerLevel gives 5 to the editor); a record is closed only by the server mark, which a draft never carries.
const editorLevel = 5;

/**
 * «База вирусов» as the visitor sees it: the list of the archive on the left (the visitor's rows, held to reorder), the card of the chosen virus on the right
 * (VirusRecord, the visitor's own card, inside the provider). A scientist's record opens as the visitor's document, in the same place.
 */
function VirusesSurface({ bridge }: { bridge: LiveEditorBridge }) {
  const view = useArchiveView();
  const section = view.section;
  // Owner 2026-11-29: the list of the section on show; a row keeps its place in the whole list (the order handle moves it there).
  const viruses = section === "combinations" ? [] : sectionViruses(bridge.draft.viruses, section);
  const [picked, setPicked] = useState(bridge.virusId);
  const [openLog, setOpenLog] = useState<string | null>(null);
  // Owner 2026-11-26: the visitor's own search of the list (the same field, the same match by name or code), so the list stands where the visitor's does.
  const [query, setQuery] = useState("");
  // Owner 2026-11-26 (batch 11): «+ СОЗДАТЬ ВИРУС» of the editor's bar picks the new virus in the editor; the page follows it at once (a search that
  // would hide it is cleared). A pick on the page itself sets both, so it changes nothing here.
  const [followed, setFollowed] = useState(bridge.virusId);
  const phone = usePhoneLayout();
  const [phoneView, setPhoneView] = useState<PhoneView>("list");
  if (followed !== bridge.virusId) {
    setFollowed(bridge.virusId);
    if (bridge.virusId && bridge.virusId !== picked) { setPicked(bridge.virusId); setOpenLog(null); setQuery(""); setPhoneView("detail"); }
  }
  // Owner 2026-11-29 (round 2): on a phone the catalog of names and a combination made in the bar open over the list, as a virus made there does.
  const [followedView, setFollowedView] = useState(`${view.catalog}:${view.combinationId}`);
  if (followedView !== `${view.catalog}:${view.combinationId}`) {
    setFollowedView(`${view.catalog}:${view.combinationId}`);
    if (view.catalog || view.combinationId) setPhoneView("detail");
  }
  const needle = query.trim().toLocaleLowerCase("ru");
  // What is shown: the picked virus, else the one the editor has open, else the first; a vanished id (a removed virus) falls through.
  const virus = viruses.find((item) => item.id === picked) ?? viruses.find((item) => item.id === bridge.virusId) ?? viruses[0] ?? null;
  const select = (id: string) => { setPicked(id); setOpenLog(null); bridge.setVirusId(id); if (phone) { setPhoneView("detail"); phoneViewTop(); } };
  const live = createLiveApi("viruses", bridge);
  const pathogens = section === "pathogens";
  // Owner 2026-11-29 (round 2): the words of the section on show (a pathogen is not a virus), the same as the visitor's window.
  const words = archiveWords[section];
  const rows = viruses.map((item, index) => ({ item, index, at: bridge.draft.viruses.indexOf(item) })).filter(({ item }) => !needle || `${item.name} ${item.code}`.toLocaleLowerCase("ru").includes(needle));
  const switchSection = (next: ArchiveSection) => {
    setArchiveView({ section: next, calculator: false });
    setQuery("");
    setOpenLog(null);
    if (next !== "combinations") { const first = sectionViruses(bridge.draft.viruses, next)[0]; if (first) { setPicked(first.id); bridge.setVirusId(first.id); } }
  };
  // Owner 2026-12-03 («калькулятор — отдельной вещью», «сперва только для редакторов»): the calculator is a tab of the editor alone.
  const calculatorTab = <button type="button" className={view.calculator ? "active" : ""} aria-current={view.calculator ? "true" : undefined} onClick={() => { setArchiveView({ calculator: true }); setQuery(""); setOpenLog(null); }}>{calculatorCopy.tab}</button>;
  const tabs = <ArchiveSectionTabs value={view.calculator ? null : section} onChange={switchSection} extra={calculatorTab} />;
  const phoneBack = phone && phoneView === "detail" ? <PhoneBackBar onBack={() => { setPhoneView("list"); phoneViewTop(); }} /> : null;
  // One surface of the app: the calculator is a view of «База вирусов», not an app of its own (LIVE-01 counts the surfaces).
  return <div className="live-surface" data-live-app="viruses" data-phone-view={phone ? phoneView : undefined}>
    {tabs}
    {view.calculator ? <CombinationCalculator draft={bridge.draft} changeDraft={bridge.changeDraft} newId={() => makeId("rule")} />
    : section === "combinations" ? <CombinationsBrowser combinations={bridge.draft.combinations ?? []} records={bridge.draft.viruses} picked={view.combinationId} onPick={(id) => { setArchiveView({ combinationId: id, catalog: false }); if (phone) { setPhoneView("detail"); phoneViewTop(); } }} edit={combinationEditOf(bridge)} detailTop={phoneBack}
      record={view.catalog ? <VirusCatalogEditor bridge={bridge} onClose={() => setArchiveView({ catalog: false })} /> : undefined} />
    : <LiveEditContext.Provider value={live}>
      <div className="archive-grid">
        <aside className="archive-browser" aria-label={words.list}>
          <div className="browser-heading"><div><h1>{words.title}</h1></div><span className="record-count">{String(viruses.length).padStart(2, "0")}</span></div>
          <label className="search-box"><span aria-hidden="true">⌕</span><span className="sr-only">{words.searchLabel}</span><input value={query} onChange={(event) => setQuery(event.target.value)} type="search" placeholder={words.search} /></label>
          <div className="browser-labels" aria-hidden="true"><span>{words.labels[0]}</span><span>{words.labels[1]}</span></div>
          <div className="virus-list" role="listbox" aria-label={words.records}>
            {rows.map(({ item, index, at }) => {
              const order = live.order({ kind: "viruses" }, at, item.name);
              return <div key={item.id} className="live-index-row" {...order.rowProps}>
                {!needle && order.handle}
                <button type="button" role="option" aria-selected={item.id === virus?.id} className={`virus-row${item.id === virus?.id ? " active" : ""}`} onClick={() => select(item.id)}>
                  <span className="row-index">{indexNumber(index)}</span>
                  <span className="row-main"><strong>{item.name || liveCopy.untitled}</strong><small>{item.code}</small><RowBadges virus={item} /></span>
                  <span className="row-status">{item.status}</span>
                </button>
              </div>;
            })}
            {!viruses.length && <div className="list-empty">{pathogens ? liveCopy.pathogensEmpty : liveCopy.virusesEmpty}</div>}
            {viruses.length > 0 && !rows.length && <div className="list-empty">{liveCopy.virusesNoMatch}</div>}
          </div>
        </aside>
        <article className="record-view">
          {phoneBack}
          {!virus
            ? <ArchiveEmpty section={section} state={viruses.length ? "pick" : "empty"} />
            : openLog
              ? <ScientistDocument key={openLog} virus={virus} logId={openLog} viewerLevel={editorLevel} onBack={() => setOpenLog(null)} />
              : <VirusRecord virus={virus} formattedText={bridge.draft.formattedText} viewerLevel={editorLevel} onOpenLog={setOpenLog} />}
        </article>
      </div>
    </LiveEditContext.Provider>}
  </div>;
}

/**
 * Owner 2026-11-26 (batch 11): «+ СОЗДАТЬ ВИРУС» — always at the top left of «База вирусов», in the editor's bar under the tabs (where the other tabs
 * have «+ ДОБАВИТЬ РАЗДЕЛ»), not under the list. It adds the virus as the list's bar did (applyLiveAdd) and picks it.
 */
export function VirusCreateButton({ draft, changeDraft, onCreated }: { draft: PortiaContent; changeDraft: LiveEditorBridge["changeDraft"]; onCreated: (id: string) => void }) {
  const container = { kind: "viruses" } as const;
  const blocked = liveAddBlocked(draft, container, "virus");
  // Owner 2026-11-29: the button makes a record of the section on show — a virus, a pathogen (the same record with its marker) or a combination.
  const { section, catalog, calculator } = useArchiveView();
  // Owner 2026-12-03: the calculator adds its rules itself («+ ПРАВИЛО» in its own table).
  if (calculator) return null;
  if (section === "combinations") return <div className="editor-section-addbar"><div className="editor-section-addbar-row">
    <button type="button" className="secondary-control" onClick={() => {
      const id = makeId("combination");
      changeDraft((next) => { addCombination(next, id); });
      setArchiveView({ combinationId: id, catalog: false });
    }}>{liveCopy.combinationCreate}</button>
    {/* Owner 2026-11-29 (round 2): the owner's catalog of virus names opens in place of the record (read only for another editor). */}
    <button type="button" className="secondary-control" aria-pressed={catalog} onClick={() => setArchiveView({ catalog: !catalog })}>{liveCopy.catalog.open(catalogNames(draft.virusCatalog).length + pathogenCatalogNames(draft.pathogenCatalog).length)}</button>
  </div></div>;
  const pathogen = section === "pathogens";
  return <div className="editor-section-addbar"><div className="editor-section-addbar-row">
    <button type="button" className="secondary-control" disabled={blocked} title={blocked ? liveCopy.full : undefined} onClick={() => {
      if (blocked) return;
      const id = liveNewId(container, "virus");
      changeDraft((next) => { applyLiveAdd(next, container, "virus", id); if (pathogen) { const made = next.viruses.find((item) => item.id === id); if (made) Object.assign(made, { kind: "pathogen", ...liveCopy.pathogenNew }); } });
      onCreated(id);
    }}>{pathogen ? liveCopy.pathogenCreate : liveCopy.virusCreate}</button>
  </div></div>;
}

/**
 * Owner 2026-12-08: before the catalog goes — the names the cards and the rules use without a record become records of the base (level 5, blank),
 * the names nobody uses are dropped, the catalog is stored empty. One press, one undo step; the owner sees both lists first.
 */
function CatalogMigration({ bridge }: { bridge: LiveEditorBridge }) {
  const plan = catalogMigrationPlan(bridge.draft);
  const catalogLeft = catalogNames(bridge.draft.virusCatalog).length + pathogenCatalogNames(bridge.draft.pathogenCatalog).length;
  if (!plan.create.length && !catalogLeft) return <p className="combo-catalog-migrate is-done">Каталог пуст: все имена — записи базы.</p>;
  return <section className="combo-catalog-migrate" aria-label="Перенести каталог в базу">
    <h3>Перенести каталог в базу</h3>
    {plan.create.length > 0 && <p><b>Станут записями (допуск 5):</b> {plan.create.map((item) => `${item.name}${item.kind === "pathogen" ? " (патоген)" : ""}`).join(", ")}</p>}
    {plan.drop.length > 0 && <p><b>Удалятся, нигде не используются:</b> {plan.drop.join(", ")}</p>}
    <button type="button" className="primary-control" onClick={() => bridge.changeDraft((next) => { applyCatalogMigration(next, () => makeId("virus")); })}>ПЕРЕНЕСТИ И ОЧИСТИТЬ КАТАЛОГ</button>
  </section>;
}

/**
 * Owner 2026-11-29 (round 2): the owner's catalog of virus names a card of a combination may pick — add, rename (the cards that named it follow),
 * remove. Another editor reads it (the server refuses their save that changes it, lib/content-save.ts). Each change is one undo step.
 */
function VirusCatalogEditor({ bridge, onClose }: { bridge: LiveEditorBridge; onClose: () => void }) {
  const owner = bridge.catalogOwner === true;
  const total = catalogNames(bridge.draft.virusCatalog).length + pathogenCatalogNames(bridge.draft.pathogenCatalog).length;
  return <div className="record-body content-fade combo-catalog">
    <header className="record-header">
      <div><span className="record-code">{liveCopy.catalog.code(total)}</span><h2>{liveCopy.catalog.title}</h2></div>
      <button type="button" className="combo-catalog-done" onClick={onClose}>{liveCopy.catalog.done}</button>
    </header>
    <div className="record-document">
      <p className="combo-catalog-note">{owner ? liveCopy.catalog.owner : liveCopy.catalog.readOnly}</p>
      {owner && <CatalogMigration bridge={bridge} />}
      <CatalogNames bridge={bridge} owner={owner} kind="virus" />
      <CatalogNames bridge={bridge} owner={owner} kind="pathogen" />
    </div>
  </div>;
}

/** Owner 2026-11-29 (round 3): one list of the catalog — the names of viruses, or the names of pathogens («УКРЕПЛЕНИЕ», «ПАРЕГОРИЯ», «ЛИКВИДАЦИЯ»). */
function CatalogNames({ bridge, owner, kind }: { bridge: LiveEditorBridge; owner: boolean; kind: CatalogKind }) {
  const names = kind === "pathogen" ? pathogenCatalogNames(bridge.draft.pathogenCatalog) : catalogNames(bridge.draft.virusCatalog);
  const inBase = new Set(bridge.draft.viruses.filter((virus) => (kind === "pathogen") === (virus.kind === "pathogen")).map((virus) => virusNameKey(virus.name)));
  const [typed, setTyped] = useState("");
  const [refused, setRefused] = useState(false);
  const words = liveCopy.catalog.kinds[kind];
  const add = () => {
    let added = false;
    bridge.changeDraft((next) => { added = addCatalogName(next, typed, kind); });
    if (added) { setTyped(""); setRefused(false); } else if (typed.trim()) setRefused(true);
  };
  return <section className={`combo-catalog-part is-${kind}`}>
    <div className="section-kicker"><span>{kind === "pathogen" ? "02" : "01"}</span>{words.title}</div>
    {owner && <form className="combo-catalog-add" onSubmit={(event) => { event.preventDefault(); add(); }}>
      <input value={typed} maxLength={MAX_VIRUS_CATALOG_NAME_LENGTH} onChange={(event) => { setTyped(event.target.value); setRefused(false); }} placeholder={words.addPlaceholder} aria-label={words.addLabel} aria-invalid={refused || undefined} />
      <button type="submit" className="secondary-control live-button" disabled={!typed.trim()}>{liveCopy.catalog.add}</button>
      {refused && <span className="combo-catalog-error" role="status">{liveCopy.catalog.taken}</span>}
    </form>}
    <ol className="combo-catalog-list" aria-label={words.title}>
      {names.map((name, index) => <li key={`${index}:${name}`} className="combo-catalog-row">
        <i className={`combo-source is-${kind === "pathogen" ? "pathogen" : "catalog"}`} aria-hidden="true" />
        <span className="combo-slot-index">{indexNumber(index)}</span>
        {owner
          ? <LiveCommitText value={name} label={`${liveCopy.catalog.name} ${indexNumber(index)}`} className="combo-catalog-name" maxLength={MAX_VIRUS_CATALOG_NAME_LENGTH} onCommit={async (raw) => { let renamed = false; bridge.changeDraft((next) => { renamed = renameCatalogName(next, index, raw, kind); }); return renamed || raw.trim() === name; }} />
          : <span className="combo-catalog-name">{name}</span>}
        {inBase.has(virusNameKey(name)) && <small className="combo-catalog-base">{liveCopy.catalog.inBase}</small>}
        {owner && <button type="button" className="combo-slot-remove" aria-label={`${liveCopy.catalog.remove}: ${name}`} title={liveCopy.catalog.remove} onClick={() => bridge.changeDraft((next) => { removeCatalogName(next, index, kind); })}><span aria-hidden="true">×</span></button>}
      </li>)}
    </ol>
  </section>;
}

/**
 * Owner 2026-11-29 (round 3): «Получен из» of a pathogen — a chip a virus with «×» to take it out, «+ ВИРУС» opens the compact search of the viruses
 * (the catalog and the viruses of the base, each with its source mark). One change is one undo step; the pathogen may lie in the recycle bin.
 */
function LiveDerivedFrom({ bridge, virus }: { bridge: LiveEditorBridge; virus: Virus }) {
  const names = virus.derivedFrom ?? [];
  const taken = new Set(names.map(virusNameKey));
  // Owner 2026-11-29 (round 3): the viruses of the catalog and of the base, and the pathogens (the catalog of pathogen names among them), never itself.
  const own = virusNameKey(virus.name);
  const choices = combinationSourcedChoices(bridge.draft).filter((choice) => !taken.has(virusNameKey(choice.name)) && virusNameKey(choice.name) !== own);
  const write = (update: (list: string[]) => void) => bridge.changeDraft((next) => {
    const target = [...next.viruses, ...next.recycledViruses].find((item) => item.id === virus.id);
    if (!target) return;
    const list = [...(target.derivedFrom ?? [])];
    update(list);
    if (list.length) target.derivedFrom = list; else delete target.derivedFrom;
  });
  return <span className="live-tools derived-edit">
    <ul className="derived-chips">{names.map((name, index) => <li key={`${index}:${name}`} className="derived-chip">{name}<button type="button" className="derived-chip-remove" aria-label={`${liveCopy.derivedRemove}: ${name}`} title={liveCopy.derivedRemove} onClick={() => write((list) => { list.splice(index, 1); })}><span aria-hidden="true">×</span></button></li>)}</ul>
    {names.length < MAX_DERIVED_FROM && <VirusPicker value="" adding={liveCopy.derivedAdd} addingLabel={liveCopy.derivedAddLabel} choices={choices} onPick={(choice) => write((list) => { if (!list.some((name) => virusNameKey(name) === virusNameKey(choice.name))) list.push(choice.name); })} />}
  </span>;
}

/** Owner 2026-11-29: the ways «Комбинации» change the draft, over the editor's bridge (each change is one undo step of the editor). */
function combinationEditOf(bridge: LiveEditorBridge): CombinationEdit {
  const change: CombinationEdit["change"] = (id, update) => bridge.changeDraft((next) => { const combination = findCombination(next, id); if (combination) update(combination); });
  return {
    choices: combinationSourcedChoices(bridge.draft),
    catalog: bridge.draft.combinationPhrases ?? { pros: [], cons: [] },
    change,
    addPhrase: (id, side, text) => bridge.changeDraft((next) => { addCombinationPhrase(next, id, side, text); }),
    text: ({ value, label, onCommit, className, multiline, placeholder }) => <LiveCommitText value={value} label={label} className={className} multiline={multiline} placeholder={placeholder} onCommit={async (raw) => { onCommit(multiline ? raw : raw.trim()); return true; }} />,
    image: (combination, picture) => <LiveImage bridge={bridge} target={{ kind: "combination-image", combinationId: combination.id }} value={combination.image} framing={combination.imageFraming}>{picture}</LiveImage>,
    // Owner 2026-11-29 (round 3): a combination has no bin — its delete is the permanent one, with the same question as a virus's.
    tools: (combination) => <div className="live-tools live-record-tools"><ForeverDelete name={`Комбинация «${combination.name || liveCopy.untitled}»`} onDelete={() => { bridge.changeDraft((next) => { removeCombination(next, combination.id); }); announceRemoval(); }} /></div>,
    // Owner 2026-11-29 (round 2): a card of the sequence is held to reorder with the editor's one drag (one drop, one undo step).
    cardHandle: (combination, index, label) => <OrderDragHandle index={index} label={label} onMove={(from, to) => change(combination.id, (item) => { moveCombinationCard(item, from, to); })} />,
    row: (index, title, row, searching) => <div className="live-index-row" data-sort-index={index} data-sort-list="combinations">
      {!searching && <OrderDragHandle index={index} label={title || liveCopy.untitled} onMove={(from, to) => bridge.changeDraft((next) => { moveCombination(next, from, to); })} />}
      {row}
    </div>,
  };
}

/**
 * Owner 2026-11-26 («База вирусов», direction «B»): the right side of the dossier header in the editor — the status as the visitor's plate and
 * «В КОРЗИНУ» (the editor's own question). Owner 2026-11-27 (batch 13): who sees the virus is in the editor's bar (VirusPageLevel). Only the archive has them.
 */
function LiveRecordTools({ bridge, virus, status }: { bridge: LiveEditorBridge; virus: Virus; status: ReactNode }) {
  return <div className="live-tools live-record-tools">
    <span className="live-status-tools">{status}<LiveStatusPresets bridge={bridge} virus={virus} /></span>
    {bridge.recycleVirus && <button type="button" className="danger-control live-button" title={liveCopy.recycleHint} aria-label={`${liveCopy.recycleHint}: ${virus.name || liveCopy.untitled}`} onClick={() => bridge.recycleVirus?.(virus.id)}>{liveCopy.recycle}</button>}
    {bridge.recycleVirus && bridge.draft.viruses.some((item) => item.id === virus.id) && <ForeverDelete name={`${virus.kind === "pathogen" ? "Патоген" : "Вирус"} «${virus.name || liveCopy.untitled}»`} hiddenIn={combinationsHidingRecord(bridge.draft, virus.id)} onDelete={() => {
      const pathogen = virus.kind === "pathogen";
      const next = bridge.draft.viruses.find((item) => item.id !== virus.id && (item.kind === "pathogen") === pathogen);
      bridge.closeFormatterFor(...liveRemovedKeys(bridge.draft, { kind: "recycled-virus", virusId: virus.id }));
      bridge.changeDraft((draft) => { removeVirusForever(draft, virus.id); });
      bridge.setVirusId(next?.id ?? "");
      announceRemoval();
    }} />}
  </div>;
}

/**
 * Owner 2026-11-29 (round 3): «УДАЛИТЬ НАВСЕГДА» — a virus, a pathogen or a combination goes at once, not to the bin. The question always comes first
 * («Удалить навсегда? Это нельзя отменить после сохранения.», focus on «ОТМЕНА»); ↶ / Ctrl+Z still brings it back before the save.
 */
function ForeverDelete({ name, hiddenIn = 0, onDelete }: { name: string; hiddenIn?: number; onDelete: () => void }) {
  const [asked, setAsked] = useState(false);
  return <>
    <button type="button" className="danger-control live-button live-forever" aria-label={`${liveCopy.forever}: ${name}`} onClick={() => setAsked(true)}>{liveCopy.forever}</button>
    {asked && createPortal(<ConfirmDialog
      title={liveCopy.foreverTitle}
      text={liveCopy.foreverText(name) + (hiddenIn > 0 ? liveCopy.foreverHidden(hiddenIn) : "")}
      onCancel={() => setAsked(false)}
      actions={[
        { label: liveCopy.foreverConfirm, tone: "danger", onClick: () => { setAsked(false); onDelete(); } },
        { label: liveCopy.removeCancel, tone: "secondary", autoFocus: true, onClick: () => setAsked(false) },
      ]}
    />, document.body)}
  </>;
}

/**
 * Owner 2026-11-26 (batch 9): «▾» beside the status plate opens the quick choices «Изолирован», «Наблюдение», «Ликвидирован» on the panel the level
 * plates use; a press writes the status and closes it, Esc or a press elsewhere closes it. A free word is still typed in the plate.
 */
function LiveStatusPresets({ bridge, virus }: { bridge: LiveEditorBridge; virus: Virus }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  return <span className="live-status-presets" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false); }} onKeyDown={(event) => { if (event.key === "Escape" && open) { event.stopPropagation(); setOpen(false); } }}>
    <button type="button" className="access-level-toggle live-status-toggle" aria-label={liveCopy.statusPick} title={liveCopy.statusPick} aria-expanded={open} aria-controls={listId} onClick={() => setOpen((current) => !current)}><span aria-hidden="true">{open ? "▴" : "▾"}</span></button>
    <span className="access-level-options live-status-options" id={listId} role="group" aria-label={liveCopy.statusPick} hidden={!open}>
      {liveCopy.statusPresets.map((word) => <button key={word} type="button" className="secondary-control live-button" aria-pressed={virusStatusText(virus.status.trim()) === word} onClick={() => { bridge.changeDraft((next) => { applyLiveText(next, { kind: "virus-status", virusId: virus.id }, word); }); setOpen(false); }}>{word}</button>)}
    </span>
  </span>;
}

/**
 * «Корзина» as the visitor sees it: the heading, the columns of the list, the rows (files and viruses together, held to reorder) and the viewer of the chosen one laid over the list
 * (TrashViewer, the visitor's own, inside the provider). A file is edited in its viewer; a virus of the bin shows the same live card as the archive.
 */
function RecycleSurface({ bridge }: { bridge: LiveEditorBridge }) {
  const draft = bridge.draft;
  const keys = liveRecycleKeys(draft);
  // The key of the open row ("file:<id>" / "virus:<id>"); nothing is open at first, as in the visitor's window. A removed row closes its viewer.
  const [picked, setPicked] = useState<string | null>(null);
  const [openLog, setOpenLog] = useState<string | null>(null);
  const entryOf = (key: string): TrashEntry | null => {
    const id = key.slice(key.indexOf(":") + 1);
    if (key.startsWith("virus:")) { const virus = (draft.recycledViruses ?? []).find((item) => item.id === id); return virus ? { type: "virus", virus } : null; }
    const file = draft.recycleFiles.find((item) => item.id === id);
    return file ? { type: "file", file } : null;
  };
  const open = picked && keys.includes(picked) ? entryOf(picked) : null;
  const select = (key: string | null) => {
    setPicked(key);
    setOpenLog(null);
    if (key?.startsWith("virus:")) { bridge.setRecycledVirusId(key.slice(6)); bridge.setRecycleFileId(""); }
    else if (key?.startsWith("file:")) { bridge.setRecycleFileId(key.slice(5)); bridge.setRecycledVirusId(""); }
  };
  // A file the bar adds is opened at once, like the editor's own «+ ДОБАВИТЬ ФАЙЛ» selects it.
  const live = createLiveApi("recycle", bridge, { onAdded: (kind, id) => { if (kind === "file") select(`file:${id}`); } });
  return <div className="live-surface" data-live-app="recycle">
    <LiveEditContext.Provider value={live}>
      <div className={`trash-app${open ? " is-viewing" : ""}`}>
        <TrashHeader />
        <div className="trash-layout">
          <div className="trash-files">
            <TrashListHead />
            {keys.map((key, index) => {
              const entry = entryOf(key);
              if (!entry) return null;
              const order = live.order({ kind: "recycle" }, index, entry.type === "virus" ? entry.virus.name : entry.file.name);
              return <div key={key} className="live-index-row" {...order.rowProps}>
                {order.handle}
                <TrashFileRow entry={entry} active={key === picked} onOpen={() => select(key)} />
              </div>;
            })}
            {!keys.length && <div className="editor-empty empty-state"><strong>{liveCopy.trashEmpty}</strong></div>}
          </div>
          {open && <TrashViewer key={picked} entry={open} formattedText={draft.formattedText} viruses={[...draft.viruses, ...(draft.recycledViruses ?? [])]} linkChoices={draft.viruses} viewerLevel={editorLevel} onClose={() => select(null)} openLog={openLog} onOpenLog={setOpenLog} onCloseLog={() => setOpenLog(null)} />}
        </div>
        {live.addBar({ kind: "recycle" })}
      </div>
    </LiveEditContext.Provider>
  </div>;
}

/**
 * «Вивьян» as the visitor sees her: every phrase is her bubble (the visitor's own classes and the visitor's FormattedText, so a GIF of a phrase plays), grouped by the
 * moment she says it. A phrase is edited in place of its bubble; the formatting of a group is one document, which the model cuts per phrase (lib/live-edit.ts).
 */
function AssistantSurface({ bridge }: { bridge: LiveEditorBridge }) {
  const live = createLiveApi("assistant", bridge);
  // Owner 2026-11-26 (the lag): the rows are memoised, so a row that did not change keeps its render; it gets a bridge that always reaches the editor's latest one.
  const [rowBridge] = useState(() => latestBridge(bridge));
  useLayoutEffect(() => { rowBridge.follow(bridge); });
  return <div className="live-surface" data-live-app="assistant">
    <LiveEditContext.Provider value={live}>
      <div className="assistant-live">
        <div className="assistant-live-head"><h1>{liveCopy.assistantTitle}</h1><LiveTiming bridge={bridge} /></div>
        {LIVE_PHRASE_GROUPS.map((group) => {
          const lines = livePhraseLines(bridge.draft, group);
          // Owner 2026-11-26 (the lag): the formatting of the whole group in one pass, and a row keyed by its place from the end. A new phrase comes at
          // the top, so every other phrase keeps its row (its text, its open field) instead of every row taking its neighbour's text.
          const slices = livePhraseSlices(bridge.draft, group);
          return <section key={group} className="assistant-live-group" data-group={group} aria-label={liveCopy.assistantGroups[group]}>
            <h2>{liveCopy.assistantGroups[group]}</h2>
            {/* Owner 2026-11-26: adding a phrase is at the top of its group, and the new phrase appears there at once. */}
            {live.addBar({ kind: "assistant-group", group })}
            <div className="assistant-live-list">
              {/* the last phrase of «обида», «бездействие» and «активность» stays: the save would bring a default phrase back */}
              {lines.map((line, index) => <AssistantPhraseRow key={lines.length - index} bridge={rowBridge} group={group} index={index} text={line} document={slices[index]} removable={group === "advice" || lines.length > 1} />)}
              {!lines.length && <div className="assistant-live-empty empty-state"><span>{liveCopy.assistantEmpty}</span></div>}
            </div>
          </section>;
        })}
      </div>
    </LiveEditContext.Provider>
  </div>;
}

/** A bridge whose every member is read from the editor's latest bridge at the moment it is used (`follow` hands it the new one after each render). */
function latestBridge(first: LiveEditorBridge): LiveEditorBridge & { follow: (next: LiveEditorBridge) => void } {
  let current = first;
  const follow = (next: LiveEditorBridge) => { current = next; };
  return new Proxy({ follow } as LiveEditorBridge & { follow: typeof follow }, { get: (target, key) => (key === "follow" ? target.follow : current[key as keyof LiveEditorBridge]) });
}

type PhraseRowProps = { bridge: LiveEditorBridge; group: LivePhraseGroup; index: number; text: string; document?: RichTextDocument; removable: boolean };
const sameDocument = (a?: RichTextDocument, b?: RichTextDocument) => a === b || (a !== undefined && b !== undefined && JSON.stringify(a) === JSON.stringify(b));

/** One phrase of «Вивьян» as her bubble, with its ×. Drawn again only when its place, its text or its formatting changes (owner 2026-11-26: the lag of add and remove). */
const AssistantPhraseRow = memo(function AssistantPhraseRow({ bridge, group, index, text, document, removable }: PhraseRowProps) {
  return <div className="assistant-live-row">
    <div className="assistant-bubble assistant-live-bubble">
      <span>{liveCopy.assistantHeadings[group]}</span>
      <LiveRich bridge={bridge} target={{ kind: "assistant-phrase", group, index }} text={text} document={document} className="assistant-formatted-text" />
    </div>
    {removable && <LiveRemove bridge={bridge} item={{ kind: "assistant-phrase", group, index }} title={text.length > 40 ? `${text.slice(0, 40)}…` : text} />}
  </div>;
}, (before, after) => before.bridge === after.bridge && before.group === after.group && before.index === after.index && before.text === after.text && before.removable === after.removable && sameDocument(before.document, after.document));

/** A whole number of seconds in a compact field. What is typed stays in the field while it is out of the limits (then the short error stands beside it); a right value goes to the draft at once; leaving the field shows the draft's own value. */
function LiveSecondsField({ bridge, label, value, patchOf }: { bridge: LiveEditorBridge; label: string; value: number; patchOf: (seconds: number) => LiveSettingsPatch }) {
  const [typed, setTyped] = useState<string | null>(null);
  const errorId = useId();
  const wrong = typed !== null && (typed.trim() === "" || !liveSettingsOk(bridge.draft, patchOf(Number(typed))));
  return <label className="editor-field live-number">
    <span>{label}</span>
    <input
      type="number"
      min={1}
      max={3600}
      step={1}
      value={typed ?? String(value)}
      aria-invalid={wrong || undefined}
      aria-describedby={wrong ? errorId : undefined}
      onChange={(event) => {
        const raw = event.target.value;
        setTyped(raw);
        if (raw.trim() !== "") bridge.changeDraft((next) => { applyLiveSettings(next, patchOf(Number(raw))); });
      }}
      onBlur={() => setTyped(null)}
    />
    {wrong && <small id={errorId} role="alert">{liveCopy.timingWrong}</small>}
  </label>;
}

/** The seconds of patience, as the editor's field takes them: numbers above zero separated by commas. */
function LivePatienceField({ bridge }: { bridge: LiveEditorBridge }) {
  const [typed, setTyped] = useState<string | null>(null);
  const errorId = useId();
  const draft = bridge.draft;
  const parse = (raw: string) => raw.split(/[,;\s]+/).filter(Boolean).map(Number);
  const wrong = typed !== null && !liveSettingsOk(draft, { patienceVariants: parse(typed) });
  return <label className="editor-field live-number">
    <span>{liveCopy.timingPatience}</span>
    <input
      value={typed ?? (draft.assistantPatienceVariants ?? [draft.assistantPatienceSeconds]).join(", ")}
      inputMode="decimal"
      aria-invalid={wrong || undefined}
      aria-describedby={wrong ? errorId : undefined}
      onChange={(event) => {
        const raw = event.target.value;
        setTyped(raw);
        const variants = parse(raw);
        bridge.changeDraft((next) => { applyLiveSettings(next, { patienceVariants: variants }); });
      }}
      onBlur={() => setTyped(null)}
    />
    {wrong && <small id={errorId} role="alert">{liveCopy.timingPatienceWrong}</small>}
  </label>;
}

/** «Время показа»: a compact popover with the switches of the automatic phrases, the way they are timed and the patience; every value goes through applyLiveSettings, so the limits are the form's. */
function LiveTiming({ bridge }: { bridge: LiveEditorBridge }) {
  const [open, setOpen] = useState(false);
  const draft = bridge.draft;
  const write = (patch: LiveSettingsPatch) => bridge.changeDraft((next) => { applyLiveSettings(next, patch); });
  return <div className="live-tools assistant-live-timing">
    <button type="button" className="secondary-control live-button" aria-expanded={open} onClick={() => setOpen((current) => !current)}>{liveCopy.timing}</button>
    {open && <LivePopover onClose={() => setOpen(false)}>
      <div className="live-timing" role="group" aria-label={liveCopy.timingGroup}>
        <label className="live-flag"><input type="checkbox" checked={draft.assistantIdleEnabled} onChange={(event) => write({ idleEnabled: event.target.checked })} /><span>{liveCopy.timingIdle}</span></label>
        <label className="live-flag"><input type="checkbox" checked={draft.assistantActivityEnabled} onChange={(event) => write({ activityEnabled: event.target.checked })} /><span>{liveCopy.timingActivity}</span></label>
        <LivePatienceField bridge={bridge} />
        <label className="editor-field">
          <span>{liveCopy.timingMode}</span>
          <select value={draft.assistantAutoTimingMode} onChange={(event) => write({ autoTimingMode: event.target.value as LiveSettingsPatch["autoTimingMode"] })}>
            <option value="fixed">{liveCopy.timingFixed}</option>
            <option value="random">{liveCopy.timingRandom}</option>
          </select>
        </label>
        {draft.assistantAutoTimingMode === "fixed"
          ? <LiveSecondsField bridge={bridge} label={liveCopy.timingInterval} value={draft.assistantAutoIntervalSeconds} patchOf={(seconds) => ({ autoIntervalSeconds: seconds })} />
          : <div className="live-timing-pair">
            <LiveSecondsField bridge={bridge} label={liveCopy.timingMin} value={draft.assistantAutoMinSeconds} patchOf={(seconds) => ({ autoMinSeconds: seconds })} />
            <LiveSecondsField bridge={bridge} label={liveCopy.timingMax} value={draft.assistantAutoMaxSeconds} patchOf={(seconds) => ({ autoMaxSeconds: seconds })} />
          </div>}
      </div>
    </LivePopover>}
  </div>;
}

/** Owner 2026-11-27 (batch 13): the name of a list on its rows (data-sort-list): its kind and the id of what holds it. */
const liveListKey = (list: LiveList) => [list.kind, ..."sectionId" in list ? [list.sectionId] : [], ..."cardId" in list ? [list.cardId] : [], ..."subsectionId" in list ? [list.subsectionId] : [], ..."blockId" in list ? [list.blockId] : [], ..."virusId" in list ? [list.virusId] : []].join(":");

/** The tools of the live mode of `app`, over the editor's bridge. */
/** `onAdded` hears of every element the bar adds (its kind, its id, the container), so a surface can put the new section or subsection on show. */
export type LiveHooks = { onAdded?: (kind: LiveAddKind, id: string, container: LiveContainer) => void };

export function createLiveApi(app: LiveApp, bridge: LiveEditorBridge, hooks: LiveHooks = {}): LiveEditApi {
  return {
    app,
    text: (target, value, options) => options?.multiline ? <LiveTextarea bridge={bridge} target={target} value={value} /> : <LiveText bridge={bridge} target={target} value={value} className={options?.className} />,
    rich: (target, props) => <LiveRich bridge={bridge} target={target} text={props.text} document={props.document} className={props.className} />,
    image: (target, props) => <LiveImage bridge={bridge} target={target} value={props.value} framing={props.framing}>{props.children}</LiveImage>,
    video: (target, videoId) => <LiveVideo bridge={bridge} target={target} videoId={videoId} />,
    cards: (target, cardIds) => <LiveCardsPicker bridge={bridge} target={target} cardIds={cardIds} />,
    addBar: (container) => <LiveAddBar bridge={bridge} container={container} onAdded={hooks.onAdded} />,
    order: (list, index, title, itemId) => ({
      rowProps: { "data-sort-index": index, "data-sort-list": liveListKey(list) },
      // Owner 2026-11-26 (batch 11): a «Справочник» card is also dragged into another section's grid (or onto its head: the end); one drag, one undo step.
      handle: <OrderDragHandle index={index} label={title || liveCopy.lists[list.kind]} itemId={list.kind === "guide-cards" ? itemId : undefined}
        onMoveAcross={list.kind === "guide-cards" && itemId ? (groupId, toIndex) => bridge.changeDraft((next) => { moveGuideCardAcross(next, itemId, groupId, toIndex); }) : undefined}
        onMove={(from, to) => bridge.changeDraft((next) => { applyLiveMove(next, list, from, to); })} />,
    }),
    date: (target, value) => <LiveDate bridge={bridge} target={target} value={value} />,
    flag: (target, checked) => <LiveFlag bridge={bridge} target={target} checked={checked} />,
    choice: (target, value, options) => <LiveChoice bridge={bridge} target={target} value={value} label={options.label} options={options.options} />,
    remove: (item, title) => <LiveRemove bridge={bridge} item={item} title={title} />,
    derivedFrom: (virus) => <LiveDerivedFrom bridge={bridge} virus={virus} />,
    // Owner 2026-11-29 (round 4): «Данные для расчёта» — one change of the form is one undo step; no data left is no field.
    // Owner 2026-12-02 (round 12): the words of the dossier stay on the page; the numbers open in a window of their own.
    // Owner 2026-12-02 (round 15, «чтобы характеристики ХП, скорость, способности пропали со страницы и были внутри данных для расчёта»): the page of
    // the dossier keeps only the button; the words of PPU stand inside the window, each under the number it describes. The window says whose numbers
    // it holds — the kind of the record, its code and its name. The description of a virus stays in «ОПИСАНИЕ» of the dossier (`physiology`).
    calc: (virus, notes) => <div className="calc-edit-inline">
      <CalcWindow title={calcCopy.window} subtitle={virus.name} code={virus.code} kind={calcCopy.windowKind[virus.kind === "pathogen" ? "pathogen" : "virus"]} filled={!!virus.calc}>
        <VirusCalcEditor calc={virus.calc} notes={notes} recordId={virus.id} recordLevel={virus.level} onChange={(next) => bridge.changeDraft((draft) => {
          const target = [...draft.viruses, ...draft.recycledViruses].find((item) => item.id === virus.id);
          if (!target) return;
          if (next) target.calc = next; else delete target.calc;
        })} />
      </CalcWindow>
    </div>,
    // Owner 2026-12-02 (round 10): the same form for a variation, plus «Дублировать» — eight near-identical variations are written by copying one.
    mutationCalc: (virus, index, description) => <MutationCalcEditor
      mutation={virus.mutations[index]}
      index={index}
      virusName={virus.name}
      description={description}
      recordId={`${virus.id}-m${index}`}
      recordLevel={virus.level}
      marks={MUTATION_MARK_VALUES}
      onChange={(update) => bridge.changeDraft((draft) => {
        const target = [...draft.viruses, ...draft.recycledViruses].find((item) => item.id === virus.id)?.mutations[index];
        if (target) update(target);
      })}
      onDuplicate={() => bridge.changeDraft((draft) => {
        const target = [...draft.viruses, ...draft.recycledViruses].find((item) => item.id === virus.id);
        const source = target?.mutations[index];
        if (target && source) target.mutations.splice(index + 1, 0, structuredClone(source));
      })}
    />,
    recordTools: (virus, status) => (app === "viruses" ? <LiveRecordTools bridge={bridge} virus={virus} status={status} /> : status),
    cardSection: (cardId, title) => <LiveCardSection bridge={bridge} cardId={cardId} title={title} />,
    addTile: (container) => <LiveAddTile bridge={bridge} container={container} onAdded={hooks.onAdded} />,
    addSlot: (container) => <LiveAddSlot bridge={bridge} container={container} onAdded={hooks.onAdded} />,
  };
}

// T-26.1-22: only textContent is read, a paste is plain text, and what reaches the draft is a string, never markup. The server normalises it again.
function insertPlainText(text: string) {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return;
  const range = selection.getRangeAt(0);
  range.deleteContents();
  const node = window.document.createTextNode(text);
  range.insertNode(node);
  range.setStartAfter(node);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

// A browser without "plaintext-only" (older Firefox) gets plain contentEditable; only textContent is read and a paste is plain either way.
let plaintextOnly: boolean | null = null;
function editableMode(): "plaintext-only" | "true" {
  if (plaintextOnly === null) {
    const probe = window.document.createElement("span");
    probe.contentEditable = "plaintext-only";
    plaintextOnly = probe.contentEditable === "plaintext-only";
  }
  return plaintextOnly ? "plaintext-only" : "true";
}

/** Owner 2026-11-29 (round 2): the name, the code and the status of a pathogen are named as its own («Название патогена»), not as a virus's. */
function liveTargetWords(draft: PortiaContent, target: LiveTarget): { label: string; placeholder: string } {
  const label = liveCopy.targets[target.kind];
  const placeholder = liveCopy.placeholders[target.kind];
  const pathogen = (target.kind === "virus-name" || target.kind === "virus-code" || target.kind === "virus-status") && draft.viruses.find((virus) => virus.id === target.virusId)?.kind === "pathogen";
  return pathogen ? { label: label.replace("вируса", "патогена"), placeholder: placeholder.replace("вируса", "патогена") } : { label, placeholder };
}

/** A plain text in place: the visitor's own element (its class), made editable. Enter does not break the line. */
export function LiveText({ bridge, target, value, className }: { bridge: LiveEditorBridge; target: LiveTarget; value: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  // Owner 2026-11-26 (batch 9): a heading just added by the bar takes the caret at once, as a new text opens its field.
  const arrivalKey = JSON.stringify(target);
  useEffect(() => { if (arriving.delete(arrivalKey)) ref.current?.focus(); }, [arrivalKey]);
  // The element holds its own text while it is typed in; the draft's value is written back only when it differs (an undo, a cut to the limit).
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || element.textContent === value) return;
    element.textContent = value;
    if (window.document.activeElement === element) {
      const range = window.document.createRange();
      range.selectNodeContents(element);
      range.collapse(false);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    }
  });
  const commit = (raw: string) => bridge.changeDraft((next) => { applyLiveText(next, target, raw.replace(/[\r\n]+/g, " ")); });
  const words = liveTargetWords(bridge.draft, target);
  return <span
    ref={ref}
    className={`live-editable${className ? ` ${className}` : ""}`}
    contentEditable={editableMode()}
    suppressContentEditableWarning
    role="textbox"
    aria-label={words.label}
    data-placeholder={words.placeholder}
    spellCheck
    onInput={(event) => {
      // Owner 2026-11-26 (batch 9): a place emptied by typing keeps the browser's <br>, so it was not :empty — no placeholder, no width, nothing to
      // press again (the status of a virus vanished). An empty place is made truly empty.
      if (!event.currentTarget.textContent && event.currentTarget.firstChild) event.currentTarget.replaceChildren();
      commit(event.currentTarget.textContent ?? "");
    }}
    onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
    onPaste={(event) => {
      event.preventDefault();
      insertPlainText(event.clipboardData.getData("text/plain").replace(/[\r\n]+/g, " "));
      commit(event.currentTarget.textContent ?? "");
    }}
  />;
}

/**
 * Review 3 WR-04: the multi-line places are as tall as their text through CSS `field-sizing: content`. A browser without it (Firefox, an older Safari)
 * draws `rows` lines, and a long rule or quest condition is one paragraph, so the field would be one line with its own scroll. There the height is
 * the text's own: set from scrollHeight after every change of the text and of the field's width, with no floor, like the visitor's paragraph.
 * `text` null: the place is not a textarea, nothing to do.
 */
function useTextHeightFallback(ref: React.RefObject<HTMLTextAreaElement | null>, text: string | null) {
  useLayoutEffect(() => {
    const element = ref.current;
    if (text === null || !element || typeof CSS === "undefined" || CSS.supports("field-sizing", "content")) return;
    let width = -1;
    const fit = () => {
      width = element.clientWidth;
      element.style.height = "auto";
      // scrollHeight leaves the border out; offsetHeight - clientHeight puts it back for box-sizing: border-box
      element.style.height = `${element.scrollHeight + element.offsetHeight - element.clientHeight}px`;
    };
    fit();
    // only a new width changes the wrapping; the height written by fit() is not a reason to fit again
    const observer = new ResizeObserver(() => { if (element.clientWidth !== width) fit(); });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, text]);
}

/**
 * 26.1-16: a text in place that is written once, when the place is left: for data that is not in the draft (the banks of «Повышения»), where each keystroke cannot be a command.
 * What is typed stays on the screen while the command runs; Escape puts the saved text back and writes nothing; a paste is plain text (T-26.1-22); a single line ends with Enter.
 * `onCommit` gets the text as typed and answers when the command is done: `false` says the server did not take it, and the text stays where it was typed; a text that equals the saved one (but for the ends) sends no command.
 */
export function LiveCommitText({ value, onCommit, label, placeholder, className, multiline = false, maxLength }: { value: string; onCommit: (raw: string) => Promise<boolean | void>; label: string; placeholder?: string; className?: string; multiline?: boolean; maxLength?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  // a text the server did not take stays in its place, marked, until it is left again or given up with Escape (26.1-REVIEW-2 WR-01)
  const [failed, setFailed] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  useTextHeightFallback(area, multiline ? typed ?? value : null);
  // a place that is not being typed in shows the saved text, but never while its own command runs (the typed text would flash back) or while it keeps a refused text
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || running || typed !== null || window.document.activeElement === element || element.textContent === value) return;
    element.textContent = value;
  });
  // Escape sets this before it blurs the place: the blur runs inside the same key handler, where `typed` still holds the text that is being given up (26.1-REVIEW-2 CR-01).
  const cancelled = useRef(false);
  const commit = (raw: string) => {
    const skip = cancelled.current;
    cancelled.current = false;
    if (liveCommitDecision({ raw, saved: value, cancelled: skip }) === "skip") { setTyped(null); setFailed(false); return; }
    setRunning(true);
    setFailed(false);
    // `false` (or a throw) is a refusal: the typed text is kept, never put back to the saved one
    void Promise.resolve(onCommit(raw)).then(liveCommitSucceeded, () => false).then((saved) => {
      setRunning(false);
      if (saved) setTyped(null);
      else { setTyped(raw); setFailed(true); }
    });
  };
  if (multiline) {
    const shown = typed ?? value;
    return <textarea
      ref={area}
      className={`live-editable live-textarea${className ? ` ${className}` : ""}`}
      value={shown}
      rows={shown.split("\n").length}
      maxLength={maxLength}
      aria-label={label}
      aria-invalid={failed || undefined}
      placeholder={placeholder}
      onChange={(event) => setTyped(event.target.value)}
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); cancelled.current = true; setTyped(null); event.currentTarget.blur(); } }}
      onBlur={() => { if (typed !== null) commit(typed); else cancelled.current = false; }}
    />;
  }
  return <span
    ref={ref}
    className={`live-editable${className ? ` ${className}` : ""}`}
    contentEditable={editableMode()}
    suppressContentEditableWarning
    role="textbox"
    aria-label={label}
    aria-invalid={failed || undefined}
    data-placeholder={placeholder}
    spellCheck
    onKeyDown={(event) => {
      if (event.key === "Escape") { event.preventDefault(); cancelled.current = true; event.currentTarget.textContent = value; event.currentTarget.blur(); return; }
      if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
    }}
    onPaste={(event) => { event.preventDefault(); insertPlainText(event.clipboardData.getData("text/plain").replace(/[\r\n]+/g, " ")); }}
    onBlur={(event) => commit((event.currentTarget.textContent ?? "").replace(/[\r\n]+/g, " "))}
  />;
}

/** A plain text of several lines in place (the conditions of a quest): a plain textarea, so what reaches the draft is a string as typed. */
export function LiveTextarea({ bridge, target, value }: { bridge: LiveEditorBridge; target: LiveTarget; value: string }) {
  const area = useRef<HTMLTextAreaElement>(null);
  useTextHeightFallback(area, value);
  return <textarea
    ref={area}
    className="live-editable live-textarea"
    value={value}
    rows={value.split("\n").length}
    aria-label={liveCopy.targets[target.kind]}
    placeholder={liveCopy.placeholders[target.kind]}
    onChange={(event) => { const raw = event.target.value; bridge.changeDraft((next) => { applyLiveText(next, target, raw); }); }}
  />;
}

/** A day of a quest. A day that would put the end before the start is kept here, not in the draft, and the short error stands beside it (T-26.1-25); leaving the field shows the draft's own day again. */
export function LiveDate({ bridge, target, value }: { bridge: LiveEditorBridge; target: LiveDateTarget; value: string }) {
  const [typed, setTyped] = useState<string | null>(null);
  const errorId = useId();
  const wrong = typed !== null && liveDateError(bridge.draft, target, typed);
  return <label className="live-date live-tools">
    <span>{target.kind === "broadcast-starts" ? liveCopy.dateStart : target.kind === "broadcast-ends" ? liveCopy.dateEnd : liveCopy.datePublished}</span>
    <input
      type="date"
      value={typed ?? value}
      aria-invalid={wrong || undefined}
      aria-describedby={wrong ? errorId : undefined}
      onChange={(event) => {
        const day = event.target.value;
        if (liveDateError(bridge.draft, target, day)) { setTyped(day); return; }
        setTyped(null);
        bridge.changeDraft((next) => { applyLiveDate(next, target, day); });
      }}
      onBlur={() => setTyped(null)}
    />
    {wrong && <small id={errorId} role="alert">{liveCopy.dateError}</small>}
  </label>;
}

/** A switch of an entry. «Показывать посетителям» says «Черновик» while it is off. */
export function LiveFlag({ bridge, target, checked }: { bridge: LiveEditorBridge; target: LiveFlagTarget; checked: boolean }) {
  const published = target.kind === "broadcast-published";
  return <label className="live-flag live-tools">
    <input type="checkbox" checked={checked} onChange={(event) => { const on = event.target.checked; bridge.changeDraft((next) => { applyLiveFlag(next, target, on); }); }} />
    <span>{published ? liveCopy.flagPublished : liveCopy.flagImportant}</span>
    {published && !checked && <em className="live-draft-badge">{liveCopy.draft}</em>}
  </label>;
}

/** The display area of the editor's field for a place: it names the look (light paper or dark) the text has for the visitor. */
function richAreaOf(target: LiveTarget): "lead" | "metric" | "mutation" | "scientist" | "caption" | "trash" | "broadcast" | "info" | "assistant" {
  if (target.kind === "assistant-phrase") return "assistant";
  if (target.kind === "broadcast-body") return "broadcast";
  if (target.kind === "virus-text") return target.field.startsWith("ppu-") ? "metric" : "lead";
  if (target.kind === "mutation-description") return "mutation";
  if (target.kind === "log-text") return "scientist";
  if (target.kind === "recycle-file-text") return target.caption ? "caption" : "trash";
  return "info";
}

// Owner 2026-11-26: a press that takes the focus out of an open formatted field must land where it was aimed. The open field is taller than the text
// at rest, so folding it at once moved what lies below (the bar «Добавить: …», the ×) away from under the pointer and the press was lost. The field
// folds when the press ends, after its click.
let pressing = false;
let pressWatched = false;
function watchPress() {
  if (pressWatched) return;
  pressWatched = true;
  const up = () => { pressing = false; };
  window.addEventListener("pointerdown", () => { pressing = true; }, true);
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", up, true);
}
function afterPress(run: () => void) {
  if (!pressing) { run(); return; }
  const done = () => {
    window.removeEventListener("pointerup", done, true);
    window.removeEventListener("pointercancel", done, true);
    window.setTimeout(run, 0);
  };
  window.addEventListener("pointerup", done, true);
  window.addEventListener("pointercancel", done, true);
}

/**
 * LIVE-05: a formatted text at rest is the visitor's own FormattedText (its GIFs play); pressed, it is the editor's field with the format panel,
 * and under the field the strip of the same GIFs, so a GIF keeps playing while its link is typed. Leaving the field goes back to rest.
 */
export function LiveRich({ bridge, target, text, document, className }: { bridge: LiveEditorBridge; target: LiveTarget; text: string; document?: RichTextDocument; className?: string }) {
  const key = liveTextKey(target);
  const [editing, setEditing] = useState(() => arriving.delete(key));
  // Owner 2026-11-27: a text of «Информация» or «Справочник» may link to another page; the format panel offers it (batch 13: «Ссылка ▾» there).
  const linkable = target.kind === "info-block-text" || target.kind === "info-section-body" || target.kind === "guide-block-text";
  // A phrase of the assistant is a line of the document of its group: its own format key keeps the format panel from mixing it with its neighbours.
  const formatKey = liveFormatKey(target);
  const phrase = target.kind === "assistant-phrase";
  // Owner 2026-12-14: where the press landed on the text at rest; the field opens with the caret there (placeFormatFieldCaret).
  const pressPoint = useRef<{ x: number; y: number; offset: number | null } | null>(null);
  useEffect(() => {
    if (!editing) return;
    findFormatField(formatKey)?.focus();
    const point = pressPoint.current;
    pressPoint.current = null;
    if (point) placeFormatFieldCaret(formatKey, point);
  }, [editing, formatKey]);
  useEffect(watchPress, []);
  // The text of a scientist record lives in the record (content and richContent), a phrase of the assistant in the document of its group, the other formatted texts in draft.formattedText under their key.
  const commit = (value: string, nextDocument: RichTextDocument) => target.kind === "log-text"
    ? bridge.changeDraft((next) => { applyLiveLogText(next, target, value, nextDocument); })
    : target.kind === "assistant-phrase"
      ? bridge.changeDraft((next) => { applyLivePhrase(next, target, value, nextDocument); })
      : bridge.changeFormattedText(key, value, nextDocument, (next, written) => { applyLiveText(next, target, written); });
  if (!editing) {
    return <div
      className="live-rich live-editable"
      role="button"
      tabIndex={0}
      aria-label={liveCopy.targets[target.kind]}
      onClick={(event) => {
        // A press on a link or a GIF of the text still opens the field; the caret goes under the pointer (a keyboard «click» has no point).
        if (event.detail > 0) pressPoint.current = { x: event.clientX, y: event.clientY, offset: textOffsetAtPoint(event.currentTarget, event.clientX, event.clientY) };
        setEditing(true);
      }}
      onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setEditing(true); } }}
      onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) setEditing(true); }}
    ><FormattedText className={className} text={text} document={document} emptyText={liveCopy.richEmpty} eagerMedia /></div>;
  }
  return <div
    className="live-rich-edit"
    // One line, one phrase: Enter ends the edit instead of breaking the line (a pasted line break still makes a new phrase, see applyLivePhrase).
    onKeyDownCapture={phrase ? (event) => {
      if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      setEditing(false);
    } : undefined}
    onBlur={(event) => {
      const next = event.relatedTarget instanceof Element ? event.relatedTarget : null;
      // The format panel and the field's own parts keep the field open.
      if (next && (event.currentTarget.contains(next) || next.closest(".floating-text-format, .global-format-launch"))) return;
      afterPress(() => setEditing(false));
    }}
  >
    <FormattedTextarea
      area={richAreaOf(target)}
      label={liveCopy.targets[target.kind]}
      tall
      value={text}
      document={document}
      formatKey={formatKey}
      onActivate={(formatTarget) => bridge.activateFormatter(linkable ? { ...formatTarget, links: linkPagesOf(bridge.draft) } : formatTarget)}
      onChange={commit}
    />
    <EmbeddedMediaStrip text={text} eager />
    {(target.kind === "info-block-text" || target.kind === "info-section-body") && <LivePhotoInText bridge={bridge} target={target} formatKey={formatKey} textLength={text.length} onDone={() => setEditing(false)} />}
  </div>;
}

/**
 * Owner 2026-12-14: «Фото» puts a photo where the caret stands (lib/live-edit.ts, applyLivePhotoInText / applyLiveBodyPhotoInText): the text is
 * cut after the caret's line and the photo stands between the parts, its «Добавить фото» open at once. Editor rework: the button is in the quick
 * row over the text (FormatLaunchButton), not under the field, so focusing a text no longer pushes the article down. It draws nothing itself.
 */
function LivePhotoInText({ bridge, target, formatKey, textLength, onDone }: { bridge: LiveEditorBridge; target: Extract<LiveTarget, { kind: "info-block-text" | "info-section-body" }>; formatKey: string; textLength: number; onDone: () => void }) {
  const container: LiveContainer = { kind: "info-subsection", subsectionId: target.kind === "info-block-text" ? target.subsectionId : target.sectionId };
  const blocked = liveAddBlocked(bridge.draft, container, "photo");
  const run = useRef(() => {});
  useLayoutEffect(() => { run.current = () => {
    if (blocked) return;
    const caret = formatFieldCaret(formatKey) ?? textLength;
    const photoId = makeId("block");
    const textId = makeId("block");
    bridge.closeFormatterFor(formatKey);
    openPictureOnArrival({ kind: "info-photo-url", subsectionId: container.subsectionId, blockId: photoId });
    bridge.changeDraft((next) => {
      if (target.kind === "info-block-text") applyLivePhotoInText(next, target.subsectionId, target.blockId, caret, photoId, textId);
      else applyLiveBodyPhotoInText(next, target.sectionId, caret, photoId, textId);
    });
    onDone();
  }; });
  useEffect(() => {
    setQuickActions(formatKey, [{ id: "photo", label: liveCopy.photoInText, title: blocked ? liveCopy.full : liveCopy.photoInTextHint, disabled: blocked, run: () => run.current() }]);
    return () => setQuickActions(formatKey, null);
  }, [formatKey, blocked]);
  return null;
}

/** A small popover over a place: closes with Escape, with «Готово» and with a press outside (the editor's one PopoverPanel). */
function LivePopover({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return <PopoverPanel onClose={onClose} doneLabel={liveCopy.done}>{children}</PopoverPanel>;
}

const frameBoxOf = { "guide-section-photo": "band", "guide-card-cover": "tile", "guide-photo-url": "free", "info-photo-url": "natural", "virus-infected": "natural", "mutation-image": "natural", "recycle-file-image": "natural", "combination-image": "natural" } as const;
const placementOf = { "guide-section-photo": "guide", "guide-card-cover": "guide", "guide-photo-url": "guide", "info-photo-url": "guide", "virus-infected": "dossier", "mutation-image": "mutation", "recycle-file-image": "recycle", "combination-image": "dossier" } as const;

// Owner 2026-11-26 («Справочник»): a picture place drawn anew in another layout keeps its popover open — a cover uploaded on a card page of the one
// column turns the page into the «Панель» led by that cover, which draws the page's tools again. The open places are kept by their target (and by
// which of its tools they are); a place that is gone lets go of its mark after a moment unless it was drawn again.
const openPictures = new Map<string, number>();
let openPictureStamp = 0;

// Owner 2026-11-26: a text or a video block just added is ready to type — the text opens its field, the video's link takes the focus.
const arriving = new Set<string>();
function markArrival(container: LiveContainer, kind: LiveAddKind, id: string) {
  if (kind === "text" && container.kind === "info-subsection") arriving.add(liveTextKey({ kind: "info-block-text", subsectionId: container.subsectionId, blockId: id }));
  if (kind === "text" && container.kind === "guide-card") arriving.add(liveTextKey({ kind: "guide-block-text", cardId: container.cardId, blockId: id }));
  if (kind === "video" && container.kind === "info-subsection") arriving.add(JSON.stringify({ kind: "info-video-url", subsectionId: container.subsectionId, blockId: id }));
  if (kind === "heading" && container.kind === "info-subsection") arriving.add(JSON.stringify({ kind: "info-heading", subsectionId: container.subsectionId, blockId: id }));
  if (kind === "video" && container.kind === "guide-card") arriving.add(JSON.stringify({ kind: "guide-video-url", cardId: container.cardId, blockId: id }));
}

/** The key of a picture place: its target, which of its tools it is (`fieldLabel`), and whether it is the compact one. */
const pictureKey = (target: LiveImageTarget, fieldLabel?: string, compact = false) => `${JSON.stringify(target)}|${fieldLabel ?? ""}|${compact}`;

/** Owner 2026-11-26: a photo just added opens its «Добавить фото» popover at once (the link, «Файл…», a dropped file), so a picture is one press away. */
function openPictureOnArrival(target: LiveImageTarget) {
  openPictures.set(pictureKey(target), ++openPictureStamp);
}

/** The new photo block a bar adds, as the picture place its page draws (null for a place that has no photos). */
function addedPhotoTarget(container: LiveContainer, blockId: string): LiveImageTarget | null {
  if (container.kind === "guide-card") return { kind: "guide-photo-url", cardId: container.cardId, blockId };
  if (container.kind === "info-subsection") return { kind: "info-photo-url", subsectionId: container.subsectionId, blockId };
  return null;
}

/** The picture place of the visitor's page (`children`, drawn by the visitor's own PortiaImage, GIFs play) and the way to change its address and visible part. */
export function LiveImage({ bridge, target, value, framing, children, label, fieldLabel, compact = false }: { bridge: LiveEditorBridge; target: LiveImageTarget; value: string; framing?: ImageFraming; children?: ReactNode; label?: string; fieldLabel?: string; compact?: boolean }) {
  const placeKey = pictureKey(target, fieldLabel, compact);
  const [open, setOpen] = useState(() => openPictures.has(placeKey));
  useEffect(() => {
    if (!open) { openPictures.delete(placeKey); return; }
    const stamp = ++openPictureStamp;
    openPictures.set(placeKey, stamp);
    return () => { window.setTimeout(() => { if (openPictures.get(placeKey) === stamp) openPictures.delete(placeKey); }, 1000); };
  }, [open, placeKey]);
  // Owner 2026-11-26: a file dropped on the picture itself replaces it, as on the dropzone of the form; this place shows the upload and its refusal.
  const [dropped, setDropped] = useState(false);
  const [over, setOver] = useState(false);
  const write = (url: string) => bridge.changeDraft((next) => { applyLiveImage(next, target, url); });
  const uploading = dropped && bridge.uploadState === "uploading";
  // Owner 2026-11-26 («База вирусов»): a dossier picture keeps its tools on its caption plate (they no longer cover the picture), with a quick × that
  // takes the picture away (↶ brings it back), and a press on the picture itself opens it whole in the site's own viewer.
  const dossier = (target.kind === "virus-infected" || target.kind === "mutation-image" || target.kind === "combination-image") && children !== undefined;
  const [viewing, setViewing] = useState(false);
  // Owner 2026-11-26 (batch 11): «Видимая часть» frames the picture in the proportions of the very box the page shows it in (the visitor's box: a
  // tile, the «Панель» lead, a strip thumbnail, an article figure, a dossier cell, a section band), measured here while the panel is open.
  const toolsRef = useRef<HTMLDivElement>(null);
  const [placeAspect, setPlaceAspect] = useState<number | undefined>();
  // Owner 2026-12-08 («не показывает видимую часть как надо»): whether the page CROPS the picture right now (object-fit: cover). A dossier photo of a
  // wide dossier stands beside «01 КЛАССИФИКАЦИЯ», stretched to its height and covered, so it crops like a tile; a narrow dossier shows it whole.
  const [placeCrops, setPlaceCrops] = useState(false);
  useEffect(() => {
    const tools = toolsRef.current;
    // a card's cover is shown in 16:10 boxes only (the tiles, the «Панель» lead): its frame is the tile's, exactly
    if (!open || !tools || typeof ResizeObserver === "undefined" || target.kind === "guide-card-cover") return;
    const place = tools.closest(".live-image");
    const box = place
      ? place.querySelector(".portia-image:not(.guide-photo-blur)") ?? place.firstElementChild
      : tools.closest(".guide-section")?.querySelector(".guide-section-head");
    if (!box || box === tools) return;
    const observer = new ResizeObserver(() => {
      // the inside of the box (its border does not show the picture)
      const width = box.clientWidth || box.getBoundingClientRect().width;
      const height = box.clientHeight || box.getBoundingClientRect().height;
      if (width > 0 && height > 0) setPlaceAspect(Math.round((width / height) * 1000) / 1000);
      const picture = box.querySelector("img");
      setPlaceCrops(!!picture && getComputedStyle(picture).objectFit === "cover");
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [open, value, target.kind]);
  // Owner 2026-12-02 (the frame held only the middle of a tall photo): a place that shows the picture whole (object-fit: contain — a dossier photo, a
  // mutation, an «Информация» picture, a file of the bin) is framed in the picture's OWN proportion, not in the box's: that box is wider than the
  // picture, and its proportion would cut the top and the bottom away. Only a place that crops what does not fit (a tile, a band) is measured.
  // Owner 2026-11-26 (batch 11): every picture place has the one picture control of the editor (PhotoControl): «ФОТО ▾» / «ЗАМЕНИТЬ ▾» in the
  // look of «ВИДЯТ ВСЕ ▾», opening the compact panel; «Убрать фото» is in the panel (no second quick × on a dossier picture).
  const tools = <div ref={toolsRef} className={`live-tools live-image-tools${compact ? " is-compact" : ""}`}>
    <PhotoControl value={value} label={label ?? (target.kind === "guide-section-photo" ? liveCopy.sectionPhoto : undefined)} uploading={uploading} open={open} onOpenChange={(next) => { setDropped(false); setOpen(next); }} panel={
      <ImageEditorField
        label={fieldLabel ?? (value ? liveCopy.imageReplace : liveCopy.imageAdd)}
        value={value}
        placement={placementOf[target.kind]}
        maxHint={liveCopy.imageHint}
        showPreview={false}
        compact
        removeLabel={liveCopy.imageRemove}
        uploadState={bridge.uploadState}
        uploadMessage={bridge.uploadMessage}
        framing={framing}
        framingBox={frameBoxOf[target.kind]}
        framingAspect={frameBoxOf[target.kind] === "natural" && !placeCrops ? undefined : placeAspect}
        onFramingChange={(frame) => bridge.changeDraft((next) => { applyLiveFraming(next, target, frame); })}
        onChange={write}
        onUpload={(file) => { void bridge.uploadImage(file, write); }}
      />
    } />
    {dropped && !open && bridge.uploadState !== "idle" && bridge.uploadMessage && <span className="editor-media-error" role="alert">{bridge.uploadMessage}</span>}
  </div>;
  if (children === undefined) return tools;
  const files = (event: DragEvent<HTMLDivElement>) => Array.from(event.dataTransfer.types).includes("Files");
  return <div
    className={`live-image${dossier && value ? " is-viewable" : ""}`}
    data-drop-over={over || undefined}
    onClick={dossier && value ? (event) => {
      // only a press on the picture itself; the tools, their popover and the viewer keep their own presses
      const element = event.target instanceof Element ? event.target : null;
      if (!element || element.closest(".live-tools, dialog") || !element.closest(".subject-media")) return;
      setViewing(true);
    } : undefined}
    onDragOver={(event) => { if (!files(event)) return; event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setOver(true); }}
    onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false); }}
    onDrop={(event) => {
      if (!files(event)) return;
      event.preventDefault();
      setOver(false);
      const file = event.dataTransfer.files?.[0];
      if (!file) return;
      // Audit 2026-11-27: a drop while another file uploads reaches the editor, which keeps the first and answers «Загрузка уже идёт».
      setDropped(true);
      void bridge.uploadImage(file, write);
    }}
  >{children}{tools}{viewing && <GuidePhotoViewer items={[{ key: `${target.kind}:${value}`, src: value, caption: "" }]} index={0} title={target.kind === "mutation-image" ? liveCopy.mutationShot : target.kind === "combination-image" ? liveCopy.combinationShot : liveCopy.infectedLabel} onIndex={noNext} onClose={() => setViewing(false)} />}</div>;
}

/**
 * A value chosen from a list, in place: a compact button with the chosen value; a press opens the editor's own field for it in a popover
 * (the classification field with its levels, the drop-down of the routes of transmission, the level picker of a scientist record).
 */
export function LiveChoice({ bridge, target, value, label, options }: { bridge: LiveEditorBridge; target: LiveChoiceTarget; value: string; label: string; options?: readonly { value: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const write = (next: string) => bridge.changeDraft((draft) => { applyLiveChoice(draft, target, next); });
  // Owner 2026-12-02: «Неизвестно» is retired — with no route chosen the transmission axis says «Не указан», as every other choice does.
  const routes = target.kind === "virus-class" && target.axis === "transmission" ? parseTransmissionRoutes(value) : null;
  const shown = routes?.length
    ? routes.join(TRANSMISSION_SEPARATOR)
    : options?.find((option) => option.value === value)?.label ?? (value || liveCopy.choiceEmpty);
  // Owner 2026-11-26 (batch 9): one «кто видит» control on every tab — the level of a scientist record is the virus header's «ВИДЯТ … ▾» in place,
  // its plates on the panel under it, not a value that opens a popover.
  // Owner 2026-12-14: where a lone photo stands — three small buttons on the photo's corner, the one in force lit; no popover.
  if (target.kind === "info-photo-align") return <span className="live-tools live-photo-place" role="group" aria-label={label}>{options?.map((option) => <button key={option.value} type="button" className="secondary-control live-button" aria-pressed={option.value === value} onClick={() => { if (option.value !== value) write(option.value); }}>{option.label}</button>)}</span>;
  if (target.kind === "log-level") return <span className="live-tools live-record-tools live-log-level"><LevelPicker name={`level-log-${target.logId}`} value={Number(value)} onChange={(level) => write(String(level))} /></span>;
  return <span className="live-tools live-choice">
    {/* Owner 2026-11-26: the routes of transmission keep the visitor's look in place — each its icon and name (the template's still routes). */}
    <button type="button" className={`live-choice-button${routes ? " route-list" : ""}`} aria-haspopup="true" aria-expanded={open} aria-label={`${label}: ${shown}`} onClick={() => setOpen((current) => !current)}>{routes ? routes.map((name) => {
      const icon = classificationIconFor(name);
      return <span className="route-item is-still" key={name}>{icon && <PortiaIcon name={icon} className="class-badge" />}{name}</span>;
    }) : shown}</button>
    {open && <LivePopover onClose={() => setOpen(false)}>
      {target.kind === "virus-class"
        ? <ClassificationField label={label} classificationKey={target.axis} value={value} onChange={write} />
        : <label className="editor-field"><span>{label}</span><select value={value} onChange={(event) => write(event.target.value)}>{options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>}
    </LivePopover>}
  </span>;
}

/** The YouTube link of a video block: what is typed stays visible while it is not a link yet. */
export function LiveVideo({ bridge, target, videoId }: { bridge: LiveEditorBridge; target: LiveTarget; videoId: string }) {
  const [typed, setTyped] = useState("");
  const [arrived] = useState(() => arriving.delete(JSON.stringify(target)));
  const shown = typed && parseYoutubeId(typed) === videoId ? typed : videoId ? `https://www.youtube.com/watch?v=${videoId}` : typed;
  // Owner 2026-11-26: the link is the editor's own field (its label, its framed input), compact, wherever the page puts it.
  return <label className="editor-field live-video live-tools">
    <span>{liveCopy.videoLabel}</span>
    {/* a video block just added by the editor: its link is what comes next, so the field takes the focus */}
    <input value={shown} autoFocus={arrived} inputMode="url" autoCapitalize="none" spellCheck={false} placeholder={liveCopy.videoPlaceholder} onChange={(event) => {
      setTyped(event.target.value);
      bridge.changeDraft((next) => { applyLiveText(next, target, event.target.value); });
    }} />
    <small>{videoId ? liveCopy.videoOk : shown ? liveCopy.videoNeed : ""}</small>
  </label>;
}

/** The cards of a block «Карточки»: one list of every card by section, ticked in the chosen order. */
export function LiveCardsPicker({ bridge, target, cardIds }: { bridge: LiveEditorBridge; target: LiveCardsTarget; cardIds: string[] }) {
  const [open, setOpen] = useState(false);
  const set = (next: string[]) => bridge.changeDraft((draft) => { applyLiveCards(draft, target, next); });
  const full = cardIds.length >= 24;
  // Owner 2026-11-26 (polish): the picker opens from the last tile of the block's grid — the visitor's empty tile with a «+», as in a section.
  return <div className="live-tools live-cards-tools">
    <button type="button" className="guide-tile live-add-tile" aria-expanded={open} aria-label={liveCopy.cardsPick} onClick={() => setOpen((current) => !current)}>
      <span className="guide-tile-cover is-empty" aria-hidden="true"><span className="live-add-tile-mark">+</span></span>
      <span className="guide-tile-title">{liveCopy.addCardTile}</span>
    </button>
    {open && <LivePopover onClose={() => setOpen(false)}>
      <fieldset className="live-cards-list">
        <legend>{liveCopy.cardsGroup}</legend>
        {bridge.draft.guideSections.map((section) => <div key={section.id} className="live-cards-group">
          <strong>{section.title || liveCopy.untitled}</strong>
          {section.cards.filter((card) => card.id !== target.cardId).map((card) => {
            const checked = cardIds.includes(card.id);
            return <label key={card.id}>
              <input type="checkbox" checked={checked} disabled={!checked && full} onChange={() => set(checked ? cardIds.filter((id) => id !== card.id) : [...cardIds, card.id])} />
              <span>{card.title || liveCopy.untitled}</span>
            </label>;
          })}
        </div>)}
        {full && <small>{liveCopy.cardsFull}</small>}
      </fieldset>
      {/* Owner 2026-11-26 (the form is gone): the chosen cards in the order the visitor sees them, each moved up or taken out as the form's list did. */}
      {cardIds.length > 1 && <div className="guide-cards-editor">
        <strong className="image-framing-title">{liveCopy.cardsOrder}</strong>
        <ol className="guide-cards-editor-list">
          {cardIds.map((id, index) => {
            const title = findGuide(bridge.draft.guideSections, id)?.card?.title || liveCopy.untitled;
            return <li key={id}>
              <span>{title}</span>
              <button type="button" className="secondary-control" aria-label={`${liveCopy.cardsUp}: ${title}`} disabled={index === 0} onClick={() => { const next = [...cardIds]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; set(next); }}>↑</button>
              <button type="button" className="secondary-control" aria-label={`${liveCopy.cardsDrop}: ${title}`} onClick={() => set(cardIds.filter((item) => item !== id))}>×</button>
            </li>;
          })}
        </ol>
      </div>}
    </LivePopover>}
  </div>;
}

/** The compact bar «Добавить: …» of a place (owner 2026-11-26: the cover of a card stands with its tools under the title, LiveGuideTools). */
export function LiveAddBar({ bridge, container, onAdded, onClose }: { bridge: LiveEditorBridge; container: LiveContainer; onAdded?: LiveHooks["onAdded"]; onClose?: () => void }) {
  const drop = usePhotoDrop(bridge, container, onAdded);
  return <div className="live-add-bar live-tools" role="toolbar" aria-label={liveCopy.addGroup} title={drop.on ? liveCopy.dropPhoto : undefined} data-drop-over={drop.over || undefined} {...drop.handlers}>
    <span className="live-add-label">{container.kind === "info-subsection" && container.at === undefined ? liveCopy.addTo(infoTitleOf(bridge.draft, container.subsectionId)) : liveCopy.addLabel}</span>
    {liveAddKinds(container).map((kind) => {
      const blocked = liveAddBlocked(bridge.draft, container, kind);
      return <button key={kind} type="button" className="secondary-control live-button" disabled={blocked} title={blocked ? liveCopy.full : undefined} onClick={() => {
        if (blocked) return;
        const id = liveNewId(container, kind);
        const photo = kind === "photo" ? addedPhotoTarget(container, id) : null;
        if (photo) openPictureOnArrival(photo);
        markArrival(container, kind, id);
        bridge.changeDraft((next) => { applyLiveAdd(next, container, kind, id); });
        onAdded?.(kind, id, container);
      }}>{container.kind === "assistant-group" ? liveCopy.assistantAdd[container.group] : liveCopy.kinds[kind]}</button>;
    })}
    {container.kind === "info-table" && <button type="button" className="secondary-control live-button" onClick={() => bridge.changeDraft((next) => { applyLiveTableSwap(next, container.subsectionId, container.blockId); })}>{liveCopy.tableSwap}</button>}
    {drop.status}
    {onClose && <button type="button" className="secondary-control live-button" onClick={onClose}>{liveCopy.slotClose}</button>}
  </div>;
}

/**
 * Owner 2026-11-26 («Информация»): a file dragged from the computer onto a bar that adds photos adds a photo there with that picture (the place the
 * bar adds at), as the form's dropzone did; the bar shows the dashed edge while the file is over it, then the upload and its refusal.
 */
function usePhotoDrop(bridge: LiveEditorBridge, container: LiveContainer, onAdded?: LiveHooks["onAdded"]) {
  const [over, setOver] = useState(false);
  const [dropped, setDropped] = useState(false);
  const on = liveAddKinds(container).includes("photo") && addedPhotoTarget(container, "") !== null;
  const files = (event: DragEvent<HTMLDivElement>) => Array.from(event.dataTransfer.types).includes("Files");
  const handlers = on ? {
    onDragOver: (event: DragEvent<HTMLDivElement>) => { if (!files(event)) return; event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setOver(true); },
    onDragLeave: (event: DragEvent<HTMLDivElement>) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false); },
    onDrop: (event: DragEvent<HTMLDivElement>) => {
      if (!files(event)) return;
      event.preventDefault();
      setOver(false);
      const file = event.dataTransfer.files?.[0];
      // Audit 2026-11-27: a drop while another file uploads adds no block; the editor answers «Загрузка уже идёт».
      if (file && bridge.uploadState === "uploading") { setDropped(true); void bridge.uploadImage(file, () => {}); return; }
      if (!file || liveAddBlocked(bridge.draft, container, "photo")) return;
      const id = liveNewId(container, "photo");
      const target = addedPhotoTarget(container, id);
      if (!target) return;
      bridge.changeDraft((next) => { applyLiveAdd(next, container, "photo", id); });
      onAdded?.("photo", id, container);
      setDropped(true);
      void bridge.uploadImage(file, (url) => bridge.changeDraft((next) => { applyLiveImage(next, target, url); }));
    },
  } : {};
  const status = dropped && bridge.uploadState === "uploading" && !bridge.uploadMessage ? <span className="live-add-label">{liveCopy.imageUploading}</span>
    : dropped && bridge.uploadState !== "idle" && bridge.uploadMessage ? <span className="editor-media-error" role="alert">{bridge.uploadMessage}</span> : null;
  return { on, over, handlers, status };
}

/**
 * Owner 2026-11-26 (batch 11): the block just added is brought into view. Where the article scrolls in its own column, only the column moves (the
 * editor around it stays put, under the sticky bar of «Добавить»); on a phone the page scrolls to it.
 */
function showAdded(article: HTMLElement | null, id: string) {
  const block = article?.querySelector<HTMLElement>(`[data-live-id="${CSS.escape(id)}"]`);
  if (!article || !block) return;
  if (getComputedStyle(article).overflowY === "visible" || article.scrollHeight <= article.clientHeight) { block.scrollIntoView({ block: "nearest" }); return; }
  const bar = article.querySelector<HTMLElement>(".live-article-add");
  const top = block.getBoundingClientRect().top - article.getBoundingClientRect().top;
  const bottom = top + block.offsetHeight;
  const covered = bar ? bar.offsetHeight : 0;
  if (bottom > article.clientHeight) article.scrollTop += Math.min(bottom - article.clientHeight + 16, top - covered - 16);
  else if (top < covered) article.scrollTop -= covered - top + 16;
}

/** The title of the «Информация» page (a section or a subsection) by its id, shortened for a label. */
function infoTitleOf(draft: PortiaContent, id: string): string {
  const found = findInfo(draft.infoSections, id);
  const title = ((found?.subsection ? found.subsection.title : found?.section.title) ?? "").trim() || liveCopy.untitled;
  return title.length > 40 ? `${title.slice(0, 39)}…` : title;
}

/**
 * «Информация» (owner 2026-11-26): the compact «+» between two blocks. Editor rework (owner 2026-12-14): pressed, the bar «Добавить: …» opens over
 * the article as a small popover, so nothing below moves; Esc, a press outside or the choice of a block closes it.
 */
function LiveAddSlot({ bridge, container, onAdded }: { bridge: LiveEditorBridge; container: LiveContainer; onAdded?: LiveHooks["onAdded"] }) {
  const [open, setOpen] = useState(false);
  const slotRef = useRef<HTMLDivElement>(null);
  const drop = usePhotoDrop(bridge, container, onAdded);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!slotRef.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      slotRef.current?.querySelector<HTMLElement>(".live-add-slot-toggle")?.focus();
    };
    window.document.addEventListener("pointerdown", outside, true);
    window.document.addEventListener("keydown", escape, true);
    return () => {
      window.document.removeEventListener("pointerdown", outside, true);
      window.document.removeEventListener("keydown", escape, true);
    };
  }, [open]);
  return <div ref={slotRef} className={`live-add-slot live-tools${open ? " is-open" : ""}`} title={drop.on && !open ? liveCopy.dropPhoto : undefined} data-drop-over={drop.over || undefined} {...drop.handlers}>
    <button type="button" className="secondary-control live-button live-add-slot-toggle" aria-label={liveCopy.slotOpen} title={liveCopy.slotOpen} aria-expanded={open} onClick={() => setOpen((value) => !value)}><span aria-hidden="true">+</span></button>
    {open && <div className="live-add-pop"><LiveAddBar bridge={bridge} container={container} onAdded={(kind, id, place) => { setOpen(false); onAdded?.(kind, id, place); }} /></div>}
    {drop.status}
  </div>;
}

/**
 * «Справочник» (owner 2026-11-26): the last tile of a section's grid adds a card there — the visitor's own empty tile (its cover area with the mark,
 * its title line), so the place to add stands where the new card will stand. A full section shows the tile disabled with the reason.
 */
export function LiveAddTile({ bridge, container, onAdded }: { bridge: LiveEditorBridge; container: LiveContainer; onAdded?: LiveHooks["onAdded"] }) {
  const blocked = liveAddBlocked(bridge.draft, container, "card");
  return <button type="button" className="guide-tile live-add-tile" disabled={blocked} title={blocked ? liveCopy.full : undefined} onClick={() => {
    if (blocked) return;
    const id = liveNewId(container, "card");
    bridge.changeDraft((next) => { applyLiveAdd(next, container, "card", id); });
    onAdded?.("card", id, container);
  }}>
    <span className="guide-tile-cover is-empty" aria-hidden="true"><span className="live-add-tile-mark">+</span></span>
    <span className="guide-tile-title">{liveCopy.addCardTile}</span>
  </button>;
}

/** «Справочник» (owner 2026-11-26): the section over a card's title is a choice — another section takes the card at its end, as the form's drag did. */
function LiveCardSection({ bridge, cardId, title }: { bridge: LiveEditorBridge; cardId: string; title: string }) {
  const [open, setOpen] = useState(false);
  const sections = bridge.draft.guideSections;
  const current = findGuide(sections, cardId)?.section.id ?? "";
  const shown = title || liveCopy.untitled;
  return <span className="live-tools live-choice">
    <button type="button" className="live-choice-button" aria-haspopup="true" aria-expanded={open} aria-label={`${liveCopy.cardSection}: ${shown}`} onClick={() => setOpen((value) => !value)}>{shown}</button>
    {/* Owner 2026-11-27 (batch 14, «список слишком большой»): a compact list of the sections as small rows, as wide as their names; a press moves the
        card there and closes it (Esc and a press outside close it too), the current one is marked ✓. */}
    {open && <LivePopover onClose={() => setOpen(false)}>
      <div className="live-section-list" role="group" aria-label={liveCopy.cardSection}>{sections.map((section) => {
        const here = section.id === current;
        return <button type="button" key={section.id} className="live-section-option" aria-pressed={here} disabled={!here && liveAddBlocked(bridge.draft, { kind: "guide-section", sectionId: section.id }, "card")} onClick={() => {
          if (!here) bridge.changeDraft((next) => { moveGuideCard(next, cardId, section.id, Number.MAX_SAFE_INTEGER); });
          setOpen(false);
        }}><span aria-hidden="true">{here ? "✓" : ""}</span>{section.title || liveCopy.untitled}</button>;
      })}</div>
    </LivePopover>}
  </span>;
}

/**
 * The small remove button; the formatting panel lets go of what is removed. Owner 2026-11-26: the question comes first only for a significant removal
 * (isSignificantRemoval, the same rule as the form); a small one goes at once, ↶ / Ctrl+Z brings it back.
 */
export function LiveRemove({ bridge, item, title }: { bridge: LiveEditorBridge; item: LiveRemovable; title: string }) {
  const [asked, setAsked] = useState(false);
  // Owner 2026-11-29 (round 2): a pathogen in the bin is removed as a pathogen.
  const noun = item.kind === "recycled-virus" && bridge.draft.recycledViruses.find((virus) => virus.id === item.virusId)?.kind === "pathogen" ? "патоген" : liveCopy.removeNames[item.kind];
  const name = title ? `${noun} «${title}»` : noun;
  const remove = () => {
    bridge.closeFormatterFor(...liveRemovedKeys(bridge.draft, item));
    bridge.changeDraft((next) => { applyLiveRemove(next, item); });
    // Owner 2026-11-27: «Удалено · Вернуть» (RemovedToast) for a few seconds.
    announceRemoval();
  };
  return <span className="live-tools live-remove-wrap">
    <button type="button" className="live-remove" aria-label={`${liveCopy.removeLabel}: ${name}`} onClick={() => { if (isSignificantRemoval(item, bridge.draft)) setAsked(true); else remove(); }}><span aria-hidden="true">×</span></button>
    {/* Owner 2026-11-26: the question is drawn into document.body — inside a page of the site (the contents of «Информация») the page's own button
        rules reached its «УДАЛИТЬ» / «ОТМЕНА» and drew them as bare text. */}
    {asked && createPortal(<ConfirmDialog
      title={liveCopy.removeTitle}
      text={liveCopy.removeText(name)}
      onCancel={() => setAsked(false)}
      actions={[
        { label: liveCopy.removeConfirm, tone: "danger", onClick: () => {
          remove();
          setAsked(false);
        } },
        { label: liveCopy.removeCancel, tone: "secondary", autoFocus: true, onClick: () => setAsked(false) },
      ]}
    />, window.document.body)}
  </span>;
}

/**
 * Owner 2026-11-25 (UX-05): the remove button of the form mode. A filled item asks the same question as the live mode (focus on «ОТМЕНА», Escape closes);
 * an empty one goes at once. The name is built here, so the editor file adds no Russian text. Owner 2026-11-26: `filled` is isSignificantRemoval of the
 * item (lib/live-edit.ts), the one rule of both modes.
 */
export function ConfirmRemoveButton({ kind, title, filled, ariaLabel, disabled, onRemove }: { kind: LiveRemovable["kind"]; title: string; filled: boolean; ariaLabel?: string; disabled?: boolean; onRemove: () => void }) {
  return <RemoveWithQuestion significant={filled} name={`${liveCopy.removeNames[kind]} «${title || liveCopy.untitled}»`} label={liveCopy.removeLabel} ariaLabel={ariaLabel} disabled={disabled} onRemove={() => { onRemove(); announceRemoval(); }} />;
}

// ---- «Доступ» (26.1-19; owner 2026-11-21, item 13, checkpoint answered: option A) ----

// The one under review in the sense of access is a visitor who files a request. Their screens are code of the site, not data of the draft, so the preview shows them
// and edits nothing. It makes no request and touches no storage of the device: the screen is handed fixed samples and handlers that only keep what is typed here.
// The decision of the checkpoint (owner 2026-11-21, 26.1-OWNER-REQUEST item 25): option A - a preview in every state, texts not edited; editing them would need a new field readable without access.
/**
 * The tab «Доступ» of the editor: the button «ЖИВОЙ РЕЖИМ» above the accounts of the editors (`manager`, kept mounted so nothing typed there is lost) and, with the mode on,
 * the screens of the visitor's gate in place of it, one tab per state (lib/live-edit.ts, accessPreviewStates). The texts of the screens are code of the site: shown, not edited.
 */
export function AccessLiveTab({ manager, draft, owner = true }: { manager: ReactNode; draft: PortiaContent; owner?: boolean }) {
  // Owner 2026-11-30: a leader (not the owner) has only the live views — the site seen at a level and the gate screens; no rights, no bot switches.
  const [on, setOn] = useState(!owner);
  // 26.2-15 (O24-21): the live «Доступ» shows either the gate screens or the site as a visitor of a chosen level sees it.
  const [view, setView] = useState<"gate" | "level">("gate");
  const [current, setCurrent] = useState<AccessPreviewId>("form");
  const [nickname, setNickname] = useState("");
  const [origin, setOrigin] = useState<AccessGateFormState["origin"]>(null);
  const state = accessPreviewStates.find((item) => item.id === current) ?? accessPreviewStates[0];
  // arrows move between the tabs of the states (the pattern of a tab list); the tab picked gets the focus
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const at = accessPreviewStates.findIndex((item) => item.id === state.id);
    const next = accessPreviewStates[(at + step + accessPreviewStates.length) % accessPreviewStates.length];
    setCurrent(next.id);
    event.currentTarget.querySelector<HTMLElement>(`[data-state="${next.id}"]`)?.focus();
  };
  return <>
    {owner && <div className="etab-actions access-live-bar"><LiveModeToggle on={on} onToggle={() => setOn((value) => !value)} /></div>}
    {/* Owner 2026-11-30: the switches of the Discord bot, above the editors' rights (the owner only). */}
    {owner && <div hidden={on}><BotSettingsPanel />{manager}</div>}
    {on && <div className="live-surface access-live" data-live-app="access" role="group" aria-label={liveCopy.access.surface}>
      <div className="access-live-views" role="group" aria-label={liveCopy.access.views}>
        <button type="button" className="access-live-state" aria-pressed={view === "gate"} onClick={() => setView("gate")}>{liveCopy.access.viewGate}</button>
        <button type="button" className="access-live-state" aria-pressed={view === "level"} onClick={() => setView("level")}>{liveCopy.access.viewLevel}</button>
      </div>
      {view === "level" ? <LevelPreview draft={draft} onBack={() => { setOn(!owner); setView("gate"); }} /> : <>
      <div className="access-live-states" role="tablist" aria-label={liveCopy.access.states} onKeyDown={move}>
        {accessPreviewStates.map((item) => <button key={item.id} type="button" role="tab" className="access-live-state" data-state={item.id} aria-selected={item.id === state.id} tabIndex={item.id === state.id ? 0 : -1} onClick={() => setCurrent(item.id)}>{liveCopy.access.stateLabels[item.id]}</button>)}
      </div>
      <p className="access-live-note">{liveCopy.access.note}</p>
      <div className="access-gate-live" role="tabpanel">
        <AccessGateScreen
          layout={accessGateLayout(state.view, true)}
          checking={state.view.kind === "checking"}
          form={{ nickname, origin, submitting: false, formError: "", fieldErrors: state.fieldErrors }}
          onNickname={setNickname}
          onOrigin={setOrigin}
          onSubmit={(event) => event.preventDefault()}
          onRetry={() => undefined}
          preview={{ note: liveCopy.access.submitNote }}
        />
      </div>
      </>}
    </div>}
  </>;
}
