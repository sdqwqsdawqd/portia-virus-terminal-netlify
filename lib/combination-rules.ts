/**
 * Правила сочетаний (план 26.2, пункт 3; модель — `26.2-VIRUS-MODEL.md`, разделы 7 и 8).
 *
 * Владелец 2026-12-02: вирусы в цепочке **не смешиваются**, а перезаписывают друг друга. «Вендета + Shadow King → 2к ХП» — это не среднее
 * между 5000 и 2000, это новое значение. Поэтому у сочетания есть таблица правил: «A + B (в таком количестве, в таком порядке) → список
 * мутаций», и у каждой мутации свои действия над числами.
 *
 * Два вида шанса (раздел 8 модели), и это главное, что здесь закодировано:
 *   1. **Какая мутация выпадет — считается сам.** Шанс = вес мутации ÷ сумма весов, по умолчанию вес 1 у всех, то есть ровно 1/N. «Шанс 1/8»
 *      означает «у правила 8 мутаций». Руками шанс не вводится: нашли девятую — дописали строку, стало 1/9 у всех.
 *   2. **Шанс смерти носителя — вводится руками.** Он с числом мутаций не связан и живёт отдельным полем (`death`), в процентах, со временем.
 *
 * Силы перезаписи: у каждого действия своя (`strength`, по умолчанию 1). Главного вируса в коде нет (владелец 2026-12-02: «Вендета — не
 * особый случай»): при споре за один параметр побеждает действие с большей силой, при равной — то, что стоит в цепочке позже.
 *
 * Модуль чистый: ничего не читает и никуда не пишет, только считает.
 */

import { CALC_PARAMS, MAX_HP, MAX_STUDS, type CalcParam } from "./virus-calc.ts";

/** Сколько всего правил, частей в условии, мутаций у правила и действий у мутации может быть сохранено. */
export const MAX_COMBINATION_RULES = 400;
export const MAX_RULE_PARTS = 5;
export const MAX_RULE_OUTCOMES = 20;
export const MAX_RULE_ACTIONS = 8;
export const MAX_RULE_TEXT_LENGTH = 300;
export const MAX_RULE_WEIGHT = 100;

/**
 * Что действие делает с числом (раздел 7.3 модели):
 * - `set` — «задаёт»: новое значение вместо прежнего (Shadow King → 2к ХП);
 * - `downTo` — «сбрасывает до»: опускает значение до своего, если оно было больше, и ничего не делает, если было меньше (Цветок → 2к ХП);
 * - `add` — «прибавляет» (Вендета + Вендета → 5830 ХП);
 * - `multiply` — «усиливает / снижает»: множитель.
 *
 * «Только один параметр» отдельным типом не нужен: это правило с одним действием (Гу + Вендета → только скорость 38).
 */
export const RULE_ACTION_KINDS = ["set", "downTo", "add", "multiply"] as const;
export type RuleActionKind = (typeof RULE_ACTION_KINDS)[number];
export const ruleActionLabels: Record<RuleActionKind, string> = {
  set: "задаёт",
  downTo: "сбрасывает до",
  add: "прибавляет",
  multiply: "умножает",
};

export type RuleAction = {
  param: CalcParam;
  kind: RuleActionKind;
  value: number;
  /** Сила перезаписи этого действия, по умолчанию 1: при споре за параметр побеждает большая. */
  strength?: number;
};

/** Шанс смерти носителя у мутации — отдельное число, вводится руками (раздел 8.2). */
export type RuleDeath = {
  /** Процент, 0..100. */
  chance: number;
  /** Через сколько минут, если известно. */
  afterMinutes?: number;
  /** «предположение» или «проверено» — этот вид шанса владелец знает приблизительно. */
  note?: string;
};

/** Одна мутация сочетания: её числа, её способности, её шанс смерти. Шанс выпадения считается, а не хранится. */
export type RuleOutcome = {
  name: string;
  actions: RuleAction[];
  /** Способности, которые эта мутация добавляет сверх способностей цепочки. */
  abilities?: string[];
  /** Вес для шанса выпадения; нет поля — 1, то есть равные шансы 1/N. */
  weight?: number;
  death?: RuleDeath;
  note?: string;
};

