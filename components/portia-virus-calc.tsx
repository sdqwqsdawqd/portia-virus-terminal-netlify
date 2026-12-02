"use client";

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { levelCopy } from "@/lib/level-copy";

// The five levels as digits. The list is written here, not imported: this file belongs to the visitor's card family, which never reaches an
// editor access module (lib/access-foundation.test.ts); lib/virus-calc.ts holds the type and the clamping.
const LEVEL_DIGITS = [1, 2, 3, 4, 5] as const;
import { calcCopy, unitOf, type CalcNotes } from "@/components/portia-virus-calc-panel";
export { calcCopy };
import { MUTATION_KINDS, mutationKindLabels, type Mutation, type MutationTrigger } from "@/lib/portia-content";
import {
  CALC_CATEGORIES, CALC_PARAMS, calcCategoryLabels, calcLevelOf, calcParamLabels, calcShows, emptyVirusCalc, MAX_CALC_ABILITIES, MAX_CALC_VARIANTS,
  MAX_HP, MAX_STUDS, normalizeVirusCalc, countOf, paramValue, percent, tenths, MAX_SECONDS, type CalcCategory, type CalcParam, type VirusCalc,
} from "@/lib/virus-calc";
import { TRANSMISSION_ROUTES } from "@/lib/transmission-routes";
import { CONTAGION_WAYS, normalizeContagionWays } from "@/lib/contagion-ways";

// Owner 2026-11-30 (round 5, «уродливо выглядят … сделай интерфейс намного удобнее»): the editor's form of «Данные для расчёта» in the place of the
// visitor's panel, built like it — five plates, each a list of variants (a number and an optional label, smallest first) with a field that adds the next
// one on Enter; the abilities as cards; the risks in one row. Every change is one undo step of the editor and goes through the normalizer, so the draft
// holds only what the server keeps (the variants are sorted at once).
// Owner 2026-12-02 (round 9): the head is the row «Что показывать» — a chip per category, pressed in when the record shows it, and beside each shown
// category its own level. What the virus does to the next card left for the card of the combination.

/**
 * Owner 2026-12-02 (round 12, «при нажатии появится в отдельном окне… в полный экран, где будет подробнее всё рассказываться»): the numbers are no
 * longer spread over the page of the editor. A button opens them in a window that fills the screen; the words of the dossier stay where they are.
 * A modal in the top layer, marked as a floating layer so a press inside it does not close the live popover it was opened from (as the framing
 * dialog of D-66 does).
 */
export function CalcWindow({ title, subtitle, filled, children }: { title: string; subtitle?: string; filled: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const attach = (node: HTMLDialogElement | null) => {
    dialogRef.current = node;
    if (node && !node.open) node.showModal();
  };
  return <>
    <button type="button" className="secondary-control calc-open" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      {title}{filled ? "" : ` · ${calcCopy.windowEmpty}`} <span aria-hidden="true">▸</span>
    </button>
    {open && createPortal(<dialog ref={attach} className="portia-dialog calc-window" data-floating-layer="" aria-modal="true" aria-label={title}
      onCancel={(event) => { event.preventDefault(); setOpen(false); }}
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setOpen(false); } }}>
      <div>
        <div className="calc-window-head">
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
          <button type="button" className="secondary-control calc-window-close" onClick={() => setOpen(false)}>{calcCopy.windowClose}</button>
        </div>
        <div className="calc-window-body">{children}</div>
      </div>
    </dialog>, document.body)}
  </>;
}

/** A number typed freely and written on leaving the field (or Enter), through `clean`; empty is no value. */
function NumberField({ value, label, unit, clean, onCommit }: { value: number | null; label: string; unit?: string; clean: (raw: string) => number | null; onCommit: (value: number | null) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const commit = () => {
    if (typed === null) return;
    const next = typed.trim() === "" ? null : clean(typed);
    setTyped(null);
    if (next !== value) onCommit(next);
  };
  return <label className="calc-number">
    <input inputMode="decimal" value={typed ?? (value === null ? "" : String(value).replace(".", ","))} placeholder="—" aria-label={label}
      onChange={(event) => setTyped(event.target.value)} onBlur={commit} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } }} />
    {unit && <span className="calc-unit" aria-hidden="true">{unit}</span>}
  </label>;
}

