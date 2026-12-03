// Правила сочетаний (план 26.2, пункт 3). Модель — `26.2-VIRUS-MODEL.md`, разделы 7 и 8.
// Главное, что здесь проверяется: вирусы перезаписывают друг друга, а не усредняются; шанс мутации считается сам (1/N), а шанс смерти
// вводится руками; порядок карт различает правила; сила перезаписи решает спор за параметр. Снизу — все тринадцать примеров владельца.
import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_RULE_BRANCHES,
  applyRuleActions,
  chanceText,
  matchingRules,
  outcomeChances,
  ruleBranches,
  ruleMatches,
  type ChainEntry,
  type CombinationRule,
  type RuleAction,
  type RuleOutcome,
} from "./combination-rules.ts";
import type { CalcParam } from "./virus-calc.ts";
import { normalizeCombinationRules, normalizePortiaContent } from "./portia-content-normalize.ts";
import { emptyPortiaContent } from "./portia-content.ts";

/* ---------------------------------------------------------------- маленькие помощники */

const chain = (...parts: (string | [string, number] | [string, number, string])[]): ChainEntry[] =>
  parts.map((part, index) => {
    if (typeof part === "string") return { name: part, count: 1, card: index };
    const [name, count, mutation] = part;
    return { name, count, card: index, ...(mutation ? { mutation } : {}) };
  });

const act = (param: RuleAction["param"], kind: RuleAction["kind"], value: number, strength?: number): RuleAction => ({ param, kind, value, ...(strength === undefined ? {} : { strength }) });
const out = (name: string, actions: RuleAction[], extra: Partial<RuleOutcome> = {}): RuleOutcome => ({ name, actions, ...extra });
const rule = (id: string, parts: string[], outcomes: RuleOutcome[], extra: Partial<CombinationRule> = {}): CombinationRule => ({ id, parts: parts.map((name) => ({ name })), outcomes, ...extra });

/** Числа цепочки до правил: «Вендета» — 5000 ХП (владелец: «во всех строках 5к ХП — это Вендета»). */
const vendettaBase: Partial<Record<CalcParam, number | null>> = { hp: 5000, speed: null, jump: null, height: null, damage: null };

/** Одна ветка: правило с одной мутацией должно давать ровно один исход. */
function onlyBranch(rules: CombinationRule[], entries: ChainEntry[], base = vendettaBase) {
  const { branches, cut } = ruleBranches(rules, entries, base);
  assert.equal(cut, false, "ветвей немного, обрезать нечего");
  assert.equal(branches.length, 1, `ожидалась одна ветка, получено ${branches.length}`);
  return branches[0];
}

/* ---------------------------------------------------------------- шанс первого вида: считается сам */

test("шанс мутации считается сам: 1/N при равных весах, вес меняет доли, сумма всегда единица", () => {
  const equal = [out("1500 ХП", []), out("300 ХП", [])];
  assert.deepEqual(outcomeChances(equal), [0.5, 0.5]);
  assert.equal(chanceText(equal, 0), "1/2");
  // Владелец: «шанс 1/8 — значит 8 мутаций». Девятая строка сама делает 1/9 у всех, гадать не нужно.
  const eight = Array.from({ length: 8 }, (_, at) => out(`мутация ${at + 1}`, []));
  assert.deepEqual(outcomeChances(eight).map((value) => Math.round(value * 1000) / 1000), Array.from({ length: 8 }, () => 0.125));
  assert.equal(chanceText(eight, 3), "1/8");
  assert.equal(chanceText([...eight, out("мутация 9", [])], 0), "1/9");
  // Веса — для случая, когда вероятности разные (примеров у владельца пока нет), по умолчанию их нет вовсе.
  const weighted = [out("частая", [], { weight: 3 }), out("редкая", [], { weight: 1 })];
  assert.deepEqual(outcomeChances(weighted), [0.75, 0.25]);
  assert.equal(chanceText(weighted, 0), "75 %");
  assert.equal(outcomeChances(weighted).reduce((sum, value) => sum + value, 0), 1);
  // Пустой список и нулевые веса не ломают расчёт и не роняют правило молча.
  assert.deepEqual(outcomeChances([]), []);
  assert.deepEqual(outcomeChances([out("a", [], { weight: 0 }), out("b", [], { weight: 0 })]), [0.5, 0.5]);
  assert.equal(chanceText(equal, 5), "", "шанса за пределами списка нет");
});

