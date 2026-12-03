"use client";

import { useId, useState, useSyncExternalStore } from "react";
import { VirusPicker } from "@/components/portia-desktop-combinations";
import { MAX_CARD_ENTRIES, MAX_COMBINATION_CARDS, MAX_COMBINATION_COUNT, type CombinationCard, type PortiaContent } from "@/lib/portia-content";
import { CALC_PARAMS, CALC_RESETS, calcParamLabels, calcParamUnits, calcResetLabels, numberText, type CalcParam } from "@/lib/virus-calc";
import { calcLookup, calculateWithRules, chainEntriesOf } from "@/lib/combination-calc";
import {
  MAX_RULE_ACTIONS, MAX_RULE_OUTCOMES, MAX_RULE_PARTS, RULE_ACTION_KINDS, chanceText, ruleActionLabels,
  type CombinationRule, type RuleActionKind, type RuleBranch, type RuleOutcome,
} from "@/lib/combination-rules";
import {
  addRule, addRuleAction, addRuleOutcome, addRulePart, calculatorChoices, duplicateRuleOutcome, findRule, removeRule, removeRuleAction,
  removeRuleOutcome, removeRulePart, ruleProblem, setOutcomeAbilities, setOutcomeDeath, setRuleAction, setRulePart,
} from "@/lib/combination-rules-edit";
import { addCardEntry, cardRoom, combinationEntryLabel, removeCardEntry, removeCombinationCard, setCardEntry, type CombinationChoice } from "@/lib/virus-combinations";

/**
 * Владелец 2026-12-03: «калькулятор должен быть отдельной вещью — чтобы из реальных вирусов, даже не из самих карт, можно было взять и
 * соединять», правила — «отдельной таблицей», оценка не нужна — «хватит чисел», прыжок — одним числом. И «сперва только для редакторов,
 * потом выпустим». Поэтому калькулятор живёт только в редакторе («База вирусов» → «Калькулятор»), а посетителю сервер таблицу правил не
 * отправляет вовсе (lib/level-redact.ts).
 *
 * Две части: «РАСЧЁТ» — собрать цепочку из записей базы и увидеть числа и исходы; «ПРАВИЛА» — таблица «A + B → мутации». Шанс мутации
 * здесь не вводится нигде: он считается из числа мутаций (1/N). Шанс смерти носителя вводит владелец.
 */
export const calculatorCopy = {
  tab: "Калькулятор",
  only: "Видят только редакторы",
  views: { calc: "РАСЧЁТ", rules: "ПРАВИЛА" },
  chain: "ЦЕПОЧКА",
  card: (number: string) => `КАРТА ${number}`,
  addVirus: "+ ВИРУС",
  addVirusLabel: (number: string) => `Добавить вирус в карту ${number}`,
  addCard: "+ КАРТА",
  removeCard: "Убрать карту",
  removeEntry: "Убрать из карты",
  count: "Сколько",
  clear: "Очистить",
  resets: (from: string, to: string) => `${from} → ${to}: сбрасывает`,
  numbers: "ЧИСЛА ЦЕПОЧКИ",
  outcomes: "ИСХОДЫ",
  noRule: "Правила нет — стоят числа цепочки.",
  writeRule: "+ Записать правило для цепочки",
  steps: "Шаги расчёта",
  abilities: "СПОСОБНОСТИ",
  notes: "ЗАМЕЧАНИЯ",
  death: (chance: number, minutes: number | undefined) => `смерть носителя ${numberText(chance)} %${minutes !== undefined ? ` через ${numberText(minutes)} мин` : ""}`,
  emptyChain: "Добавьте вирус в карту.",
  cut: "Ветвей больше 64, лишние не считаются.",
  stepText: (from: number | null, kind: RuleActionKind, value: number, to: number) => `${numberText(from)} → ${ruleActionLabels[kind]} ${numberText(value)} → ${numberText(to)}`,
  // the table of rules
  addRule: "+ ПРАВИЛО",
  rulesEmpty: "Правил пока нет.",
  rule: (number: string) => `ПРАВИЛО ${number}`,
  ruleTitle: "Название правила",
  ordered: "Порядок карт важен",
  removeRule: "Удалить правило",
  when: "ЕСЛИ",
  then: "ТО — мутации, шанс считается сам",
  addPart: "+ ВИРУС",
  addPartLabel: "Добавить вирус в условие",
  removePart: "Убрать из условия",
  addOutcome: "+ МУТАЦИЯ",
  outcomeName: "Название мутации",
  duplicate: "Дублировать",
  removeOutcome: "Убрать мутацию",
  addAction: "+ ЧИСЛО",
  removeAction: "Убрать число",
  param: "Что",
  kind: "Как",
  value: "Число",
  strength: "Сила",
  deathChance: "Смерть, %",
  deathMinutes: "Через, мин",
  abilityList: "Способности через запятую",
  note: "Заметка",
  problems: { "no-parts": "Не сохранится: добавьте вирус в условие.", "no-outcomes": "Не сохранится: нет ни одной мутации." } as const,
} as const;