/** Часть условия: запись базы (или её вариация) и сколько её нужно; нет количества — хотя бы одна. */
export type RulePart = { name: string; mutation?: string; count?: number };

export type CombinationRule = {
  id: string;
  /** Для чего правило: «Вендета + Гост». Пустое — собирается из частей. */
  title?: string;
  parts: RulePart[];
  /** Правило смотрит на порядок карт: части должны идти по цепочке в этом порядке. Нет поля — порядок не важен. */
  ordered?: boolean;
  outcomes: RuleOutcome[];
  note?: string;
};

/* ---------------------------------------------------------------- шансы: первый вид (считается сам) */

const weightOf = (outcome: RuleOutcome) => (outcome.weight === undefined ? 1 : outcome.weight);

/**
 * Шанс каждой мутации правила: вес ÷ сумма весов. При равных весах это ровно 1/N — то, что владелец называет «1/8».
 * Пустой список — пустой ответ; сумма весов 0 (все веса нулевые) считается как равные шансы, чтобы правило не исчезало молча.
 */
export function outcomeChances(outcomes: readonly RuleOutcome[]): number[] {
  if (outcomes.length === 0) return [];
  const weights = outcomes.map(weightOf);
  const sum = weights.reduce((total, weight) => total + weight, 0);
  if (sum <= 0) return outcomes.map(() => 1 / outcomes.length);
  return weights.map((weight) => weight / sum);
}

/** «1/8» или «3/8» — так шанс читается в тексте, когда веса равны; иначе проценты. */
export function chanceText(outcomes: readonly RuleOutcome[], at: number): string {
  if (at < 0 || at >= outcomes.length) return "";
  const weights = outcomes.map(weightOf);
  const equal = weights.every((weight) => weight === weights[0]);
  if (equal) return `1/${outcomes.length}`;
  const percent = Math.round(outcomeChances(outcomes)[at] * 1000) / 10;
  return `${String(percent).replace(".", ",")} %`;
}

/* ---------------------------------------------------------------- подходит ли правило к цепочке */

/** Запись цепочки так, как её видит правило: имя, вариация, количество и номер карты (с нуля). */
export type ChainEntry = { name: string; mutation?: string; count: number; card: number };

const key = (text: string) => text.trim().toLocaleLowerCase("ru").replace(/[\s\-.]+/g, "");
const samePart = (part: RulePart, entry: ChainEntry) =>
  key(part.name) === key(entry.name) && (part.mutation === undefined || key(part.mutation) === key(entry.mutation ?? ""));

/**
 * Подходит ли правило к цепочке: у каждой части должна найтись своя запись с нужным количеством, и одна запись закрывает одну часть
 * (две «Вендеты» в условии требуют двух записей или количества 2). У правила с `ordered` номера карт должны идти не убывая в порядке частей,
 * поэтому «1 карта Вендета, 2 карта Гу» и «1 карта Гу, 2 карта Вендета» — разные правила.
 */
export function ruleMatches(rule: CombinationRule, chain: readonly ChainEntry[]): boolean {
  if (rule.parts.length === 0) return false;
  const left = chain.map((entry) => ({ entry, free: entry.count }));
  const picked: number[] = [];
  for (const part of rule.parts) {
    const need = part.count === undefined ? 1 : part.count;
    if (need <= 0) return false;
    const at = left.findIndex((item) => item.free >= need && samePart(part, item.entry));
    if (at === -1) return false;
    left[at].free -= need;
    picked.push(left[at].entry.card);
  }
  if (!rule.ordered) return true;
  for (let index = 1; index < picked.length; index += 1) if (picked[index] < picked[index - 1]) return false;
  return true;
}

