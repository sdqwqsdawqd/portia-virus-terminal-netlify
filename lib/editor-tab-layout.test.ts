import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { componentFamily, lf } from "./component-source.ts";

// Phase 26 (UI-04, D-12, D-13): one layout for the editor tabs. The seam components/portia-editor-tab-shell.tsx holds the sticky
// action bar (nav · status · actions), the list/detail body and the empty detail; the editor file only calls it (D-21).
const family = componentFamily("portia-editor");
const shellPart = family.find((part) => part.file === "portia-editor-tab-shell.tsx");
const shell = shellPart?.text ?? "";
const editor = family[0].text;
// 26.1-02 (OWN-07): «Сотрудники» moved out of the editor file into its own seam (D-21).
const employeesSeam = family.find((part) => part.file === "portia-editor-employees.tsx")?.text ?? "";
// 26.1-08 (OWN-09): the order button and the hold gesture live in the dossier seam.
const dossierSeam = family.find((part) => part.file === "portia-editor-dossier.tsx")?.text ?? "";
const styles = lf(readFileSync(new URL("../app/portia.css", import.meta.url), "utf8"));
const read = (file: string) => lf(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const PHONE = "max-width: 900px";

const stripComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");

type Rule = { selectors: string[]; body: string; context: string | null };

function parseRules(text: string, context: string | null = null): Rule[] {
  const rules: Rule[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const open = text.indexOf("{", cursor);
    if (open < 0) break;
    let depth = 0;
    let close = open;
    for (; close < text.length; close += 1) {
      if (text[close] === "{") depth += 1;
      else if (text[close] === "}" && --depth === 0) break;
    }
    const prelude = text.slice(cursor, open).trim();
    const body = text.slice(open + 1, close);
    if (prelude.startsWith("@media")) rules.push(...parseRules(body, prelude.slice(6).trim()));
    else if (!prelude.startsWith("@")) rules.push({ selectors: prelude.split(",").map((selector) => selector.replace(/\s+/g, " ").trim()), body, context });
    cursor = close + 1;
  }
  return rules;
}

const rules = parseRules(styles.replace(/\/\*[\s\S]*?\*\//g, ""));

/** The value the last rule naming `selector` gives `property`; with a context the media rules of that query count too. */
function declared(selector: string, property: string, context?: string): string | undefined {
  return declaredIn(rules, selector, property, context);
}

function declaredIn(list: Rule[], selector: string, property: string, context?: string): string | undefined {
  let value: string | undefined;
  for (const rule of list) {
    if (!rule.selectors.includes(selector)) continue;
    if (rule.context !== null && !(context && rule.context.includes(context))) continue;
    for (const part of rule.body.split(";")) {
      const colon = part.indexOf(":");
      if (colon > 0 && part.slice(0, colon).trim() === property) value = part.slice(colon + 1).trim();
    }
  }
  return value;
}

/** The JSX of the editor between two anchors (comments stripped). */
function editorSlice(from: string, to: string) {
  const code = stripComments(editor);
  const start = code.indexOf(from);
  const end = code.indexOf(to, start + 1);
  assert.ok(start >= 0 && end > start, `${from} … ${to} is found`);
  return code.slice(start, end);
}

test("UI-04: the tab shell is an editor seam that exports the action bar, the tab body and the empty detail", () => {
  assert.ok(shellPart, "components/portia-editor-tab-shell.tsx exists and belongs to the portia-editor family");
  assert.match(shell, /^"use client";/);
  for (const name of ["EditorActionBar", "EditorTabBody", "EditorEmptyDetail"]) assert.match(shell, new RegExp(`export function ${name}\\(`), name);
  assert.doesNotMatch(shell, /from "@\/components\/portia-editor"/, "the seam never imports the editor");
});

test("D-13b: the bar has a nav slot only when given, a polite status slot and an actions slot; reasons are alert lines under it", () => {
  const code = stripComments(shell);
  assert.match(code, /className="etab-bar"[^>]*aria-label=\{label\}/);
  assert.match(code, /\{nav && <div className="etab-nav">\{nav\}<\/div>\}/, "no nav slot without sections");
  assert.match(code, /className=\{`etab-status[^`]*`\} role="status" aria-live="polite"/);
  assert.match(code, /className="etab-actions"/);
  assert.match(code, /className="etab-message" role="alert"/);
  assert.ok(code.indexOf('className="etab-message"') > code.indexOf('className="etab-actions"'), "the reasons follow the bar");
  assert.match(code, /Не сохранено: \$\{unsavedCount\}/, "the unsaved count joins the status while dirty");
  assert.match(code, /notice \|\| statusText/, "the server's notice takes the status slot");
  assert.doesNotMatch(code, /dangerouslySetInnerHTML/, "T-26-11: titles and messages are escaped by React");
});

test("D-13b: the editor renders one action bar under the tab strip for the draft tabs, with the old buttons", () => {
  assert.match(editor, /import \{ EditorActionBar[^}]*\} from "@\/components\/portia-editor-tab-shell";/);
  const code = stripComments(editor);
  // Two bars since 26-07: the draft tabs share one; «Сотрудники» renders its own with its own save (D-12). Since 26.1-02 the second one lives in the seam.
  assert.equal(code.split("<EditorActionBar").length - 1, 1, "one bar for the draft tabs in the editor file");
  assert.equal(stripComments(employeesSeam).split("<EditorActionBar").length - 1, 1, "one bar for «Сотрудники» in its seam");
  const bar = editorSlice('<nav className="editor-tabs" aria-label="Разделы редактора"', "{refusedShown.map(");
  assert.match(bar, /<\/nav>\n\s*\{editorSections\.some\(\(section\) => section === tab\) && \(\n\s*<EditorActionBar/, "the bar follows the tab strip, only in a draft tab");
  for (const prop of ["label={sectionLabels[tab as EditorSection]}", "statusText={statusText}", "tone={status}", "unsavedCount={dirty ? shownChanged.length : 0}", "notice={saveNotice}"]) {
    assert.ok(bar.includes(prop), prop);
  }
  // WR-01: the buttons and the reasons are two constants, shared by this bar and by the bars of the other tabs (EditorDraftBarContext).
  assert.ok(bar.includes("actions={draftActions}") && bar.includes("messages={draftMessages}"), "the draft tabs' bar takes the shared buttons and reasons");
  const shared = editorSlice("const draftActions = <>", "const draftBar: EditorDraftBarState");
  // owner 2026-11-25 (UX-09): the undo step shows its shortcut, a redo step follows it.
  assert.ok(shared.includes('aria-label="Отменить последнее действие" disabled={!history.past.length} onClick={() => step("undo")} title="Шаг назад · Ctrl+Z">↶</button>'), "the undo step");
  assert.ok(shared.includes('aria-label="Повторить отменённое действие" title="Шаг вперёд · Ctrl+Y" disabled={!history.future.length} onClick={() => step("redo")}>↷</button>'), "the redo step");
  assert.ok(shared.includes('disabled={!dirty} aria-disabled={saveState === "saving" || undefined} onClick={() => { if (saveState !== "saving") setDialog("discard"); }}>СБРОСИТЬ</button>'), "СБРОСИТЬ opens the discard dialog"); // owner 2026-11-25 (UX-08): one meaning per word
  assert.ok(shared.includes('disabled={!dirty || saveBlocked} aria-disabled={saveState === "saving" || undefined} onClick={() => { if (saveState !== "saving") void save(); }} title="Сохранить · Ctrl+S">СОХРАНИТЬ</button>'), "СОХРАНИТЬ saves"); // owner 2026-11-25 (UX-09): shortcut hint
  for (const reason of ['status === "error" && saveError', "oversize.length > 0 && oversizeMessage(oversize)", "bodyMessage", 'className="editor-save-fix" onClick={() => revealCard(badQuest.id, "endsAt", "quests")}>{dateMessage}</button>']) {
    assert.ok(shared.includes(reason), reason);
  }
});

// ---- Review WR-01: the shared draft stays visible and savable on the tabs outside the draft tabs ----

test("WR-01: a tab outside the draft tabs shows the unsaved draft through the context, in the one sticky bar of that tab", () => {
  const code = stripComments(editor);
  const draft = editorSlice("const draftBar: EditorDraftBarState", "const header = (");
  assert.ok(draft.includes('!editorSections.some((section) => section === tab) && (dirty || saveState !== "idle")'), "only outside the draft tabs, while unsaved or a save is under way");
  for (const prop of ["statusText", "tone: status", "unsavedCount: dirty ? shownChanged.length : 0", "notice: saveNotice", "actions: draftActions", "messages: draftMessages"]) assert.ok(draft.includes(prop), prop);
  const provider = editorSlice("<EditorDraftBarContext.Provider value={draftBar}>", "</EditorDraftBarContext.Provider>");
  for (const tab of ["employees", "users", "promo"]) assert.ok(provider.includes(`{tab === "${tab}"`), `${tab} sits under the provider`);
  assert.ok(provider.includes('{tab === "access" && canManageEditors && <EditorDraftBar />}'), "the access tab has no bar of its own, so it renders the draft bar");
  assert.equal(code.split("<EditorActionBar").length - 1, 1, "no second action bar in the editor file: the other tabs reuse their own («Сотрудники» has its own in its seam)");
  assert.match(shell, /export const EditorDraftBarContext = createContext<EditorDraftBarState \| null>\(null\)/);
  assert.match(stripComments(shell), /export function EditorDraftBar\(\{ banner \}/);
  const bar = stripComments(shell);
  assert.match(bar, /const draft = useContext\(EditorDraftBarContext\);[\s\S]*\{draft && <DraftRow draft=\{draft\} \/>\}/, "EditorActionBar carries the draft row inside its own section");
  assert.match(bar, /className="etab-draft" role="group"/);
  const users = lf(readFileSync(new URL("../components/portia-users-tab.tsx", import.meta.url), "utf8"));
  assert.match(users, /\/> : <EditorDraftBar banner=\{staleBanner\} \/>\}/, "the phone list of «Пользователи» has no bar, so it renders the draft bar");
});

test("WR-06: the «data is stale» banner of «Пользователи» rides inside the sticky bar, so the bar never covers it", () => {
  const code = stripComments(shell);
  assert.match(code, /\{banner && <div className="etab-banner">\{banner\}<\/div>\}\n\s*<\/section>/, "the banner is the last row of the bar's own section");
  assert.equal(code.split('className="etab-banner"').length - 1, 2, "the action bar and the draft bar carry it");
  assert.match(code, /if \(!draft\) return banner \? <>\{banner\}<\/> : null;/, "without a bar the banner stands alone as before");
  const users = lf(readFileSync(new URL("../components/portia-users-tab.tsx", import.meta.url), "utf8"));
  assert.equal(users.split("<AppStaleBanner").length - 1, 1, "one banner element");
  assert.ok(users.includes("banner={staleBanner}\n      /> : <EditorDraftBar banner={staleBanner} />}"), "PC: in the action bar; phone: in the draft bar or alone");
  assert.ok(!/<\/EditorActionBar>|\{failure && lastGoodAt \? <AppStaleBanner/.test(users), "no separate sticky banner beside the bar");
  assert.equal(declared(".etab-banner", "order"), "3", "the last row, after the draft row (order 2)");
  assert.equal(declared(".etab-banner", "flex"), "0 0 100%");
  assert.equal(declared(".etab-banner > .app-stale-banner", "position"), "static", "not a second sticky layer");
  assert.equal(declared(".etab-bar:has(> .etab-banner)", "flex-wrap"), "wrap");
  assert.equal(declared(".etab-banner > .app-stale-banner", "margin"), "0 -16px", "full width inside the 16px padding of a PC bar");
  assert.equal(declared(".etab-banner > .app-stale-banner", "margin", PHONE), "0", "the phone bar has no side padding");
});

test("WR-04: «Повышение» tells a success from a failure; the status of a bar stays one line with an ellipsis whatever its tone", () => {
  assert.match(promotionMain, /const \[note, setNote\] = useState\(\{ text: "", ok: false \}\); const message = note\.text; const setMessage = useCallback\(\(text: string, ok = false\) => setNote\(\{ text, ok \}\), \[\]\);/, "a message is an error unless the call says it is a success");
  const successes = ['"Запрос отклонён и удалён из активной очереди." : "Запрос удалён.", true)', "Привязка ${nicknameKey} сброшена.`, true)"];
  for (const success of successes) assert.ok(promotionMain.includes(success), `${success} is a success`);
  assert.equal(promotionMain.split(", true)").length - 1, 2, "only the two successes pass the flag; every other message keeps the error tone");
  // .editor-save-status.error (0,2,0) sets white-space: normal; the bar rule is (0,3,0), so it wins whatever the order.
  assert.equal(declared(".etab-bar .etab-status.editor-save-status", "white-space"), "nowrap");
  assert.equal(declared(".editor-save-status.error", "white-space"), "normal", "the old tone rule stays for other places");
  assert.equal(declared(".etab-status", "text-overflow"), "ellipsis");
  assert.equal(declared(".etab-status", "overflow"), "hidden");
});

test("WR-05: exactly one live region announces the save status: the bar's status on the draft tabs, the hidden line on the other tabs", () => {
  const code = stripComments(editor);
  const hidden = '{!editorSections.some((section) => section === tab) && <p className="sr-only" role="status" aria-live="polite">';
  assert.equal(code.split('<p className="sr-only" role="status" aria-live="polite">').length - 1, 1, "one hidden status line");
  assert.ok(code.includes(hidden), "the hidden line exists only outside the draft tabs");
  // The draft row of a bar is a plain paragraph: no role, no aria-live, so it never doubles the hidden line.
  const row = stripComments(shell).slice(stripComments(shell).indexOf("function DraftRow"), stripComments(shell).indexOf("function BarMessages"));
  assert.ok(row.includes("etab-draft-status") && !/role="status"|aria-live/.test(row), "the draft row is not a live region");
  assert.match(stripComments(shell), /className=\{`etab-status editor-save-status \$\{notice \? "saved" : tone\}`\} role="status" aria-live="polite"/, "the bar's own status is the live region on the draft tabs");
});

test("WR-01: the draft row is one more line of the same sticky bar, after the nav and the actions, on PC and on a phone", () => {
  assert.equal(declared(".etab-bar:has(> .etab-draft)", "flex-wrap"), "wrap", "the bar wraps instead of a second sticky bar");
  assert.equal(declared(".etab-draft", "flex"), "0 0 100%");
  assert.equal(declared(".etab-draft", "order"), "2", "after the nav (order 1 on a phone)");
  assert.equal(declared(".etab-draft", "min-height"), "44px", "a 44px touch row");
  assert.equal(declared(".etab-draft > .etab-status", "flex"), "1 1 0");
  // owner 2026-11-28 (editor on phones): the draft row's buttons may join the phone dock (`> .etab-draft > .etab-actions`); the row itself stays unpinned.
  const draftRules = rules.filter((rule) => rule.selectors.some((selector) => selector.includes("etab-draft") && !selector.includes("etab-draft-label") && !selector.includes("> .etab-draft > .etab-actions")) && rule.body.includes("position"));
  assert.equal(draftRules.length, 0, "the draft row is not sticky on its own");
});

// UAT 2026-11-16 gap 7: in the column flex of the promotion editor the sticky bar (min-height 48px) was shrunk to 48px, so the
// second row of the draft was painted over the filters and the reset button below it.
test("UAT 2026-11-16 gap 7: the sticky bar never shrinks under its rows in a column flex", () => {
  assert.equal(declared(".etab-bar", "flex-shrink"), "0");
  assert.equal(declared(".etab-bar", "flex-shrink", PHONE), "0", "a phone rule does not give the shrink back");
  for (const child of ["etab-bar", "etab-message", "promotion-editor-conflict", "promotion-requests-toolbar", "promotion-cleanup-disclosure"]) {
    assert.equal(declared(`.promotion-editor > .${child}`, "flex"), "none", `${child} keeps its own height`);
  }
  assert.equal(declared(".promotion-editor", "overflow-y"), "auto", "a short window scrolls the editor instead of cutting it");
  assert.equal(declared(".promotion-editor-workbench", "flex"), "1 1 0", "the workbench still takes the rest");
  const main = stripComments(lf(readFileSync(new URL("../components/portia-promotion-editor-main.tsx", import.meta.url), "utf8")));
  assert.match(main, /<div className="promotion-editor">\s*<EditorActionBar/, "the bar is a direct child of div.promotion-editor");
  assert.match(main, /<>\s*<div className="promotion-requests-toolbar">/, "the toolbar is a direct child of div.promotion-editor (inside a fragment)");
});

test("D-13b: the floating save chip and its popover are gone; the sr-only live region and the discard dialog stay", () => {
  const code = stripComments(editor);
  for (const gone of ["chipVisible", "chipLabel", "chipText", "popoverOpen", "chipRef", "popoverId", "editor-save-chip", "editor-save-popover"]) {
    assert.ok(!code.includes(gone), `${gone} is gone`);
  }
  assert.ok(code.includes('<p className="sr-only" role="status" aria-live="polite">'), "the hidden list of unsaved sections stays");
  // owner 2026-11-25 (UX-08): the discard dialog says «Сбросить», its keep button «ОСТАВИТЬ ПРАВКИ».
  assert.ok(code.includes('title="Сбросить несохранённые правки?"') && code.includes('label: "ОСТАВИТЬ ПРАВКИ"'), "the discard dialog stays");
});

test("D-13b: the bar is sticky, opaque and above the content; the chip rules are gone from the stylesheet", () => {
  assert.equal(declared(".etab-bar", "position"), "sticky");
  assert.equal(declared(".etab-bar", "top"), "0");
  // z-index 4, not 3: the TOC (.editor-toc, z-index 3, later in the DOM) would paint over a bar of the same level when scrolled under it.
  assert.equal(declared(".etab-bar", "z-index"), "4");
  assert.ok(Number(declared(".etab-bar", "z-index")) > Number(declared(".editor-toc", "z-index")), "the bar is above the TOC");
  assert.equal(declared(".etab-bar", "background"), "var(--panel)");
  assert.equal(declared(".etab-bar", "border-bottom"), "1px solid var(--line)");
  assert.equal(declared(".etab-bar", "min-height"), "48px");
  assert.equal(declared(".etab-bar", "padding"), "0 16px");
  assert.equal(declared(".etab-bar", "gap"), "8px");
  assert.equal(declared(".etab-nav", "overflow-x"), "auto");
  assert.equal(declared(".etab-actions", "flex"), "none");
  assert.doesNotMatch(styles, /\.editor-save-chip|\.editor-save-popover/, "no rule of the retired chip");
  assert.ok(Number(declared(".floating-text-format", "z-index")) > 3, "the format panel stays above the bar");
});

test("D-13b phone: one sticky bar in two rows under the 48px system bar, held by overflow: clip", () => {
  const clip = rules.find((rule) => rule.context?.includes(PHONE) && rule.selectors.includes(".app-window:has(.etab-bar)") && rule.selectors.includes(".content-editor:has(.etab-bar)"));
  assert.ok(clip && /overflow:\s*clip/.test(clip.body), "the window and the pane clip instead of scrolling");
  // 48px: the offset the old sticky add bar used on a phone before 26-07 moved it into the bar's nav slot.
  assert.equal(declared(".etab-bar", "top", PHONE), "48px");
  assert.equal(declared(".editor-section-addbar", "top", PHONE), undefined, "the add bar has no sticky offset of its own any more");
  assert.equal(declared(".etab-bar", "flex-wrap", PHONE), "wrap");
  assert.equal(declared(".etab-nav", "order", PHONE), "1");
  assert.equal(declared(".etab-nav", "flex-basis", PHONE), "100%");
});

// ---- 26-06 Task 2 (D-12): list on the left, detail on the right; a tab without a list shows only the detail ----

const dossier = family.find((part) => part.file === "portia-editor-dossier.tsx")?.text ?? "";

test("D-12 → owner 2026-11-26: «База вирусов» has no form any more — its tab is always the visitor's list and dossier (the live surface)", () => {
  const code = stripComments(editor);
  assert.ok(!code.includes('{tab === "viruses" && ('), "no form body of its own");
  assert.ok(!code.includes('<div className="editor-form virus-editor-form etab-detail">'), "no detail pane of a form");
  assert.ok(code.includes("{live.on ? <LiveSurface tab={tab} bridge={{"), "the tab is drawn by the live surface");
  const seam = stripComments(read("components/portia-editor-live.tsx"));
  // Owner 2026-11-26: «Справочник» followed «База вирусов», then «Информация».
  assert.ok(seam.includes('export const LIVE_ALWAYS_TABS = ["viruses", "guide", "info"] as const;'), "«База вирусов» is always the site");
  assert.ok(seam.includes("const toggle = app === null || seamTab || always ? null :"), "and has no «ЖИВОЙ РЕЖИМ» switch");
});

test("D-12: «Корзина» is a list/detail body with a read-only viewer on the right", () => {
  const recycle = editorSlice('{tab === "recycle" && (', '{tab === "search" && (');
  assert.ok(recycle.includes('<div className="virus-editor-layout recycle-editor-layout etab-body" ref={layoutRef}'));
  assert.ok(recycle.includes('<aside className="editor-record-list etab-list">'));
  assert.ok(recycle.includes('aria-current={(virus ? virus.id === shownRecycledVirusId : file!.id === shownRecycleFileId) ? "true" : undefined}'));
  assert.ok(recycle.includes('<div className="editor-form etab-detail">'), "the file form is the detail pane");
  assert.match(dossier, /export function ArchivedVirusEditor[\s\S]*?return <div className="editor-form virus-editor-form etab-detail">/, "the archived virus is the detail pane too");
  assert.ok(recycle.includes("Корзина пуста. Добавьте файл или создайте полную запись вируса."), "h-46 stays word for word");
});

test("D-12: «Рекомендации», «Помощник» and «Доступ» are only a detail pane, with no empty left column", () => {
  const search = editorSlice('{tab === "search" && (', '{tab === "assistant" && (');
  const assistant = editorSlice('{tab === "assistant" && (', '{tab === "employees" &&');
  assert.ok(search.includes('<div className="editor-form flat-editor-form etab-detail">'));
  assert.ok(assistant.includes('<div className="editor-form flat-editor-form assistant-editor etab-detail">'));
  assert.ok(stripComments(editor).includes('return <div className="editor-form flat-editor-form access-editor etab-detail">'));
  for (const [name, body] of [["search", search], ["assistant", assistant]]) {
    assert.ok(!body.includes("etab-list") && !body.includes("etab-body"), `${name}: no list column`);
  }
});

test("D-12: the empty detail says what to do in short lines that live in the seam", () => {
  assert.match(shell, /title: "Выберите запись"/);
  assert.match(shell, /lines: \["Она откроется справа\.", "Выберите строку в списке слева\."\]/);
  for (const text of ["Выберите запись", "Она откроется справа.", "Выберите строку в списке слева."]) {
    assert.ok(text.split(/\s+/).length < 7, `${text}: shorter than 7 words`);
    assert.ok(!editor.includes(text), `${text}: not in the editor file (D-58)`);
  }
  assert.match(shell, /<div className="etab-detail etab-empty">/);
  assert.match(shell, /<div className="etab-body" data-detail-only=\{list \? undefined : true\}>/, "a body without a list says so");
});

test("D-12: list column 240–320px, detail 24px (PC) / 16px (phone), one column and the old list-or-record switch on a phone", () => {
  assert.equal(declared(".etab-body", "grid-template-columns"), "clamp(240px, 24%, 320px) minmax(0, 1fr)");
  assert.equal(declared(".etab-body[data-detail-only]", "grid-template-columns"), "minmax(0, 1fr)");
  assert.equal(declared(".etab-detail", "padding"), "24px");
  assert.equal(declared(".etab-detail", "min-width"), "0");
  assert.equal(declared(".etab-detail", "padding", PHONE), "16px");
  assert.equal(declared(".etab-body", "grid-template-columns", PHONE), "minmax(0, 1fr)");
  assert.equal(declared('.etab-body[data-mobile-view="list"] > .etab-detail', "display", PHONE), "none", "a phone shows the list or the record");
  assert.equal(declared(".etab-empty", "padding"), "48px 24px");
  assert.match(styles, /\.etab-empty > strong\s*\{[^}]*font:\s*700 16px/);
  assert.match(styles, /\.etab-empty > p\s*\{[^}]*font:\s*400 13px/);
  // 26-05: the maximized rules of the old classes still reach the new bodies.
  assert.match(styles, /\.app-window\.is-maximized \.virus-editor-form \{/);
});

// ---- 26-07 (D-13a, A2): section navigation in the bar's nav slot, the TOC on the left, the active section on the right ----

/** The JSX expression the bar receives as `nav` (from `nav={` up to the `actions={` prop). */
function barNav() {
  return editorSlice("          nav={", "          actions={draftActions}");
}

test("owner 2026-11-27 (batch 13): the editor has no section tabs and no add-section bar — sections are added and picked on the page", () => {
  const code = stripComments(editor);
  assert.ok(!code.includes("function SectionTabs(") && !code.includes("function SectionAddBar("), "both components are gone");
  assert.ok(!code.includes("<SectionTabs") && !code.includes("<SectionAddBar"), "and nothing draws them");
});

test("UAT 2026-11-16 gap 5: every section tab carries the drag handle of the subsections", () => {
  // owner 2026-11-27 (batch 13): SectionTabs is gone with the section tabs of «Справочник»; the rules of a tab strip stay for the card tabs' family.
  const tabs = "";
  if (tabs) assert.match(tabs, /sections\.map\(\(section, index\) => <span key=\{section\.id\} className="editor-section-tab" data-sort-index=\{index\}>/, "a tab is a span with its source index, a child of the nav (the shared parent the handle swaps within)");
  assert.equal(declared(".editor-section-tabs nav > .editor-section-tab", "display"), "inline-flex");
  assert.equal(declared(".editor-section-tabs nav > .editor-section-tab", "flex"), "none");
  // owner 2026-11-20 (OWN-09): the 24px / tap-target handle is gone; the button of a tab is invisible until the keyboard focuses it.
  assert.equal(declared(".editor-section-tabs nav .order-drag-handle", "position"), "absolute", "out of the tab's layout");
  assert.equal(declared(".editor-section-tabs nav .order-drag-handle", "width"), "1px");
  assert.equal(declared(".editor-section-tabs nav .order-drag-handle", "height"), "1px");
  assert.equal(declared(".editor-section-tabs nav .order-drag-handle", "padding"), "0");
  assert.equal(declared(".editor-section-tabs nav .order-drag-handle", "min-height"), "0", "the tab button rules (36/40px, tap target) do not size it");
  assert.equal(declared(".editor-section-tabs nav .order-drag-handle", "clip-path"), "inset(50%)");
  assert.equal(declared(".editor-section-tabs nav .order-drag-handle", "width", PHONE), "1px", "no phone size (tap target) for a button nobody sees");
  assert.equal(declared(".editor-section-tabs nav .order-drag-handle:focus-visible", "clip-path"), "none", "keyboard focus shows it");
  assert.equal(declared(".editor-section-tabs nav .order-drag-handle:focus-visible", "width"), "24px");
  assert.doesNotMatch(styles, /editor-section-tab-order/, "the dead arrow group has no rule left");
});

test("owner 2026-11-27 (batch 13): the nav slot of «Справочник» holds the level of what the page shows — no section tabs, no add-section button", () => {
  const nav = barNav();
  const guide = nav.indexOf('nav={tab === "guide" ? <GuidePageLevel');
  const end = nav.indexOf(': tab === "info" ? <InfoPageLevel', guide);
  assert.ok(guide >= 0 && end > guide, "a guide branch of the nav");
  const slot = nav.slice(guide, end);
  assert.ok(slot.includes("<GuidePageLevel sections={draft.guideSections} page={selectedGuidePage || activeGuideSection} level={guideLevel} />"), "the open card, else the section in view");
  assert.ok(!slot.includes("<SectionAddBar") && !slot.includes("<SectionTabs"), "sections are added and picked on the page");
  assert.ok(!stripComments(editor).includes('{tab === "guide" && ('), "no guide body of a form");
  const seam = stripComments(read("components/portia-editor-live.tsx"));
  assert.ok(seam.includes("useEffect(() => { setGuidePage(openCardId || inView); }, [setGuidePage, openCardId, inView]);"), "the page reports the open card or the section in view");
  assert.ok(seam.includes("liveCopy.levelOf.guideCard(") && seam.includes("liveCopy.levelOf.guideSection("), "the level is named by what it sets");
});

test("A2 → owner 2026-11-26: «Справочник» has no form body — its tab is always the visitor's sections, tiles and card pages (the live surface)", () => {
  const code = stripComments(editor);
  assert.ok(!code.includes('{tab === "guide" && ('), "no form body of its own");
  assert.ok(!code.includes("guideTocItems") && !code.includes("GuidePhotoLayoutEditor") && !code.includes("GuideCardsBlockEditor"), "nothing only the form used is left");
  assert.ok(code.includes("{live.on ? <LiveSurface tab={tab} bridge={{"), "the tab is drawn by the live surface");
  // owner 2026-11-27 (batch 13): the levels stand in the editor's bar; the page gets none of them.
  assert.ok(code.includes("setBroadcastTab: selectBroadcastTab, recycleVirus:") && code.includes("setGuidePage: setSelectedGuidePage,"), "the page reports what it shows and draws no level");
  const seam = stripComments(read("components/portia-editor-live.tsx"));
  assert.ok(seam.includes('export const LIVE_ALWAYS_TABS = ["viruses", "guide", "info"] as const;'), "«Справочник» is always the site, no «ЖИВОЙ РЕЖИМ»");
  assert.match(shell, /export function EditorTabBody/);
});

test("UAT 2026-11-16 gap 4 → owner 2026-11-26: no section of a form is left — «Справочник» and «Информация» are the site itself", () => {
  // Owner 2026-11-26: «Справочник», then «Информация» have no form any more; their sections are the visitor's (the live surface).
  const code = stripComments(editor);
  assert.ok(!code.includes('{tab === "info" && (') && !code.includes('{tab === "guide" && ('), "no form body of either");
  assert.ok(!code.includes('<div className="editor-section-single">'), "no single-section wrapper of a form");
  // owner 2026-11-26 (batch 9): the recommendations flow as chips (RecommendationBoard), so no SectionColumns is left
  assert.equal(code.split("<SectionColumns items=").length - 1, 0, "no columns of cards are left in the editor");
  assert.ok(code.includes("<RecommendationBoard draft={draft}"), "the recommendations are chips that wrap");
  assert.equal(declared(".editor-section-single", "grid-column"), "1 / -1");
  assert.equal(declared(":root", "--editor-card-width") ?? "340px", "340px", "the card width of the grids is not touched (D-19)");
  assert.match(styles, /--editor-card-width: 340px;/);
});

test("UAT 2026-11-16 gap 4: the open add-section form takes a whole row of the bar", () => {
  const OPEN = ":has(> .editor-section-create:not([hidden]))";
  assert.equal(declared(`.etab-nav:has(> .editor-section-addbar > .editor-section-create:not([hidden]))`, "flex-wrap"), "wrap", "the bar's nav wraps while the form is open");
  assert.equal(declared(`.etab-nav > .editor-section-addbar${OPEN}`, "flex"), "1 0 100%", "the add bar takes the whole row while the form is open");
  assert.equal(declared(".etab-nav > .editor-section-addbar", "flex"), "none", "the closed form keeps the old rule");
  const open = ".etab-nav .editor-section-create:not([hidden])";
  assert.equal(declared(open, "display"), "flex");
  assert.equal(declared(open, "flex-wrap"), "wrap");
  assert.equal(declared(open, "align-items"), "end");
  assert.equal(declared(open, "gap"), "8px");
  assert.equal(declared(".etab-nav .editor-section-create", "width"), "auto", "no 320px cap on the form");
  assert.equal(declared(".etab-nav .editor-section-create .editor-field", "flex"), "1 1 320px");
  assert.equal(declared(".etab-nav .editor-section-create .editor-field", "max-width"), "var(--field-max)");
  assert.equal(declared(".editor-section-create[hidden]", "display"), "none", "a closed form stays hidden");
});

test("UAT 2026-11-16 gap 10 → owner 2026-11-26: «В КОРЗИНУ» stands in the dossier header beside the status; it asks the editor's own question", () => {
  // Owner 2026-11-26: the form and its head are gone; the button stands on the right of the dossier header (LiveRecordTools), the dialog is the editor's.
  const seam = stripComments(read("components/portia-editor-live.tsx"));
  const tools = seam.slice(seam.indexOf("function LiveRecordTools("), seam.indexOf("/**", seam.indexOf("function LiveRecordTools(")));
  assert.ok(tools.indexOf("{bridge.virusLevel?.(virus)}") < tools.indexOf("{status}") && tools.indexOf("{status}") < tools.indexOf("liveCopy.recycle}"), "who sees it, the status, then the recycle button");
  assert.ok(tools.includes('className="danger-control live-button"') && tools.includes("onClick={() => bridge.recycleVirus?.(virus.id)}"));
  assert.ok(stripComments(editor).includes('recycleVirus: (id) => { setSelectedVirusId(id); setDialog("recycle"); }'), "the same confirmation dialog (T-26-40)");
  assert.equal(stripComments(editor).split("ПЕРЕМЕСТИТЬ В КОРЗИНУ").length - 1, 1, "the title of that dialog; no second button in the editor");
  assert.equal(declared(".virus-editor-head", "display"), "flex");
  assert.equal(declared(".virus-editor-head", "flex-wrap"), "wrap");
  assert.equal(declared(".virus-editor-head", "align-items"), "center");
  assert.equal(declared(".virus-editor-head", "justify-content"), "space-between");
  assert.equal(declared(".virus-editor-head", "gap"), "8px");
  assert.equal(declared(".virus-editor-head", "margin-bottom"), "16px");
  assert.equal(declared(".virus-editor-head > .dossier-tabs", "flex"), "1 1 auto");
  assert.equal(declared(".virus-editor-head > .dossier-tabs", "min-width"), "0");
  assert.equal(declared(".virus-editor-head > .dossier-tabs", "margin"), "0");
  assert.equal(declared(".virus-editor-head > .danger-control", "flex"), "none");
  assert.notEqual(declared(".virus-editor-head > .danger-control", "width"), "100%");
});

test("D-13b: only the action bar is sticky; the old add bar and section tabs have no sticky layer or top offset of their own", () => {
  for (const selector of [".editor-section-tabs", ".editor-section-addbar", ".editor-section-addbar + .editor-section-tabs"]) {
    for (const context of [undefined, PHONE, "width > 900px"]) {
      assert.notEqual(declared(selector, "position", context), "sticky", `${selector} ${context ?? ""}`);
      assert.equal(declared(selector, "top", context), undefined, `${selector} top ${context ?? ""}`);
    }
  }
  assert.doesNotMatch(styles, /top:\s*-28px/, "no PC correction of the old add bar");
  assert.doesNotMatch(styles, /\.etab-bar ~ \* \.editor-section-addbar/, "the 26-06 transitional rule is gone");
  assert.doesNotMatch(styles, /:has\(\.editor-section-addbar\)/, "the old phone clip of the add bar is gone: the bar's own clip holds");
});

test("D-13a: in the nav slot the section tabs run in one scrolling row; the title form opens under the add button", () => {
  assert.equal(declared(".etab-nav > .editor-section-addbar", "flex"), "none");
  assert.equal(declared(".etab-nav > .editor-section-tabs", "flex"), "1 1 auto");
  assert.equal(declared(".etab-nav > .editor-section-tabs", "min-width"), "0");
  assert.equal(declared(".etab-nav .editor-section-tabs nav", "flex-wrap"), "nowrap");
  assert.equal(declared(".etab-nav .editor-section-tabs nav", "overflow-x"), "auto");
  assert.equal(declared(".etab-nav .editor-section-create", "white-space"), "normal");
  assert.match(styles, /\.editor-section-tabs nav button\[aria-current="true"\]\s*\{[^}]*background:\s*var\(--teal-soft\)/, "the current section keeps the soft fill");
  assert.match(styles, /\.editor-section-addbar \{ display: grid; gap: 8px; \}/, "the add bar is a plain grid: button row, then the form under it");
});

test("D-13b: a jump from the TOC leaves the card clear of the sticky bar", () => {
  for (const selector of [".content-editor:has(> .etab-bar) .nested-editor-card", ".content-editor:has(> .etab-bar) .editor-record-row"]) {
    assert.equal(declared(selector, "scroll-margin-top"), "64px", selector);
    assert.equal(declared(selector, "scroll-margin-top", PHONE), "148px", `${selector} phone`);
  }
});

// ---- 26-07 Task 2: «Информация» and «Сводка» take the same nav slot and the same A2 body ----

test("owner 2026-11-27: the nav slot of «Информация» holds the level of the page on show — no section tabs, no add-section button", () => {
  const nav = barNav();
  const info = nav.indexOf(': tab === "info" ? <InfoPageLevel');
  const end = nav.indexOf(': tab === "broadcasts" ? (', info);
  assert.ok(info > 0 && end > info, "an info branch of the nav");
  const slot = nav.slice(info, end);
  assert.ok(slot.includes("<InfoPageLevel sections={draft.infoSections} page={selectedInfoPage} section={activeInfoSection} level={infoLevel} apps={appLevels} />"), "the level of the page on show and of «Устав» (owner 2026-11-27, batch 13)");
  assert.ok(!slot.includes("<SectionAddBar") && !slot.includes("<SectionTabs"), "sections are added and picked in the contents of the page");
  // Owner 2026-11-26: «Информация» has no form body; the page (the live surface) is the editor.
  assert.ok(!stripComments(editor).includes('{tab === "info" && ('), "no info body of a form");
});

test("D-13a: «Сводка» switches «Новости» / «Квесты» in the nav slot: tab family, aria-current, a count plaque", () => {
  const nav = barNav();
  const slot = nav.slice(nav.indexOf(': tab === "broadcasts" ? ('));
  assert.ok(slot.includes('<nav className="editor-tabs dossier-tabs" aria-label="Разделы сводки">'), "the broadcast nav moved into the bar");
  assert.ok(slot.includes('aria-current={broadcastEditorTab === id ? "true" : undefined}'), "the current group is aria-current");
  assert.ok(!slot.includes("aria-pressed"), "no aria-pressed");
  assert.ok(slot.includes('{label} <span className="tab-count">{draft.broadcasts.filter((item) => broadcastTabOf(item.type) === id).length}</span>'), "the count is a plaque after the label");
  // Owner 2026-11-26 (batch 11): the virus tab has «+ СОЗДАТЬ ВИРУС» in the same slot; no nav for the other tabs.
  // Owner 2026-11-27 (batch 13): and who sees the virus on show beside it.
  // Owner 2026-11-29: and the level of a combination when «Комбинации» is on show.
  assert.match(slot, /\) : tab === "viruses" \? <><VirusCreateButton draft=\{draft\} changeDraft=\{changeDraft\} onCreated=\{setSelectedVirusId\} \/><VirusPageLevel viruses=\{draft\.viruses\} id=\{selectedVirusId\} level=\{virusLevel\} cardLevel=\{virusCardLevel\} combinations=\{draft\.combinations\} combinationLevel=\{combinationLevel\} \/><\/> : undefined\}\n$/, "no nav for the other tabs");
  const body = editorSlice('{tab === "broadcasts" && (', '{tab === "recycle" && (');
  assert.ok(!body.includes("Разделы сводки"), "the body no longer holds the group nav");
});

test("A2 → owner 2026-11-26: «Сводка» is the TOC on the left (only when it shows) and the old form on the right; «Информация» is the site itself", () => {
  // Owner 2026-11-26 (direction «B»): «Информация» has no form body — its tab is always the visitor's contents and article (the live surface).
  const code = stripComments(editor);
  assert.ok(!code.includes('{tab === "info" && (') && !code.includes("infoTocItems") && !code.includes("TableBlockEditor") && !code.includes("YoutubeField"), "nothing only the form used is left");
  assert.ok(code.includes("apps={appLevels} />"), "the «Приложения» level stands in the editor's bar (owner 2026-11-27, batch 13)");
  const broadcasts = editorSlice('{tab === "broadcasts" && (', '{tab === "recycle" && (');
  assert.ok(broadcasts.includes("<EditorTabBody list={broadcastTocItems.length >= 5 && <EditorToc items={broadcastTocItems} onJump={(id) => { openBroadcast(id); jumpToCard(id); }} onAll={(open) => setAllOpen(broadcastTocItems.map((item) => item.id), open)} />} detail={"));
  const detail = broadcasts.slice(broadcasts.indexOf("detail={"));
  const pieces = ['<div className="editor-form flat-editor-form editor-card-columns">', '<p className="editor-guidance">Снимите «Показывать посетителям»' /* owner 2026-11-28 space audit (step 8): the hint is one phrase */, '<BroadcastAddButtons tab={broadcastEditorTab} onAdd={addBroadcastEntry} />' /* owner 2026-11-27 (batch 14): the kind comes from its add button */, '"Новостей пока нет." : "Квестов и задач пока нет."', '<div className="broadcast-entry-list">{shownBroadcasts.map(renderBroadcastCard)}</div>'];
  pieces.reduce((last, piece) => { const at = detail.indexOf(piece, last); assert.ok(at > last, `broadcast detail: ${piece}`); return at; }, 0);
  assert.match(broadcasts, /<\/div>\n\s*\} \/>\n\s*\)\}/, "the detail closes after the form");
});

test("D-13a: the broadcast group nav sits flush in the bar", () => {
  assert.equal(declared(".etab-nav > .dossier-tabs", "margin"), "0");
});

// ---- 26-07 Task 3 (D-12): «Сотрудники» — its own action bar, the employee list on the left, the profile on the right ----

/** The component of «Сотрудники» in its seam, comments stripped, from its first line to the end of the file. */
function employeesComponent() {
  const code = stripComments(employeesSeam);
  const start = code.indexOf("export function EmployeeProfilesEditor(");
  assert.ok(start >= 0, "export function EmployeeProfilesEditor( is in components/portia-editor-employees.tsx");
  return code.slice(start);
}

test("D-12: «Сотрудники» renders its own action bar with the profile save and its own status; no editor draft buttons", () => {
  const employees = employeesComponent();
  const ret = employees.slice(employees.indexOf("  return <>\n    <EditorActionBar"));
  assert.ok(ret.length > 0, "the bar opens the component's markup, above the layout");
  const bar = ret.slice(0, ret.indexOf('<div className="virus-editor-layout employee-editor-layout etab-body"'));
  assert.ok(bar.includes('label={tabRegistry.find((entry) => entry.id === "employees")?.label ?? ""}'), "the tab's own label, no new text");
  assert.ok(bar.includes('statusText={selected && draft ? (saveStatus === "saving" ? saveStatusText("saving") : saveStatus === "saved" ? saveStatusText("saved") : state === "error" ? errorMessage : "ТОЛЬКО ДЛЯ РЕДАКТОРОВ") : ""}'), "the status of the profile save (saveStatusText vocabulary)");
  assert.ok(bar.includes("tone={saveStatus}"));
  assert.ok(bar.includes('<button className="primary-control" type="button" disabled={state === "saving"} onClick={() => void save()}>СОХРАНИТЬ ПРОФИЛЬ</button>'), "the same save button and handler");
  assert.ok(bar.includes('href="/owner-login">ВОЙТИ СНОВА</a>'), "the sign-in link after an expired session stays beside it");
  for (const gone of ["↶", "↷", "ОТМЕНИТЬ", "СБРОСИТЬ", 'setDialog("discard")', "editor-undo-step"]) assert.ok(!bar.includes(gone), `${gone}: no editor draft action on this bar`);
  assert.ok(!employees.includes("employee-editor-save"), "the old save line under the profile is gone");
  assert.ok(employees.includes("leaving: boolean;") && employees.includes("onLeave(true);") && employees.includes('title="Сохранить изменения?"'), "the close question is asked by the seam");
  assert.match(employees, /<\/div>\n {2}<\/>;\n\}/, "the fragment closes after the layout");
});

