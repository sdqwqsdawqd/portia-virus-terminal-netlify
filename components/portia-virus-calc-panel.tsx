"use client";

import type { ReactNode } from "react";
import { CALC_PARAMS, calcHasDetails, calcHasNumbers, calcParamLabels, calcParamUnits, calcResetLabels, numberText, spanText, type CalcParam, type CalcVariant, type VirusCalc } from "@/lib/virus-calc";

// Owner 2026-11-29 (round 4), 2026-11-30 (round 5): «Данные для расчёта» in the dossier of a virus or a pathogen. Five plates (HP, speed, jump and
// height in studs, damage), each with its span and its variants smallest first, a label under a value; then the abilities as cards, the risks and what
// the virus does to the next card. A part closed by the viewer's level says from which level it opens. Pure: the card (shared with «Шаблон») draws it;
// the editor's form is components/portia-virus-calc.tsx.
// Owner 2026-12-02 (round 8, «есть характеристики с ППУ, но есть данные для расчёта — можно как-то их соединить»): one block, «ХАРАКТЕРИСТИКИ». The
// words of PPU are no longer a grid of their own above: each stands under the number it describes (health under ХП, speed under Скорость, abilities
// under СПОСОБНОСТИ), passed in as `notes`. With notes the block is always drawn, numbers or not — the words alone are a record too.

export const calcCopy = {
  title: "ДАННЫЕ ДЛЯ РАСЧЁТА",
  numbers: "ЧИСЛА",
  details: "ПОДРОБНОСТИ",
  abilities: "СПОСОБНОСТИ",
  risks: "РИСКИ",
  closed: (level: number) => `Закрыто допуском · уровень ${level}`,
  cooldown: "КД",
  duration: "Длится",
  seconds: "с",
  infection: "Заражение окружающих",
  death: "Гибель носителя",
  deathFrom: (threshold: number) => `от ${threshold} шт.`,
  deathAfter: (seconds: string) => `через ${seconds} с`,
  nextCard: "Следующая карта",
  resets: "сбрасывает",
  // the editor's words
  variantAdd: "+ значение",
  variantLabel: "подпись",
  abilityAdd: "+ СПОСОБНОСТЬ",
  remove: "Убрать",
  abilityName: "Название способности",
  abilityDescription: "В чём суть",
  deathNote: "Заметка о гибели",
  nextCardNote: "Заметка о следующей карте",
  numbersLevel: "Числа",
  detailsLevel: "Подробности",
} as const;

export const unitOf = (param: CalcParam) => (param === "hp" || param === "damage" ? "" : calcParamUnits[param]);

/** The words of PPU, each under the number it describes. */
export type CalcNotes = { hp?: ReactNode; speed?: ReactNode; abilities?: ReactNode };
const noteOf = (notes: CalcNotes | undefined, key: keyof CalcNotes) => (notes?.[key] !== undefined ? <div className="calc-note">{notes[key]}</div> : null);

function VariantList({ variants }: { variants: readonly CalcVariant[] }) {
  if (variants.length < 2 && !variants.some((variant) => variant.label)) return null;
  return <ul className="calc-variants">{variants.map((variant, index) => <li key={index}><b>{numberText(variant.value)}</b>{variant.label && <span>{variant.label}</span>}</li>)}</ul>;
}

/** The visitor's panel; null when the record has no data at all and no words of PPU to show. */
export function VirusCalcPanel({ calc, notes }: { calc: VirusCalc | undefined; notes?: CalcNotes }) {
  if (!calc && !notes) return null;
  const numbers = !!calc && calcHasNumbers(calc);
  const details = !!calc && calcHasDetails(calc);
  if (!calc) return <div className="calc-panel"><div className="calc-tiles">{CALC_PARAMS.map((param) => <section key={param} className="calc-tile">
    <h4>{calcParamLabels[param]}</h4>
    <strong className="calc-tile-value">—</strong>
    {param === "hp" ? noteOf(notes, "hp") : param === "speed" ? noteOf(notes, "speed") : null}
  </section>)}</div>{notes?.abilities !== undefined && <section className="calc-block"><h4>{calcCopy.abilities}</h4>{noteOf(notes, "abilities")}</section>}</div>;
  if (!numbers && !details && !calc.withheld && !notes) return null;
  const death = calc.hostDeath;
  const deathText = [death.chance !== null ? `${death.chance} %` : "", death.threshold !== null ? calcCopy.deathFrom(death.threshold) : "", death.delay !== null ? calcCopy.deathAfter(numberText(death.delay)) : "", death.note].filter(Boolean).join(" · ");
  const nextText = [calc.nextCard.resets.length ? `${calcCopy.resets} ${calc.nextCard.resets.map((reset) => calcResetLabels[reset]).join(", ")}` : "", calc.nextCard.note].filter(Boolean).join(" · ");
  return <div className="calc-panel">
    {!notes && <div className="calc-panel-head"><span>{calcCopy.title}</span></div>}
    {calc.withheld?.basic !== undefined ? <p className="calc-locked">{calcCopy.numbers} · {calcCopy.closed(calc.withheld.basic)}</p>
      : (numbers || notes) && <div className="calc-tiles">
        {CALC_PARAMS.map((param) => <section key={param} className="calc-tile">
          <h4>{calcParamLabels[param]}</h4>
          <strong className="calc-tile-value">{spanText(calc.stats[param])}{calc.stats[param].length > 0 && unitOf(param) && <small> {unitOf(param)}</small>}</strong>
          <VariantList variants={calc.stats[param]} />
          {param === "hp" ? noteOf(notes, "hp") : param === "speed" ? noteOf(notes, "speed") : null}
        </section>)}
      </div>}
    {(calc.abilities.length > 0 || notes?.abilities !== undefined) && <section className="calc-block">
      <h4>{calcCopy.abilities}</h4>
      {noteOf(notes, "abilities")}
      <ul className="calc-abilities">{calc.abilities.map((ability, index) => <li key={`${index}:${ability.name}`}>
        <strong>{ability.name}</strong>
        {(ability.cooldown !== null || ability.duration !== null) && <span className="calc-ability-times">
          {ability.cooldown !== null && <span>{calcCopy.cooldown} {numberText(ability.cooldown)} {calcCopy.seconds}</span>}
          {ability.duration !== null && <span>{calcCopy.duration} {numberText(ability.duration)} {calcCopy.seconds}</span>}
        </span>}
        {ability.description && <p>{ability.description}</p>}
      </li>)}</ul>
    </section>}
    {(calc.infectionRisk !== null || deathText || nextText) && <section className="calc-block">
      <h4>{calcCopy.risks}</h4>
      <ul className="calc-risks">
        {calc.infectionRisk !== null && <li><span>{calcCopy.infection}</span><b>{calc.infectionRisk} %</b></li>}
        {deathText && <li><span>{calcCopy.death}</span><b>{deathText}</b></li>}
        {nextText && <li><span>{calcCopy.nextCard}</span><b>{nextText}</b></li>}
      </ul>
    </section>}
    {calc.withheld?.detail !== undefined && <p className="calc-locked">{calcCopy.details} · {calcCopy.closed(calc.withheld.detail)}</p>}
  </div>;
}
