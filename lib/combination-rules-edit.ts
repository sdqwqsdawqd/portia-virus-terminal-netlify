/**
 * Правка таблицы правил сочетаний в черновике редактора (владелец 2026-12-03: «отдельной таблицей»). Чистые функции: меняют только то, что им
 * дали, и держат пределы модели (lib/combination-rules.ts). Сервер всё равно пересобирает таблицу по именам полей при сохранении
 * (lib/portia-content-normalize.ts), поэтому здесь — удобство и пределы, а не защита.
 *
 * Шанс мутации здесь не пишется нигде: он считается из числа мутаций (1/N). Шанс смерти — пишется, его вводит владелец.
 */

import type { PortiaContent, Virus } from "./portia-content.ts";
import type { CombinationChoice } from "./virus-combinations.ts";
import {
  MAX_COMBINATION_RULES, MAX_RULE_ACTIONS, MAX_RULE_OUTCOMES, MAX_RULE_PARTS,
  type ChainEntry, type CombinationRule, type RuleAction, type RuleDeath, type RuleOutcome, type RulePart,
} from "./combination-rules.ts";

export const findRule = (draft: PortiaContent, id: string) => draft.combinationRules?.find((rule) => rule.id === id);

/**
 * Владелец 2026-12-03: «калькулятор — чтобы из реальных вирусов, даже не из самих карт, можно было взять и соединять». Выбор калькулятора —
 * только записи «Базы вирусов» (вирусы, затем патогены) и их вариации отдельными строками; имена одного лишь каталога сюда не попадают:
 * у них нет данных для расчёта.
 */
export function calculatorChoices(viruses: readonly Virus[]): CombinationChoice[] {
  const own = (kind: "virus" | "pathogen") => viruses.filter((record) => record.name.trim() !== "" && (record.kind === "pathogen") === (kind === "pathogen"));
  const choices: CombinationChoice[] = [];
  for (const kind of ["virus", "pathogen"] as const) {
    for (const record of own(kind)) {
      choices.push({ name: record.name.trim(), source: kind });
      for (const mutation of record.mutations) if (mutation.name.trim()) choices.push({ name: record.name.trim(), source: kind, mutation: mutation.name.trim() });
    }
  }
  return choices;
}

/** Пустая мутация: без названия и действий. Такая сохраняется, только когда у неё появится что-то одно (см. нормализатор). */
const blankOutcome = (): RuleOutcome => ({ name: "", actions: [] });

/**
 * Новое правило. Части можно дать сразу — так калькулятор записывает правило «для этой цепочки». Одинаковые записи цепочки складываются в
 * одну часть с количеством, порядок — порядок карт. Нет места (предел таблицы) — `false`, ничего не меняется.
 */
export function addRule(draft: PortiaContent, id: string, chain: readonly ChainEntry[] = []): boolean {
  const rules = (draft.combinationRules ??= []);
  if (rules.length >= MAX_COMBINATION_RULES) return false;
  const parts: RulePart[] = [];
  for (const entry of chain) {
    const same = parts.find((part) => part.name === entry.name && (part.mutation ?? "") === (entry.mutation ?? ""));
    if (same) { same.count = (same.count ?? 1) + entry.count; continue; }
    if (parts.length >= MAX_RULE_PARTS) break;
    parts.push({ name: entry.name, ...(entry.mutation ? { mutation: entry.mutation } : {}), ...(entry.count > 1 ? { count: entry.count } : {}) });
  }
  // Цепочка из нескольких карт: порядок важен по умолчанию, раз владелец его собрал (его можно снять одной кнопкой).
  const ordered = new Set(chain.map((entry) => entry.card)).size > 1;
  rules.unshift({ id, parts, ...(ordered ? { ordered: true as const } : {}), outcomes: [blankOutcome()] });
  return true;
}

export function removeRule(draft: PortiaContent, id: string): boolean {
  const rules = draft.combinationRules;
  const at = rules?.findIndex((rule) => rule.id === id) ?? -1;
  if (!rules || at < 0) return false;
  rules.splice(at, 1);
  if (rules.length === 0) delete draft.combinationRules;
  return true;
}

/* ---------------------------------------------------------------- условие */

export function addRulePart(rule: CombinationRule, part: RulePart): boolean {
  if (rule.parts.length >= MAX_RULE_PARTS || !part.name.trim()) return false;
  rule.parts.push({ name: part.name, ...(part.mutation ? { mutation: part.mutation } : {}) });
  return true;
}

