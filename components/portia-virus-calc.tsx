"use client";

import { useState, type ReactNode } from "react";
import { LevelPicker } from "@/components/portia-level-picker";
import { calcCopy } from "@/components/portia-virus-calc-panel";
import {
  CALC_PARAMS, calcLevels, calcParamLabels, calcParamUnits, emptyVirusCalc, MAX_CALC_ABILITIES, MAX_CALC_CHANGES, normalizeVirusCalc,
  paramValue, percent, snapHp, tenths, MAX_COUNT_THRESHOLD, MAX_HP, MAX_SECONDS, MAX_STUDS, type CalcParam, type VirusCalc,
} from "@/lib/virus-calc";

// Owner 2026-11-29 (round 4): «Данные для расчёта» in the dossier of a virus or a pathogen — the visitor reads the numbers (HP, speed and height in
// studs, damage), then the details (values that change with a condition, the abilities with their cooldown and duration, the risks); a part closed by
// the viewer's level says from which level it opens. The editor fills the same place with compact fields (lib/virus-calc.ts normalizes every value).

/** A number typed freely and written on leaving the field (or Enter), through `clean` (the grid of HP, one decimal of studs…); empty is no value. */
function NumberField({ value, label, unit, clean, width = "7ch", onCommit }: { value: number | null; label: string; unit?: string; clean: (raw: string) => number | null; width?: string; onCommit: (value: number | null) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const commit = () => {
    if (typed === null) return;
    const next = typed.trim() === "" ? null : clean(typed);
    setTyped(null);
    if (next !== value) onCommit(next);
  };
  return <label className="calc-number"><span className="sr-only">{label}</span>
    <input inputMode="decimal" value={typed ?? (value === null ? "" : String(value).replace(".", ","))} placeholder="—" aria-label={label} style={{ width }}
      onChange={(event) => setTyped(event.target.value)} onBlur={commit} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } }} />
    {unit && <span className="calc-unit" aria-hidden="true">{unit}</span>}
  </label>;
}

