// Правка таблицы правил в черновике и выбор калькулятора (владелец 2026-12-03: «отдельной таблицей», «из реальных вирусов, даже не из карт»).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  addRule, addRuleAction, addRuleOutcome, addRulePart, calculatorChoices, duplicateRuleOutcome, findRule, removeRule, removeRuleAction,
  removeRuleOutcome, removeRulePart, ruleProblem, setOutcomeAbilities, setOutcomeDeath, setRuleAction, setRulePart,
} from "./combination-rules-edit.ts";
import { MAX_COMBINATION_RULES, MAX_RULE_ACTIONS, MAX_RULE_OUTCOMES, MAX_RULE_PARTS, outcomeChances } from "./combination-rules.ts";
import { normalizePortiaContent } from "./portia-content-normalize.ts";
import { emptyPortiaContent, type PortiaContent, type Virus } from "./portia-content.ts";

const draft = (): PortiaContent => structuredClone(emptyPortiaContent);
const record = (id: string, name: string, extra: Partial<Virus> = {}) => ({
  id, name, code: "", status: "", external: "", physiology: "", ppu: { health: "", speed: "", abilities: "" },
  classification: { danger: "", spread: "", transmission: "", escapeRisk: "", mind: "", appearance: "", behavior: "" },
  infectedImage: "", mutations: [], scientistLogs: [], ...extra,
}) as Virus;

test("владелец 2026-12-03: калькулятор берёт только настоящие записи базы — вирусы, затем патогены, и их вариации отдельными строками", () => {
  const viruses = [
    record("p1", "Цветок", { kind: "pathogen" }),
    record("v1", "Вендета", { mutations: [{ name: " вариация 2 ", description: "", image: "" }, { name: "", description: "", image: "" }] }),
    record("v2", "  "),
    record("v3", "Гост"),
  ];
  assert.deepEqual(calculatorChoices(viruses), [
    { name: "Вендета", source: "virus" },
    { name: "Вендета", source: "virus", mutation: "вариация 2" },
    { name: "Гост", source: "virus" },
    { name: "Цветок", source: "pathogen" },
  ], "запись без имени и вариация без имени не предлагаются; имён одного лишь каталога нет вовсе");
});

test("правило для собранной цепочки: одинаковые записи складываются, порядок карт важен по умолчанию, новое правило — сверху", () => {
  const content = draft();
  assert.ok(addRule(content, "r1"));
  assert.ok(addRule(content, "r2", [
    { name: "Вендета", count: 1, card: 0 },
    { name: "Гу", count: 1, card: 1, mutation: "вариация 3" },
    { name: "Вендета", count: 2, card: 1 },
  ]));
  assert.deepEqual(content.combinationRules!.map((rule) => rule.id), ["r2", "r1"], "новое правило встаёт сверху, его сразу видно");
  const made = findRule(content, "r2")!;
  assert.deepEqual(made.parts, [{ name: "Вендета", count: 3 }, { name: "Гу", mutation: "вариация 3" }]);
  assert.equal(made.ordered, true, "цепочка из нескольких карт — порядок важен");
  assert.equal(findRule(content, "r1")!.ordered, undefined, "пустое правило без порядка");
  assert.equal(made.outcomes.length, 1, "одна пустая мутация, чтобы было что заполнять");
  assert.deepEqual(Object.keys(made).sort(), ["id", "ordered", "outcomes", "parts"], "шанса выпадения среди полей нет — он считается");
  // Предел таблицы держится.
  const full = draft();
  full.combinationRules = Array.from({ length: MAX_COMBINATION_RULES }, (_, at) => ({ id: `x${at}`, parts: [], outcomes: [] }));
  assert.equal(addRule(full, "лишнее"), false);
  assert.equal(full.combinationRules.length, MAX_COMBINATION_RULES);
  assert.ok(removeRule(content, "r1") && removeRule(content, "r2"));
  assert.equal("combinationRules" in content, false, "пустая таблица — поля нет");
  assert.equal(removeRule(content, "нет"), false);
});