/* ---------------------------------------------------------------- the chain: kept while the editor is open, never saved */

// The chain is a scratch of the calculator: it survives a switch of tabs (a module store), not a reload, and it is never written to the site.
let chainState: CombinationCard[] = [];
const chainListeners = new Set<() => void>();
const readChain = () => chainState;
const watchChain = (listener: () => void) => { chainListeners.add(listener); return () => { chainListeners.delete(listener); }; };
function changeChain(update: (scratch: { cards: CombinationCard[] }) => void) {
  const scratch = { cards: structuredClone(chainState) };
  update(scratch);
  chainState = scratch.cards;
  for (const listener of chainListeners) listener();
}
const useChain = () => useSyncExternalStore(watchChain, readChain, readChain);

const two = (index: number) => String(index + 1).padStart(2, "0");
const valueText = (param: CalcParam, value: number | null) => (value === null ? "—" : `${numberText(value)}${param === "hp" ? "" : ` ${calcParamUnits[param]}`}`);

export type CalculatorProps = {
  draft: PortiaContent;
  changeDraft: (update: (next: PortiaContent) => void) => void;
  /** Makes an id for a new rule (the editor's own `makeId`). */
  newId: () => string;
};

export function CombinationCalculator({ draft, changeDraft, newId }: CalculatorProps) {
  const [view, setView] = useState<"calc" | "rules">("calc");
  const rules = draft.combinationRules ?? [];
  const choices = calculatorChoices(draft.viruses);
  return <div className="mixer-app">
    <div className="mixer-app-head">
      <nav className="editor-tabs mixer-app-tabs" aria-label={calculatorCopy.tab}>
        {(["calc", "rules"] as const).map((id) => <button key={id} type="button" className={view === id ? "active" : ""} aria-current={view === id ? "true" : undefined} onClick={() => setView(id)}>
          {calculatorCopy.views[id]}{id === "rules" && <span className="tab-count">{rules.length}</span>}
        </button>)}
      </nav>
      <small className="mixer-app-only">{calculatorCopy.only}</small>
    </div>
    {view === "calc"
      ? <CalcRun draft={draft} choices={choices} rules={rules} onWriteRule={() => { const id = newId(); changeDraft((next) => { addRule(next, id, chainEntriesOf(chainState)); }); setView("rules"); }} />
      : <RulesTable rules={rules} choices={choices} changeDraft={changeDraft} onAdd={() => { const id = newId(); changeDraft((next) => { addRule(next, id); }); }} />}
  </div>;
}

/* ---------------------------------------------------------------- РАСЧЁТ */