/* ---------------------------------------------------------------- подходит ли правило */

test("правило подходит по именам, количеству, вариации и — если спрошено — по порядку карт", () => {
  const two = rule("r1", [], [out("x", [])], { parts: [{ name: "Вендета", count: 2 }] });
  assert.equal(ruleMatches(two, chain(["Вендета", 1])), false, "одной мало");
  assert.equal(ruleMatches(two, chain(["Вендета", 2])), true);
  // Имя сравнивается без учёта регистра, пробелов, дефисов и точек — как в остальной базе (Low-3).
  assert.equal(ruleMatches(rule("r2", ["Shadow King"], [out("x", [])]), chain("shadow-king")), true);
  // Вариация в условии требует именно её; правило без вариации берёт любую запись этого имени.
  const variation = rule("r3", [], [out("x", [])], { parts: [{ name: "Гу", mutation: "вариация 3" }] });
  assert.equal(ruleMatches(variation, chain(["Гу", 1])), false);
  assert.equal(ruleMatches(variation, chain(["Гу", 1, "вариация 3"])), true);
  assert.equal(ruleMatches(rule("r4", ["Гу"], [out("x", [])]), chain(["Гу", 1, "вариация 3"])), true);
  // Одна запись закрывает одну часть: «Вендета + Вендета» требует двух или количества 2.
  const pair = rule("r5", ["Вендета", "Вендета"], [out("x", [])]);
  assert.equal(ruleMatches(pair, chain(["Вендета", 1])), false);
  assert.equal(ruleMatches(pair, chain(["Вендета", 2])), true);
  assert.equal(ruleMatches(pair, chain(["Вендета", 1], ["Вендета", 1])), true);
  // Порядок карт: «1 карта Вендета, 2 карта Гу» — это не то же самое, что наоборот.
  const ordered = rule("r6", ["Вендета", "Гу"], [out("x", [])], { ordered: true });
  assert.equal(ruleMatches(ordered, [{ name: "Вендета", count: 1, card: 0 }, { name: "Гу", count: 1, card: 1 }]), true);
  assert.equal(ruleMatches(ordered, [{ name: "Гу", count: 1, card: 0 }, { name: "Вендета", count: 1, card: 1 }]), false);
  assert.equal(ruleMatches({ ...ordered, ordered: undefined }, [{ name: "Гу", count: 1, card: 0 }, { name: "Вендета", count: 1, card: 1 }]), true, "без порядка подходит любой");
  // Правило без условия не подходит ни к чему: иначе оно сработало бы на всём.
  assert.equal(ruleMatches(rule("r7", [], [out("x", [])]), chain("Вендета")), false);
  assert.deepEqual(matchingRules([two, pair], chain(["Вендета", 2])).map((item) => item.id), ["r1", "r5"]);
});

/* ---------------------------------------------------------------- действия над числами */

test("типы действий: задаёт, сбрасывает до, прибавляет, умножает; «сбрасывает до» не поднимает", () => {
  const apply = (actions: RuleAction[], base: Partial<Record<"hp", number | null>> = { hp: 5000 }) =>
    applyRuleActions(base, actions.map((action) => ({ action, rule: "r", outcome: "o" }))).stats;
  assert.equal(apply([act("hp", "set", 2000)]).hp, 2000, "задаёт — новое значение вместо прежнего");
  assert.equal(apply([act("hp", "downTo", 2000)]).hp, 2000, "сбрасывает до — опускает");
  assert.equal(apply([act("hp", "downTo", 8000)]).hp, 5000, "и не поднимает");
  assert.equal(apply([act("hp", "add", 830)]).hp, 5830, "прибавляет");
  assert.equal(apply([act("hp", "multiply", 2)]).hp, 10000, "умножает");
  // Данных не было: «задаёт» и «сбрасывает до» дают своё значение, «прибавляет» считает от нуля.
  assert.equal(apply([act("hp", "downTo", 2000)], { hp: null }).hp, 2000);
  assert.equal(apply([act("hp", "add", 300)], { hp: null }).hp, 300);
  // Параметр, которого правило не трогает, остаётся как был — «только один параметр» это правило с одним действием.
  const one = applyRuleActions({ hp: 5000, speed: 20 }, [{ action: act("speed", "set", 38), rule: "r", outcome: "o" }]).stats;
  assert.deepEqual([one.hp, one.speed], [5000, 38]);
});