/** Правила, подходящие к цепочке, в порядке их хранения. */
export const matchingRules = (rules: readonly CombinationRule[], chain: readonly ChainEntry[]) => rules.filter((rule) => ruleMatches(rule, chain));

/* ---------------------------------------------------------------- применение действий к числам */

/** Число до правил и число после них, чтобы каждый шаг расчёта был виден. */
export type RuleStep = { rule: string; outcome: string; param: CalcParam; kind: RuleActionKind; value: number; strength: number; from: number | null; to: number };

const strengthOf = (action: RuleAction) => (action.strength === undefined ? 1 : action.strength);

function applyOne(before: number | null, action: RuleAction): number {
  switch (action.kind) {
    case "set":
      return action.value;
    case "downTo":
      // «Сбрасывает до»: опускает, но не поднимает. Нечего опускать — значение становится своим.
      return before === null ? action.value : Math.min(before, action.value);
    case "add":
      return (before ?? 0) + action.value;
    case "multiply":
      return (before ?? 0) * action.value;
  }
}

/** Результат правила не кладётся на сетку хранения: владелец назвал 5830 ХП, значит в ответе 5830, а не ближайшее число сетки. */
function fit(param: CalcParam, value: number): number {
  if (param === "hp") return Math.min(MAX_HP, Math.max(0, Math.round(value)));
  const max = param === "damage" ? MAX_HP : MAX_STUDS;
  return Math.round(Math.min(max, Math.max(0, value)) * 10) / 10;
}

/**
 * Числа одной мутации: к числам цепочки (`base`, по параметрам; `null` — данных нет) применяются действия всех подходящих правил и этой
 * мутации, параметр за параметром. Правило разбора спора простое и объяснимое:
 *
 *   1. За «задаёт» спорят: побеждает самое сильное, при равной силе — то, что стоит в цепочке позже. Остальные «задаёт» не применяются.
 *   2. Потом по порядку цепочки применяются «сбрасывает до», «прибавляет» и «умножает» — они не спорят, а работают поверх полученного
 *      значения (иначе две Вендеты не дали бы 5830, а Цветок поднимал бы ХП вместо того, чтобы сбрасывать).
 *   3. Действие слабее победившего «задаёт» пропускается: сила перезаписи на то и нужна.
 *
 * Действия разных параметров не спорят вовсе, поэтому правило с одним действием («только скорость 38») остального не трогает.
 */
export function applyRuleActions(
  base: Readonly<Partial<Record<CalcParam, number | null>>>,
  actions: readonly { action: RuleAction; rule: string; outcome: string }[],
): { stats: Record<CalcParam, number | null>; steps: RuleStep[] } {
  const stats = Object.fromEntries(CALC_PARAMS.map((param) => [param, base[param] ?? null])) as Record<CalcParam, number | null>;
  const steps: RuleStep[] = [];
  for (const param of CALC_PARAMS) {
    const own = actions.filter((item) => item.action.param === param);
    if (own.length === 0) continue;
    const sets = own.filter((item) => item.action.kind === "set");
    let floor = 0;
    if (sets.length > 0) {
      const top = Math.max(...sets.map((item) => strengthOf(item.action)));
      const winner = sets.filter((item) => strengthOf(item.action) === top).at(-1)!;
      floor = top;
      const from = stats[param];
      stats[param] = fit(param, winner.action.value);
      steps.push({ rule: winner.rule, outcome: winner.outcome, param, kind: "set", value: winner.action.value, strength: top, from, to: stats[param] as number });
    }
    for (const item of own) {
      if (item.action.kind === "set" || strengthOf(item.action) < floor) continue;
      const from = stats[param];
      stats[param] = fit(param, applyOne(from, item.action));
      steps.push({ rule: item.rule, outcome: item.outcome, param, kind: item.action.kind, value: item.action.value, strength: strengthOf(item.action), from, to: stats[param] as number });
    }
  }
  return { stats, steps };
}