function CalcRun({ draft, choices, rules, onWriteRule }: { draft: PortiaContent; choices: CombinationChoice[]; rules: readonly CombinationRule[]; onWriteRule: () => void }) {
  const cards = useChain();
  const shown = cards.length ? cards : [{ entries: [] }];
  const { calc, branches, cut } = calculateWithRules(cards, calcLookup(draft.viruses), rules);
  const filled = calc.total > 0;
  return <div className="mixer-run">
    <section className="mixer-chain" aria-label={calculatorCopy.chain}>
      <div className="mixer-chain-head"><span className="mixer-kicker">{calculatorCopy.chain}</span>
        {filled && <button type="button" className="mixer-button is-quiet" onClick={() => changeChain((scratch) => { scratch.cards = []; })}>{calculatorCopy.clear}</button>}
      </div>
      <ol className="mixer-chain-cards">
        {shown.map((card, index) => <li key={index} className="mixer-chain-card">
          <span className="mixer-chain-card-head">
            <span>{calculatorCopy.card(two(index))}</span>
            {cards.length > 1 && <button type="button" className="mixer-x" aria-label={`${calculatorCopy.removeCard}: ${two(index)}`} title={calculatorCopy.removeCard} onClick={() => changeChain((scratch) => { removeCombinationCard(scratch, index); })}><span aria-hidden="true">×</span></button>}
          </span>
          {card.entries.map((entry, at) => <span key={at} className="mixer-chain-entry">
            <VirusPicker value={combinationEntryLabel(entry.name, entry.mutation)} source={entry.source} choices={choices} onPick={(choice) => changeChain((scratch) => { setCardEntry(scratch, index, at, { choice }); })} />
            <CountInput value={entry.count} max={Math.max(1, cardRoom(card, at))} onChange={(count) => changeChain((scratch) => { setCardEntry(scratch, index, at, { count }); })} />
            <button type="button" className="mixer-x" aria-label={`${calculatorCopy.removeEntry}: ${entry.name}`} title={calculatorCopy.removeEntry} onClick={() => changeChain((scratch) => { removeCardEntry(scratch, index, at); })}><span aria-hidden="true">×</span></button>
          </span>)}
          {card.entries.length < MAX_CARD_ENTRIES && cardRoom(card) > 0 && <VirusPicker value="" adding={calculatorCopy.addVirus} addingLabel={calculatorCopy.addVirusLabel(two(index))} choices={choices} onPick={(choice) => changeChain((scratch) => { addCardEntry(scratch, index, choice); })} />}
          {/* What this card takes away from the next one — the same rule as on a card of a combination. */}
          {index < shown.length - 1 && <span className="calc-chips mixer-chain-resets" role="group" aria-label={calculatorCopy.resets(two(index), two(index + 1))}>
            <small>{calculatorCopy.resets(two(index), two(index + 1))}</small>
            {CALC_RESETS.map((reset) => <button key={reset} type="button" className="calc-chip" aria-pressed={!!card.resets?.includes(reset)}
              onClick={() => changeChain((scratch) => { const target = scratch.cards[index]; if (!target) return; const list = new Set(target.resets ?? []); if (list.has(reset)) list.delete(reset); else list.add(reset); if (list.size) target.resets = CALC_RESETS.filter((one) => list.has(one)); else delete target.resets; })}>{calcResetLabels[reset]}</button>)}
          </span>}
        </li>)}
        {shown.length < MAX_COMBINATION_CARDS && <li className="mixer-chain-card is-add">
          {/* The first card is drawn before it exists; «+ КАРТА» makes it real and adds the next one after it. */}
          <button type="button" className="combo-slot-add" onClick={() => changeChain((scratch) => { if (!scratch.cards.length) scratch.cards.push({ entries: [] }); if (scratch.cards.length < MAX_COMBINATION_CARDS) scratch.cards.push({ entries: [] }); })}>{calculatorCopy.addCard}</button>
        </li>}
      </ol>
    </section>

    {!filled ? <p className="mixer-empty">{calculatorCopy.emptyChain}</p> : <section className="mixer-answer">
      <div className="mixer-kicker">{calculatorCopy.numbers}</div>
      <div className="mixer-numbers">
        {CALC_PARAMS.map((param) => { const stat = calc.stats[param]; return <div key={param} className="mixer-number">
          <small>{calcParamLabels[param]}</small>
          <strong>{stat ? (stat.min === stat.max ? valueText(param, stat.min) : `${numberText(stat.min)}–${valueText(param, stat.max)}`) : "—"}</strong>
          {stat && <span>{stat.from}</span>}
        </div>; })}
      </div>

      <div className="mixer-kicker">{calculatorCopy.outcomes}</div>
      {branches.length === 0
        ? <p className="mixer-norule"><span>{calculatorCopy.noRule}</span><button type="button" className="mixer-button" onClick={onWriteRule}>{calculatorCopy.writeRule}</button></p>
        : <ol className="mixer-branches">{branches.map((branch, index) => <Branch key={index} branch={branch} chain={calc.base} />)}</ol>}
      {cut && <p className="mixer-note">{calculatorCopy.cut}</p>}

      {calc.abilities.length > 0 && <>
        <div className="mixer-kicker">{calculatorCopy.abilities}</div>
        <ul className="mixer-abilities">{calc.abilities.map((ability) => <li key={ability.name}><b>{ability.name}</b><span>{ability.from}</span></li>)}</ul>
      </>}
      {calc.notes.length > 0 && <>
        <div className="mixer-kicker">{calculatorCopy.notes}</div>
        <ul className="mixer-notes">{calc.notes.map((line) => <li key={line}>{line}</li>)}</ul>
      </>}
    </section>}
  </div>;
}