test("сила перезаписи решает спор за параметр; при равной силе решает то, что стоит в цепочке позже", () => {
  const made = (actions: RuleAction[]) => applyRuleActions({ hp: 5000 }, actions.map((action) => ({ action, rule: "r", outcome: "o" })));
  // Владелец 2026-12-02: главного вируса нет. Сильное правило побеждает, как бы поздно ни стояло слабое.
  assert.equal(made([act("hp", "set", 2000, 3), act("hp", "set", 100, 1)]).stats.hp, 2000);
  assert.equal(made([act("hp", "set", 100, 1), act("hp", "set", 2000, 3)]).stats.hp, 2000);
  // Равная сила — решает последнее.
  assert.equal(made([act("hp", "set", 2000), act("hp", "set", 100)]).stats.hp, 100);
  // «Прибавляет» и «умножает» одной силы складываются по порядку: иначе две Вендеты не дали бы 5830.
  assert.equal(made([act("hp", "add", 500), act("hp", "add", 330)]).stats.hp, 5830);
  // Каждый применённый шаг виден — расчёт объясним, а не «так получилось».
  const steps = made([act("hp", "set", 2000, 2), act("hp", "set", 9, 1)]).steps;
  assert.deepEqual(steps.map((step) => [step.param, step.kind, step.from, step.to]), [["hp", "set", 5000, 2000]]);
});

/* ---------------------------------------------------------------- ветки исходов */

test("ветки: несколько правил сразу перемножают шансы, сумма остаётся единицей, лишние ветви обрезаются с пометкой", () => {
  const ghost = rule("ghost", ["Вендета", "Гост"], [out("1500 ХП", [act("hp", "set", 1500)]), out("300 ХП", [act("hp", "set", 300)])]);
  const flower = rule("flower", ["Вендета", "Цветок"], [out("сброс", [act("hp", "downTo", 2000)])]);
  const both = ruleBranches([ghost, flower], chain("Вендета", "Гост", "Цветок"), vendettaBase);
  assert.equal(both.branches.length, 2, "развилка одна, второе правило без развилки");
  assert.deepEqual(both.branches.map((branch) => branch.stats.hp), [1500, 300], "сброс до 2000 не поднимает ни 1500, ни 300");
  assert.equal(both.branches.reduce((sum, branch) => sum + branch.chance, 0), 1);
  for (const branch of both.branches) assert.deepEqual(branch.rules, ["Вендета + Гост", "Вендета + Цветок"], "ветка называет оба правила");
  // Две развилки по восемь — это 64 ветки, и шансы всё ещё дают единицу.
  const many = (id: string) => rule(id, ["Омега", id], Array.from({ length: 8 }, (_, at) => out(`${id}-${at}`, [act("speed", "add", at)])));
  const wide = ruleBranches([many("A"), many("B")], chain("Омега", "A", "B"), { speed: 0 });
  assert.equal(wide.branches.length, 64);
  assert.equal(wide.cut, false);
  assert.equal(Math.round(wide.branches.reduce((sum, branch) => sum + branch.chance, 0) * 1000) / 1000, 1);
  // Третья развилка уже за пределом: она не разветвляется, берётся её первая мутация, и об этом сказано.
  const cut = ruleBranches([many("A"), many("B"), many("C")], chain("Омега", "A", "B", "C"), { speed: 0 });
  assert.equal(cut.cut, true);
  assert.ok(cut.branches.length <= MAX_RULE_BRANCHES);
  // Самая частая мутация идёт первой (владелец: посетителю её и показывать).
  const weighted = ruleBranches([rule("w", ["Омега"], [out("редкая", [], { weight: 1 }), out("частая", [], { weight: 4 })])], chain("Омега"), {});
  assert.deepEqual(weighted.branches.map((branch) => branch.outcome), ["частая", "редкая"]);
  assert.equal(ruleBranches([], chain("Омега"), vendettaBase).branches.length, 0, "правил нет — калькулятор остаётся при своих числах");
});

