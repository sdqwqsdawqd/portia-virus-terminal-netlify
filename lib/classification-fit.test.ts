import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { lf } from "./component-source.ts";
import { classificationOptions } from "./portia-content.ts";

// Phase 26, UAT 2026-11-16 gap 11 (UI-07): a classification name in the archive card ("Базы вирусов") is always read in full.
// IBM Plex Mono is monospaced: one glyph is 0.6em wide in Latin and Cyrillic, bold does not change it. So "does the longest word fit
// its cell" is a sum, not a screenshot: the cell's width at each layout of the grid against the word at the font size the CSS gives it.
const ADVANCE = 0.6;
const MIN_FONT = 12;
const PADDING_PC = 24;
const PADDING_PHONE = 20;
const BORDER = 1;
const BADGE_AND_GAP = 24;

const css = lf(readFileSync(new URL("../app/portia.css", import.meta.url), "utf8"));
const cardSource = lf(readFileSync(new URL("../components/portia-virus-card.tsx", import.meta.url), "utf8"));

type Rule = { selectors: string[]; body: string; context: string | null; index: number };

function blank(text: string) {
  return text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
}

function closingBrace(text: string, open: number) {
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === "{") depth += 1;
    else if (text[index] === "}" && --depth === 0) return index;
  }
  throw new Error("unbalanced braces");
}

let ruleCounter = 0;
function parseRules(text: string, context: string | null = null): Rule[] {
  const rules: Rule[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const open = text.indexOf("{", cursor);
    if (open < 0) break;
    const close = closingBrace(text, open);
    const prelude = text.slice(cursor, open).trim();
    const body = text.slice(open + 1, close);
    if (prelude.startsWith("@media") || prelude.startsWith("@container")) rules.push(...parseRules(body, prelude.replace(/\s+/g, " ")));
    else if (!prelude.startsWith("@")) {
      rules.push({ selectors: prelude.split(",").map((selector) => selector.replace(/\s+/g, " ").trim()), body, context, index: ruleCounter++ });
    }
    cursor = close + 1;
  }
  return rules;
}

const rules = parseRules(blank(css));

function declarations(body: string) {
  return body.split(";").map((part) => part.trim()).filter((part) => part !== "").map((part) => {
    const colon = part.indexOf(":");
    return [part.slice(0, colon).trim(), part.slice(colon + 1).trim()] as const;
  });
}

/** The last declaration of `property` among the rules in `context` whose selector list names `selector`: the cascade at equal specificity. */
function last(selector: string, property: string, context: string | null = null) {
  let value: string | undefined;
  for (const rule of rules) {
    if (rule.context !== context || !rule.selectors.includes(selector)) continue;
    for (const [name, text] of declarations(rule.body)) if (name === property) value = text;
  }
  return value;
}

// The longest part of a name that cannot be broken: split on spaces and after a hyphen (a hyphen is a break the CSS allows).
// Owner 2026-11-29 (round 4, «верни как было»): the routes stand in their own row over the whole width (the cell of the grid «1 / -1»), so their
// names («Не распространяется») are not held by a third of the panel; the three-column cells carry the other axes.
const names = (Object.entries(classificationOptions) as [string, readonly { value: string }[]][])
  .filter(([key]) => key !== "transmission").flatMap(([, options]) => options.map((option) => option.value));
const longest = Math.max(...names.flatMap((name) => name.split(/\s+|(?<=-)/u)).map((part) => part.length));
const requiredCell = Math.ceil(longest * ADVANCE * MIN_FONT) + PADDING_PC + BORDER;

const PHONE = "@media (max-width: 900px)";
const clampOf = (value: string | undefined) => /^clamp\(12px, calc\(\(100cqw - (\d+)px\) \/ ([\d.]+)\), (\d+)px\)$/u.exec(value ?? "");

function containerWidth(context: string) {
  const match = /^@container \(max-width: (\d+)px\)$/u.exec(context);
  return match === null ? null : Number(match[1]);
}