/** One branch: its chance (1/N, counted), the numbers it changes against the chain's, the host's death, the abilities it adds and its steps. */
function Branch({ branch, chain }: { branch: RuleBranch; chain: Record<CalcParam, number | null> }) {
  const changed = CALC_PARAMS.filter((param) => branch.stats[param] !== chain[param]);
  return <li className="mixer-branch">
    <span className="mixer-branch-chance">{branch.chanceText}</span>
    <span className="mixer-branch-body">
      <strong>{branch.outcome || branch.rules.join(" · ")}</strong>
      {changed.length > 0 && <span className="mixer-branch-numbers">{changed.map((param) => <span key={param}>{calcParamLabels[param]} {valueText(param, branch.stats[param])}</span>)}</span>}
      {branch.deaths.map((item, at) => <span key={at} className="mixer-branch-death">{calculatorCopy.death(item.death.chance, item.death.afterMinutes)}{item.death.note ? ` · ${item.death.note}` : ""}</span>)}
      {branch.abilities.length > 0 && <span className="mixer-branch-abilities">+ {branch.abilities.join(", ")}</span>}
      {branch.notes.map((note) => <small key={note} className="mixer-branch-note">{note}</small>)}
      {branch.steps.length > 0 && <details className="mixer-steps">
        <summary>{calculatorCopy.steps}</summary>
        <ul>{branch.steps.map((step, at) => <li key={at}><b>{calcParamLabels[step.param]}</b> {calculatorCopy.stepText(step.from, step.kind, step.value, step.to)}<small> · {step.rule}{step.strength !== 1 ? ` · ${calculatorCopy.strength.toLowerCase()} ${step.strength}` : ""}</small></li>)}</ul>
      </details>}
    </span>
  </li>;
}

/** The count of an entry: typed freely, written while it is a whole number 1..max, put back when left empty. */
function CountInput({ value, max, onChange, label = calculatorCopy.count }: { value: number; max: number; onChange: (count: number) => void; label?: string }) {
  const [typed, setTyped] = useState<string | null>(null);
  return <label className="mixer-count"><span aria-hidden="true">×</span><span className="sr-only">{label}</span>
    <input type="number" inputMode="numeric" min={1} max={max} step={1} value={typed ?? String(value)}
      onChange={(event) => { const text = event.target.value; setTyped(text); const count = Number(text); if (Number.isInteger(count) && count >= 1 && count <= max && count !== value) onChange(count); }}
      onBlur={() => setTyped(null)} />
  </label>;
}

/* ---------------------------------------------------------------- ПРАВИЛА */

function RulesTable({ rules, choices, changeDraft, onAdd }: { rules: readonly CombinationRule[]; choices: CombinationChoice[]; changeDraft: CalculatorProps["changeDraft"]; onAdd: () => void }) {
  return <div className="mixer-rules">
    <div className="mixer-rules-head"><button type="button" className="mixer-button" onClick={onAdd}>{calculatorCopy.addRule}</button></div>
    {rules.length === 0 && <p className="mixer-empty">{calculatorCopy.rulesEmpty}</p>}
    {rules.map((rule, index) => <RuleCard key={rule.id} rule={rule} number={two(index)} choices={choices}
      change={(update) => changeDraft((next) => { const target = findRule(next, rule.id); if (target) update(target); })}
      remove={() => changeDraft((next) => { removeRule(next, rule.id); })} />)}
  </div>;
}

