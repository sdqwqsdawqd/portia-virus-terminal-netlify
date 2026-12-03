import test from "node:test";
import assert from "node:assert/strict";
import { buildSearchIndex, matchSearch, normalizeSearch, searchFirstPage, searchKeyAction, searchMaxShown, searchShownCount, type SearchIndexInput, type SearchItemType, type SearchKeyContext } from "./search-index.ts";
import { globalSearchKeyAction } from "./search-index.ts";

const virus = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, code: `V-${id}`, name, status: "Изучен", external: "Серый", physiology: "Без особенностей",
  classification: { danger: "Гефест" }, mutations: [{ name: "Мутация", description: "Описание" }], ...extra,
});

const empty: SearchIndexInput = { apps: [], viruses: [], employees: [], infoSections: [], guideSections: [], broadcasts: [], recycleFiles: [], recycledViruses: [] };

test("normalizeSearch lowercases in Russian rules and folds ё into е, in query and text alike", () => {
  assert.equal(normalizeSearch("ЁЖИК"), normalizeSearch("ежик"));
  assert.equal(normalizeSearch("ЁЖ"), "еж");
  const items = buildSearchIndex({ ...empty, viruses: [virus("a", "Ёж")] });
  for (const query of ["ЁЖ", "ёж", "еж", "ЕЖ"]) assert.equal(matchSearch(items, query).length, 1, query);
});

test("private fields are not in the index: only the allowlisted fields of each source are searchable (D-13, T-19-24)", () => {
  const items = buildSearchIndex({
    ...empty,
    viruses: [virus("a", "Публичный", { draftNote: "SECRET-1", editorNotes: "SECRET-V", answerKey: "SECRET-K", mutations: [{ name: "Мутация", description: "д", reviewer: "SECRET-M" }] })] as never,
    employees: [{ id: "e", nickname: "Ник", callsign: "Поз", title: "Зв", rank: "Р", biography: "Био", reviewerNote: "SECRET-3", promotionQueue: "SECRET-Q" }] as never,
    infoSections: [{ id: "i", title: "Раздел", body: "Текст", draft: "SECRET-I", subsections: [{ id: "i1", title: "Под", blocks: [{ id: "b", type: "text", text: "Блок", editorOnly: "SECRET-B" }], reviewer: "SECRET-S" }] }] as never,
    guideSections: [{ id: "g", title: "Сек", privateNote: "SECRET-G", cards: [{ id: "c", title: "Карта", answer: "SECRET-A", blocks: [{ id: "x", type: "text", text: "Блок", keys: "SECRET-X" }] }] }] as never,
    broadcasts: [
      { id: "b1", type: "news", title: "Опубликовано", body: "Видно", published: true, draftBody: "SECRET-D" },
      { id: "b2", type: "news", title: "Черновик", body: "SECRET-2", published: false },
    ] as never,
    recycleFiles: [{ id: "f", name: "Файл", kind: "text", content: "Текст", virusId: "", image: "", location: "SECRET-L" }] as never,
    recycledViruses: [virus("r", "Удалён", { draftNote: "SECRET-R" })] as never,
  });
  assert.deepEqual(matchSearch(items, "secret"), []);
  assert.equal(matchSearch(items, "Опубликовано").length, 1);
  assert.equal(matchSearch(items, "Черновик").length, 0, "an unpublished broadcast is not indexed by title either");
  assert.ok(!items.some((entry) => entry.type === "broadcast" && entry.id === "b2"));
  // The allowlisted fields are still found.
  for (const word of ["Гефест", "Мутация", "Био", "Блок", "Текст", "Видно"]) assert.ok(matchSearch(items, word).length > 0, word);
});