test("шанс смерти носителя у мутации вводится руками и с числом мутаций не связан", () => {
  const coldsnap = rule("cold", ["Вендета", "Coldsnap"], [out("50 ХП", [act("hp", "set", 50)], { death: { chance: 50, afterMinutes: 20, note: "предположение" } })]);
  const branch = onlyBranch([coldsnap], chain("Вендета", "Coldsnap"));
  assert.equal(branch.stats.hp, 50);
  assert.deepEqual(branch.deaths, [{ from: "50 ХП", death: { chance: 50, afterMinutes: 20, note: "предположение" } }]);
  // Шанс выпадения мутации при этом свой и считается сам: одна мутация — всегда.
  assert.equal(branch.chance, 1);
  assert.equal(branch.chanceText, "1/1");
});

/* ---------------------------------------------------------------- хранение правил */

test("правило хранится строго: поля по именам, пределы, чужой ключ не проходит, шанс выпадения не хранится", () => {
  const read = (raw: unknown) => normalizeCombinationRules(raw);
  assert.equal(read("не список"), undefined);
  assert.equal(read([]), undefined);
  assert.equal(read([{ parts: [{ name: "Вендета" }] }]), undefined, "правило без мутаций ничего не говорит");
  assert.equal(read([{ outcomes: [{ name: "x" }] }]), undefined, "правило без условия подошло бы ко всему");
  const stored = read([{
    id: "r1",
    title: "  Вендета   +  Гост ",
    parts: [{ name: " Вендета ", count: 2.4 }, { name: "Гост", mutation: " вариация 3 " }, { name: "" }],
    ordered: "да",
    outcomes: [
      { name: "1500 ХП", actions: [{ param: "hp", kind: "set", value: 1500, strength: 2 }, { param: "нет", kind: "set", value: 1 }, { param: "hp", kind: "неизвестно", value: 1 }], abilities: ["Transformation", ""], weight: 1 },
      { name: "300 ХП", actions: [{ param: "hp", kind: "set", value: 300 }], death: { chance: 150, afterMinutes: -5, note: "проверено" } },
      { name: "", actions: [] },
    ],
    chance: 0.5,
    note: "со слов владельца",
    stray: "лишнее",
  }])!;
  assert.equal(stored.length, 1);
  const only = stored[0];
  assert.deepEqual(Object.keys(only).sort(), ["id", "note", "outcomes", "parts", "title"], "чужой ключ не проходит, шанса выпадения среди полей нет; «ordered» не true — поля нет");
  assert.equal(only.title, "Вендета + Гост");
  assert.deepEqual(only.parts, [{ name: "Вендета", count: 2 }, { name: "Гост", mutation: "вариация 3" }], "пустое имя выброшено, количество округлено");
  assert.equal(only.ordered, undefined, "порядок — только настоящее true");
  assert.equal(only.outcomes.length, 2, "мутация без имени, действий, способностей и смерти выброшена");
  assert.deepEqual(only.outcomes[0].actions, [{ param: "hp", kind: "set", value: 1500, strength: 2 }], "действие с чужим параметром или типом выброшено");
  assert.deepEqual(only.outcomes[0].abilities, ["Transformation"]);
  assert.equal("weight" in only.outcomes[0], false, "вес 1 — это отсутствие поля");
  assert.deepEqual(only.outcomes[1].death, { chance: 100, afterMinutes: 0, note: "проверено" }, "процент и минуты зажаты в пределы");
  assert.equal(only.note, "со слов владельца");
  // Чтение второй раз ничего не меняет, и правило доезжает через весь нормализатор содержимого.
  assert.deepEqual(normalizeCombinationRules(structuredClone(stored)), stored);
  const content = normalizePortiaContent({ ...emptyPortiaContent, combinationRules: stored })!;
  assert.deepEqual(content.combinationRules, stored);
  // Id правила уникален среди всего содержимого: он не может совпасть с id записи базы.
  const clash = normalizePortiaContent({
    ...emptyPortiaContent,
    viruses: [{ id: "same", name: "Омега", code: "OM", status: "", external: "", physiology: "", ppu: {}, classification: {}, infectedImage: "", mutations: [], scientistLogs: [] }],
    combinationRules: [{ id: "same", parts: [{ name: "Омега" }], outcomes: [{ name: "x", actions: [{ param: "hp", kind: "set", value: 1 }] }] }],
  })!;
  assert.notEqual(clash.combinationRules![0].id, clash.viruses[0].id, "два разных id");
});