function RuleCard({ rule, number, choices, change, remove }: { rule: CombinationRule; number: string; choices: CombinationChoice[]; change: (update: (rule: CombinationRule) => void) => void; remove: () => void }) {
  const problem = ruleProblem(rule);
  const chances = rule.outcomes.map((_, at) => chanceText(rule.outcomes, at));
  return <article className="mixer-rule">
    <header className="mixer-rule-head">
      <span className="mixer-kicker">{calculatorCopy.rule(number)}</span>
      <TextInput className="mixer-rule-title" value={rule.title ?? ""} label={calculatorCopy.ruleTitle} placeholder={rule.parts.map((part) => combinationEntryLabel(part.name, part.mutation)).join(" + ") || calculatorCopy.ruleTitle}
        onCommit={(text) => change((target) => { if (text) target.title = text; else delete target.title; })} />
      <label className="mixer-check"><input type="checkbox" checked={!!rule.ordered} onChange={(event) => change((target) => { if (event.target.checked) target.ordered = true; else delete target.ordered; })} />{calculatorCopy.ordered}</label>
      <button type="button" className="mixer-x" aria-label={`${calculatorCopy.removeRule}: ${number}`} title={calculatorCopy.removeRule} onClick={remove}><span aria-hidden="true">×</span></button>
    </header>
    {problem && <p className="mixer-rule-problem" role="status">{calculatorCopy.problems[problem]}</p>}

    <div className="mixer-rule-row">
      <span className="mixer-rule-label">{calculatorCopy.when}</span>
      <span className="mixer-rule-parts">
        {rule.parts.map((part, at) => <span key={at} className="mixer-chain-entry">
          {at > 0 && <span className="mixer-plus" aria-hidden="true">+</span>}
          <VirusPicker value={combinationEntryLabel(part.name, part.mutation)} source={choices.find((choice) => choice.name === part.name)?.source} choices={choices}
            onPick={(choice) => change((target) => { setRulePart(target, at, { name: choice.name, mutation: choice.mutation ?? null }); })} />
          <CountInput value={part.count ?? 1} max={MAX_COMBINATION_COUNT} onChange={(count) => change((target) => { setRulePart(target, at, { count }); })} />
          <button type="button" className="mixer-x" aria-label={`${calculatorCopy.removePart}: ${part.name}`} title={calculatorCopy.removePart} onClick={() => change((target) => { removeRulePart(target, at); })}><span aria-hidden="true">×</span></button>
        </span>)}
        {rule.parts.length < MAX_RULE_PARTS && <VirusPicker value="" adding={calculatorCopy.addPart} addingLabel={calculatorCopy.addPartLabel} choices={choices} onPick={(choice) => change((target) => { addRulePart(target, { name: choice.name, ...(choice.mutation ? { mutation: choice.mutation } : {}) }); })} />}
      </span>
    </div>

    <div className="mixer-rule-row is-then">
      <span className="mixer-rule-label">{calculatorCopy.then}</span>
      <ol className="mixer-outcomes">
        {rule.outcomes.map((outcome, at) => <OutcomeRow key={at} outcome={outcome} number={two(at)} chance={chances[at]} canAdd={rule.outcomes.length < MAX_RULE_OUTCOMES}
          change={(update) => change((target) => { const own = target.outcomes[at]; if (own) update(own); })}
          duplicate={() => change((target) => { duplicateRuleOutcome(target, at); })}
          remove={() => change((target) => { removeRuleOutcome(target, at); })} />)}
      </ol>
      {rule.outcomes.length < MAX_RULE_OUTCOMES && <button type="button" className="mixer-button is-quiet" onClick={() => change((target) => { addRuleOutcome(target); })}>{calculatorCopy.addOutcome}</button>}
    </div>

    <TextInput className="mixer-rule-note" value={rule.note ?? ""} label={calculatorCopy.note} placeholder={calculatorCopy.note} onCommit={(text) => change((target) => { if (text) target.note = text; else delete target.note; })} />
  </article>;
}