test("the key is type:id, so records of different types with one id stay apart", () => {
  const items = buildSearchIndex({
    ...empty,
    infoSections: [{ id: "same", title: "Инфо", body: "общий", subsections: [] }],
    guideSections: [{ id: "gs", title: "Справ", cards: [{ id: "same", title: "Карта", blocks: [{ id: "t", type: "text", text: "общий" }] }] }],
  });
  const keys = matchSearch(items, "общий").map((entry) => entry.key);
  assert.deepEqual(keys, ["info:same", "guide:same"]);
  assert.equal(new Set(keys).size, 2);
});

test("a repeated key keeps the first record", () => {
  const items = buildSearchIndex({ ...empty, viruses: [virus("a", "Первый"), virus("a", "Второй")] });
  assert.deepEqual(items.map((entry) => entry.title), ["Первый"]);
});

test("order is apps, viruses, employees, info, guide, broadcasts, recycle and stable on a repeat", () => {
  const input: SearchIndexInput = {
    apps: [{ id: "archive", label: "База вирусов", path: "P://A" }],
    viruses: [virus("v", "Вирус")],
    employees: [{ id: "e", nickname: "Ник", callsign: "", title: "", rank: "", biography: "" }],
    infoSections: [{ id: "i", title: "Инфо", body: "", subsections: [] }],
    guideSections: [{ id: "g", title: "Сек", cards: [{ id: "c", title: "Карта", blocks: [] }] }],
    broadcasts: [{ id: "b", type: "news", title: "Новость", body: "", published: true }],
    recycleFiles: [{ id: "f", name: "Файл", kind: "text", content: "", virusId: "" }],
    recycledViruses: [virus("r", "Удалён")],
  };
  const items = buildSearchIndex(input);
  assert.deepEqual(items.map((entry) => entry.key), ["app:archive", "virus:v", "employee:e", "info:i", "guide:c", "broadcast:b", "file:f", "file:virus:r"]);
  assert.deepEqual(matchSearch(items, ""), matchSearch(items, ""));
  assert.deepEqual(matchSearch(items, "").map((entry) => entry.key), items.map((entry) => entry.key));
  assert.deepEqual(matchSearch(buildSearchIndex(input), "а"), matchSearch(items, "а"));
});

test("owner 2026-11-18: an empty query lists every item in source order; a query lists every match (the cap is applied when drawing)", () => {
  const items = buildSearchIndex({ ...empty, viruses: Array.from({ length: 12 }, (_, i) => virus(String(i), `Вирус ${i}`)) });
  assert.equal(matchSearch(items, "").length, items.length);
  assert.equal(matchSearch(items, "   ").length, items.length);
  assert.equal(matchSearch(items, "вирус").length, 12);
});

test("owner 2026-11-18 (round 2): the search shows the first 10 entries and at most 25 after «Показать ещё» (replaces UAT 2026-11-16 gap 3)", () => {
  assert.equal(searchFirstPage, 10);
  assert.equal(searchMaxShown, 25);
  assert.equal(searchShownCount(40, false), 10);
  assert.equal(searchShownCount(40, true), 25);
  assert.equal(searchShownCount(7, false), 7);
  assert.equal(searchShownCount(7, true), 7);
  assert.equal(searchShownCount(0, true), 0);
  assert.equal(searchShownCount(18, true), 18);
  const items = buildSearchIndex({ ...empty, viruses: Array.from({ length: 40 }, (_, i) => virus(String(i), `Вирус ${i}`)) });
  assert.deepEqual(matchSearch(items, "").map((entry) => entry.key), items.map((entry) => entry.key), "every item, nothing cut");
  assert.ok(matchSearch(items, "").every((entry) => items.includes(entry)), "only items of the passed index");
  assert.equal(matchSearch(items, "вирус 3").length, items.filter((entry) => /вирус 3/i.test(entry.title)).length, "a query lists every match");
});

test("the preview of a card starts at the first block that holds the query", () => {
  const items = buildSearchIndex({ ...empty, guideSections: [{ id: "g", title: "Сек", cards: [{ id: "c", title: "Карта", blocks: [{ id: "1", type: "text", text: "начало" }, { id: "2", type: "text", text: "нужное слово" }] }] }] });
  assert.ok(matchSearch(items, "нужное")[0].body.startsWith("нужное слово"));
});