/* ---------------------------------------------------------------- тринадцать примеров владельца (модель, раздел 7.4) */

// Правила записаны так, как их понял исполнитель со слов владельца 2026-12-02. «Вендета» — 5000 ХП во всех строках.
// Где владелец сам сказал «не знаю», это и проверяется: правило остаётся без числа, а не додумывается.
const vendetta = (id: string, second: string, outcomes: RuleOutcome[], extra: Partial<CombinationRule> = {}) => rule(id, ["Вендета", second], outcomes, extra);

test("примеры владельца 1-6: Вендета с Shadow King, Coldsnap, Гостом, Вендетой, Омегой и Титаном", () => {
  // 1. Вендета + Shadow King → 2к ХП, всегда.
  const shadow = onlyBranch([vendetta("shadow", "Shadow King", [out("2к ХП", [act("hp", "set", 2000)])])], chain("Вендета", "Shadow King"));
  assert.equal(shadow.stats.hp, 2000);
  assert.equal(shadow.chance, 1);

  // 2. Вендета + Coldsnap → 50 ХП, смерть 50 % через 20 минут.
  const cold = onlyBranch([vendetta("cold", "Coldsnap", [out("50 ХП", [act("hp", "set", 50)], { death: { chance: 50, afterMinutes: 20 } })])], chain("Вендета", "Coldsnap"));
  assert.equal(cold.stats.hp, 50);
  assert.deepEqual(cold.deaths.map((item) => item.death), [{ chance: 50, afterMinutes: 20 }]);

  // 3. Вендета + Гост → 1500 ХП или 300 ХП: две мутации, по 1/2.
  const ghost = ruleBranches([vendetta("ghost", "Гост", [out("1500 ХП", [act("hp", "set", 1500)]), out("300 ХП", [act("hp", "set", 300)])])], chain("Вендета", "Гост"), vendettaBase);
  assert.deepEqual(ghost.branches.map((branch) => [branch.stats.hp, branch.chanceText]), [[1500, "1/2"], [300, "1/2"]]);

  // 4. Вендета + Вендета → 5830 ХП. Две записи одного имени, прибавка к пяти тысячам.
  const twice = onlyBranch([rule("twice", ["Вендета", "Вендета"], [out("5830 ХП", [act("hp", "add", 830)])])], chain(["Вендета", 2]));
  assert.equal(twice.stats.hp, 5830);

  // 5. Вендета + Омега → 3к ХП. 6. Вендета + Титан → 2к ХП.
  assert.equal(onlyBranch([vendetta("omega", "Омега", [out("3к ХП", [act("hp", "set", 3000)])])], chain("Вендета", "Омега")).stats.hp, 3000);
  assert.equal(onlyBranch([vendetta("titan", "Титан", [out("2к ХП", [act("hp", "set", 2000)])])], chain("Вендета", "Титан")).stats.hp, 2000);
});