test("D-12: «Сотрудники» is a list/detail body; the picked employee is the current row", () => {
  const employees = employeesComponent();
  assert.ok(employees.includes('<div className="virus-editor-layout employee-editor-layout etab-body" ref={layoutRef} data-mobile-view={recordOpen ? "record" : "list"}>'));
  assert.ok(employees.includes('<aside className="editor-record-list etab-list">'));
  assert.ok(employees.includes('aria-current={employee.id === selected?.id ? "true" : undefined}'), "the picked employee is aria-current");
  assert.ok(employees.includes('<div className="editor-form employee-profile-editor etab-detail">'));
  assert.ok(employees.includes("editor-back-to-list"), "the phone back button stays");
  assert.doesNotMatch(styles, /\.employee-editor-save/, "no rule of the retired save line");
});

// ---- 26.1-02 (OWN-07): «Сотрудники» keep one draft per employee and ask once, when the window closes ----

test("OWN-07: the component lives in its seam only; the editor imports it and the draft store and hands the store to the tab", () => {
  assert.equal(editor.split("function EmployeeProfilesEditor(").length - 1, 0, "the function is gone from the editor file");
  assert.match(employeesSeam, /^"use client";/);
  assert.match(employeesSeam, /export function EmployeeProfilesEditor\(/);
  assert.match(employeesSeam, /export function useEmployeeDraftStore\(/);
  assert.doesNotMatch(employeesSeam, /from "@\/components\/portia-editor"/, "the seam never imports the editor");
  assert.doesNotMatch(employeesSeam, /from "@\/components\/portia-desktop/, "the seam imports nothing of the desktop family");
  assert.ok(editor.includes('import { EmployeeProfilesEditor, useEmployeeDraftStore } from "@/components/portia-editor-employees";'));
  assert.ok(editor.includes("const employeeDrafts = useEmployeeDraftStore();"), "the store is made by PortiaEditor, so it outlives the tab");
  assert.match(editor, /<EmployeeProfilesEditor [^\n]*drafts=\{employeeDrafts\} \/>/);
});

test("OWN-07: another employee opens without a question and the draft of the one left stays in the store", () => {
  const employees = employeesComponent();
  const choose = employees.slice(employees.indexOf("const chooseEmployee ="), employees.indexOf("const continueLeave ="));
  assert.ok(choose.length > 0, "chooseEmployee is found");
  assert.ok(!employees.includes("pendingEmployeeId") && !employees.includes("setPendingEmployeeId"), "no question when another employee is picked (D-02 is retired)");
  assert.ok(choose.includes("openEmployee(employee);"), "an employee opens at once");
  assert.ok(!choose.includes("setDraft") && !choose.includes("store.drop") && !choose.includes("store.reset"), "opening another employee never touches a draft");
  assert.ok(employees.includes("store.update(selected,"), "typing writes to the draft of the open employee, by id");
  assert.ok(employees.includes("store.settle(sent, merged,"), "a save answer settles the draft of the employee it was sent for");
  assert.ok(!employees.includes("onDirtyChange(false)"), "leaving the tab does not clear the dirty flag: the drafts live on");
  assert.ok(employees.includes("onDirtyChange(dirtyCount > 0)"), "the dirty flag is the count of employees with edits");
});

test("OWN-07: leaving the tab asks nothing; the one question is asked by the seam when the window closes", () => {
  const code = stripComments(editor);
  assert.equal(code.split("setLeaveTo(").length - 1, 0, "no pending tab switch: the editor never asks when a tab is left");
  assert.ok(!code.includes("leaveTo"), "the pending-tab state is gone");
  assert.ok(code.includes("const switchTab = (id: EditorTab) => showTab(id);"), "a tab opens at once");
  assert.ok(code.includes("const leaving = employeeDirty && closeAsked;"), "the question is for the window close only");
  assert.ok(code.includes('if (closeAsked && employeeDirty && tab !== "employees" && stripTabs.some(([id]) => id === "employees")) showTab("employees");'), "a close with unsaved employee drafts goes to the tab that asks");
  const employees = employeesComponent();
  assert.ok(employees.includes('title="Сохранить изменения?"'));
  for (const label of ["СОХРАНИТЬ ВСЕ", "НЕ СОХРАНЯТЬ", "ОТМЕНА"]) assert.ok(employees.includes(`label: "${label}"`), label);
  assert.ok(employees.includes("{leaving && dirtyCount > 0 && ("), "the question shows only for a close with something unsaved");
});

test("OWN-07: «СОХРАНИТЬ ВСЕ» saves one employee after another through the one PATCH path and stops at the first refusal", () => {
  const employees = employeesComponent();
  const all = employees.slice(employees.indexOf("const saveAll = async"), employees.indexOf("const addEmployee = async"));
  assert.ok(all.length > 0, "saveAll is found");
  assert.ok(all.includes("for (const id of saveQueue(store.dirtyIds(), selectedIdRef.current))"), "the open employee first, then the list order");
  assert.ok(all.includes("if (!(await save(id, true)))"), "each save is awaited before the next starts, through the same save() as the single button");
  assert.ok(!all.includes("Promise.all") && !all.includes("forEach") && !all.includes(".map("), "not in parallel");
  assert.ok(all.includes("return false;") && all.includes("setSelectedId(id);"), "the first refusal stops the run and shows that employee");
  assert.ok(employees.includes("setErrorMessage(named ? `${employee.nickname}: ${text}` : text);"), "the error carries the name of the employee");
  assert.equal(employees.split('fetch("/api/employees", {\n        method: "PATCH"').length - 1, 1, "one PATCH call serves the single and the all-save");
  const dialog = employees.slice(employees.indexOf('title="Сохранить изменения?"'));
  assert.ok(dialog.includes("void saveAll().then((saved) => {") && dialog.includes("if (saved) onLeave(true);") && dialog.includes("else cancelLeave();"), "all saved closes; a refusal keeps the window and the drafts");
  // 26.1 WR-07: «НЕ СОХРАНЯТЬ» answers the employee question only; the drafts are dropped when the editor goes away, so a cancelled outer «Закрыть редактор?» keeps them.
  const leave = employees.slice(employees.indexOf("const continueLeave ="), employees.indexOf("const cancelLeave ="));
  assert.ok(leave.includes("const continueLeave = () => {\n    onLeave(true);"), "«НЕ СОХРАНЯТЬ» lets the close go on");
  assert.ok(!leave.includes("store.reset()"), "and does not drop the drafts before the editor closes");
  const hook = employeesSeam.replace(/\r\n/g, "\n");
  const hookBody = hook.slice(hook.indexOf("export function useEmployeeDraftStore"), hook.indexOf("const emptyDetails"));
  assert.ok(hookBody.length > 0);
  assert.ok(hookBody.includes("store.reset();") && hookBody.indexOf("off();") < hookBody.indexOf("store.reset();"), "the drafts go with the editor (unmount of the hook's owner)");
});

test("OWN-07: an employee with unsaved edits has a dot in the list and a name for a screen reader", () => {
  const employees = employeesComponent();
  assert.ok(employees.includes('<i className="tab-dot" aria-hidden="true" />'), "the same mark as the tab strip");
  assert.ok(employees.includes("aria-label={unsaved ? employeeRowName(employee, true) : undefined}"), "the name of the row says there are unsaved edits");
  assert.ok(employees.includes("{dirtyCount > 1 && <button"), "«СОХРАНИТЬ ВСЕ · N» shows from two drafts");
  assert.ok(employees.includes("`СОХРАНИТЬ ВСЕ · ${dirtyCount}`"));
});

// ---- 26-08 (D-12, D-13): «Повышение» — the branches in the bar's nav slot, the queue and the banks as list/detail ----
// components/portia-promotion-editor-main.tsx is not a part of the portia-editor family (no D-21 hunk guard); it calls the seam directly.

const promotionMain = stripComments(lf(readFileSync(new URL("../components/portia-promotion-editor-main.tsx", import.meta.url), "utf8")));
const promotionCss = lf(readFileSync(new URL("../app/portia-promotion-editor.css", import.meta.url), "utf8"));
const promotionRules = parseRules(promotionCss.replace(/\/\*[\s\S]*?\*\//g, ""));
const DESKTOP = "width > 900px";

/** The JSX of the reviewer workspace from `from` up to `to`. */
function promotionSlice(from: string, to: string) {
  const start = promotionMain.indexOf(from);
  const end = promotionMain.indexOf(to, start + 1);
  assert.ok(start >= 0 && end > start, `${from} … ${to} is found`);
  return promotionMain.slice(start, end);
}

test("D-13b: «Повышение» renders the shared action bar: the branches in the nav slot, the queue message in the status slot, no draft buttons", () => {
  assert.match(promotionMain, /import \{ EditorActionBar \} from "@\/components\/portia-editor-tab-shell";/);
  assert.equal(promotionMain.split("<EditorActionBar").length - 1, 1, "one bar for the whole tab");
  const bar = promotionSlice("<EditorActionBar", "{message && conflict &&");
  assert.ok(bar.includes('<EditorActionBar label="Разделы повышения" nav={<nav className="promotion-editor-branches" aria-label="Разделы повышения">'), "the branch nav is the nav slot, its label is the bar's");
  assert.ok(bar.includes('aria-current={branch === id ? "true" : undefined}'), "the current branch is aria-current");
  assert.ok(!bar.includes("aria-pressed"), "branches are sections, not toggles");
  assert.ok(bar.includes("aria-label={`${label}: ${count}`} onKeyDown={moveButtonTab}"), "the accessible name with its count and the arrow keys stay");
  assert.ok(bar.includes('{label}<span className="tab-count" aria-hidden="true">{count}</span>'), "the count is the house plaque");
  assert.ok(bar.includes("['requests','ЗАПРОСЫ',ordinaryCount + qualificationCount],['tasks','ЗАДАНИЯ',banks.taskBanks.length],['qualification','КВАЛИФИКАЦИЯ',qualificationCount]"), "the same three branches and counts");
  assert.ok(bar.includes('statusText={message} tone={message ? (note.ok ? "saved" : "error") : ""} '), "the queue message is the polite status of the bar; WR-04: a success is not red");
  // 26.1-16 (owner 2026-11-21, item 13): the one thing in the actions slot is the toggle of the live mode; the draft buttons are still not here
  // 26.1-27 (owner item 26, WR-03): not on «Запросы» — the queue has no live view
  assert.ok(bar.includes('actions={branch === "requests" ? undefined : <LiveModeToggle on={live} onToggle={() => setLive((current) => !current)} />} />'), "the live toggle is the only action of the bar, outside «Запросы»");
  for (const gone of ["СОХРАНИТЬ", "ОТМЕНИТЬ", "СБРОСИТЬ", "unsavedCount"]) assert.ok(!bar.includes(gone), `${gone}: no editor draft action on this bar`);
  assert.ok(!promotionMain.includes("promotion-editor-message"), "the old message line is gone");
  assert.doesNotMatch(styles, /\.promotion-editor-message/, "and so is its rule");
  // T-26-16: the closed workspace is returned before the bar is ever drawn.
  const denied = promotionMain.indexOf('if (denied) return <div className="promotion-editor"><div className="empty-state" role="alert"><strong>Доступ закрыт</strong></div></div>;');
  assert.ok(denied > 0 && denied < promotionMain.indexOf("<EditorActionBar"), "the denied state stays first");
});

test("D-12: the request queue is a list/detail body under the filters; a phone keeps the queue-or-detail switch", () => {
  const requests = promotionSlice('{branch === "requests" ? <>', "{confirm && <PromotionConfirmDialog");
  const toolbar = requests.indexOf('<div className="promotion-requests-toolbar">');
  const workbench = requests.indexOf('<div className="promotion-editor-workbench etab-body">');
  assert.ok(toolbar > 0 && workbench > toolbar, "the filters and the device reset stay above the workbench");
  assert.ok(requests.includes('<div className="promotion-queue-filters" role="group" aria-label="Типы запросов">'), "the filters are a group");
  assert.ok(requests.includes('{(!isPhone || requestView === "queue") && <aside className="promotion-request-list etab-list">'), "the list pane");
  assert.ok(requests.includes('{(!isPhone || requestView === "detail") && <article className="promotion-request-detail etab-detail">'), "the detail pane");
  assert.ok(requests.includes("← НАЗАД К ЗАПРОСАМ"), "the phone back button stays");
});

test("D-12/D-13: «Повышение» styles — the bar flush on top, the branches flush in the nav, the request list 280px on a PC", () => {
  assert.equal(declaredIn(promotionRules, ".etab-nav > .promotion-editor-branches", "margin"), "0");
  assert.equal(declaredIn(promotionRules, ".promotion-editor-branches .tab-count", "margin-left"), "0", "the button gap spaces the plaque");
  assert.equal(declaredIn(promotionRules, ".promotion-editor:has(> .etab-bar)", "padding-top", DESKTOP), "0", "sticky counts from the inner edge, so the bar lies on it");
  assert.equal(declaredIn(promotionRules, ".promotion-editor:has(> .etab-bar)", "overflow", PHONE), "clip", "the page scrolls on a phone and the bar sticks under the system bar");
  assert.equal(declaredIn(promotionRules, ".promotion-editor-workbench.etab-body", "grid-template-columns", DESKTOP), "280px minmax(0, 1fr)");
  for (const selector of [".promotion-editor-branches button", ".promotion-queue-filters button"]) {
    for (const context of [undefined, PHONE]) {
      for (const list of [rules, promotionRules]) assert.doesNotMatch(declaredIn(list, selector, "flex", context) ?? "", /^[1-9]/, `${selector}: as wide as its label`);
    }
  }
});

test("D-12: the banks are list/detail with the same 280px list on a PC; the workflow tabs are as wide as their labels; a phone is unchanged", () => {
  assert.equal(declaredIn(promotionRules, ".promotion-bank-workflow .promotion-bank-layout.etab-body", "grid-template-columns", DESKTOP), "280px minmax(0, 1fr)");
  assert.equal(declaredIn(promotionRules, ".promotion-bank-workflow .promotion-bank-layout", "grid-template-columns"), undefined, "the old 180–230px list column is gone");
  for (const context of [undefined, PHONE]) {
    for (const list of [rules, promotionRules]) {
      for (const property of ["flex", "flex-grow"]) {
        assert.doesNotMatch(declaredIn(list, ".promotion-bank-workflow-tabs button", property, context) ?? "", /^[1-9]/, `workflow tabs ${property} ${context ?? ""}`);
      }
      assert.doesNotMatch(declaredIn(list, ".promotion-bank-workflow-tabs button", "width", context) ?? "", /^100%/);
    }
  }
  // The phone keeps the sequential view: the bodies are blocks and the old list or detail steps decide what shows.
  assert.equal(declaredIn(promotionRules, ".promotion-editor-workbench", "display", PHONE), "block");
  assert.equal(declaredIn(promotionRules, ".promotion-bank-workflow .promotion-bank-layout", "display", PHONE), "block");
});

// ---- quick 261117-bi1 (R2): «Отзыв привязки по нику» stands in the bar's strip next to the three branches on a PC ----

test("261117-bi1 R2: the device-reset form is defined once, stands in the branch strip on a PC and in the request toolbar on a phone", () => {
  assert.equal(promotionMain.split('className="promotion-device-reset"').length - 1, 1, "one form definition, two placements");
  assert.ok(promotionMain.includes('{canManageEditors && <form className="promotion-device-reset"'), "the owner-only guard stays on the form itself");
  const bar = promotionSlice("<EditorActionBar", "{message && conflict &&");
  const mapEnd = bar.indexOf("</button>)}");
  assert.ok(mapEnd > 0, "the branch buttons are mapped");
  assert.ok(bar.slice(mapEnd).includes("{!isPhone && deviceReset}</nav>"), "on a PC the form follows the three branch buttons in the strip");
  const toolbar = promotionSlice('<div className="promotion-requests-toolbar">', '<div className="promotion-editor-workbench etab-body">');
  // owner 2026-11-28 space audit (step 15): on a phone the form waits behind «⋯» at the end of the filter row (it was a 114px card above the queue).
  const phoneReset = '{isPhone && canManageEditors && <details className="promotion-reset-more"><summary aria-label="Сброс привязки устройства" title="Сброс привязки устройства">⋯</summary>{deviceReset}</details>}';
  assert.ok(toolbar.includes(phoneReset), "on a phone the form keeps its place in the request toolbar, behind «⋯»");
  assert.ok(toolbar.indexOf(phoneReset) > toolbar.indexOf("promotion-queue-filters"), "after the filters, as before");
  for (const text of ['<span className="sr-only">Точный ник для отзыва привязки</span>', 'placeholder="Ник для сброса привязки"', "disabled={!resetNickname.trim()}>СБРОСИТЬ ПРИВЯЗКУ</button>", "maxLength={64}", 'confirmLabel: "Сбросить привязку", cancelLabel: "Не сбрасывать", run: () => void resetDevice(key)']) {
    assert.equal(promotionMain.split(text).length - 1, 1, `${text}: unchanged, once`);
  }
});

test("261117-bi1 R2: the form in the strip is inline and frameless, wraps to a second line of the strip on a narrow window", () => {
  const form = ".promotion-editor-branches > .promotion-device-reset";
  assert.equal(declaredIn(promotionRules, form, "margin", DESKTOP), "0 0 0 auto");
  assert.equal(declaredIn(promotionRules, form, "padding", DESKTOP), "0");
  assert.equal(declaredIn(promotionRules, form, "border", DESKTOP), "0");
  assert.equal(declaredIn(promotionRules, form, "flex", DESKTOP), "none");
  assert.equal(declaredIn(promotionRules, `${form} label`, "display", DESKTOP), "flex");
  assert.equal(declaredIn(promotionRules, `${form} label`, "align-items", DESKTOP), "center");
  assert.equal(declaredIn(promotionRules, ".promotion-editor-branches:has(> .promotion-device-reset)", "flex-wrap", DESKTOP), "wrap", "a narrow window wraps the form instead of hiding it in a scroll");
});

test("261117-bi1 R2 fix: in the strip the form is one compact row, centred on the branch buttons (owner screenshot 2026-11-17)", () => {
  const form = ".promotion-editor-branches > .promotion-device-reset";
  assert.equal(declaredIn(promotionRules, form, "align-self", DESKTOP), "center", "centred on the 40px branch buttons, not dropped to the bottom");
  assert.equal(declaredIn(promotionRules, form, "align-items", DESKTOP), "center");
  assert.equal(declaredIn(promotionRules, `${form} input`, "width", DESKTOP), "180px", "the field carries its own hint, so it can be short");
  // owner 2026-11-28 space audit (step 16): a toolbar control of a PC is 32px, the height of the branch words beside it.
  assert.equal(declaredIn(promotionRules, `${form} input`, "min-height", DESKTOP), "32px", "same height as the branch buttons");
  assert.equal(declaredIn(promotionRules, `${form} button`, "min-height", DESKTOP), "32px");
});

// ---- 26-09 (D-12, D-11 step 4): «Пользователи» on a PC — the sections in the bar's nav slot, the rows on the left, the detail on the right ----
// components/portia-users-tab.tsx is not a part of the portia-editor family; it calls the seam directly. A phone keeps the Phase 22 markup.

const usersTab = stripComments(lf(readFileSync(new URL("../components/portia-users-tab.tsx", import.meta.url), "utf8")));

/** The JSX of the users tab from `from` up to `to`. */
function usersSlice(from: string, to: string) {
  const start = usersTab.indexOf(from);
  const end = usersTab.indexOf(to, start + 1);
  assert.ok(start >= 0 && end > start, `${from} … ${to} is found`);
  return usersTab.slice(start, end);
}

test("D-13b: «Пользователи» on a PC renders the shared action bar: three sections in the nav slot, «Ожидают: N», the owner's bulk approval", () => {
  assert.match(usersTab, /import \{ EditorActionBar, EditorDraftBar, EditorEmptyDetail, EditorTabBody \} from "@\/components\/portia-editor-tab-shell";/);
  assert.equal(usersTab.split("<EditorActionBar").length - 1, 1, "one bar for the whole tab");
  assert.ok(usersTab.includes("{!isPhone ? <EditorActionBar"), "the bar is drawn on a PC only; a phone keeps the action window (WR-01: and the draft bar, if the draft is unsaved)");
  const bar = usersSlice("<EditorActionBar", "/> : <EditorDraftBar banner={staleBanner} />}");
  assert.ok(bar.includes('label={usersCopy.sectionsLabel}'), "the bar's label lives in users-copy");
  assert.ok(bar.includes('nav={<nav className="users-sections" aria-label={usersCopy.sectionsLabel}>'), "the section nav is the nav slot");
  assert.ok(bar.includes("{USERS_SECTIONS.map((kind) => ("), "the three sections in their order");
  assert.ok(bar.includes('aria-current={activeSection === kind ? "true" : undefined}'), "the current section is aria-current");
  assert.ok(bar.includes("data-users-tab={kind}"), "the nav button of a section can be found to take the focus");
  assert.ok(bar.includes("{usersCopy.sectionTab(usersCopy.sectionTitles[kind], list[kind].total)}"), "«Заявки · N», «Люди · N», «Отклонённые и отозванные · N»");
  assert.ok(bar.includes("statusText={usersCopy.pendingStatus(list.pendingTotalAll)}"), "the status is «Ожидают: N»");
  assert.ok(bar.includes('actions={callerIsOwner && ownerBulk.visible ? <button type="button" className="primary-control" disabled={ownerBulk.disabled || bulkLoading} onClick={() => void openBulk()}>{usersCopy.bulkButton}</button> : undefined}'), "the owner's bulk approval is the primary action, same conditions");
  for (const gone of ["СОХРАНИТЬ", "ОТМЕНИТЬ", "СБРОСИТЬ", "unsavedCount", "aria-pressed"]) assert.ok(!bar.includes(gone), `${gone}: no draft action on this bar`);
  assert.ok(usersTab.includes('const USERS_SECTIONS = ["pending", "people", "closed"] as const;'), "the sections and their order");
});

test("D-12: «Пользователи» on a PC is a list/detail body: the rows of the active section, the detail or the empty detail", () => {
  const body = usersSlice("<EditorTabBody", "{dialogContext ?");
  assert.ok(body.includes("list={<div className=\"users-pane\" data-users-section={activeSection}>"), "the list pane holds the active section");
  assert.ok(body.includes("<UsersRows rows={activeView.rows} section={activeSection} isPhone={false}"), "the rows of the active section");
  assert.ok(body.includes("detail={selectedContext ? <UsersActionBody key={selectedContext.row.key}"), "the picked row opens in the detail");
  assert.ok(body.includes(": <EditorEmptyDetail title={usersCopy.detailEmptyTitle} lines={[usersCopy.detailEmptyHint]} />}"), "nothing picked: the empty detail");
  // A phone keeps the Phase 22 sections and the closed details block.
  const phone = usersSlice("{isPhone ? (", "<EditorTabBody");
  for (const kept of ['<section data-users-section="pending"', '<section data-users-section="people"', '<details className="users-closed" data-users-section="closed">']) assert.ok(phone.includes(kept), kept);
});

test("D-12: «Пользователи» styles — the bar lies on the top edge on a PC; the picked row has the shared selected look", () => {
  // owner 2026-11-26 (batch 9): every tab of the editor keeps the header at the same place (no 12px drop on «Сотрудники», «Повышение», «Доступ»)
  assert.equal(declared(".content-editor", "padding-top", DESKTOP), "0", "sticky counts from the inner edge");
  assert.equal(declared(".content-editor > .editor-tabs", "margin-top", DESKTOP), "12px"); // owner 2026-11-28 space audit (step 9): no header row, the tabs are the first row
  assert.equal(declared(".etab-nav > .users-sections", "margin"), "0");
  assert.match(styles, /\.editor-section-tabs nav button\[aria-current="true"\], \.users-sections button\[aria-current="true"\]/, "the current section has the tab family's 3px line");
  assert.equal(declared(".users-pick-row", "width"), "100%", "the row button fills its row");
  assert.equal(declared('.users-row:has(> .users-pick-row[aria-current="true"])', "background"), "var(--teal-soft)");
  assert.equal(declared('.users-row:has(> .users-pick-row[aria-current="true"])', "border-color"), "var(--teal-dim)");
});

// ---- 26.1-08 (OWN-09): hold to drag, no drawn handle ----

const dossierCode = stripComments(dossierSeam);
const handleSource = (() => {
  // owner 2026-11-27 (batch 13): the drag session (beginRowDrag) and the handle; the click swallow and the press filter stand before them.
  const start = dossierCode.indexOf("function swallowNextClick(");
  const end = dossierCode.indexOf("export function ArchivedVirusEditor(");
  assert.ok(start >= 0 && end > start, "OrderDragHandle is found in the dossier seam");
  return dossierCode.slice(start, end);
})();

test("OWN-09: the row itself is held to drag: the hold model, the zone of the row, a lifted marker, no timer of 170 ms on the button", () => {
  assert.match(dossierSeam, /import \{[^}]*\bHOLD_MS\b[^}]*\bholdStep\b[^}]*\} from "@\/lib\/hold-gesture"/, "the seam uses the pure model");
  assert.ok(handleSource.includes("holdStep("), "the gesture advances through holdStep");
  assert.ok(handleSource.includes("holdTargetAllowed("), "a field, a link or an action button never starts a hold");
  assert.ok(handleSource.includes('closest<HTMLElement>("[data-sort-index]")'), "the row is the element that is held");
  assert.ok(handleSource.includes('querySelector<HTMLElement>(":scope > .nested-editor-head")'), "a card is held by its head");
  assert.ok(handleSource.includes('zone.addEventListener("pointerdown"'), "the press is listened to on the zone of the row");
  assert.ok(!/onPointerDown/.test(handleSource), "the button no longer starts the gesture");
  assert.ok(!handleSource.includes(", 170)"), "the 170 ms wait on the handle is replaced by HOLD_MS");
  assert.ok(handleSource.includes("HOLD_MS"), "the wait is HOLD_MS");
  assert.ok(handleSource.includes('row.dataset.lifted = "true"') && handleSource.includes("delete row.dataset.lifted"), "the row is marked lifted while it is dragged");
  assert.ok(handleSource.includes('button.dataset.dragging = "true"') && handleSource.includes("dataset.dragId"), "one drag is still one undo step: the button carries data-dragging and data-drag-id (editKeyFor)");
  // owner 2026-11-27 (batch 13): nothing moves until the drop, which lands where the line shows (lib/drag-order.ts), written while the drag id is on.
  assert.ok(handleSource.includes("dropSlot(") && handleSource.includes("moveTarget(") && handleSource.includes("edgeScroll("), "the place, the move and the edge scroll come from the pure geometry");
  assert.ok(handleSource.indexOf('if (landing?.kind === "move") read().onMove(read().index, landing.to);') < handleSource.indexOf("delete button.dataset.dragging;"), "the drop is written before the drag id leaves");
});

test("OWN-09: the click after a drag is swallowed once, the page does not scroll or select while the element is lifted", () => {
  assert.ok(/addEventListener\("click", [a-zA-Z]+, \{ capture: true \}\)/.test(handleSource), "a one-shot click listener in the capture phase");
  assert.ok(handleSource.includes("if (current.lifted) { place(); swallowNextClick(); }"), "the click after a drop is swallowed (owner 2026-11-27: the photo viewer stays shut after a drag)");
  assert.ok(handleSource.includes('"touchmove"') && handleSource.includes("passive: false"), "a non-passive touchmove stops the page scroll once lifted");
  assert.ok(handleSource.includes('"selectstart"'), "no text selection while dragging");
  // 26.1 WR-05: the browser decides at touchstart whether the touch can be cancelled, so a standing non-passive listener sits on the zone from mount and
  // refuses the scroll only while the hold is lifted; the one added at the lift stays as a second line.
  assert.ok(handleSource.includes('zone.addEventListener("touchmove", refuseScrollWhileLifted, { passive: false })'), "a standing non-passive touchmove on the zone");
  assert.ok(handleSource.includes('zone.removeEventListener("touchmove", refuseScrollWhileLifted)'), "removed with the effect");
  assert.ok(handleSource.includes("session?.row === row && session.lifted && event.cancelable"), "it refuses only while its row is lifted");
  assert.ok(handleSource.indexOf("refuseScrollWhileLifted, { passive: false }") < handleSource.indexOf('zone.addEventListener("pointerdown"'), "registered with the effect, before any press");
});

test("OWN-09: the order button stays for the keyboard: label, arrows, the ≡ only inside the plaque", () => {
  assert.ok(handleSource.includes("aria-label={`Изменить порядок: ${label}`}"));
  assert.ok(handleSource.includes('className="order-drag-handle"'));
  assert.ok(handleSource.includes('aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"'), "left and right are synonyms of up and down (tabs and columns read sideways)");
  assert.ok(!handleSource.includes("title="), "no tooltip (D-18)");
  assert.ok(dossierSeam.includes("owner 2026-11-20 (OWN-09): the row itself is held to drag; the button is the keyboard and screen reader way"), "the seam says why");
});

test("OWN-09: the handle is invisible, the lifted element is visible", () => {
  assert.equal(declared("button.order-drag-handle", "position"), "absolute");
  assert.equal(declared("button.order-drag-handle", "width"), "1px");
  assert.equal(declared("button.order-drag-handle", "height"), "1px");
  assert.equal(declared("button.order-drag-handle", "overflow"), "hidden");
  assert.equal(declared("button.order-drag-handle", "clip-path"), "inset(50%)");
  assert.equal(declared(".order-drag-handle:focus-visible", "clip-path"), "none", "a plaque when the keyboard is on it");
  assert.equal(declared(".order-drag-handle:focus-visible", "width"), "24px");
  assert.equal(declared(".order-drag-handle:focus-visible", "height"), "24px");
  // owner 2026-11-27 (batch 13): the lifted row stays in its place, dimmed and outlined; its copy follows the pointer, a teal line shows the drop.
  const lifted = '[data-sort-index][data-lifted="true"]';
  // owner 2026-11-27 (batch 14): quieter — the place left, the copy and the line are dimmed, with no glow.
  assert.equal(declared(lifted, "opacity"), ".45");
  assert.equal(declared(lifted, "outline"), "1px dashed color-mix(in oklch, var(--teal) 45%, transparent)");
  assert.equal(declared(lifted, "user-select"), "none");
  assert.equal(declared(".drag-ghost", "pointer-events"), "none");
  assert.equal(declared(".drag-drop-marker", "background"), "var(--teal)");
  assert.equal(declared(".drag-drop-marker", "box-shadow"), undefined, "no glow (owner 2026-11-27, batch 14)");
  assert.equal(declared(".drag-ghost", "opacity"), ".7");
  assert.match(declared('html[data-row-drag="true"] *', "cursor") ?? "", /^grabbing/, "the closed hand everywhere while a row is held");
});

test("OWN-09: the grids that kept a column for the handle give it up", () => {
  assert.equal(declared(".editor-record-row", "grid-template-columns"), "minmax(0, 1fr)");
  assert.equal(declared(".info-table-row", "grid-template-columns"), "minmax(0, 1fr) minmax(0, 1fr) auto");
  assert.equal(declared(".info-table-head", "grid-template-columns"), "minmax(0, 1fr) minmax(0, 1fr) auto");
  assert.equal(declared(".info-table-row", "grid-template-columns", PHONE), "minmax(0, 1fr)");
  assert.equal(declared(".recommendation-order-row", "grid-template-columns", PHONE), "minmax(0, 1fr)");
});

test("OWN-09: arrows on the order button: ↑ and ← one step back, ↓ and → one step on, the button keeps the focus", () => {
  assert.ok(handleSource.includes('event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : 0'));
  assert.ok(handleSource.includes("onMove(index, index + step)"));
  // Owner 2026-11-26: keepSectionHandleFocus left with the «Информация» form (the last section card of a form); a live list keeps its rows in place.
});

test("OWN-09: where a hold may start: the head of a card, the whole row of a list or a table; never a field, a link, the action buttons or the delete button", () => {
  assert.ok(handleSource.includes('element.closest("input, textarea, select, a")'), "fields and links");
  assert.ok(handleSource.includes('element.closest(".nested-editor-actions, .info-table-row > button, .live-tools")'), "the actions of a card, the delete button of a table row and the tools of the live mode (26.1-10)");
  assert.ok(handleSource.includes("nested !== null && nested !== row"), "a nested row belongs to its own handle");
  assert.ok(handleSource.includes("isContentEditable"), "editable text");
});

test("OWN-09: on a mouse the hold zones show a grab hand, fields keep their own cursor; a lifted element shows grabbing everywhere inside", () => {
  const MOUSE = "hover: hover";
  assert.equal(declared(".editor-section-tabs nav > .editor-section-tab > button:not(.order-drag-handle)", "cursor", MOUSE), "grab");
  assert.equal(declared("[data-sort-index] > .nested-editor-head", "cursor", MOUSE), "grab");
  assert.equal(declared("[data-sort-index] > .nested-editor-head > .nested-editor-toggle", "cursor", MOUSE), "grab");
  assert.equal(declared(".editor-record-row[data-sort-index] > button:not(.order-drag-handle)", "cursor", MOUSE), "grab");
  assert.equal(declared(".info-table-row[data-sort-index]", "cursor", MOUSE), "grab");
  assert.equal(declared(".info-table-head > [data-column]", "cursor", MOUSE), "grab");
  assert.equal(declared(".info-table-row input", "cursor", MOUSE), undefined, "a field in a table row keeps the text cursor");
  // owner 2026-11-27 (batch 13): the closed hand is on the whole page while a row is held (the pointer is over other rows, not the lifted one).
  assert.match(declared('html[data-row-drag="true"] *', "cursor") ?? "", /^grabbing/);
  // The touch-action of a card head is not changed: a finger scrolls the page until the element is lifted.
  assert.equal(declared(".nested-editor-head", "touch-action"), undefined);
  assert.equal(declared("[data-sort-index] > .nested-editor-head", "touch-action"), undefined);
});

test("OWN-09: the e2e drag holds the head of the card 450 ms and no longer grabs the handle", () => {
  const spec = lf(readFileSync(new URL("../tests/e2e/specs/editor-layout.spec.ts", import.meta.url), "utf8"));
  assert.ok(!spec.includes("nested-editor-head .order-drag-handle"), "no helper drags by the handle");
  assert.ok(spec.includes("button.nested-editor-toggle"), "the head of the card is the thing held");
  assert.ok(spec.includes("waitForTimeout(450)"), "the hold lasts longer than 400 ms");
  assert.ok(spec.includes('toHaveAttribute("data-lifted", "true")'), "the lifted card is checked before the move");
});

test("OWN-09: ColumnSwapHandle lives in the dossier seam, is held by the header cell and keeps the arrows; the editor only imports it", () => {
  const start = dossierCode.indexOf("export function ColumnSwapHandle(");
  assert.ok(start >= 0, "exported from the seam");
  const swap = dossierCode.slice(start, dossierCode.indexOf("export function ", start + 10) >= 0 ? dossierCode.indexOf("export function ", start + 10) : undefined);
  assert.ok(!editor.includes("function ColumnSwapHandle"), "no copy in the protected editor file (D-21)");
  // Owner 2026-11-26: TableBlockEditor left with the «Информация» form; the columns of a table on the page swap with «Поменять столбцы».
  assert.ok(!editor.includes("<ColumnSwapHandle "), "the editor file no longer draws it");
  assert.ok(stripComments(read("components/portia-editor-live.tsx")).includes("applyLiveTableSwap(next, container.subsectionId, container.blockId)"), "the page swaps the columns of a table");
  assert.ok(swap.includes("holdStep("), "the header is held through the same model");
  assert.ok(swap.includes('closest<HTMLElement>("[data-column]")'), "the header cell is the zone and the thing that is lifted");
  assert.ok(swap.includes('cell.addEventListener("pointerdown"'));
  assert.ok(swap.includes('cell.dataset.lifted = "true"') && swap.includes("delete cell.dataset.lifted"));
  assert.ok(swap.includes('dataset.dragging = "column"'), "'column', not 'true': editKeyFor folds only row drags, a swap is one change on drop");
  assert.ok(swap.includes("onSwapRef.current()"), "a drop on the other header swaps");
  assert.ok(swap.includes("Переставить столбец «${label}»") && swap.includes('aria-keyshortcuts="ArrowLeft ArrowRight"'), "the name and the arrows are as before");
  assert.ok(swap.includes('event.key !== "ArrowLeft" && event.key !== "ArrowRight"'));
  assert.ok(swap.includes("owner 2026-11-20 (OWN-09)") || dossierSeam.includes("Two table columns swap"), "the comment moved with the function");
  assert.ok(!swap.includes("title="), "no tooltip (D-18)");
});

test("OWN-09: a lifted column header looks lifted too", () => {
  const lifted = '.info-table-head > [data-column][data-lifted="true"]';
  assert.equal(declared(lifted, "z-index"), "5");
  assert.equal(declared(lifted, "cursor"), "grabbing");
  assert.match(declared(lifted, "box-shadow") ?? "", /^0 10px 24px/);
  assert.equal(declared(lifted, "translate"), undefined);
  assert.equal(declared(`html[data-motion="full"] ${lifted}`, "translate"), "0 -2px");
  assert.match(declared(`${lifted} *`, "cursor") ?? "", /^grabbing/);
});

// ---- 26.1-15 (OWN-09, owner 2026-11-20 after 26.1-08): «нельзя переносить, хотя появляется курсор захвата» ----
// Root cause: a mouse press that is dragged at once drifts past 6 px long before the 400 ms of the hold, the model cancelled it, and the open hand was shown all the time.

const swapSource = (() => {
  const start = dossierCode.indexOf("export function ColumnSwapHandle(");
  assert.ok(start >= 0, "ColumnSwapHandle is found in the dossier seam");
  return dossierCode.slice(start);
})();

test("OWN-09 (26.1-15): both gestures tell the model which pointer pressed, so a mouse lifts by moving and a finger by holding", () => {
  assert.ok(handleSource.includes('pointerType: onHandle ? "mouse" : event.pointerType'), "OrderDragHandle passes the kind of pointer on the press (a finger on the visible grip lifts at once)");
  assert.ok(swapSource.includes("pointerType: event.pointerType"), "ColumnSwapHandle passes the kind of pointer on the press");
  assert.ok(handleSource.includes("pressed: inner.buttons !== 0") && swapSource.includes("pressed: event.buttons !== 0"), "a missed release (button up, no pointerup) ends the press instead of dragging with no button down");
});

test("OWN-09 (26.1-15): the tracker follows the pointer after the lift whether or not the hold timer is still set (it is cleared at the lift)", () => {
  assert.ok(!/holdTimer\.current === null\) return/.test(handleSource), "OrderDragHandle: the tracker does not stop when the lift timer is cleared");
  assert.ok(!/timer === null\) return/.test(swapSource), "ColumnSwapHandle: the tracker does not stop when the lift timer is cleared");
  assert.ok(handleSource.includes('hold.phase === "idle"'), "OrderDragHandle: the tracker is gated by the phase of the hold");
  assert.ok(swapSource.includes('state.phase === "idle"'), "ColumnSwapHandle: the tracker is gated by the phase of the hold");
  assert.ok(/function lift\(\) \{\n\s*if \(current\.lifted\) return;\n\s*current\.lifted = true;\n\s*window\.clearTimeout\(timer\);/.test(handleSource), "a lift by a move cancels the 400 ms timer, so it cannot fire a second lift");
});

test("OWN-09 (26.1-15): a lift by a move starts following the pointer in the same event", () => {
  const track = handleSource.slice(handleSource.indexOf("function onMove(inner: PointerEvent)"));
  assert.ok(track.includes('if (hold.phase === "lifted") { lift(); place(); }'), "lift first, then the place under the pointer, in one move event");
});

test("OWN-09 (26.1-15): the e2e spec has the second gesture, press and drag at once, next to the 450 ms hold", () => {
  const spec = lf(readFileSync(new URL("../tests/e2e/specs/editor-layout.spec.ts", import.meta.url), "utf8"));
  assert.ok(spec.includes("press and drag at once"), "a test named for the immediate drag");
  assert.ok(spec.includes("// OWN-09 (26.1-15): no pause between the press and the move"), "the drag begins right after the press: no waitForTimeout between down and move");
});

test("OWN-09 (26.1-15): a row with nowhere to go (the selected card under its tab strip) is marked, shows no open hand and starts no hold", () => {
  assert.match(dossierSeam, /import \{[^}]*\bhasPlaceToGo\b[^}]*\} from "@\/lib\/hold-gesture"/, "the seam uses the pure rule");
  assert.equal(handleSource.split("hasPlaceToGo(").length - 1, 1, "one call: the helper that counts the places");
  assert.ok(handleSource.split("movable(").length - 1 >= 3, "the helper is used by the press and by the marker");
  assert.ok(handleSource.includes('row.dataset.sortAlone = "true"') && handleSource.includes("delete row.dataset.sortAlone"), "the row is marked while it is alone");
  assert.ok(handleSource.includes("|| !movable()) return;"), "a lone row never starts a hold");
  const MOUSE = "hover: hover";
  assert.equal(declared("[data-sort-index][data-sort-alone] > .nested-editor-head", "cursor", MOUSE), "auto");
  assert.equal(declared("[data-sort-index][data-sort-alone] > .nested-editor-head > .nested-editor-toggle", "cursor", MOUSE), "pointer");
  assert.equal(declared(".editor-section-tabs nav > [data-sort-alone] > button:not(.order-drag-handle)", "cursor", MOUSE), "pointer");
  assert.equal(declared(".editor-card-tabs nav > .editor-card-tab[data-sort-alone] > button:not(.order-drag-handle)", "cursor", MOUSE), "pointer");
  assert.equal(declared(".editor-record-row[data-sort-alone] > button:not(.order-drag-handle)", "cursor", MOUSE), "pointer");
  assert.equal(declared(".info-table-row[data-sort-alone]", "cursor", MOUSE), "auto");
});