export function setRulePart(rule: CombinationRule, index: number, patch: { name?: string; mutation?: string | null; count?: number }): boolean {
  const part = rule.parts[index];
  if (!part) return false;
  if (patch.name !== undefined) part.name = patch.name;
  if (patch.mutation !== undefined) { if (patch.mutation) part.mutation = patch.mutation; else delete part.mutation; }
  if (patch.count !== undefined) { if (Number.isInteger(patch.count) && patch.count > 1) part.count = patch.count; else delete part.count; }
  return true;
}

export function removeRulePart(rule: CombinationRule, index: number): boolean {
  if (!rule.parts[index]) return false;
  rule.parts.splice(index, 1);
  return true;
}

/* ---------------------------------------------------------------- мутации */

export function addRuleOutcome(rule: CombinationRule): boolean {
  if (rule.outcomes.length >= MAX_RULE_OUTCOMES) return false;
  rule.outcomes.push(blankOutcome());
  return true;
}

/** «Дублировать» (владелец любит его у вариаций): копия мутации со всеми числами встаёт сразу за ней. */
export function duplicateRuleOutcome(rule: CombinationRule, index: number): boolean {
  const outcome = rule.outcomes[index];
  if (!outcome || rule.outcomes.length >= MAX_RULE_OUTCOMES) return false;
  rule.outcomes.splice(index + 1, 0, structuredClone(outcome));
  return true;
}

export function removeRuleOutcome(rule: CombinationRule, index: number): boolean {
  if (!rule.outcomes[index]) return false;
  rule.outcomes.splice(index, 1);
  return true;
}

/** Шанс смерти носителя у мутации — число владельца. `null` убирает его совсем. */
export function setOutcomeDeath(outcome: RuleOutcome, patch: Partial<RuleDeath> | null): void {
  if (patch === null) { delete outcome.death; return; }
  const next: RuleDeath = { ...(outcome.death ?? { chance: 0 }), ...patch };
  // Пустое время и пустая пометка — это «нет поля», а не поле с пустотой.
  if (next.afterMinutes === undefined || !Number.isFinite(next.afterMinutes)) delete next.afterMinutes;
  if (!next.note) delete next.note;
  outcome.death = next;
}

/** Способности мутации строкой через запятую — так их быстрее вписывать. Пустые выбрасываются. */
export function setOutcomeAbilities(outcome: RuleOutcome, text: string): void {
  const list = text.split(",").map((item) => item.trim()).filter((item) => item !== "").slice(0, MAX_RULE_ACTIONS);
  if (list.length) outcome.abilities = list; else delete outcome.abilities;
}

/* ---------------------------------------------------------------- действия */

/** Новое действие: «ХП задаёт 0» — владелец сразу правит число. */
export function addRuleAction(outcome: RuleOutcome, action: RuleAction = { param: "hp", kind: "set", value: 0 }): boolean {
  if (outcome.actions.length >= MAX_RULE_ACTIONS) return false;
  outcome.actions.push({ ...action });
  return true;
}

export function setRuleAction(outcome: RuleOutcome, index: number, patch: Partial<RuleAction>): boolean {
  const action = outcome.actions[index];
  if (!action) return false;
  Object.assign(action, patch);
  // Сила 1 — это «по умолчанию», поля нет.
  if (action.strength === undefined || action.strength === 1) delete action.strength;
  return true;
}

export function removeRuleAction(outcome: RuleOutcome, index: number): boolean {
  if (!outcome.actions[index]) return false;
  outcome.actions.splice(index, 1);
  return true;
}

/**
 * Что не сохранится, если сохранить сейчас: правило без вируса в условии и правило без единой заполненной мутации сервер выбросит
 * (иначе первое подошло бы ко всему, а второе ничего не говорит). Форма показывает это заранее, а не после сохранения.
 */
export function ruleProblem(rule: CombinationRule): "no-parts" | "no-outcomes" | null {
  if (!rule.parts.some((part) => part.name.trim() !== "")) return "no-parts";
  const filled = rule.outcomes.some((outcome) => outcome.name.trim() !== "" || outcome.actions.length > 0 || (outcome.abilities?.length ?? 0) > 0 || outcome.death !== undefined);
  return filled ? null : "no-outcomes";
}
