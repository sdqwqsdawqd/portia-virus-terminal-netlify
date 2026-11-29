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
const names = Object.values(classificationOptions).flatMap((options) => options.map((option) => option.value));
const longest = Math.max(...names.flatMap((name) => name.split(/\s+|(?<=-)/u)).map((part) => part.length));
const requiredCell = Math.ceil(longest * ADVANCE * MIN_FONT) + PADDING_PC + BORDER;

const PHONE = "@media (max-width: 900px)";
const clampOf = (value: string | undefined) => /^clamp\(12px, calc\(\(100cqw - (\d+)px\) \/ ([\d.]+)\), (\d+)px\)$/u.exec(value ?? "");

function containerWidth(context: string) {
  const match = /^@container \(max-width: (\d+)px\)$/u.exec(context);
  return match === null ? null : Number(match[1]);
}

// Owner 2026-11-29 (round 3): a grid of twelve tracks — the first row («Общий уровень опасности · Распространение · Угроза и риск побега») spans four
// tracks a cell, the second («Способ распространения · Разум · Вид / внешность · Поведение») three; the container rules wrap it by the panel's width.
// A pure model of the grid: each cell's span and order are read from the CSS rules that apply at the panel's width (the cascade: the more classes, then
// the later rule), then the cells fill rows of twelve tracks in their (order, markup) sequence.
const TRACKS = 12;
const cellTones = [...cardSource.matchAll(/\["(\w+)", "[^"]+", virus\.classification\.\w+, "(\w+)"\]/g)].map((match) => match[2]);

const applies = (rule: Rule, panel: number, phone430: boolean) => rule.context === null
  || (containerWidth(rule.context) !== null && panel <= (containerWidth(rule.context) as number))
  || (phone430 && rule.context === "@media (max-width: 430px)");

function cellValue(tone: string, property: string, panel: number, phone430 = false) {
  let best: { specificity: number; index: number; value: string } | null = null;
  for (const rule of rules) {
    if (!applies(rule, panel, phone430)) continue;
    for (const selector of rule.selectors) {
      const specificity = selector === ".class-cell" ? 1 : selector === `.class-cell.${tone}` ? 2 : 0;
      if (!specificity) continue;
      for (const [name, text] of declarations(rule.body)) {
        if (name === property && (!best || specificity > best.specificity || (specificity === best.specificity && rule.index >= best.index))) best = { specificity, index: rule.index, value: text };
      }
    }
  }
  return best?.value;
}

function spanAt(tone: string, panel: number, phone430 = false) {
  const value = cellValue(tone, "grid-column", panel, phone430) ?? "auto";
  if (value === "1 / -1") return TRACKS;
  const match = /^span (\d+)$/u.exec(value);
  return match ? Number(match[1]) : 1;
}

function placement(panel: number, useOrder = true, phone430 = false) {
  const cells = cellTones.map((tone, index) => ({ tone, index, span: spanAt(tone, panel, phone430), order: useOrder ? Number(cellValue(tone, "order", panel, phone430) ?? 0) : 0 }))
    .sort((a, b) => a.order - b.order || a.index - b.index);
  const rows: { tone: string; span: number }[][] = [];
  let used = TRACKS;
  for (const cell of cells) {
    if (used + cell.span > TRACKS) { rows.push([]); used = 0; }
    rows.at(-1)!.push({ tone: cell.tone, span: cell.span });
    used += cell.span;
  }
  const holes = rows.reduce((total, row) => total + (TRACKS - row.reduce((sum, cell) => sum + cell.span, 0)), 0);
  return { rows: rows.map((row) => row.map((cell) => cell.tone)), holes, spans: Object.fromEntries(cells.map((cell) => [cell.tone, cell.span])) };
}

test("owner 2026-11-29 (round 3): the dossier's classification is two rows — three cells, then the routes, the mind, the look and the behaviour", () => {
  assert.deepEqual(cellTones, ["danger", "spread", "escape", "transmission", "mind", "appearance", "behavior"], "the markup order of the card (and of a screen reader) is the owner's order");
  const wide = placement(700);
  assert.deepEqual(wide.rows, [["danger", "spread", "escape"], ["transmission", "mind", "appearance", "behavior"]]);
  assert.equal(wide.holes, 0);
  assert.equal(last(".classification-grid", "grid-template-columns"), "repeat(12, minmax(0, 1fr))");
});

test("the grid wraps by the panel's width with no empty place: 3+4, then 3+2+2, then two columns with the routes last over the whole width, then one", () => {
  assert.deepEqual(placement(500).rows, [["danger", "spread", "escape"], ["transmission", "mind"], ["appearance", "behavior"]]);
  const two = placement(380);
  assert.deepEqual(two.rows, [["danger", "spread"], ["escape", "mind"], ["appearance", "behavior"], ["transmission"]], "O22-05: the routes cell is the last row over the whole width");
  const before = placement(380, false);
  assert.ok(before.holes > 0, "the markup order alone leaves holes: the order is what closes them");
  assert.deepEqual(placement(250).rows, cellTones.map((tone) => [tone]), "one column keeps the markup order");
  assert.deepEqual(placement(380, true, true).rows, cellTones.map((tone) => [tone]), "a phone of 430px and narrower is one column in the markup order");
  for (let panel = 200; panel <= 1400; panel += 1) assert.equal(placement(panel).holes, 0, `panel ${panel}px: no empty place`);
});

test("the longest unbreakable class name is at most 16 glyphs and a cell needs at most 141px to hold it at 12px (the thresholds of the CSS)", () => {
  assert.ok(names.includes("Предупреждение") && names.includes("Не распространяется"));
  assert.equal(longest, 16, "owner 2026-11-29 (round 3): «распространяется» of «Не распространяется»");
  assert.equal(requiredCell, Math.ceil(longest * ADVANCE * MIN_FONT) + PADDING_PC + BORDER);
  assert.ok(requiredCell <= 141);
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

test("at every panel width every cell holds the longest word, on one line beside the badge or under it", () => {
  const base = rules.find((rule) => rule.context === null && rule.selectors.includes(".classification-grid"));
  const containers = rules.filter((rule) => rule.context !== null && containerWidth(rule.context) !== null && rule.selectors.some((selector) => selector.startsWith(".class-cell")));
  assert.ok(base && containers.length >= 3 && containers.every((rule) => rule.index > base.index), "the container rules come after the base grid rule");
  const pc = clampOf(last(".class-cell strong", "font-size"));
  assert.ok(pc);
  for (let panel = requiredCell + BORDER; panel <= 1400; panel += 1) {
    for (const tone of cellTones) {
      const cell = ((panel - BORDER) * spanAt(tone, panel)) / TRACKS;
      const content = cell - PADDING_PC - BORDER;
      const font = Math.min(15, Math.max(MIN_FONT, (content - Number(pc[1])) / Number(pc[2])));
      const word = longest * ADVANCE * font;
      assert.ok(word <= content + 1e-9, `panel ${panel}px, ${tone}: the word needs ${word}px of a ${content}px cell`);
    }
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
  assert.equal(cellValue("transmission", "grid-column", 400), "1 / -1", "in two columns the routes cell is a row of its own");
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

test("owner 2026-11-29 (round 2, «классификация вылезает»; round 3): where the first row has three cells, each holds its longest name and the editor's ▾", () => {
  assert.ok(!css.includes("@container (min-width: 381px) and (max-width: 420px)"), "the round-2 band is gone: the two-column rule now ends at 430px");
  const firstRow = (["danger", "spread", "escapeRisk"] as const).flatMap((key) => classificationOptions[key].map((option) => option.value));
  const longestFirst = Math.max(...firstRow.map((name) => name.length));
  assert.equal(spanAt("danger", 431), 4, "three cells from 431px of panel");
  assert.ok(Math.floor((431 - BORDER) / 3) - PADDING_PC - BORDER >= Math.ceil(longestFirst * ADVANCE * MIN_FONT) + 10, "from 431px a third of the panel holds the longest first-row name and the editor's ▾");
  assert.equal(spanAt("transmission", 431), 6, "the routes there take half of the panel");
});