test("the recycle bin keeps its current behaviour: files and deleted viruses are listed by name (owner verdict 9)", () => {
  const items = buildSearchIndex({ ...empty, recycleFiles: [{ id: "f", name: "Старый файл", kind: "text", content: "тело", virusId: "" }], recycledViruses: [virus("r", "Удалённый")] });
  assert.deepEqual(matchSearch(items, "старый").map((entry) => entry.key), ["file:f"]);
  assert.deepEqual(matchSearch(items, "удалённый").map((entry) => entry.key), ["file:virus:r"]);
});

test("the apps are listed exactly as given: the caller filters by access, «Устав» is found by its name only (owner verdict 8)", () => {
  const items = buildSearchIndex({ ...empty, apps: [{ id: "charter", label: "Устав", path: "PORTIA://CHARTER" }] });
  assert.deepEqual(matchSearch(items, "устав").map((entry) => entry.key), ["app:charter"]);
  assert.deepEqual(matchSearch(buildSearchIndex(empty), "устав"), []);
  // Owner, 20-33: an app shows its PORTIA:// path, never the repeated internal id.
  assert.equal(items[0].body, "PORTIA://CHARTER");
  assert.ok(!/(^|\s)charter(\s|$)/.test(items[0].body));
});

const ctx = (patch: Partial<SearchKeyContext>): SearchKeyContext => ({ key: "", inInput: true, query: "", index: -1, count: 3, ...patch });

test("Ctrl/Cmd+K focuses the field, on any layout and from anywhere", () => {
  assert.equal(searchKeyAction(ctx({ key: "k", ctrlKey: true })), "focus-input");
  assert.equal(searchKeyAction(ctx({ key: "K", metaKey: true })), "focus-input");
  assert.equal(searchKeyAction(ctx({ key: "л", code: "KeyK", ctrlKey: true, inInput: false, index: 1 })), "focus-input");
  assert.equal(searchKeyAction(ctx({ key: "k" })), null, "K alone types a letter");
  assert.equal(searchKeyAction(ctx({ key: "k", ctrlKey: true, altKey: true })), null, "AltGr is reported as Ctrl+Alt");
});

test("arrows move between the field and the results; Up from the first result returns to the field", () => {
  assert.equal(searchKeyAction(ctx({ key: "ArrowDown" })), "next");
  assert.equal(searchKeyAction(ctx({ key: "ArrowUp" })), "prev", "from the field Up goes to the last result");
  assert.equal(searchKeyAction(ctx({ key: "ArrowDown", inInput: false, index: 0 })), "next");
  assert.equal(searchKeyAction(ctx({ key: "ArrowDown", inInput: false, index: 2 })), null, "no wrap past the last result");
  assert.equal(searchKeyAction(ctx({ key: "ArrowUp", inInput: false, index: 0 })), "focus-input");
  assert.equal(searchKeyAction(ctx({ key: "ArrowUp", inInput: false, index: 2 })), "prev");
  assert.equal(searchKeyAction(ctx({ key: "ArrowDown", count: 0 })), null);
  assert.equal(searchKeyAction(ctx({ key: "ArrowUp", count: 0 })), null);
});

test("Enter opens the focused result, or the only result from the field", () => {
  assert.equal(searchKeyAction(ctx({ key: "Enter", inInput: false, index: 1 })), "open");
  assert.equal(searchKeyAction(ctx({ key: "Enter", count: 1 })), "open");
  assert.equal(searchKeyAction(ctx({ key: "Enter", count: 3 })), null);
  assert.equal(searchKeyAction(ctx({ key: "Enter", count: 0 })), null);
});