// 26.1-09 (OWN-10): the cards of a section are tabs, like the sections; the strip and its selection live in a seam (D-21), the editor only calls it.
const cardTabsSeam = family.find((part) => part.file === "portia-editor-card-tabs.tsx")?.text ?? "";
const cardTabsCode = stripComments(cardTabsSeam);

test("owner 2026-11-20 OWN-10: the card tab strip is a seam: tabs of the same markup as the section tabs, the order button only with onMove, the selection by the pure rule", () => {
  assert.ok(cardTabsSeam, "components/portia-editor-card-tabs.tsx exists and belongs to the portia-editor family");
  assert.match(cardTabsSeam, /^"use client";/);
  assert.match(cardTabsCode, /export function CardTabs\(/);
  assert.match(cardTabsCode, /export function useCardTabSelection\(/);
  assert.match(cardTabsCode, /export const cardTabsCopy = \{/);
  assert.ok(cardTabsCode.includes('<div className="editor-card-tabs">') && cardTabsCode.includes("<nav aria-label={label} ref={navRef}>"), "div.editor-card-tabs > nav[aria-label]");
  assert.ok(cardTabsCode.includes('className="editor-card-tab"'), "one span per tab");
  assert.ok(cardTabsCode.includes('aria-current={item.id === activeId ? "true" : undefined}'), "the selected tab is aria-current");
  assert.ok(cardTabsCode.includes("{onMove && <OrderDragHandle index={index} label={item.title || cardTabsCopy.item} onMove={onMove} />}"), "the order button only when the tabs can move");
  assert.ok(cardTabsCode.includes("data-sort-index={onMove ? index : undefined}"), "a tab that cannot move is no sort row");
  assert.ok(cardTabsCode.includes("item.title || cardTabsCopy.untitled"), "an empty title reads «Без названия»");
  assert.ok(cardTabsCode.includes("if (items.length === 0 && !add) return null;"), "no strip without cards (26.1-20: unless the strip carries the add action)");
  assert.match(cardTabsCode, /import \{ resolveCardTab[^}]*\} from "@\/lib\/card-tab-selection"/, "the choice is the pure rule");
  assert.ok(cardTabsCode.includes("getBoundingClientRect") && !cardTabsCode.includes("scrollIntoView"), "only the strip scrolls sideways, the page does not jump");
  assert.doesNotMatch(cardTabsCode, /dangerouslySetInnerHTML|title=\{/, "T-26.1-19: titles are text through React, no tooltip (D-18)");
});

test("owner 2026-11-20 OWN-10 → owner 2026-11-26: guide cards are the visitor's tiles: a tile opens its page, the next tile of the grid adds a card and opens it", () => {
  // Owner 2026-11-26: the form's strip of card tabs left with the form; the cards are the visitor's grid. The strip of «Информация» left with its form too.
  assert.ok(!editor.includes('from "@/components/portia-editor-card-tabs"'), "the editor file draws no strip of tabs");
  assert.ok(!stripComments(editor).includes("cardTabsCopy.cards"), "no strip of the guide cards");
  const documents = stripComments(read("components/portia-desktop-documents.tsx"));
  assert.ok(documents.includes('{live && live.addTile({ kind: "guide-section", sectionId: section.id })}'), "the add tile ends the grid of a section");
  const live = stripComments(read("components/portia-editor-live.tsx"));
  assert.ok(live.includes('if (kind === "card") { setOpenCardId(id); setReveal({ kind: "card", id, type: true }); }'), "a new card opens with its title ready to type");
});

test("T-26.1-20 → owner 2026-11-26: a block removed on a card page lets go of its format field (the panel never writes into a removed block)", () => {
  // Owner 2026-11-26: there are no card tabs to leave any more; the remove of the page closes the format panel for what it removes, as the form did.
  const live = stripComments(read("components/portia-editor-live.tsx"));
  const remove = live.slice(live.indexOf("export function LiveRemove("), live.indexOf("export function ConfirmRemoveButton("));
  assert.ok(remove.indexOf("bridge.closeFormatterFor(...liveRemovedKeys(bridge.draft, item));") < remove.indexOf("applyLiveRemove(next, item)"), "the panel lets go before the removal");
});

test("OWN-10: the card tab strip is one row that scrolls sideways, the current tab is accent-coloured, a phone tab has the tap target; the order button stays hidden", () => {
  assert.equal(declared(".editor-card-tabs nav", "overflow-x"), "auto");
  assert.equal(declared(".editor-card-tabs nav", "flex-wrap"), "nowrap");
  assert.equal(declared(".editor-card-tabs nav button:not(.order-drag-handle)", "min-height"), "32px");
  assert.equal(declared(".editor-card-tabs nav button:not(.order-drag-handle)", "min-height", PHONE), "var(--tap-target)");
  assert.equal(declared('.editor-card-tabs nav button[aria-current="true"]', "color"), "var(--teal)");
  assert.match(declared('.editor-card-tabs nav button[aria-current="true"]', "box-shadow") ?? "", /var\(--teal\)/);
  assert.ok(!rules.some((rule) => rule.selectors.some((selector) => selector.startsWith(".editor-card-tabs") && /(^|[ >])button(\[|$)/.test(selector) && !selector.includes(":not(.order-drag-handle)") && !selector.includes("[aria-current")) ), "no rule resizes every button of the strip, the order button included");
  assert.ok(styles.indexOf(".editor-card-tabs nav") < styles.indexOf("/* ui-unify:start"), "the block of ui-unify stays the last");
  assert.ok(styles.trimEnd().endsWith("/* ui-unify:end */"));
  assert.ok(styles.includes(".editor-card-tabs nav > .editor-card-tab[data-sort-index] > button:not(.order-drag-handle)"), "a movable tab shows the open hand on a mouse");
});

test("owner 2026-11-20 OWN-10 → owner 2026-11-26: the subsections of an «Информация» section are the visitor's own contents, edited in place", () => {
  // Owner 2026-11-26: the strip of the subsection tabs left with the form; the contents on the left of the window show them, held to reorder, with ×.
  assert.ok(!stripComments(editor).includes("cardTabsCopy.subsections"), "no strip of the form");
  const live = stripComments(read("components/portia-editor-live.tsx"));
  assert.ok(live.includes('live.order({ kind: "info-subsections", sectionId: section.id }, subIndex, sub.title)'), "a subsection is held to move it among the subsections of its section");
  assert.ok(live.includes('live.remove({ kind: "info-subsection", sectionId: section.id, subsectionId: sub.id }, sub.title)'), "a subsection is removed in place");
  assert.ok(!editor.includes('"Подразделы"'), "D-58: no strip's name in the editor file");
});

// Mutations have no id (their texts are bound to the number), so their tabs only switch; scientist records are tabs by id. A selected tab is the only card drawn.
test("owner 2026-11-20 OWN-10 → owner 2026-11-26: the mutations and the scientist records of a virus in «База вирусов» are the visitor's own, edited in place", () => {
  // Owner 2026-11-26: the form's strips of tabs left with the form; the dossier shows every mutation and record as the visitor does, «Добавить: Мутацию / Запись учёного» under it.
  assert.ok(!stripComments(editor).includes("cardTabsCopy.mutations") && !stripComments(editor).includes("cardTabsCopy.logs"), "no strips of the form");
  const card = stripComments(read("components/portia-virus-card.tsx"));
  assert.ok(card.includes('live.remove({ kind: "mutation", virusId: virus.id, index }, mutation.name)'), "a mutation is removed in place");
  assert.ok(card.includes('live.addBar({ kind: "virus", virusId: virus.id })'), "mutations and records are added under the dossier");
});

test("owner 2026-11-20 OWN-10: the full record of a virus in the recycle bin has the same tabs; the groups are told apart by the virus", () => {
  const archived = stripComments(dossierSeam);
  assert.match(archived, /import \{ CardTabs, cardTabsCopy, useCardTabSelection \} from "@\/components\/portia-editor-card-tabs";/);
  assert.ok(archived.includes("  const cardTabs = useCardTabSelection();\n  return <div className=\"editor-form virus-editor-form etab-detail\">"), "its own selection");
  assert.ok(archived.includes("<CardTabs label={cardTabsCopy.mutations} items={virus.mutations.map((mutation, index) => ({ id: String(index), title: mutation.name }))} activeId={cardTabs.active(`${virus.id}:mutations`, Object.keys(virus.mutations))}"));
  assert.ok(archived.includes("<CardTabs label={cardTabsCopy.logs} items={virus.scientistLogs.map((log) => ({ id: log.id, title: log.title }))} activeId={cardTabs.active(`${virus.id}:logs`, virus.scientistLogs.map((log) => log.id))}"));
  assert.ok(archived.includes("String(index) === cardTabs.active(`${virus.id}:mutations`, Object.keys(virus.mutations)) && <div") && archived.includes("log.id === cardTabs.active(`${virus.id}:logs`, virus.scientistLogs.map((item) => item.id)) && <div"), "only the selected one is drawn");
  assert.equal(archived.split("<CardTabs ").length - 1, 2, "no strip for what is not a long list of cards");
  assert.ok(!archived.includes("<CardTabs label={cardTabsCopy.mutations} items={virus.mutations.map((mutation, index) => ({ id: String(index), title: mutation.name }))} activeId={cardTabs.active(`${virus.id}:mutations`, Object.keys(virus.mutations))} onMove"), "no order for mutations");
});

test("owner 2026-11-20 OWN-10: the mutations of «Шаблон» are tabs of their own selection; the panel closes on a switch", () => {
  const builder = stripComments(readFileSync(new URL("../components/portia-template-builder.tsx", import.meta.url), "utf8"));
  assert.match(builder, /import \{ CardTabs, cardTabsCopy, useCardTabSelection \} from "@\/components\/portia-editor-card-tabs";/);
  assert.ok(builder.includes('  const [dossierTab, setDossierTab] = useState<DossierTab>("main");\n  const cardTabs = useCardTabSelection();'), "the selection lives in the builder");
  const strip = builder.slice(builder.indexOf("<CardTabs label={cardTabsCopy.mutations}"), builder.indexOf("{virus.mutations.map((mutation, index) => String(index)"));
  assert.ok(strip.length > 0 && !strip.includes("onMove"), "the tabs only switch");
  assert.ok(strip.includes('onSelect={(id) => { closeFormatter(); cardTabs.select("template:mutations", id); }}'), "T-26.1-20: the panel closes on a switch");
  assert.ok(builder.includes('String(index) === cardTabs.active("template:mutations", Object.keys(virus.mutations)) && ('), "only the selected mutation is drawn");
});

test("owner 2026-11-20 OWN-10: where the strip is not drawn: blocks inside a card, the feed, the lists that are already list and detail, the recommendations", () => {
  const all = stripComments(editor);
  // Blocks of a card and a subsection stay a page feed, in the card; the order of a feed is its content.
  // Owner 2026-11-26: the strips of the mutations and records left with the form of «База вирусов», the strip of the guide cards with the form of «Справочник»,
  // the strip of the info subsections with the form of «Информация».
  assert.equal(all.split("<CardTabs ").length - 1, 0, "no strip in the editor file");
  const feed = editorSlice('{tab === "broadcasts" && (', '{tab === "recycle" && (');
  assert.ok(!feed.includes("<CardTabs"), "«Сводка» is a feed by date with its own filter and contents");
  const recycle = editorSlice('{tab === "recycle" && (', '{tab === "search" && (');
  assert.ok(!recycle.includes("<CardTabs"), "the recycle bin is a list and a detail already");
});

// ---- 26.1-20 (owner 2026-11-21, item 16): «Корзина» — список на всю высоту вкладки при любом размере окна ----
test("owner 2026-11-21 item 16: the recycle bin list fills the whole height of the tab on a PC window, the long list scrolls inside the column", () => {
  const maximized = ".app-window.is-maximized";
  const layout = ".content-editor > .recycle-editor-layout";
  assert.equal(declared(layout, "flex", DESKTOP), "1 1 0", "the bin takes the rest of the editor height, as «Сотрудники»");
  assert.equal(declared(layout, "min-height", DESKTOP), "320px");
  assert.equal(declared(".virus-editor-layout.recycle-editor-layout", "align-items", DESKTOP), "stretch");
  assert.equal(declared(".virus-editor-layout.recycle-editor-layout", "grid-template-rows", DESKTOP), "minmax(0, 1fr)");
  const column = ".recycle-editor-layout > .editor-record-list";
  assert.equal(declared(column, "min-height", DESKTOP), "0");
  assert.equal(declared(column, "overflow-y", DESKTOP), "auto");
  assert.equal(declared(column, "align-content", DESKTOP), "start");
  assert.equal(declared(column, "max-height", DESKTOP), "none", "the 62svh / 620px cap of the common list does not stop the column");
  assert.equal(declared(".recycle-editor-layout > :not(.editor-record-list):not(.editor-back-to-list)", "min-height", DESKTOP), "0", "the detail is scrolled inside, so the row stays one fr tall");
  assert.equal(declared(".recycle-editor-layout > :not(.editor-record-list):not(.editor-back-to-list)", "overflow-y", DESKTOP), "auto");
  // The sticky column of the maximized window (quick 261117-bi1) names the bin out, as it names out «Сотрудники».
  const sticky = rules.filter((rule) => rule.selectors.some((selector) => selector.startsWith(maximized) && selector.includes("> .etab-body:not(.employee-editor-layout)")));
  assert.ok(sticky.length > 0, "the maximized sticky rules are found");
  for (const rule of sticky) {
    for (const selector of rule.selectors.filter((item) => item.includes("> .etab-body:not(.employee-editor-layout)"))) {
      assert.ok(selector.includes(":not(.recycle-editor-layout)"), `${selector} leaves the bin to its own full-height layout`);
    }
  }
  // Nothing of it is outside the PC query, and the phone list stays one column of its own.
  assert.equal(declared(layout, "flex"), undefined);
  assert.equal(declared(column, "overflow-y"), undefined);
  // «База вирусов» keeps the page-scroll list and detail: its long form scrolls the page, the column sticks (quick 261117-bi1), so no fixed-height row.
  assert.equal(declared(".content-editor > .virus-editor-layout:not(.recycle-editor-layout):not(.employee-editor-layout)", "flex", DESKTOP), undefined);
});

// ---- 26.1-20 (owner 2026-11-21, item 17): «+ ДОБАВИТЬ КАРТОЧКУ» — в конце полосы вкладок карточек ----
test("owner 2026-11-21 item 17: the strip of card tabs ends with the add action: the button and the limit note in the seam, without `add` the strip is as before", () => {
  assert.ok(cardTabsCode.includes('addCard: "+ ДОБАВИТЬ КАРТОЧКУ"'), "the label lives in the seam (D-58)");
  assert.ok(cardTabsCode.includes("add?: { onAdd: () => void; disabled: boolean; note?: ReactNode; label?: string }"), "the add action is optional data (26.1-26: with the label of what is added)");
  assert.ok(cardTabsCode.includes("if (items.length === 0 && !add) return null;"), "no strip without cards, unless there is the add action: an empty section shows the same button");
  assert.ok(cardTabsCode.includes('className="editor-card-tab-add"') && cardTabsCode.includes("const addLabel = add?.label ?? cardTabsCopy.addCard;") && cardTabsCode.includes("{addLabel}"), "button.editor-card-tab-add with the label of the seam, the card by default");
  assert.ok(cardTabsCode.includes("disabled={add.disabled}") && cardTabsCode.includes("onClick={add.onAdd}"), "the editor's action and its limit");
  assert.ok(cardTabsCode.includes("aria-describedby={add.note ? noteId : undefined}") && cardTabsCode.includes("id={noteId}"), "the button is described by the limit note");
  const navEnd = cardTabsCode.indexOf("</nav>");
  const button = cardTabsCode.indexOf('className="editor-card-tab-add"');
  assert.ok(navEnd > 0 && button > navEnd, "the action stands after the scrolling strip, at its end, so many tabs never push it out of sight");
  assert.match(cardTabsCode.slice(button - 80, button + 40), /type="button"/, "a button of the strip submits nothing");
  assert.equal(declared(".editor-card-tabs > .editor-card-tab-add-bar", "flex"), "none");
  assert.equal(declared(".editor-card-tabs button.editor-card-tab-add", "min-height"), "32px", "as tall as a tab");
  assert.equal(declared(".editor-card-tabs button.editor-card-tab-add", "min-height", PHONE), "var(--tap-target)");
  assert.equal(declared(".editor-card-tabs", "flex-wrap", PHONE), "nowrap", "26.1-26: a phone strip keeps the action in the same row; the tabs scroll");
  assert.ok(styles.indexOf(".editor-card-tab-add") < styles.indexOf("/* users-tab:start"), "the new rules stand before users-tab");
  assert.ok(styles.trimEnd().endsWith("/* ui-unify:end */"), "the block of ui-unify stays the last");
});

// ---- 26.1-26 (owner 2026-11-21, item 34): «+ Добавить…» — в конце каждой полосы вкладок, без наложений ----
test("owner 2026-11-21 item 34: the seam holds the labels of every strip; the strip is one row of scrolling tabs and a fixed add button; a narrow phone shows only «+»", () => {
  for (const [key, text] of [["addCard", "+ ДОБАВИТЬ КАРТОЧКУ"], ["addSubsection", "+ ПОДРАЗДЕЛ"], ["addMutation", "+ ДОБАВИТЬ МУТАЦИЮ"], ["addLog", "+ ДОБАВИТЬ ЗАПИСЬ"]]) {
    assert.ok(cardTabsCode.includes(`${key}: "${text}"`), `${key} is the label of the old button, word for word (D-58)`);
  }
  assert.ok(cardTabsCode.includes("aria-label={addLabel}"), "the name of the button is the whole label, also when only «+» is seen");
  assert.ok(cardTabsCode.includes('<span className="editor-card-tab-add-full" aria-hidden="true">{addLabel}</span><span className="editor-card-tab-add-short" aria-hidden="true">{cardTabsCopy.addShort}</span>'), "the full and the short label");
  // One row: the tabs take what is left and scroll, the button and the note never shrink and never wrap.
  assert.equal(declared(".editor-card-tabs", "display"), "flex");
  assert.equal(declared(".editor-card-tabs", "align-items"), "center");
  assert.equal(declared(".editor-card-tabs", "gap"), "8px");
  assert.equal(declared(".editor-card-tabs", "flex-wrap"), "nowrap");
  assert.equal(declared(".editor-card-tabs", "flex-wrap", PHONE), "nowrap", "no second row on a phone either");
  assert.equal(declared(".editor-card-tabs nav", "flex"), "1 1 auto");
  assert.equal(declared(".editor-card-tabs nav", "min-width"), "0");
  assert.equal(declared(".editor-card-tabs nav", "overflow-x"), "auto");
  assert.equal(declared(".editor-card-tabs > nav", "flex", PHONE), undefined, "the phone rule that pushed the button under the tabs is gone");
  assert.equal(declared(".editor-card-tabs > .editor-card-tab-add-bar", "flex"), "none");
  assert.equal(declared(".editor-card-tabs > .editor-card-tab-add-bar", "flex", PHONE), "none");
  assert.equal(declared(".editor-card-tab-add > .editor-card-tab-add-short", "display"), "none", "the full label on a PC");
  assert.equal(declared(".editor-card-tab-add > .editor-card-tab-add-full", "display", "max-width: 520px"), "none");
  assert.equal(declared(".editor-card-tab-add > .editor-card-tab-add-short", "display", "max-width: 520px"), "inline");
  assert.equal(declared(".editor-card-tabs button.editor-card-tab-add", "min-width", "max-width: 520px"), "var(--tap-target)", "the «+» is a whole tap target");
  // The tail of the sheet keeps fonts of 11px or more.
  const tail = styles.slice(styles.indexOf("/* 26.1-26 (owner item 34)"), styles.indexOf("/* users-tab:start"));
  for (const size of tail.matchAll(/(?:font-size:|font:[^;]*?)\s*(\d+)px/g)) assert.ok(Number(size[1]) >= 11, `font ${size[1]}px in the 26.1-26 rules`);
  assert.ok(styles.indexOf("/* 26.1-26 (owner item 34)") < styles.indexOf("/* users-tab:start"), "the new rules stand before users-tab");
  assert.ok(styles.trimEnd().endsWith("/* ui-unify:end */"), "the block of ui-unify stays the last");
});

test("owner 2026-11-21 item 34 → owner 2026-11-26: a scientist record of «База вирусов» is added under the dossier, at most five", () => {
  // Owner 2026-11-26: the form's strip is gone; the add bar of the dossier adds a record and stops at the limit.
  const model = read("lib/live-edit.ts");
  assert.ok(model.includes('if (container.kind === "virus") return ["mutation", "log"];'));
  assert.ok(model.includes('if (container.kind === "virus") return kind === "log" && (findLiveVirus(draft, container.virusId)?.scientistLogs.length ?? 0) >= MAX_SCIENTIST_LOGS;'), "the limit of five");
});

test("owner 2026-11-21 item 34: every strip of tabs — the guide cards, the info subsections, the mutations and records of a virus, the full record in the bin, «Шаблон» — ends with its add button; no old button under a list", () => {
  const strips = (code: string) => code.split("<CardTabs ").slice(1).map((part) => part.slice(0, part.indexOf("/>\n")));
  const builder = stripComments(lf(readFileSync(new URL("../components/portia-template-builder.tsx", import.meta.url), "utf8")));
  const places = [...strips(stripComments(editor)), ...strips(stripComments(dossierSeam)), ...strips(builder)];
  // Owner 2026-11-26: the two strips of «База вирусов» left with its form, the strip of the guide cards with the form of «Справочник», the strip of the
  // info subsections with the form of «Информация».
  assert.equal(places.length, 3, "two strips in the bin record, one in «Шаблон»");
  for (const strip of places) assert.ok(strip.includes("add={{ onAdd: "), `the strip ${strip.slice(0, 60)}… has its add action`);
  const labelled = places.map((strip) => strip.match(/label: cardTabsCopy\.(\w+)/)?.[1] ?? "addCard (default)");
  assert.deepEqual(labelled, ["addMutation", "addLog", "addMutation"], "each strip names what it adds with a label of the seam");
  for (const [name, code] of [["editor", stripComments(editor)], ["bin record", stripComments(dossierSeam)], ["«Шаблон»", builder]] as const) {
    for (const old of [">+ ДОБАВИТЬ МУТАЦИЮ</button>", ">+ ДОБАВИТЬ ЗАПИСЬ</button>", ">+ ПОДРАЗДЕЛ</button>", ">+ ДОБАВИТЬ КАРТОЧКУ</button>"]) assert.ok(!code.includes(old), `${name}: no ${old} under a list`);
  }
  // A new item is selected at once: the add pushes a new id (the rule of useCardTabSelection picks the grown id); the subsection opens as before.
  // Owner 2026-11-26: «Информация» is the site itself — a subsection is added from the contents («Добавить: Подраздел»), with the same limit.
  assert.ok(stripComments(read("lib/live-edit.ts")).includes("if (!section || section.subsections.length >= MAX_SUBSECTIONS) return null;"), "the same limit of subsections");
  assert.ok(builder.includes("add={{ onAdd: () => { closeFormatter(); change(addTemplateMutation); }, disabled: false, label: cardTabsCopy.addMutation }}"), "«Шаблон» adds through the same pure step, the panel closes");
  assert.ok(stripComments(dossierSeam).includes("disabled: virus.scientistLogs.length >= MAX_SCIENTIST_LOGS, label: cardTabsCopy.addLog, note: `${virus.scientistLogs.length} / ${MAX_SCIENTIST_LOGS}`"), "the bin record keeps the limit of the records and shows the count, as the editor");
  // «Корзина» is a list and a detail, not a strip: its add buttons stand at the end of the list column, where «+ ДОБАВИТЬ ВИРУС» stands in «База вирусов».
  const recycle = editorSlice('{tab === "recycle" && (', '{tab === "search" && (');
  const column = recycle.slice(recycle.indexOf('<aside className="editor-record-list etab-list">'), recycle.indexOf("</aside>"));
  assert.ok(column.indexOf(">+ ДОБАВИТЬ ФАЙЛ</button>") > column.indexOf("orderedRecycleKeys.map("), "the add file button ends the list column");
  // Owner 2026-11-26 (batch 11): «База вирусов» makes a virus from the editor's bar, top left (VirusCreateButton), not under the list.
  const live = stripComments(read("components/portia-editor-live.tsx"));
  const surface = live.slice(live.indexOf("function VirusesSurface("), live.indexOf("</aside>", live.indexOf("function VirusesSurface(")));
  assert.ok(!surface.includes('live.addBar({ kind: "viruses" })'), "no «Добавить: Вирус» under the list of viruses");
  assert.ok(live.includes('virusCreate: "+ СОЗДАТЬ ВИРУС"') && live.includes('applyLiveAdd(next, container, "virus", id)'), "«+ СОЗДАТЬ ВИРУС» adds the virus as the list's bar did");
});

test("owner 2026-11-21 item 17 → owner 2026-11-26: a card is added by the last tile of its section's grid, up to the limit of the section", () => {
  // Owner 2026-11-26: the strip of the form is gone; the add tile asks the same limit as the form (liveAddBlocked: MAX_SUBSECTIONS cards).
  const live = stripComments(read("components/portia-editor-live.tsx"));
  const tile = live.slice(live.indexOf("export function LiveAddTile("), live.indexOf("function LiveGuideTools("));
  assert.ok(tile.includes('const blocked = liveAddBlocked(bridge.draft, container, "card");') && tile.includes("disabled={blocked}"), "a full section shows the tile disabled");
  assert.ok(tile.includes('className="guide-tile live-add-tile"') && tile.includes('className="guide-tile-cover is-empty"') && tile.includes('className="guide-tile-title"'), "the visitor's own empty tile");
  assert.ok(read("lib/live-edit.ts").includes('if (container.kind === "guide-section") return (draft.guideSections.find((item) => item.id === container.sectionId)?.cards.length ?? 0) >= MAX_SUBSECTIONS;'), "the limit of the form");
  assert.ok(!stripComments(editor).includes("<button className=\"secondary-control limit-add\" type=\"button\" disabled={section.cards.length"), "no limit-add button of the cards left in the file");
});

// ---- 26.1-20 (owner 2026-11-21, item 20): несохранённые изменения — компактная отметка справа вверху ----
test("owner 2026-11-21 item 20: what took the room of the section tabs on «Информация» is named: a no-wrap status line of about forty characters, and the reasons as full-width rows", () => {
  // The finding of 26.1-20 Task 3, held as facts of the sheet: in the bar the status paragraph is not shrinkable text but a no-wrap line that stands beside the nav and the buttons.
  assert.equal(declared(".etab-bar .etab-status.editor-save-status", "white-space"), "nowrap", "the long status stays one line, so it keeps its width instead of wrapping");
  assert.equal(declared(".etab-nav", "flex"), "1 1 auto", "the section tabs get what is left");
  assert.equal(declared(".etab-nav", "min-width"), "0");
  assert.equal(declared(".etab-message", "padding"), "0 16px", "a reason is a row of the whole bar width under it");
});

test("owner 2026-11-21 item 20: the unsaved changes are a small mark at the right end of the bar; the full line and the reasons are in the details, one live region stays", () => {
  const code = stripComments(shell);
  assert.ok(code.includes('className="etab-unsaved"') && code.includes("Не сохранено: ${unsavedCount}"), "the mark says «Не сохранено: N» and nothing about sections");
  assert.ok(code.includes("const compact = unsavedCount > 0 || Boolean(notice);"), "the mark replaces the long line while there is something unsaved or a notice; otherwise nothing changes");
  assert.match(code, /className=\{`etab-status editor-save-status \$\{notice \? "saved" : tone\}`\} role="status" aria-live="polite" data-compact=\{compact \|\| undefined\}/, "the one live region keeps the full text, only its look changes");
  const barStart = code.indexOf('<section className="etab-bar" aria-label={label}>');
  const barEnd = code.indexOf("</section>", barStart);
  const bar = code.slice(barStart, barEnd);
  // owner 2026-11-25 (UX-03): the mark stands before the buttons so they never move; mark + buttons still form the right end of the row.
  assert.ok(bar.indexOf("<UnsavedMark") < bar.indexOf('className="etab-actions"'), "the mark stands right before the buttons, at the right end of the row");
  assert.ok(bar.indexOf("<UnsavedMark") > bar.indexOf('className={`etab-status'), "the mark follows the status, so it is pushed to the right with the buttons");
  assert.ok(bar.includes("{compact && <UnsavedMark"), "no mark without something unsaved");
  assert.ok(!bar.includes("<BarMessages"), "the reasons are not drawn as rows of the bar");
  const mark = code.slice(code.indexOf("function UnsavedMark"), code.indexOf("export function EditorActionBar"));
  assert.ok(mark.includes('type="button"') && mark.includes("aria-expanded={open}") && mark.includes("aria-controls={detailsId}"), "the mark is a button that tells whether the details are shown");
  assert.ok(mark.includes("onMouseEnter") && mark.includes("onMouseLeave") && mark.includes("onFocus") && mark.includes("onBlur"), "details on hover and on focus");
  assert.ok(mark.includes('event.key !== "Escape"') && mark.includes("setOpen(false)"), "Escape closes the details");
  assert.ok(mark.includes('className="etab-unsaved-details"') && mark.includes("data-open={open || undefined}"), "the details are always in the tree and shown by data-open, so a screen reader reads the reasons and the keyboard reaches their buttons");
  assert.ok(mark.includes("<BarMessages messages={messages} />") && mark.includes("{status}"), "the details hold the full line and the reasons, each reason still role=alert");
  assert.ok(mark.includes("data-tone={"), "T-26.1-48: the mark changes colour with the state of the save");
  assert.doesNotMatch(code, /dangerouslySetInnerHTML/);
  // The old rows stay where they were for a bar without the mark.
  assert.ok(code.includes("{compact ? null : <BarMessages messages={messages} />}") || code.includes("{!compact && <BarMessages messages={messages} />}"), "without the mark the reasons are rows as before");
  assert.equal(code.split('role="status"').length - 1, 1, "R05: one live region in the shell (the draft row is not live)");
});

test("owner 2026-11-21 item 20: the mark is 28px on a PC and a tap target on a phone, 11-13px font; the long status goes out of the row without leaving the tree; the details are a popup", () => {
  assert.equal(declared(".etab-bar > .etab-unsaved", "flex"), "none");
  assert.equal(declared(".etab-unsaved > .etab-unsaved-mark", "min-height"), "28px");
  assert.equal(declared(".etab-unsaved > .etab-unsaved-mark", "min-height", PHONE), "var(--tap-target)");
  const size = Number.parseFloat((declared(".etab-unsaved > .etab-unsaved-mark", "font") ?? "").match(/(\d+)px/)?.[1] ?? "NaN");
  assert.ok(size >= 11 && size <= 13, "font 11-13px");
  assert.equal(declared(".etab-status[data-compact]", "position"), "absolute", "the long line leaves the row, so the tabs get its width");
  assert.equal(declared(".etab-status[data-compact]", "clip"), "rect(0, 0, 0, 0)", "but stays read by a screen reader");
  assert.equal(declared(".etab-unsaved-details", "position"), "absolute");
  assert.equal(declared(".etab-unsaved-details", "right"), "0");
  assert.equal(declared(".etab-unsaved-details:not([data-open])", "clip-path"), "inset(50%)", "closed: out of sight, in the tree");
  assert.equal(declared(".etab-unsaved-details .etab-message", "padding"), "0", "the reasons in the details are not rows of the bar width");
  for (const tone of ["error", "conflict", "saved", "partial"]) {
    assert.ok(styles.includes(`.etab-unsaved-mark[data-tone="${tone}"]`) || styles.includes(`[data-tone="${tone}"]`), `${tone} has its colour`);
  }
  assert.ok(styles.indexOf(".etab-unsaved") < styles.indexOf("/* users-tab:start"), "the new rules stand before users-tab");
  assert.ok(styles.trimEnd().endsWith("/* ui-unify:end */"), "the block of ui-unify stays the last");
});

// Owner 2026-11-28 (editor on phones): below 600px the bar under the tabs scrolls with the page, the action buttons are one dock fixed
// above the bottom nav (↶ ↷ ⋯ and a wide «СОХРАНИТЬ»), the rarer buttons are reached through «⋯», the dock steps aside while the
// on-screen keyboard is up, and «База вирусов» / «Информация» show the list first and the record full width with «Назад».
// The phone block names several places in one :is(…), which the comma split of parseRules cuts; its rules are read by their exact selector text.
const phoneBlock = (() => {
  const media = styles.indexOf("@media (max-width: 600px) {", styles.indexOf("/* Owner 2026-11-28 (editor on phones)"));
  return styles.slice(media, styles.indexOf("/* users-tab:start", media)).replace(/\/\*[\s\S]*?\*\//g, "");
})();
function phoneDeclared(selector: string, property: string): string | undefined {
  let value: string | undefined;
  for (const line of phoneBlock.split("\n")) {
    const open = line.indexOf(" {");
    if (open < 0 || line.slice(0, open).trim() !== selector) continue;
    for (const part of line.slice(open + 2, line.lastIndexOf("}")).split(";")) {
      const colon = part.indexOf(":");
      if (colon > 0 && part.slice(0, colon).trim() === property) value = part.slice(colon + 1).trim();
    }
  }
  return value;
}
const DOCK = ":is(.etab-bar > .etab-actions, .etab-bar:not(:has(> .etab-actions)) > .etab-draft > .etab-actions)";
test("owner 2026-11-28: on a phone the actions are one dock above the bottom nav; the bar scrolls; a PC keeps its row", () => {
  assert.equal(phoneDeclared(".content-editor > .etab-bar", "position"), "relative", "the bar under the tabs is not sticky on a phone");
  assert.equal(phoneDeclared(DOCK, "position"), "fixed");
  assert.equal(phoneDeclared(DOCK, "bottom"), "44px", "right above the 44px bottom nav");
  assert.equal(phoneDeclared(`${DOCK} > .primary-control`, "flex"), "1 1 auto", "«СОХРАНИТЬ» takes the rest of the dock");
  assert.equal(phoneDeclared(`${DOCK} > button:not(.editor-undo-step, .primary-control)`, "display"), "none", "«СБРОСИТЬ» and «ЖИВОЙ РЕЖИМ» go into «⋯»");
  assert.equal(declared(".etab-more", "display"), "none", "no «⋯» and no short mark on a PC");
  assert.equal(phoneDeclared("html[data-keyboard] .etab-bar :is(.etab-actions, .etab-unsaved)", "display"), "none", "the dock never covers the field being typed in");
  const code = stripComments(shell);
  assert.ok(code.includes('<div className="etab-actions">{actions}<ActionsMore /></div>'), "«⋯» stands in the actions slot");
  assert.ok(code.includes("button?.click()"), "a press in the sheet presses the button itself, so its rules stay one");
  assert.ok(code.includes("window.visualViewport") && code.includes('toggleAttribute("data-keyboard"'), "the keyboard is read from the visual viewport");
});

test("owner 2026-11-28: on a phone the lists come first and a record opens full width with «Назад»; the panels are bottom sheets", () => {
  const live = read("components/portia-editor-live.tsx");
  assert.equal((live.match(/data-phone-view=\{phone \? phoneView : undefined\}/g) ?? []).length, 2, "«База вирусов» and «Информация»");
  assert.equal((live.match(/<PhoneBackBar onBack=/g) ?? []).length, 2);
  assert.equal(phoneDeclared('.live-surface[data-phone-view="list"] :is(.record-view, .info-document), .live-surface[data-phone-view="detail"] :is(.archive-browser, .info-index)', "display"), "none");
  assert.match(read("components/portia-popover-fit.ts"), /position === "fixed"\) return;/, "a sheet fixed to the screen is placed by the CSS alone");
  const sheet = ".live-surface .live-popover, .live-surface .live-popover:is(:has(> .image-editor-field.is-compact), :has(> .classification-editor-field), :has(> .route-dropdown), :has(> .live-section-list))";
  assert.equal(phoneDeclared(sheet, "position"), "fixed");
  assert.equal(phoneDeclared(sheet, "bottom"), "44px");
});

test("owner 2026-11-28 (second pass): on a phone nothing of the editor lies over another control or off the screen", () => {
  // the pencil, the toast and the text panel stand above the dock (44px nav + 56px dock), never on it
  assert.equal(phoneDeclared("body:has(.content-editor > .etab-bar) .global-format-launch", "bottom"), "108px");
  assert.equal(phoneDeclared("body:has(.floating-text-format) .global-format-launch", "display"), "none");
  assert.equal(phoneDeclared(".removed-toast", "bottom"), "108px");
  assert.equal(phoneDeclared(".removed-toast > .secondary-control", "min-height"), "44px");
  assert.equal(phoneDeclared("body:has(.content-editor > .etab-bar) .floating-text-format", "bottom"), "100px");
  // the grip and × of a text stand in its top right corner and the text flows around them
  assert.equal(phoneDeclared(".content-editor .live-surface .live-block:has(.live-rich, [contenteditable]):not(:has(.live-image)) > .live-remove-wrap", "top"), "0");
  assert.match(phoneBlock, /\.live-block > button\.order-drag-handle \+ \.live-rich::before, [^{]*\{ content: ""; float: right; width: 50px; height: 44px; \}/);
  // the «who sees it» pickers wrap instead of being cut; the status ▾ is centred in its square
  assert.equal(phoneDeclared(".content-editor > .etab-bar > .etab-nav > .etab-level", "flex-wrap"), "wrap");
  assert.equal(phoneDeclared(".content-editor .live-surface .live-record-tools button.live-status-toggle", "place-content"), "center");
});