/** A line of text written on leaving the field. */
function LineField({ value, label, placeholder, multiline = false, onCommit }: { value: string; label: string; placeholder?: string; multiline?: boolean; onCommit: (value: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const commit = () => { if (typed === null) return; const next = typed.trim(); setTyped(null); if (next !== value) onCommit(next); };
  const props = { className: "calc-line", value: typed ?? value, placeholder, "aria-label": label, onBlur: commit };
  return multiline
    ? <textarea {...props} rows={1} onChange={(event) => setTyped(event.target.value)} />
    : <input {...props} onChange={(event) => setTyped(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } }} />;
}

/**
 * The editor's form in the same place: one row of the basic numbers with who sees them, then the details with who sees them. Every change goes
 * through `onChange` (one undo step of the editor) and the result through the normalizer, so the draft holds only what the server keeps.
 */
export function VirusCalcEditor({ calc, recordId, recordLevel, onChange }: { calc: VirusCalc | undefined; recordId: string; recordLevel: unknown; onChange: (next: VirusCalc | undefined) => void }) {
  const value = calc ?? emptyVirusCalc();
  const write = (update: (draft: VirusCalc) => void) => {
    const draft = structuredClone(value);
    update(draft);
    onChange(normalizeVirusCalc(draft));
  };
  const levels = calcLevels(value, recordLevel);
  const field = (label: string, control: ReactNode) => <div className="calc-field"><span>{label}</span>{control}</div>;
  const studs = (raw: string) => tenths(raw, MAX_STUDS);
  const seconds = (raw: string) => tenths(raw, MAX_SECONDS);
  return <div className="calc-panel is-edit">
    <div className="calc-panel-head"><span>{calcCopy.title}</span></div>
    <div className="calc-edit-group">
      <div className="calc-edit-head"><h4>{calcCopy.basic}</h4><LevelPicker name={`calc-basic-${recordId}`} min={calcLevels({}, recordLevel).basic} value={levels.basic} onChange={(level) => write((draft) => { draft.basicLevel = level; if (draft.detailLevel !== undefined && draft.detailLevel < level) draft.detailLevel = level; })} /></div>
      <div className="calc-stats-edit">
        {field(calcParamLabels.hp, <span className="calc-range">
          <NumberField value={value.hpMin} label={`${calcParamLabels.hp} ${calcCopy.from}`} clean={(raw) => snapHp(raw)} onCommit={(next) => write((draft) => { draft.hpMin = next; })} />
          <span aria-hidden="true">–</span>
          <NumberField value={value.hpMax} label={`${calcParamLabels.hp} ${calcCopy.to}`} clean={(raw) => snapHp(raw)} onCommit={(next) => write((draft) => { draft.hpMax = next; })} />
        </span>)}
        {field(calcParamLabels.speed, <NumberField value={value.speed} label={calcParamLabels.speed} unit={calcParamUnits.speed} clean={studs} onCommit={(next) => write((draft) => { draft.speed = next; })} />)}
        {field(calcParamLabels.height, <NumberField value={value.height} label={calcParamLabels.height} unit={calcParamUnits.height} clean={studs} onCommit={(next) => write((draft) => { draft.height = next; })} />)}
        {field(calcParamLabels.damage, <NumberField value={value.damage} label={calcParamLabels.damage} clean={(raw) => tenths(raw, MAX_HP)} onCommit={(next) => write((draft) => { draft.damage = next; })} />)}
      </div>
    </div>
    <div className="calc-edit-group">
      <div className="calc-edit-head"><h4>{calcCopy.details}</h4><LevelPicker name={`calc-detail-${recordId}`} min={levels.basic} value={levels.detail} onChange={(level) => write((draft) => { draft.detailLevel = level; })} /></div>
      <section className="calc-block">
        <h4>{calcCopy.abilities}</h4>
        {value.abilities.map((ability, index) => <div className="calc-edit-row calc-ability-row" key={index}>
          <LineField value={ability.name} label={calcCopy.abilityName} placeholder={calcCopy.abilityName} onCommit={(text) => write((draft) => { if (text) draft.abilities[index].name = text; else draft.abilities.splice(index, 1); })} />
          {field(calcCopy.cooldown, <NumberField value={ability.cooldown} label={`${calcCopy.cooldown}: ${ability.name}`} unit={calcCopy.seconds} width="5ch" clean={seconds} onCommit={(next) => write((draft) => { draft.abilities[index].cooldown = next; })} />)}
          {field(calcCopy.duration, <NumberField value={ability.duration} label={`${calcCopy.duration}: ${ability.name}`} unit={calcCopy.seconds} width="5ch" clean={seconds} onCommit={(next) => write((draft) => { draft.abilities[index].duration = next; })} />)}
          <LineField value={ability.description} label={`${calcCopy.abilityDescription}: ${ability.name}`} placeholder={calcCopy.abilityDescription} multiline onCommit={(text) => write((draft) => { draft.abilities[index].description = text; })} />
          <button type="button" className="combo-slot-remove calc-remove" aria-label={`${calcCopy.remove}: ${ability.name}`} title={calcCopy.remove} onClick={() => write((draft) => { draft.abilities.splice(index, 1); })}><span aria-hidden="true">×</span></button>
        </div>)}
        {value.abilities.length < MAX_CALC_ABILITIES && <AddNamed label={calcCopy.abilityAdd} placeholder={calcCopy.abilityName} onAdd={(name) => write((draft) => { draft.abilities.push({ name, cooldown: null, duration: null, description: "" }); })} />}
      </section>
      <section className="calc-block">
        <h4>{calcCopy.changes}</h4>
        {value.changes.map((change, index) => <div className="calc-edit-row calc-change-row" key={index}>
          <select className="calc-select" value={change.param} aria-label={`${calcCopy.changes} ${index + 1}`} onChange={(event) => write((draft) => { const param = event.target.value as CalcParam; draft.changes[index] = { ...draft.changes[index], param, value: paramValue(param, draft.changes[index].value) ?? 0 }; })}>
            {CALC_PARAMS.map((param) => <option key={param} value={param}>{calcParamLabels[param]}</option>)}
          </select>
          <NumberField value={change.value} label={`${calcParamLabels[change.param]}: значение`} unit={change.param === "hp" ? undefined : calcParamUnits[change.param]} clean={(raw) => paramValue(change.param, raw)} onCommit={(next) => write((draft) => { if (next === null) draft.changes.splice(index, 1); else draft.changes[index].value = next; })} />
          <LineField value={change.condition} label={`${calcParamLabels[change.param]}: условие`} placeholder={calcCopy.condition} onCommit={(text) => write((draft) => { draft.changes[index].condition = text; })} />
          <button type="button" className="combo-slot-remove calc-remove" aria-label={`${calcCopy.remove}: ${calcParamLabels[change.param]} ${change.condition}`} title={calcCopy.remove} onClick={() => write((draft) => { draft.changes.splice(index, 1); })}><span aria-hidden="true">×</span></button>
        </div>)}
        {value.changes.length < MAX_CALC_CHANGES && <button type="button" className="combo-slot-add calc-add" onClick={() => write((draft) => { draft.changes.push({ param: "hp", value: draft.hpMax ?? draft.hpMin ?? 100, condition: "" }); })}>{calcCopy.changeAdd}</button>}
      </section>
      <section className="calc-block">
        <h4>{calcCopy.risks}</h4>
        <div className="calc-stats-edit">
          {field(calcCopy.infection, <NumberField value={value.infectionRisk} label={calcCopy.infection} unit="%" width="5ch" clean={(raw) => percent(raw)} onCommit={(next) => write((draft) => { draft.infectionRisk = next; })} />)}
          {field(calcCopy.death, <span className="calc-range">
            <NumberField value={value.hostDeath.chance} label={`${calcCopy.death}: шанс`} unit="%" width="5ch" clean={(raw) => percent(raw)} onCommit={(next) => write((draft) => { draft.hostDeath.chance = next; })} />
            <NumberField value={value.hostDeath.threshold} label={`${calcCopy.death}: от количества`} unit="шт." width="5ch" clean={(raw) => { const number = tenths(raw, MAX_COUNT_THRESHOLD); return number === null ? null : Math.max(1, Math.round(number)); }} onCommit={(next) => write((draft) => { draft.hostDeath.threshold = next; })} />
          </span>)}
        </div>
        <div className="calc-edit-row calc-wide-row">
          <LineField value={value.hostDeath.note} label={`${calcCopy.death}: ${calcCopy.deathNote}`} placeholder={`${calcCopy.death}: ${calcCopy.deathNote.toLowerCase()}`} onCommit={(text) => write((draft) => { draft.hostDeath.note = text; })} />
          <LineField value={value.nextCard} label={calcCopy.nextCard} placeholder={calcCopy.nextCardPlaceholder} onCommit={(text) => write((draft) => { draft.nextCard = text; })} />
        </div>
      </section>
    </div>
  </div>;
}

/** «+ СПОСОБНОСТЬ»: a press opens a field for the name; Enter or leaving it adds the ability. */
function AddNamed({ label, placeholder, onAdd }: { label: string; placeholder: string; onAdd: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const done = () => { const name = typed.trim(); if (name) onAdd(name); setTyped(""); setOpen(false); };
  if (!open) return <button type="button" className="combo-slot-add calc-add" onClick={() => setOpen(true)}>{label}</button>;
  return <input className="calc-line calc-add-input" autoFocus value={typed} placeholder={placeholder} aria-label={placeholder} onChange={(event) => setTyped(event.target.value)} onBlur={done}
    onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); done(); } if (event.key === "Escape") { setTyped(""); setOpen(false); } }} />;
}
