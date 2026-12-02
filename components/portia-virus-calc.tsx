"use client";

import { useState, type KeyboardEvent } from "react";
import { LevelPicker } from "@/components/portia-level-picker";
import { calcCopy, unitOf, type CalcNotes } from "@/components/portia-virus-calc-panel";
import {
  CALC_PARAMS, CALC_RESETS, calcLevels, calcParamLabels, calcResetLabels, emptyVirusCalc, MAX_CALC_ABILITIES, MAX_CALC_VARIANTS, normalizeVirusCalc,
  countOf, paramValue, percent, tenths, MAX_SECONDS, type CalcParam, type VirusCalc,
} from "@/lib/virus-calc";

// Owner 2026-11-30 (round 5, «уродливо выглядят … сделай интерфейс намного удобнее»): the editor's form of «Данные для расчёта» in the place of the
// visitor's panel, built like it — four plates, each a list of variants (a number and an optional label, smallest first) with a field that adds the next
// one on Enter; the abilities as cards; the risks in one row; what the virus does to the next card as switches. Every change is one undo step of the
// editor and goes through the normalizer, so the draft holds only what the server keeps (the variants are sorted at once).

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
  const levels = calcLevels(value, recordLevel);
  const seconds = (raw: string) => tenths(raw, MAX_SECONDS);
  const remove = (label: string, action: () => void) => <button type="button" className="calc-icon-button is-remove" aria-label={`${calcCopy.remove}: ${label}`} title={calcCopy.remove} onClick={action}><span aria-hidden="true">×</span></button>;
  return <div className="calc-panel is-edit">
    <div className="calc-panel-head">
      <span>{calcCopy.title}</span>
      <span className="calc-levels">
        <span className="calc-level"><small>{calcCopy.numbersLevel}</small><LevelPicker name={`calc-basic-${recordId}`} min={calcLevels({}, recordLevel).basic} value={levels.basic} onChange={(level) => write((draft) => { draft.basicLevel = level; if (draft.detailLevel !== undefined && draft.detailLevel < level) draft.detailLevel = level; })} /></span>
        <span className="calc-level"><small>{calcCopy.detailsLevel}</small><LevelPicker name={`calc-detail-${recordId}`} min={levels.basic} value={levels.detail} onChange={(level) => write((draft) => { draft.detailLevel = level; })} /></span>
      </span>
    </div>
    <div className="calc-tiles">
      {CALC_PARAMS.map((param) => <section key={param} className="calc-tile is-edit">
        <h4>{calcParamLabels[param]}{unitOf(param) && <small> {unitOf(param)}</small>}</h4>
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
    <section className="calc-block">
      <h4>{calcCopy.abilities}</h4>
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
          </div>
          <TextField multiline value={ability.description} label={`${calcCopy.abilityDescription}: ${ability.name}`} placeholder={calcCopy.abilityDescription} onCommit={(text) => write((draft) => { draft.abilities[index].description = text; })} />
        </li>)}
        {value.abilities.length < MAX_CALC_ABILITIES && <li className="calc-ability-add"><AbilityAdder onAdd={(name) => write((draft) => { draft.abilities.push({ name, cooldown: null, duration: null, description: "" }); })} /></li>}
      </ul>
    </section>
    <section className="calc-block">
      <h4>{calcCopy.risks}</h4>
      <div className="calc-risk-grid">
        <div className="calc-risk">
          <span className="calc-risk-title">{calcCopy.infection}</span>
          <NumberField value={value.infectionRisk} label={calcCopy.infection} unit="%" clean={(raw) => percent(raw)} onCommit={(next) => write((draft) => { draft.infectionRisk = next; })} />
        </div>
        <div className="calc-risk">
          <span className="calc-risk-title">{calcCopy.death}</span>
          <div className="calc-risk-row">
            <span>шанс</span><NumberField value={value.hostDeath.chance} label={`${calcCopy.death}: шанс`} unit="%" clean={(raw) => percent(raw)} onCommit={(next) => write((draft) => { draft.hostDeath.chance = next; })} />
            <span>от</span><NumberField value={value.hostDeath.threshold} label={`${calcCopy.death}: от количества`} unit="шт." clean={(raw) => countOf(raw)} onCommit={(next) => write((draft) => { draft.hostDeath.threshold = next; })} />
            <span>через</span><NumberField value={value.hostDeath.delay} label={`${calcCopy.death}: через сколько секунд`} unit={calcCopy.seconds} clean={seconds} onCommit={(next) => write((draft) => { draft.hostDeath.delay = next; })} />
          </div>
          <TextField value={value.hostDeath.note} label={calcCopy.deathNote} onCommit={(text) => write((draft) => { draft.hostDeath.note = text; })} />
        </div>
        <div className="calc-risk">
          <span className="calc-risk-title">{calcCopy.nextCard}: {calcCopy.resets}</span>
          <div className="calc-chips" role="group" aria-label={`${calcCopy.nextCard}: ${calcCopy.resets}`}>
            {CALC_RESETS.map((reset) => <button key={reset} type="button" className="calc-chip" aria-pressed={value.nextCard.resets.includes(reset)} onClick={() => write((draft) => { const list = draft.nextCard.resets; const at = list.indexOf(reset); if (at >= 0) list.splice(at, 1); else list.push(reset); })}>{calcResetLabels[reset]}</button>)}
          </div>
          <TextField value={value.nextCard.note} label={calcCopy.nextCardNote} onCommit={(text) => write((draft) => { draft.nextCard.note = text; })} />
        </div>
      </div>
    </section>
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