function OutcomeRow({ outcome, number, chance, canAdd, change, duplicate, remove }: {
  outcome: RuleOutcome; number: string; chance: string; canAdd: boolean;
  change: (update: (outcome: RuleOutcome) => void) => void; duplicate: () => void; remove: () => void;
}) {
  return <li className="mixer-outcome">
    <span className="mixer-outcome-head">
      <span className="mixer-outcome-number">{number}</span>
      <TextInput className="mixer-outcome-name" value={outcome.name} label={calculatorCopy.outcomeName} placeholder={calculatorCopy.outcomeName} onCommit={(text) => change((own) => { own.name = text; })} />
      <span className="mixer-outcome-chance" title={calculatorCopy.then}>{chance}</span>
      {canAdd && <button type="button" className="mixer-button is-quiet" onClick={duplicate}>{calculatorCopy.duplicate}</button>}
      <button type="button" className="mixer-x" aria-label={`${calculatorCopy.removeOutcome}: ${number}`} title={calculatorCopy.removeOutcome} onClick={remove}><span aria-hidden="true">×</span></button>
    </span>
    <span className="mixer-actions">
      {outcome.actions.map((action, at) => <span key={at} className="mixer-action">
        <select aria-label={calculatorCopy.param} value={action.param} onChange={(event) => change((own) => { setRuleAction(own, at, { param: event.target.value as CalcParam }); })}>
          {CALC_PARAMS.map((param) => <option key={param} value={param}>{calcParamLabels[param]}</option>)}
        </select>
        <select aria-label={calculatorCopy.kind} value={action.kind} onChange={(event) => change((own) => { setRuleAction(own, at, { kind: event.target.value as RuleActionKind }); })}>
          {RULE_ACTION_KINDS.map((kind) => <option key={kind} value={kind}>{ruleActionLabels[kind]}</option>)}
        </select>
        <NumberInput label={calculatorCopy.value} value={action.value} onCommit={(value) => change((own) => { if (value !== null) setRuleAction(own, at, { value }); })} />
        <NumberInput label={calculatorCopy.strength} value={action.strength ?? 1} small onCommit={(value) => change((own) => { setRuleAction(own, at, { strength: value === null ? undefined : Math.max(0, Math.round(value)) }); })} />
        <button type="button" className="mixer-x" aria-label={calculatorCopy.removeAction} title={calculatorCopy.removeAction} onClick={() => change((own) => { removeRuleAction(own, at); })}><span aria-hidden="true">×</span></button>
      </span>)}
      {outcome.actions.length < MAX_RULE_ACTIONS && <button type="button" className="mixer-button is-quiet" onClick={() => change((own) => { addRuleAction(own); })}>{calculatorCopy.addAction}</button>}
    </span>
    <span className="mixer-outcome-more">
      <NumberInput label={calculatorCopy.deathChance} value={outcome.death?.chance ?? null} onCommit={(value) => change((own) => { setOutcomeDeath(own, value === null ? null : { chance: Math.min(100, Math.max(0, value)) }); })} />
      <NumberInput label={calculatorCopy.deathMinutes} value={outcome.death?.afterMinutes ?? null} onCommit={(value) => change((own) => { if (own.death) setOutcomeDeath(own, { afterMinutes: value === null ? undefined : Math.max(0, value) }); })} />
      <TextInput className="mixer-outcome-abilities" value={(outcome.abilities ?? []).join(", ")} label={calculatorCopy.abilityList} placeholder={calculatorCopy.abilityList} onCommit={(text) => change((own) => { setOutcomeAbilities(own, text); })} />
    </span>
  </li>;
}

/** A text field that writes the draft when it is left or Enter is pressed — one undo step per edit, not per letter. */
function TextInput({ value, label, placeholder, className, onCommit }: { value: string; label: string; placeholder: string; className?: string; onCommit: (text: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const commit = () => { if (typed !== null) { const text = typed.replace(/\s+/g, " ").trim(); if (text !== value) onCommit(text); setTyped(null); } };
  return <input className={`mixer-text${className ? ` ${className}` : ""}`} value={typed ?? value} aria-label={label} placeholder={placeholder}
    onChange={(event) => setTyped(event.target.value)} onBlur={commit} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } }} />;
}

/** A number field written on leave or Enter; empty is «no number» (null). */
function NumberInput({ value, label, small, onCommit }: { value: number | null; label: string; small?: boolean; onCommit: (value: number | null) => void }) {
  const id = useId();
  const [typed, setTyped] = useState<string | null>(null);
  const commit = () => {
    if (typed === null) return;
    const text = typed.trim().replace(",", ".");
    const number = text === "" ? null : Number(text);
    if (number === null || Number.isFinite(number)) { if (number !== value) onCommit(number); }
    setTyped(null);
  };
  return <label className={`mixer-num${small ? " is-small" : ""}`} htmlFor={id}><small>{label}</small>
    <input id={id} type="text" inputMode="decimal" value={typed ?? (value === null ? "" : String(value).replace(".", ","))}
      onChange={(event) => setTyped(event.target.value)} onBlur={commit} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } }} />
  </label>;
}