/** Одна ветка исхода: что выпадет, с каким шансом, какие числа и что с носителем. */
export type RuleBranch = {
  /** Названия мутаций этой ветки через « + » (по одной от каждого сработавшего правила). */
  outcome: string;
  /** Какие правила её дали. */
  rules: string[];
  /** Доля 0..1: произведение шансов выбранных мутаций. */
  chance: number;
  chanceText: string;
  stats: Record<CalcParam, number | null>;
  abilities: string[];
  /** Шансы смерти носителя этой ветки — каждый введён руками, у своей мутации. */
  deaths: { from: string; death: RuleDeath }[];
  steps: RuleStep[];
  notes: string[];
};

/** Сколько ветвей считается, когда правил с развилками несколько: 8 × 8 — это уже 64, дальше считать нечего. */
export const MAX_RULE_BRANCHES = 64;

const ruleTitle = (rule: CombinationRule) => (rule.title?.trim() ? rule.title.trim() : rule.parts.map((part) => (part.mutation ? `${part.name} (${part.mutation})` : part.name)).join(" + "));

/**
 * Ветки исходов цепочки. Сработать может несколько правил сразу, поэтому ветки — это все сочетания их мутаций: шанс ветки равен
 * произведению шансов выбранных мутаций, и сумма шансов всех ветвей остаётся единицей. «Титан + Гу + Делетед + Омега + Цветок» так получает
 * и скорость от одного правила, и сброс ХП до 2к от другого. Правил нет — пустой список, и калькулятор остаётся при своих числах.
 *
 * Чисел ветвей больше `MAX_RULE_BRANCHES` не бывает: дальше правила перестают разветвляться, последние применяются первой своей мутацией,
 * и об этом говорит флаг в ответе (`cut`).
 */
export function ruleBranches(
  rules: readonly CombinationRule[],
  chain: readonly ChainEntry[],
  base: Readonly<Partial<Record<CalcParam, number | null>>>,
): { branches: RuleBranch[]; cut: boolean } {
  const matched = matchingRules(rules, chain).filter((rule) => rule.outcomes.length > 0);
  if (matched.length === 0) return { branches: [], cut: false };
  type Pick = { rule: CombinationRule; outcome: RuleOutcome; chance: number; text: string };
  let combos: Pick[][] = [[]];
  let cut = false;
  for (const rule of matched) {
    const chances = outcomeChances(rule.outcomes);
    const picks: Pick[] = rule.outcomes.map((outcome, at) => ({ rule, outcome, chance: chances[at], text: chanceText(rule.outcomes, at) }));
    if (combos.length * picks.length > MAX_RULE_BRANCHES) {
      cut = true;
      combos = combos.map((combo) => [...combo, picks[0]]);
      continue;
    }
    combos = combos.flatMap((combo) => picks.map((pick) => [...combo, pick]));
  }
  const branches = combos.map((combo) => {
    const actions = combo.flatMap((pick) => pick.outcome.actions.map((action) => ({ action, rule: ruleTitle(pick.rule), outcome: pick.outcome.name })));
    const { stats, steps } = applyRuleActions(base, actions);
    return {
      outcome: combo.map((pick) => pick.outcome.name).filter((name) => name.trim() !== "").join(" + "),
      rules: [...new Set(combo.map((pick) => ruleTitle(pick.rule)))],
      chance: combo.reduce((product, pick) => product * pick.chance, 1),
      chanceText: combo.length === 1 ? combo[0].text : combo.map((pick) => pick.text).join(" × "),
      stats,
      abilities: [...new Set(combo.flatMap((pick) => pick.outcome.abilities ?? []))],
      deaths: combo.flatMap((pick) => (pick.outcome.death ? [{ from: pick.outcome.name || ruleTitle(pick.rule), death: pick.outcome.death }] : [])),
      steps,
      notes: combo.map((pick) => pick.outcome.note ?? "").filter((note) => note.trim() !== ""),
    };
  });
  // Владелец (пункт 4 плана): посетителю сперва самая частая мутация, остальные следом.
  return { branches: branches.sort((first, second) => second.chance - first.chance), cut };
}