test("условие, мутации и числа правятся в пределах модели; «Дублировать» копирует мутацию со всеми числами", () => {
  const content = draft();
  addRule(content, "r1");
  const rule = findRule(content, "r1")!;
  for (let at = 0; at < MAX_RULE_PARTS; at += 1) assert.ok(addRulePart(rule, { name: `В${at}` }));
  assert.equal(addRulePart(rule, { name: "лишний" }), false, "не больше пяти частей");
  assert.equal(addRulePart({ ...rule, parts: [] }, { name: "  " }), false, "пустое имя не добавляется");
  assert.ok(setRulePart(rule, 0, { name: "Гу", mutation: "вариация 3", count: 2 }));
  assert.deepEqual(rule.parts[0], { name: "Гу", mutation: "вариация 3", count: 2 });
  assert.ok(setRulePart(rule, 0, { mutation: null, count: 1 }));
  assert.deepEqual(rule.parts[0], { name: "Гу" }, "вариация снята, количество 1 — это отсутствие поля");
  assert.ok(removeRulePart(rule, 4));
  assert.equal(rule.parts.length, 4);

  const first = rule.outcomes[0];
  assert.ok(addRuleAction(first));
  assert.deepEqual(first.actions, [{ param: "hp", kind: "set", value: 0 }]);
  assert.ok(setRuleAction(first, 0, { value: 1500, strength: 3 }));
  assert.deepEqual(first.actions[0], { param: "hp", kind: "set", value: 1500, strength: 3 });
  assert.ok(setRuleAction(first, 0, { strength: 1 }));
  assert.equal("strength" in first.actions[0], false, "сила 1 — по умолчанию, поля нет");
  for (let at = 1; at < MAX_RULE_ACTIONS; at += 1) addRuleAction(first);
  assert.equal(addRuleAction(first), false, "не больше восьми чисел у мутации");
  assert.ok(removeRuleAction(first, MAX_RULE_ACTIONS - 1));
  first.name = "1500 ХП";
  setOutcomeDeath(first, { chance: 50, afterMinutes: 20 });
  setOutcomeAbilities(first, " Transformation, , Underground ");
  assert.deepEqual(first.abilities, ["Transformation", "Underground"]);
  assert.ok(duplicateRuleOutcome(rule, 0));
  assert.deepEqual(rule.outcomes[1], rule.outcomes[0], "копия со всеми числами, способностями и смертью");
  assert.notEqual(rule.outcomes[1], rule.outcomes[0], "но это отдельная мутация");
  // Шанс считается сам: две мутации — по 1/2, третья — по 1/3, руками ничего не вводится.
  assert.deepEqual(outcomeChances(rule.outcomes), [0.5, 0.5]);
  assert.ok(addRuleOutcome(rule));
  assert.deepEqual(outcomeChances(rule.outcomes).map((value) => Math.round(value * 1000) / 1000), [0.333, 0.333, 0.333]);
  while (rule.outcomes.length < MAX_RULE_OUTCOMES) addRuleOutcome(rule);
  assert.equal(addRuleOutcome(rule), false);
  assert.equal(duplicateRuleOutcome(rule, 0), false, "предел мутаций держит и «Дублировать»");
  assert.ok(removeRuleOutcome(rule, MAX_RULE_OUTCOMES - 1));
  setOutcomeDeath(first, { afterMinutes: undefined });
  assert.deepEqual(first.death, { chance: 50 }, "пустое время — нет поля");
  setOutcomeDeath(first, null);
  assert.equal("death" in first, false);
  setOutcomeAbilities(first, "  ");
  assert.equal("abilities" in first, false);
});

test("форма заранее говорит, что правило не сохранится, и сервер действительно его выбрасывает", () => {
  const content = draft();
  addRule(content, "r1");
  const rule = findRule(content, "r1")!;
  assert.equal(ruleProblem(rule), "no-parts");
  addRulePart(rule, { name: "Вендета" });
  assert.equal(ruleProblem(rule), "no-outcomes", "пустая мутация ничего не говорит");
  assert.equal(normalizePortiaContent(content)!.combinationRules, undefined, "сервер выбросил бы его — форма сказала это заранее");
  rule.outcomes[0].name = "2к ХП";
  assert.equal(ruleProblem(rule), null);
  assert.equal(normalizePortiaContent(content)!.combinationRules!.length, 1, "заполненное правило сохраняется");
});

test("владелец 2026-12-03: калькулятор — только в редакторе; посетитель его не получает, а блока «РАСЧЁТ» в комбинации больше нет", () => {
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const desktop = read("components/portia-desktop.tsx");
  const combinations = read("components/portia-desktop-combinations.tsx");
  const seam = read("components/portia-editor-live.tsx");
  // Код калькулятора подключает только шов редактора; окно посетителя и предпросмотр уровней его не знают.
  assert.ok(seam.includes('import { CombinationCalculator, calculatorCopy } from "@/components/portia-editor-calculator";'));
  for (const [name, text] of [["portia-desktop", desktop], ["portia-desktop-combinations", combinations], ["portia-level-preview", read("components/portia-level-preview.tsx")]] as const) {
    assert.ok(!/from "@\/components\/portia-editor-calculator"/.test(text), `${name} не подключает калькулятор`);
    assert.ok(!text.includes("calculateWithRules") && !text.includes("calculateCombination"), `${name} ничего не считает`);
  }
  assert.ok(!combinations.includes("РАСЧЁТ"), "в записи комбинации нет блока расчёта");
  // Вкладка калькулятора добавляется к трём разделам только редактором.
  assert.match(seam, /<ArchiveSectionTabs value=\{view\.calculator \? null : section\} onChange=\{switchSection\} extra=\{calculatorTab\} \/>/);
  assert.ok(!desktop.includes("extra={"), "окно посетителя вкладку калькулятора не передаёт");
});