/** A text written on leaving the field. */
function TextField({ value, label, placeholder, multiline = false, className = "", onCommit }: { value: string; label: string; placeholder?: string; multiline?: boolean; className?: string; onCommit: (value: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const commit = () => { if (typed === null) return; const next = typed.trim(); setTyped(null); if (next !== value) onCommit(next); };
  const props = { className: `calc-text ${className}`, value: typed ?? value, placeholder: placeholder ?? label, "aria-label": label, onBlur: commit };
  return multiline
    ? <textarea {...props} rows={2} onChange={(event) => setTyped(event.target.value)} />
    : <input {...props} onChange={(event) => setTyped(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } }} />;
}

/** The field under a plate's variants: a number (and a label) added on Enter; the list sorts itself. */
function VariantAdder({ param, onAdd }: { param: CalcParam; onAdd: (value: number, label: string) => void }) {
  const [number, setNumber] = useState("");
  const [label, setLabel] = useState("");
  const add = () => { const value = paramValue(param, number); if (value === null) return; onAdd(value, label.trim()); setNumber(""); setLabel(""); };
  const keys = (event: KeyboardEvent) => { if (event.key === "Enter") { event.preventDefault(); add(); } };
  return <div className="calc-variant-add">
    <input inputMode="decimal" value={number} placeholder={calcCopy.variantAdd} aria-label={`${calcParamLabels[param]}: ${calcCopy.variantAdd}`} onChange={(event) => setNumber(event.target.value)} onKeyDown={keys} />
    <input value={label} placeholder={calcCopy.variantLabel} aria-label={`${calcParamLabels[param]}: ${calcCopy.variantLabel}`} onChange={(event) => setLabel(event.target.value)} onKeyDown={keys} />
    <button type="button" className="calc-icon-button" aria-label={`${calcParamLabels[param]}: добавить`} title="Добавить" disabled={paramValue(param, number) === null} onClick={add}><span aria-hidden="true">+</span></button>
  </div>;
}

export function VirusCalcEditor({ calc, notes, recordId, recordLevel, onChange }: { calc: VirusCalc | undefined; notes?: CalcNotes; recordId: string; recordLevel: unknown; onChange: (next: VirusCalc | undefined) => void }) {
  const value = calc ?? emptyVirusCalc();
  const write = (update: (draft: VirusCalc) => void) => {
    const draft = structuredClone(value);
    update(draft);
    onChange(normalizeVirusCalc(draft));
  };
  const seconds = (raw: string) => tenths(raw, MAX_SECONDS);
  const shows = (category: CalcCategory) => calcShows(value, category);
  // Owner 2026-12-02 (round 11): a chip writes the whole list the record shows, so the default three are the default only until they are touched.
  const toggleCategory = (category: CalcCategory) => write((draft) => {
    const current = CALC_CATEGORIES.filter((item) => calcShows(draft, item));
    draft.shown = current.includes(category) ? current.filter((item) => item !== category) : CALC_CATEGORIES.filter((item) => current.includes(item) || item === category);
  });
  // Owner 2026-12-02 (round 12, «уменьшить кнопку "Видят все" и просто нажать 1, 2, 3…»): beside a heading the level is five small digits, the
  // open one marked; the full «ВИДЯТ ВСЕ ▾» control stays everywhere else in the editor.
  const levelPicker = (category: CalcCategory) => {
    const min = calcLevelOf({}, category, recordLevel);
    const now = calcLevelOf(value, category, recordLevel);
    return <span className="calc-level-digits" role="group" aria-label={`${calcCopy.levelOf(calcCategoryLabels[category])}: ${now}`}>
      {LEVEL_DIGITS.map((level) => <button key={level} type="button" className="calc-level-digit" aria-pressed={level === now} disabled={level < min}
        title={levelCopy.pickerSummary(level)} aria-label={levelCopy.pickerSummary(level)}
        onClick={() => write((draft) => { draft.levels = { ...draft.levels, [category]: level }; })}>{level}</button>)}
    </span>;
  };
  const remove = (label: string, action: () => void) => <button type="button" className="calc-icon-button is-remove" aria-label={`${calcCopy.remove}: ${label}`} title={calcCopy.remove} onClick={action}><span aria-hidden="true">×</span></button>;
  return <div className="calc-panel is-edit">
    <div className="calc-panel-head">
      <span>{calcCopy.title}</span>
      {/* Owner 2026-12-02 (round 9): the record keeps only the categories it needs — a press leaves one out or brings it back. */}
      <span className="calc-shown" role="group" aria-label={calcCopy.shownCategories}>
        <small>{calcCopy.shownCategories}</small>
        {CALC_CATEGORIES.map((category) => <button key={category} type="button" className="calc-chip" aria-pressed={shows(category)} onClick={() => toggleCategory(category)}>{calcCategoryLabels[category]}</button>)}
      </span>
    </div>
    <div className="calc-tiles">
      {CALC_PARAMS.filter(shows).map((param) => <section key={param} className="calc-tile is-edit">
        <h4>{calcParamLabels[param]}{unitOf(param) && <small> {unitOf(param)}</small>}<span className="calc-level" title={calcCopy.levelOf(calcParamLabels[param])}>{levelPicker(param)}</span></h4>
        {value.stats[param].length > 0 && <ul className="calc-variant-rows">{value.stats[param].map((variant, index) => <li key={`${variant.value}:${variant.label}`}>
          <NumberField value={variant.value} label={`${calcParamLabels[param]} ${index + 1}`} clean={(raw) => paramValue(param, raw)} onCommit={(next) => write((draft) => { if (next === null) draft.stats[param].splice(index, 1); else draft.stats[param][index].value = next; })} />
          <TextField value={variant.label} label={`${calcParamLabels[param]} ${index + 1}: ${calcCopy.variantLabel}`} placeholder={calcCopy.variantLabel} onCommit={(text) => write((draft) => { draft.stats[param][index].label = text; })} />
          {remove(`${calcParamLabels[param]} ${variant.value}`, () => write((draft) => { draft.stats[param].splice(index, 1); }))}
        </li>)}</ul>}
        {value.stats[param].length < MAX_CALC_VARIANTS && <VariantAdder param={param} onAdd={(number, label) => write((draft) => { draft.stats[param].push({ value: number, label }); })} />}
        {/* Owner 2026-12-02 (round 8): the words of PPU are written here, under their own number — one block, nothing in two places. */}
        {param === "hp" && notes?.hp !== undefined && <div className="calc-note">{notes.hp}</div>}
        {param === "speed" && notes?.speed !== undefined && <div className="calc-note">{notes.speed}</div>}
      </section>)}
    </div>
    {shows("abilities") && <section className="calc-block">
      <h4>{calcCopy.abilities}<span className="calc-level" title={calcCopy.levelOf(calcCopy.abilities)}>{levelPicker("abilities")}</span></h4>
      {notes?.abilities !== undefined && <div className="calc-note">{notes.abilities}</div>}
      <ul className="calc-abilities is-edit">
        {value.abilities.map((ability, index) => <li key={index}>
          <div className="calc-ability-head">
            <TextField className="is-name" value={ability.name} label={calcCopy.abilityName} onCommit={(text) => write((draft) => { if (text) draft.abilities[index].name = text; else draft.abilities.splice(index, 1); })} />
            {remove(ability.name, () => write((draft) => { draft.abilities.splice(index, 1); }))}
          </div>
          <div className="calc-ability-times">
            <span>{calcCopy.cooldown}</span><NumberField value={ability.cooldown} label={`${calcCopy.cooldown}: ${ability.name}`} unit={calcCopy.seconds} clean={seconds} onCommit={(next) => write((draft) => { draft.abilities[index].cooldown = next; })} />
            <span>{calcCopy.duration}</span><NumberField value={ability.duration} label={`${calcCopy.duration}: ${ability.name}`} unit={calcCopy.seconds} clean={seconds} onCommit={(next) => write((draft) => { draft.abilities[index].duration = next; })} />
            {/* Owner 2026-12-02 (round 9): the damage an ability deals is written on the ability itself. */}
            <span>{calcCopy.damage}</span><NumberField value={ability.damage} label={`${calcCopy.damage}: ${ability.name}`} clean={(raw) => tenths(raw, MAX_HP)} onCommit={(next) => write((draft) => { draft.abilities[index].damage = next; })} />
          </div>
          <TextField multiline value={ability.description} label={`${calcCopy.abilityDescription}: ${ability.name}`} placeholder={calcCopy.abilityDescription} onCommit={(text) => write((draft) => { draft.abilities[index].description = text; })} />
          {/* Owner 2026-12-02 (round 13): how this ability spreads the virus — one standard list, one press each; «до» is how far it carries. */}
          <div className="calc-chips" role="group" aria-label={`${calcCopy.abilityWays}: ${ability.name}`}>
            {CONTAGION_WAYS.map((way) => <button key={way.name} type="button" className="calc-chip" title={way.description} aria-pressed={!!ability.ways?.includes(way.name)}
              onClick={() => write((draft) => {
                const current = draft.abilities[index].ways ?? [];
                const next = normalizeContagionWays(current.includes(way.name) ? current.filter((name) => name !== way.name) : [...current, way.name]);
                if (next.length) draft.abilities[index].ways = next; else { delete draft.abilities[index].ways; delete draft.abilities[index].reach; }
              })}>{way.name}</button>)}
          </div>
          {!!ability.ways?.length && <div className="calc-risk-row">
            <span>{calcCopy.reach}</span><NumberField value={ability.reach ?? null} label={`${calcCopy.abilityWays}: ${calcCopy.reach}`} unit={calcCopy.studs} clean={(raw) => tenths(raw, MAX_STUDS)} onCommit={(next) => write((draft) => { draft.abilities[index].reach = next; })} />
          </div>}
        </li>)}
        {value.abilities.length < MAX_CALC_ABILITIES && <li className="calc-ability-add"><AbilityAdder onAdd={(name) => write((draft) => { draft.abilities.push({ name, cooldown: null, duration: null, damage: null, description: "" }); })} /></li>}
      </ul>
    </section>}
    {(shows("infection") || shows("death")) && <section className="calc-block">
      <h4>{calcCopy.risks}</h4>
      <div className="calc-risk-grid">
        {shows("infection") && <div className="calc-risk">
          <span className="calc-risk-title">{calcCopy.infection}<span className="calc-level" title={calcCopy.levelOf(calcCopy.infection)}>{levelPicker("infection")}</span></span>
          {/* Owner 2026-12-02 (round 12): does it infect those around at all, by which routes, and from how far — no percent. */}
          <div className="calc-chips" role="group" aria-label={calcCopy.infection}>
            <button type="button" className="calc-chip" aria-pressed={value.infects === "yes"} onClick={() => write((draft) => { if (draft.infects === "yes") delete draft.infects; else draft.infects = "yes"; })}>{calcCopy.infectsYes}</button>
            <button type="button" className="calc-chip" aria-pressed={value.infects === "no"} onClick={() => write((draft) => { if (draft.infects === "no") delete draft.infects; else { draft.infects = "no"; delete draft.infectionRoutes; draft.infectionReach = null; } })}>{calcCopy.infectsNo}</button>
          </div>
          {value.infects !== "no" && <div className="calc-risk-row">
            <span>{calcCopy.reach}</span><NumberField value={value.infectionReach} label={`${calcCopy.infection}: ${calcCopy.reach}`} unit={calcCopy.studs} clean={(raw) => tenths(raw, MAX_STUDS)} onCommit={(next) => write((draft) => { draft.infectionReach = next; })} />
          </div>}
          {/* Owner 2026-12-02 (round 11): «ставь именно способы самих этих заражений» — the six routes of the classification, one press each. */}
          {value.infects !== "no" && <div className="calc-chips" role="group" aria-label={calcCopy.infectionWays}>
            {TRANSMISSION_ROUTES.map((route) => <button key={route.name} type="button" className="calc-chip" aria-pressed={!!value.infectionRoutes?.includes(route.name)}
              onClick={() => write((draft) => {
                const list = draft.infectionRoutes ?? [];
                const next = list.includes(route.name) ? list.filter((name) => name !== route.name) : [...list, route.name];
                if (next.length) draft.infectionRoutes = next; else delete draft.infectionRoutes;
              })}>{route.name}</button>)}
          </div>}
        </div>}
        {shows("death") && <div className="calc-risk">
          <span className="calc-risk-title">{calcCopy.death}<span className="calc-level" title={calcCopy.levelOf(calcCopy.death)}>{levelPicker("death")}</span></span>
          <div className="calc-risk-row">
            <span>шанс</span><NumberField value={value.hostDeath.chance} label={`${calcCopy.death}: шанс`} unit="%" clean={(raw) => percent(raw)} onCommit={(next) => write((draft) => { draft.hostDeath.chance = next; })} />
            <span>от</span><NumberField value={value.hostDeath.threshold} label={`${calcCopy.death}: от количества`} unit="шт." clean={(raw) => countOf(raw)} onCommit={(next) => write((draft) => { draft.hostDeath.threshold = next; })} />
            <span>через</span><NumberField value={value.hostDeath.delay} label={`${calcCopy.death}: через сколько секунд`} unit={calcCopy.seconds} clean={seconds} onCommit={(next) => write((draft) => { draft.hostDeath.delay = next; })} />
          </div>
          <TextField value={value.hostDeath.note} label={calcCopy.deathNote} onCommit={(text) => write((draft) => { draft.hostDeath.note = text; })} />
        </div>}
      </div>
    </section>}
  </div>;
}

/**
 * Owner 2026-12-02 (round 10): the form of one variation under its description — its danger in chips, when it appears, and the same «Данные для
 * расчёта» the virus has (its own categories and its own levels). «Дублировать» is the way eight near-identical variations get written: copy, then
 * change the one number that differs.
 */
export function MutationCalcEditor({ mutation, recordId, recordLevel, dangers, onChange, onDuplicate }: {
  mutation: Mutation;
  recordId: string;
  recordLevel: unknown;
  dangers: readonly string[];
  onChange: (update: (draft: Mutation) => void) => void;
  onDuplicate: () => void;
}) {
  const trigger = mutation.trigger ?? { chance: null, note: "" };
  const writeTrigger = (update: (draft: MutationTrigger) => void) => onChange((draft) => {
    const next = { ...(draft.trigger ?? { chance: null, note: "" }) };
    update(next);
    if (next.chance === null && !next.note) delete draft.trigger; else draft.trigger = next;
  });
  return <div className="mutation-calc">
    {/* Owner 2026-12-02 (round 12): one quiet line — what kind it is, how dangerous, with what chance — instead of three rows of plates. */}
    <div className="mutation-calc-row">
      <span className="calc-chips" role="group" aria-label={calcCopy.mutationKind}>
        {MUTATION_KINDS.map((kind) => <button key={kind} type="button" className="calc-chip" aria-pressed={(mutation.kind ?? "variation") === kind}
          onClick={() => onChange((draft) => { if (kind === "variation") delete draft.kind; else draft.kind = kind; })}>{mutationKindLabels[kind]}</button>)}
      </span>
      <span className="calc-chips" role="group" aria-label={calcCopy.mutationDanger}>
        {dangers.map((name) => <button key={name} type="button" className="calc-chip" aria-pressed={mutation.danger === name}
          onClick={() => onChange((draft) => { if (draft.danger === name) delete draft.danger; else draft.danger = name; })}>{name}</button>)}
      </span>
      <span className="mutation-chance">{calcCopy.mutationChance}<NumberField value={trigger.chance} label={`${calcCopy.mutationTrigger}: ${calcCopy.mutationChance}`} unit="%" clean={(raw) => percent(raw)} onCommit={(next) => writeTrigger((draft) => { draft.chance = next; })} /></span>
      <button type="button" className="secondary-control mutation-duplicate" onClick={onDuplicate}>{calcCopy.mutationDuplicate}</button>
    </div>
    <TextField value={trigger.note} label={`${calcCopy.mutationTrigger}: ${calcCopy.mutationNote}`} placeholder={calcCopy.mutationNote} onCommit={(text) => writeTrigger((draft) => { draft.note = text; })} />
    <CalcWindow title={calcCopy.window} subtitle={mutation.name} filled={!!mutation.calc}>
      <VirusCalcEditor calc={mutation.calc} recordId={recordId} recordLevel={recordLevel} onChange={(next) => onChange((draft) => { if (next) draft.calc = next; else delete draft.calc; })} />
    </CalcWindow>
  </div>;
}

/** Owner 2026-12-02 (round 10): «Вставить списком» — one line per variation, «1500 Крупный» or just a name; eight variations in one go. */
export function MutationPaste({ onAdd }: { onAdd: (rows: { name: string; hp: number | null }[]) => void }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const rows = typed.split("\n").map((line) => line.trim()).filter(Boolean).map((line) => {
    const match = /^([\d\s.,]+)\s+(.+)$/.exec(line);
    return match ? { name: match[2].trim(), hp: paramValue("hp", match[1]) } : { name: line, hp: null };
  });
  if (!open) return <button type="button" className="calc-add-card" onClick={() => setOpen(true)}>{calcCopy.mutationPaste}</button>;
  return <div className="mutation-paste">
    <textarea className="calc-text" rows={4} autoFocus value={typed} placeholder={calcCopy.mutationPasteHint} aria-label={calcCopy.mutationPaste} onChange={(event) => setTyped(event.target.value)}
      onKeyDown={(event) => { if (event.key === "Escape") { setTyped(""); setOpen(false); } }} />
    <div className="mutation-paste-tools">
      <button type="button" className="primary-control" disabled={!rows.length} onClick={() => { if (rows.length) onAdd(rows); setTyped(""); setOpen(false); }}>{calcCopy.mutationPasteAdd}{rows.length ? ` (${rows.length})` : ""}</button>
      <button type="button" className="secondary-control" onClick={() => { setTyped(""); setOpen(false); }}>{calcCopy.remove}</button>
    </div>
  </div>;
}

/** «+ СПОСОБНОСТЬ»: a press turns into a field for the name; Enter or leaving it adds the ability. */
function AbilityAdder({ onAdd }: { onAdd: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const done = () => { const name = typed.trim(); if (name) onAdd(name); setTyped(""); setOpen(false); };
  if (!open) return <button type="button" className="calc-add-card" onClick={() => setOpen(true)}>{calcCopy.abilityAdd}</button>;
  return <input className="calc-text is-name" autoFocus value={typed} placeholder={calcCopy.abilityName} aria-label={calcCopy.abilityName} onChange={(event) => setTyped(event.target.value)} onBlur={done}
    onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); done(); } if (event.key === "Escape") { setTyped(""); setOpen(false); } }} />;
}