test("Escape clears a typed query and closes only on an empty field", () => {
  assert.equal(searchKeyAction(ctx({ key: "Escape", query: "вирус" })), "clear");
  assert.equal(searchKeyAction(ctx({ key: "Escape", query: "" })), "close");
  assert.equal(searchKeyAction(ctx({ key: "Escape", query: "x", inInput: false, index: 0 })), "clear");
});

test("other keys, and Tab, are never taken over", () => {
  for (const key of ["Tab", "a", "ArrowLeft", "Home", "Shift"]) assert.equal(searchKeyAction(ctx({ key })), null, key);
});

test("scope enter-only (a refusal of the keyboard verdict, and the phone) takes over Enter alone", () => {
  assert.equal(searchKeyAction(ctx({ key: "Enter", inInput: false, index: 0, scope: "enter-only" })), "open");
  for (const key of ["ArrowDown", "ArrowUp", "Escape"]) assert.equal(searchKeyAction(ctx({ key, scope: "enter-only" })), null, key);
  assert.equal(searchKeyAction(ctx({ key: "k", ctrlKey: true, scope: "enter-only" })), null);
});

const keyEvent = (patch: Partial<{ key: string; code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }>) => ({ key: "", code: "", ctrlKey: false, metaKey: false, altKey: false, ...patch });

test("D-44 the global handler opens the search on Ctrl/Cmd+K only, on any layout", () => {
  assert.equal(globalSearchKeyAction(keyEvent({ key: "k", code: "KeyK", ctrlKey: true })), "focus-input");
  assert.equal(globalSearchKeyAction(keyEvent({ key: "K", code: "KeyK", metaKey: true })), "focus-input");
  assert.equal(globalSearchKeyAction(keyEvent({ key: "л", code: "KeyK", ctrlKey: true })), "focus-input");
});

test("D-44 Ctrl+Alt+K (AltGr) does not open the search", () => {
  assert.equal(globalSearchKeyAction(keyEvent({ key: "k", code: "KeyK", ctrlKey: true, altKey: true })), null);
});

test("D-44 the arrow keys never open the search from outside its window (typing in a field keeps the focus)", () => {
  for (const key of ["ArrowUp", "ArrowDown", "Enter", "Escape", "a", "л"]) assert.equal(globalSearchKeyAction(keyEvent({ key })), null, key);
  assert.equal(globalSearchKeyAction(keyEvent({ key: "ArrowUp", shiftKey: true })), null);
});

test("D-37 normalizeSearch drops the combining acute accent, in query and text alike", () => {
  assert.equal(normalizeSearch("Люци\u0301диум"), "люцидиум");
  assert.equal(normalizeSearch("Люцидиум"), "люцидиум");
  assert.equal(normalizeSearch("ЁЖ"), "еж");
});

test("D-37 a record with a stressed word is found with or without the accent, and a plain record by an accented query", () => {
  const items = buildSearchIndex({ ...empty, viruses: [virus("a", "Инферна\u0301р — класс"), virus("b", "Инфернар")] });
  assert.deepEqual(matchSearch(items, "инфернар").map((entry) => entry.key), ["virus:a", "virus:b"]);
  assert.deepEqual(matchSearch(items, "Инферна\u0301р").map((entry) => entry.key), ["virus:a", "virus:b"]);
});

test("D-37 only U+0301 is removed: й and и + breve stay as they are", () => {
  assert.equal(normalizeSearch("\u0439"), "\u0439");
  assert.equal(normalizeSearch("\u0438\u0306"), "\u0438\u0306");
});

// Owner 2026-11-22, item 11 («Глобальный поиск», approved): a wide maximized window filters the found records by type with plaques.
test("26.2-08: searchTypeFilters lists «Всё» and only the types found, in a fixed order, with counts", async () => {
  const { searchTypeFilters } = await import("./search-index.ts");
  assert.deepEqual(searchTypeFilters([]), [{ type: "all", label: "Всё", count: 0 }]);
  const item = (type: SearchItemType, id: string) => ({ key: `${type}:${id}`, id, type, title: id, meta: "", body: "" });
  assert.deepEqual(searchTypeFilters([item("info", "a"), item("virus", "b"), item("info", "c"), item("app", "d")]), [
    { type: "all", label: "Всё", count: 4 },
    { type: "virus", label: "Вирусы", count: 1 },
    { type: "info", label: "Информация", count: 2 },
    { type: "app", label: "Приложения", count: 1 },
  ]);
});