test("примеры владельца 7-9: восемь мутаций у Омега + Гу, четыре у Миднайта и четыре у Зомби", () => {
  // 7. Омега + Гу (вариация 3) → ХП неизвестно, 8 мутаций по 1/8. Владелец числа не назвал: мутации названы, числа пустые.
  const eight = Array.from({ length: 8 }, (_, at) => out(`мутация ${at + 1}`, []));
  const gu: CombinationRule = { id: "omega-gu", parts: [{ name: "Омега" }, { name: "Гу", mutation: "вариация 3" }], outcomes: eight };
  const guBranches = ruleBranches([gu], chain("Омега", ["Гу", 1, "вариация 3"]), { hp: null });
  assert.equal(guBranches.branches.length, 8);
  for (const branch of guBranches.branches) {
    assert.equal(branch.chanceText, "1/8");
    assert.equal(branch.stats.hp, null, "ХП владелец не знает — здесь ничего не придумано");
  }
  assert.equal(Math.round(guBranches.branches.reduce((sum, branch) => sum + branch.chance, 0)), 1);
  // Правило требует именно вариацию 3: сам Гу его не включает.
  assert.equal(ruleMatches(gu, chain("Омега", ["Гу", 1])), false);

  // 8. Миднайт (Скромник) + Омега → 3к ХП, 4 мутации по 1/4.
  const midnight: CombinationRule = {
    id: "midnight",
    parts: [{ name: "Миднайт", mutation: "Скромник" }, { name: "Омега" }],
    outcomes: Array.from({ length: 4 }, (_, at) => out(`мутация ${at + 1}`, [act("hp", "set", 3000)])),
  };
  const midnightBranches = ruleBranches([midnight], chain(["Миднайт", 1, "Скромник"], "Омега"), { hp: null });
  assert.equal(midnightBranches.branches.length, 4);
  assert.deepEqual([...new Set(midnightBranches.branches.map((branch) => branch.chanceText))], ["1/4"]);
  assert.deepEqual([...new Set(midnightBranches.branches.map((branch) => branch.stats.hp))], [3000]);

  // 9. Омега + Зомби (вариация 1) → ХП неизвестно, 4 мутации по 1/4.
  const zombie: CombinationRule = { id: "zombie", parts: [{ name: "Омега" }, { name: "Зомби", mutation: "вариация 1" }], outcomes: Array.from({ length: 4 }, (_, at) => out(`мутация ${at + 1}`, [])) };
  const zombieBranches = ruleBranches([zombie], chain("Омега", ["Зомби", 1, "вариация 1"]), { hp: null });
  assert.deepEqual(zombieBranches.branches.map((branch) => branch.chanceText), ["1/4", "1/4", "1/4", "1/4"]);
});

test("примеры владельца 10-12: Гу + Вендета только по скорости, порядок карт и незнание вариации Паразита", () => {
  // 10. Гу + Вендета → скорость 38. Правило трогает один параметр, ХП цепочки остаётся прежним.
  const speed = onlyBranch([rule("gu-vendetta", ["Гу", "Вендета"], [out("скорость 38", [act("speed", "set", 38)])])], chain("Гу", "Вендета"), { hp: 5000, speed: 20 });
  assert.equal(speed.stats.speed, 38);
  assert.equal(speed.stats.hp, 5000, "правило по скорости ХП не трогает");

  // 11. «1 карта Вендета, 2 карта Гу»: Гу преобладает в прыжке и скорости. Правило смотрит на порядок карт, и для обратного порядка оно не
  // срабатывает. Владелец сказал «нужны данные превращения» — поэтому у мутации стоит пометка, а не выдуманные числа.
  const ordered: CombinationRule = {
    id: "vendetta-then-gu",
    title: "1 карта Вендета, 2 карта Гу",
    parts: [{ name: "Вендета" }, { name: "Гу" }],
    ordered: true,
    outcomes: [out("Гу преобладает", [act("speed", "set", 30, 2), act("jump", "set", 9, 2)], { note: "нужны данные превращения Вендеты" })],
  };
  const forward = ruleBranches([ordered], [{ name: "Вендета", count: 1, card: 0 }, { name: "Гу", count: 1, card: 1 }], { speed: 20, jump: 5 });
  assert.equal(forward.branches.length, 1);
  assert.deepEqual([forward.branches[0].stats.speed, forward.branches[0].stats.jump], [30, 9]);
  assert.deepEqual(forward.branches[0].notes, ["нужны данные превращения Вендеты"]);
  const backward = ruleBranches([ordered], [{ name: "Гу", count: 1, card: 0 }, { name: "Вендета", count: 1, card: 1 }], { speed: 20, jump: 5 });
  assert.equal(backward.branches.length, 0, "обратный порядок — другое сочетание");

  // 12. «1 карта Вендета, 2 карта Паразит» → скорость 40, но от какой вариации Паразита, владелец не знает. Правило без вариации берёт любую,
  // и это записано пометкой: уточнить у владельца, а не угадывать.
  const parasite: CombinationRule = {
    id: "vendetta-parasite",
    parts: [{ name: "Вендета" }, { name: "Паразит" }],
    ordered: true,
    outcomes: [out("скорость 40", [act("speed", "set", 40)], { note: "зависит от вариации Паразита — владелец не знает какой" })],
  };
  const anyVariation = ruleBranches([parasite], [{ name: "Вендета", count: 1, card: 0 }, { name: "Паразит", count: 1, card: 1, mutation: "вариация 2" }], { speed: 20 });
  assert.equal(anyVariation.branches[0].stats.speed, 40);
  assert.deepEqual(anyVariation.branches[0].notes, ["зависит от вариации Паразита — владелец не знает какой"]);
});