/** Columns of the grid for a panel of the given width, by the two @container rules (the last matching rule wins). */
function columnsAt(panel: number) {
  let columns = 3;
  for (const rule of rules) {
    if (rule.context === null || !rule.selectors.includes(".classification-grid")) continue;
    const limit = containerWidth(rule.context);
    if (limit === null || panel > limit) continue;
    const value = declarations(rule.body).find(([name]) => name === "grid-template-columns")?.[1] ?? "";
    columns = value.startsWith("repeat(2,") ? 2 : 1;
  }
  return columns;
}

// O22-05 (б) (owner 2026-11-22, item 5): «on a phone the cell of the routes, the whole width, is open at the top and there are empty holes on the right».
// A pure model of the grid's auto placement: the cells fill rows in their (order, markup) sequence; a cell over the whole width starts a new row and
// leaves the rest of the row before it empty. The order of each cell is read from the CSS rules that apply at the panel's width.
const cellTones = [...cardSource.matchAll(/\["(\w+)", "[^"]+", virus\.classification\.\w+, "(\w+)"\]/g)].map((match) => match[2]);

function orderAt(selector: string, panel: number, phone430 = false) {
  let order = 0;
  for (const rule of rules) {
    if (!rule.selectors.includes(selector)) continue;
    const applies = rule.context === null
      || (containerWidth(rule.context) !== null && panel <= (containerWidth(rule.context) as number))
      || (phone430 && rule.context === "@media (max-width: 430px)");
    if (!applies) continue;
    for (const [name, text] of declarations(rule.body)) if (name === "order") order = Number(text);
  }
  return order;
}

function placement(panel: number, useOrder = true) {
  const columns = columnsAt(panel);
  const fullWidth = (tone: string) => columns > 1 && last(`.class-cell.${tone}`, "grid-column") === "1 / -1";
  const cells = cellTones.map((tone, index) => ({ tone, index, order: useOrder ? orderAt(`.class-cell.${tone}`, panel) : 0 }))
    .sort((a, b) => a.order - b.order || a.index - b.index);
  let rows = 0;
  let holes = 0;
  let column = 0;
  for (const cell of cells) {
    if (fullWidth(cell.tone)) {
      if (column > 0) { holes += columns - column; rows += 1; column = 0; }
      rows += 1;
      continue;
    }
    column += 1;
    if (column === columns) { rows += 1; column = 0; }
  }
  if (column > 0) { holes += columns - column; rows += 1; }
  return { columns, rows, holes, sequence: cells.map((cell) => cell.tone) };
}

test("O22-05 the two-column grid is even: the routes cell is the last row over the whole width, no empty place; without the order there are two holes", () => {
  assert.deepEqual(cellTones, ["danger", "spread", "escape", "transmission", "mind", "appearance", "behavior"], "the markup order of the card (and of a screen reader) is unchanged");
  const two = placement(300);
  assert.equal(two.columns, 2);
  assert.deepEqual({ rows: two.rows, holes: two.holes }, { rows: 4, holes: 0 }, "six cells in three full rows, then the routes");
  assert.equal(two.sequence.at(-1), "transmission", "the routes cell comes last");
  const before = placement(300, false);
  assert.deepEqual({ rows: before.rows, holes: before.holes }, { rows: 5, holes: 2 }, "the markup order alone leaves two holes: the fix is what closes them");
  // The order is a declaration of the two-column container rule, not a word somewhere in the file.
  const twoColumnRules = rules.filter((rule) => rule.context !== null && containerWidth(rule.context) === 380);
  assert.ok(twoColumnRules.some((rule) => rule.selectors.includes(".classification-grid")), "the two-column rule is found");
  assert.ok(twoColumnRules.some((rule) => rule.selectors.includes(".class-cell.transmission") && declarations(rule.body).some(([name, value]) => name === "order" && value === "1")), "order: 1 in the two-column rule");
  assert.equal(last(".class-cell.transmission", "grid-column"), "1 / -1", "the routes cell still spans the whole width");
});

test("O22-05 three columns (PC, the template file of 1060px) and one column keep the markup order", () => {
  const three = placement(600);
  assert.equal(three.columns, 3);
  assert.deepEqual(three.sequence, cellTones, "PC: unchanged");
  assert.deepEqual({ rows: three.rows, holes: three.holes }, { rows: 3, holes: 0 });
  const one = placement(200);
  assert.equal(one.columns, 1);
  assert.deepEqual(one.sequence, cellTones, "one column: unchanged");
  // A phone of 430px and narrower is one column by the media rule, which comes after the container rules: the order goes back there too.
  assert.equal(orderAt(".class-cell.transmission", 300, true), 0, "the phone's one-column rule resets the order");
  const containerRule = rules.find((rule) => rule.context !== null && containerWidth(rule.context) === 380 && rule.selectors.includes(".class-cell.transmission"));
  const phoneRule = rules.find((rule) => rule.context === "@media (max-width: 430px)" && rule.selectors.includes(".class-cell.transmission"));
  assert.ok(containerRule && phoneRule && phoneRule.index > containerRule.index, "the phone rule wins over the container rule");
});

test("the longest unbreakable class name is 14 glyphs and a cell needs 126px to hold it at 12px", () => {
  assert.ok(names.includes("Предупреждение"));
  assert.equal(longest, 14);
  assert.equal(requiredCell, 126);
});

test("the cell's name breaks only between words: no break inside a word, no hyphenation, the word goes under the badge", () => {
  assert.equal(last(".class-cell strong", "flex-wrap"), "wrap");
  assert.equal(last(".class-cell strong", "overflow-wrap"), "normal");
  assert.equal(last(".class-cell strong", "word-break"), "normal");
  assert.equal(last(".class-cell strong", "hyphens"), "manual");
});

test("the name's font follows the cell: clamp from 12px, 15px on a PC, 13px on a phone, divisor not below the longest word", () => {
  const pc = clampOf(last(".class-cell strong", "font-size"));
  assert.ok(pc, "the base font-size is a clamp over the container width");
  assert.equal(pc[1], String(PADDING_PC));
  assert.equal(pc[3], "15");
  assert.ok(Number(pc[2]) >= longest * ADVANCE, `the divisor ${pc[2]} is at least ${longest * ADVANCE}`);
  const phone = clampOf(last(".class-cell strong", "font-size", PHONE));
  assert.ok(phone, "the phone font-size is a clamp over the container width");
  assert.equal(phone[1], String(PADDING_PHONE));
  assert.equal(phone[3], "13");
  assert.ok(Number(phone[2]) >= longest * ADVANCE);
});

test("the cell and the classification panel are inline-size containers", () => {
  assert.equal(last(".class-cell", "container-type"), "inline-size");
  assert.equal(last(".classification-panel", "container-type"), "inline-size");
});

test("the grid goes 3 -> 2 -> 1 columns by the panel's own width, at no more than the width three and two cells need", () => {
  const widths = rules
    .filter((rule) => rule.selectors.includes(".classification-grid") && rule.context !== null && containerWidth(rule.context) !== null)
    .map((rule) => ({ limit: containerWidth(rule.context as string) as number, value: declarations(rule.body).find(([name]) => name === "grid-template-columns")?.[1] }));
  const two = widths.find((entry) => entry.value === "repeat(2, minmax(0, 1fr))");
  const one = widths.find((entry) => entry.value === "minmax(0, 1fr)");
  assert.ok(two && one, "both container rules exist");
  assert.ok(two.limit >= 3 * requiredCell, `three columns end at ${two.limit}px, three cells need ${3 * requiredCell}px`);
  assert.ok(one.limit >= 2 * requiredCell, `two columns end at ${one.limit}px, two cells need ${2 * requiredCell}px`);
  assert.ok(one.limit < two.limit);
  const base = rules.find((rule) => rule.context === null && rule.selectors.includes(".classification-grid"));
  const containers = rules.filter((rule) => rule.context !== null && rule.selectors.includes(".classification-grid") && containerWidth(rule.context) !== null);
  assert.ok(base && containers.every((rule) => rule.index > base.index), "the container rules come after the base grid rule");
});

test("at every panel width the grid has the longest word fit its cell, on one line beside the badge or under it", () => {
  for (let panel = requiredCell + BORDER; panel <= 1400; panel += 1) {
    const cell = (panel - BORDER) / columnsAt(panel);
    const content = cell - PADDING_PC - BORDER;
    const pc = clampOf(last(".class-cell strong", "font-size"));
    assert.ok(pc);
    const font = Math.min(15, Math.max(MIN_FONT, (content - Number(pc[1])) / Number(pc[2])));
    const word = longest * ADVANCE * font;
    assert.ok(word <= content + 1e-9, `panel ${panel}px: the word needs ${word}px of a ${content}px cell`);
    if (word + BADGE_AND_GAP <= content) continue;
    assert.ok(font >= MIN_FONT, `panel ${panel}px: the name is wrapped under the badge, not squeezed below ${MIN_FONT}px`);
  }
});

test("the longest part of a field label (11px) also fits the cell", () => {
  const labels = [...cardSource.matchAll(/\["[a-zA-Z]+", "([^"]+)"/gu)].map((match) => match[1]);
  assert.ok(labels.length >= 7, "all seven labels of the card are read from its source");
  const longestLabel = Math.max(...labels.flatMap((label) => label.split(/\s+/u)).map((part) => part.length));
  assert.ok(Math.ceil(longestLabel * ADVANCE * 11) + PADDING_PC + BORDER <= requiredCell, `a ${longestLabel}-glyph label word fits ${requiredCell}px`);
});

test("nothing around the class cell cuts a name: no ellipsis, no nowrap, no hidden overflow, no break anywhere", () => {
  const related = rules.filter((rule) => rule.selectors.some((selector) => /\.class-cell|\.classification-grid|\.classification-panel/u.test(selector)));
  assert.ok(related.length > 5);
  for (const rule of related) {
    for (const [name, value] of declarations(rule.body)) {
      const where = `${rule.selectors.join(", ")} { ${name}: ${value} }`;
      assert.ok(!(name === "text-overflow" && /ellipsis/u.test(value)), where);
      assert.ok(!(name === "white-space" && /nowrap/u.test(value)), where);
      assert.ok(!(name === "overflow" && /hidden/u.test(value)), where);
      assert.ok(!(name === "overflow-wrap" && /anywhere|break-word/u.test(value)), where);
      assert.ok(!(name === "word-break" && /break-all|break-word/u.test(value)), where);
    }
  }
});

test("the template export is untouched: levels, transmission cell and the builder card's own rule (D-65)", () => {
  for (const selector of [".class-cell.level-1 strong, .class-cell.level-1 small", ".class-cell.level-2 strong, .class-cell.level-2 small", ".class-cell.level-3 strong, .class-cell.level-3 small"]) {
    assert.ok(rules.some((rule) => rule.context === null && rule.selectors.join(", ") === selector), `${selector} stays`);
  }
  assert.equal(last(".class-cell.transmission", "grid-column"), "1 / -1");
  assert.equal(last(".template-card-preview .class-cell strong", "overflow-wrap"), "normal");
  assert.match(last(".template-card-preview .class-cell strong", "font-size") ?? "", /^clamp\(12px,/u);
  assert.equal(last(".template-card-preview .class-cell", "container-type"), "inline-size");
});

// OWN-04 (owner 2026-11-20): when a class is chosen in the editor or the template, the label of a variant is read in full; the names of the
// viruses in the editor's list wrap instead of ending in «…». The select's text is the site's monospace (--sans, 0.6em a glyph) at 13px,
// so the longest label is a sum again: the value, the select's padding, the native arrow and the level plate beside it.
// Owner 2026-11-28 space audit (step 4): a variant no longer starts with "N уровень — " — the level is read once, on the plate.
const SELECT_FONT = 13;
const SELECT_PADDING = 20; // 10px each side of `.editor-field select`; the select inside the wrap has no border of its own
const SELECT_ARROW = 24; // the native arrow of a select, with its gap
const WRAP_BORDER = 2;
const PLATE_FONT = 11;
const PLATE_LETTER_SPACING = 0.04; // em, `.classification-select-wrap > strong`
const plateWords = ["УРОВЕНЬ 3", "МЕТОД"];

// The routes of transmission are not a select (a panel of checkboxes, TransmissionRoutesField), so their names are not select labels.
const optionLabels = (Object.entries(classificationOptions) as [string, readonly { value: string; level?: number }[]][])
  .filter(([key]) => key !== "transmission").flatMap(([, options]) => options.map((option) => option.value));
const longestLabel = Math.max(...optionLabels.map((label) => [...label].length));
const plateText = Math.max(...plateWords.map((word) => [...word].length));

function px(value: string | undefined, name: string) {
  const match = /^(\d+(?:\.\d+)?)px$/u.exec(value ?? "");
  assert.ok(match, `${name} is a px value, not "${value}"`);
  return Number(match[1]);
}

test("OWN-04 the longest select label is 14 glyphs: «Предупреждение» (owner 2026-11-28 space audit: no level prefix; the routes are not a select)", () => {
  assert.equal(longestLabel, 14);
  assert.ok(optionLabels.includes("Предупреждение") && !optionLabels.some((label) => label.includes("уровень")));
});

test("OWN-04 the level plate beside the select takes what its text needs and no fixed 92px", () => {
  assert.equal(last(".classification-select-wrap > strong", "min-width"), "auto");
  const padding = /^0 (\d+)px$/u.exec(last(".classification-select-wrap > strong", "padding") ?? "");
  assert.ok(padding, "the plate's padding is `0 Npx`");
  assert.equal(padding[1], "8");
});

test("OWN-04 a classification field is at least as wide as its longest label, its arrow and its plate; the group is columns of that width", () => {
  const plate = Math.ceil(plateText * 0.6 * PLATE_FONT + plateText * PLATE_LETTER_SPACING * PLATE_FONT) + 16;
  const required = Math.ceil(longestLabel * 0.6 * SELECT_FONT) + SELECT_PADDING + SELECT_ARROW + plate + WRAP_BORDER;
  const minWidth = /^min\(100%, (\d+)px\)$/u.exec(last(".classification-editor-field", "min-width") ?? "");
  assert.ok(minWidth, "the field's min-width is `min(100%, Npx)`: it never outgrows a narrow column");
  assert.ok(Number(minWidth[1]) >= required, `the field is ${minWidth[1]}px, the longest label needs ${required}px`);
  const grid = last(".editor-field-grid:has(> .classification-editor-field)", "grid-template-columns");
  assert.equal(grid, `repeat(auto-fill, minmax(min(100%, ${minWidth[1]}px), 1fr))`);
  // The template builder has its own, later, narrower columns for every field grid; the classification group must win there too.
  assert.equal(last(".template-builder .editor-field-grid:has(> .classification-editor-field)", "grid-template-columns"), grid);
  px(`${minWidth[1]}px`, "min-width");
});

test("OWN-04 the names of viruses in the editor's lists wrap: no ellipsis, no nowrap, a long unbroken name breaks", () => {
  const related = rules.filter((rule) => rule.selectors.some((selector) => /^\.editor-record-list (strong|small)$/u.test(selector)));
  assert.ok(related.length >= 3);
  for (const rule of related) {
    for (const [name, value] of declarations(rule.body)) {
      const where = `${rule.selectors.join(", ")} { ${name}: ${value} }`;
      assert.ok(!(name === "text-overflow" && /ellipsis/u.test(value)), where);
      assert.ok(!(name === "white-space" && /nowrap/u.test(value)), where);
    }
  }
  assert.equal(last(".editor-record-list strong", "overflow-wrap"), "anywhere");
  assert.ok(!css.includes(".editor-record-list strong, .editor-record-list small { display: block; max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }"));
});

test("owner 2026-11-29 (round 2, «классификация вылезает»): the dossier's grid has three columns only from 420px of panel, the template keeps 380px, a phone one column", () => {
  assert.match(css, /@media \(min-width: 431px\) \{ @container \(min-width: 381px\) and \(max-width: 420px\) \{ :is\(\.record-view, \.trash-viewer\) \.classification-grid \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/u);
  assert.ok(Math.floor((420 - BORDER) / 3) - PADDING_PC - BORDER >= requiredCell - PADDING_PC + 10, "from 420px a third of the panel holds the longest name and the editor's ▾");
});