test("26.2-08: filterSearchByType keeps the order; «all» and an unknown type keep every result", async () => {
  const { filterSearchByType } = await import("./search-index.ts");
  const item = (type: SearchItemType, id: string) => ({ key: `${type}:${id}`, id, type, title: id, meta: "", body: "" });
  const results = [item("guide", "a"), item("virus", "b"), item("guide", "c")];
  assert.deepEqual(filterSearchByType(results, "guide").map((entry) => entry.id), ["a", "c"]);
  assert.deepEqual(filterSearchByType(results, "all"), results);
  assert.deepEqual(filterSearchByType(results, "nonsense"), results);
});

/* ---------------------------------------------------------------- закрытая запись и поиск (владелец 2026-12-03) */

// Владелец 2026-12-03: «если человек, к примеру, уровня допуска 2, а вирус 3, значит он её не видит. Нужно, чтобы поисковик его по факту
// обходил». Проверяется на настоящей копии зрителя: индекс строится из того, что зрителю отдал сервер, поэтому закрытой записи в нём нет
// вовсе — ни по названию, ни по коду, ни по тексту, ни по названию её мутации. Строки «ЗАСЕКРЕЧЕНО» (пометки списка) в индекс не попадают:
// их добавляет только список «Базы вирусов», не поиск.
test("владелец 2026-12-03: запись, закрытую допуском, поиск обходит целиком", async () => {
  const { redactContentForViewer } = await import("./level-redact.ts");
  const { normalizePortiaContent } = await import("./portia-content-normalize.ts");
  const { emptyPortiaContent } = await import("./portia-content.ts");
  const record = (id: string, name: string, code: string, extra: Record<string, unknown> = {}) => ({
    id, name, code, status: "ИЗОЛИРОВАН", external: `внешность ${name}`, physiology: "", ppu: {}, classification: {},
    infectedImage: "", mutations: [{ name: `мутация ${name}`, description: "" }], scientistLogs: [], ...extra,
  });
  const content = normalizePortiaContent({
    ...emptyPortiaContent,
    viruses: [record("v1", "Открытый", "OPEN-1"), record("v2", "Тайный", "SECRET-3", { level: 3 })],
  })!;
  const indexOf = (level: 1 | 2 | 3 | 4 | 5) => {
    const view = redactContentForViewer(content, level, (id) => `slot-${id}`);
    return buildSearchIndex({ apps: [], viruses: view.viruses, employees: [], infoSections: [], guideSections: [], broadcasts: [], recycleFiles: [], recycledViruses: [] });
  };
  const two = indexOf(2);
  assert.deepEqual(two.map((item) => item.title), ["Открытый"], "в индексе зрителя только открытая запись");
  for (const query of ["Тайный", "SECRET-3", "внешность Тайный", "мутация Тайный"]) {
    assert.deepEqual(matchSearch(two, query), [], `ничего не находится по «${query}»`);
  }
  assert.ok(!JSON.stringify(two).includes("Тайный"), "имени закрытой записи в индексе нет ни в одном поле");
  assert.ok(!JSON.stringify(two).includes("ЗАСЕКРЕЧЕНО"), "пометки списка в поиск не попадают");
  // С третьего уровня та же запись находится как обычная — скрыто именно по допуску, а не насовсем.
  const three = indexOf(3);
  assert.deepEqual(three.map((item) => item.title).sort(), ["Открытый", "Тайный"]);
  assert.deepEqual(matchSearch(three, "SECRET-3").map((item) => item.title), ["Тайный"]);
});