test("пример владельца 13: цепочка из пяти карт — скорость 25, прыжок 9-10, Цветок сбрасывает ХП до 2к, способности складываются", () => {
  // Титан + Гу (Розовый мальчик) + Делетед + Омега + Цветок. Два правила работают вместе: одно задаёт скорость и прыжок, другое — сброс ХП.
  // Прыжок «9-10» владелец назвал вилкой; здесь взята её нижняя граница, и это помечено.
  const movement: CombinationRule = {
    id: "titan-five",
    title: "Титан + Гу (Розовый мальчик) + Делетед + Омега",
    parts: [{ name: "Титан" }, { name: "Гу", mutation: "Розовый мальчик" }, { name: "Делетед" }, { name: "Омега" }],
    outcomes: [out("смесь пяти", [act("speed", "set", 25), act("jump", "set", 9)], {
      abilities: ["Transformation", "Underground", "Attacked", "способности Омеги"],
      note: "прыжок 9-10: взята нижняя граница",
    })],
  };
  const flower: CombinationRule = {
    id: "flower-reset",
    parts: [{ name: "Цветок" }],
    outcomes: [out("Цветок сбрасывает до 2к", [act("hp", "downTo", 2000)], { abilities: ["Цветок: способность 1", "Цветок: способность 2"] })],
  };
  const entries: ChainEntry[] = [
    { name: "Титан", count: 1, card: 0 },
    { name: "Гу", mutation: "Розовый мальчик", count: 1, card: 1 },
    { name: "Делетед", count: 1, card: 2 },
    { name: "Омега", count: 1, card: 3 },
    { name: "Цветок", count: 1, card: 4 },
  ];
  const { branches, cut } = ruleBranches([movement, flower], entries, { hp: 5000, speed: 20, jump: 5, height: null, damage: null });
  assert.equal(cut, false);
  assert.equal(branches.length, 1, "развилок нет — исход один");
  const only = branches[0];
  assert.equal(only.stats.speed, 25);
  assert.equal(only.stats.jump, 9);
  assert.equal(only.stats.hp, 2000, "Цветок сбрасывает до 2к");
  assert.deepEqual(only.abilities, ["Transformation", "Underground", "Attacked", "способности Омеги", "Цветок: способность 1", "Цветок: способность 2"]);
  assert.deepEqual(only.rules, [movement.title, "Цветок"]);
  assert.deepEqual(only.notes, ["прыжок 9-10: взята нижняя граница"]);
  // Без Цветка в цепочке его правило не срабатывает, и ХП остаётся прежним.
  const withoutFlower = ruleBranches([movement, flower], entries.slice(0, 4), { hp: 5000, speed: 20, jump: 5 });
  assert.equal(withoutFlower.branches[0].stats.hp, 5000);
  // Цепочка из пяти карт с неполным условием правила тоже не срабатывает: нет Делетеда — нет правила.
  assert.equal(ruleMatches(movement, entries.filter((entry) => entry.name !== "Делетед")), false);
});
