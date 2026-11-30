"use client";

import { calcHasDetails, calcParamLabels, calcParamUnits, hpText, numberText, type CalcParam, type VirusCalc } from "@/lib/virus-calc";

// Owner 2026-11-29 (round 4): «Данные для расчёта» in the dossier of a virus or a pathogen — the visitor reads the numbers (HP, speed and height in
// studs, damage), then the details (values that change with a condition, the abilities with their cooldown and duration, the risks); a part closed by
// the viewer's level says from which level it opens. Pure: the card (shared with «Шаблон») draws it; the editor's form is components/portia-virus-calc.tsx.

export const calcCopy = {
  title: "ДАННЫЕ ДЛЯ РАСЧЁТА",
  basic: "ОСНОВНЫЕ ЧИСЛА",
  details: "ПОДРОБНОСТИ",
  changes: "МЕНЯЕТСЯ",
  abilities: "СПОСОБНОСТИ",
  risks: "РИСКИ",
  closed: (level: number) => `Закрыто допуском · уровень ${level}`,
  cooldown: "КД",
  duration: "Длится",
  seconds: "с",
  infection: "Заражение окружающих",
  death: "Гибель носителя",
  deathFrom: (threshold: number) => `от ${threshold} шт.`,
  nextCard: "Следующая карта",
  // the editor's words
  from: "от",
  to: "до",
  changeAdd: "+ ИЗМЕНЕНИЕ",
  abilityAdd: "+ СПОСОБНОСТЬ",
  remove: "Убрать",
  condition: "Условие, например «в ярости»",
  abilityName: "Название",
  abilityDescription: "В чём суть",
  deathNote: "Заметка",
  nextCardPlaceholder: "Например: сбрасывает ХП следующей карты",
} as const;

const unitText = (param: CalcParam, value: number | null) => (value === null ? "—" : `${numberText(value)} ${calcParamUnits[param]}`);

/** The visitor's panel; null when the record has no data at all. */
export function VirusCalcPanel({ calc }: { calc: VirusCalc | undefined }) {
  if (!calc) return null;
  const numbers = calc.hpMin !== null || calc.hpMax !== null || calc.speed !== null || calc.height !== null || calc.damage !== null;
  const details = calcHasDetails(calc);
  if (!numbers && !details && !calc.withheld) return null;
  return <div className="calc-panel">
    <div className="calc-panel-head"><span>{calcCopy.title}</span></div>
    {calc.withheld?.basic !== undefined ? <p className="calc-locked">{calcCopy.basic} · {calcCopy.closed(calc.withheld.basic)}</p>
      : numbers && <dl className="calc-stats">
        <div><dt>{calcParamLabels.hp}</dt><dd>{hpText(calc)}</dd></div>
        <div><dt>{calcParamLabels.speed}</dt><dd>{unitText("speed", calc.speed)}</dd></div>
        <div><dt>{calcParamLabels.height}</dt><dd>{unitText("height", calc.height)}</dd></div>
        <div><dt>{calcParamLabels.damage}</dt><dd>{numberText(calc.damage)}</dd></div>
      </dl>}
    {calc.abilities.length > 0 && <section className="calc-block">
      <h4>{calcCopy.abilities}</h4>
      <ul className="calc-abilities">{calc.abilities.map((ability, index) => <li key={`${index}:${ability.name}`}>
        <strong>{ability.name}</strong>
        {(ability.cooldown !== null || ability.duration !== null) && <span className="calc-ability-times">
          {ability.cooldown !== null && <span>{calcCopy.cooldown} {numberText(ability.cooldown)} {calcCopy.seconds}</span>}
          {ability.duration !== null && <span>{calcCopy.duration} {numberText(ability.duration)} {calcCopy.seconds}</span>}
        </span>}
        {ability.description && <p>{ability.description}</p>}
      </li>)}</ul>
    </section>}
    {calc.changes.length > 0 && <section className="calc-block">
      <h4>{calcCopy.changes}</h4>
      <ul className="calc-changes">{calc.changes.map((change, index) => <li key={index}><b>{calcParamLabels[change.param]} {change.param === "hp" ? `${change.value} ХП` : change.param === "damage" ? numberText(change.value) : unitText(change.param, change.value)}</b>{change.condition && <span> — {change.condition}</span>}</li>)}</ul>
    </section>}
    {(calc.infectionRisk !== null || calc.hostDeath.chance !== null || calc.hostDeath.threshold !== null || calc.hostDeath.note || calc.nextCard) && <section className="calc-block">
      <h4>{calcCopy.risks}</h4>
      <ul className="calc-risks">
        {calc.infectionRisk !== null && <li><span>{calcCopy.infection}</span><b>{calc.infectionRisk} %</b></li>}
        {(calc.hostDeath.chance !== null || calc.hostDeath.threshold !== null || calc.hostDeath.note) && <li><span>{calcCopy.death}</span><b>{[calc.hostDeath.chance !== null ? `${calc.hostDeath.chance} %` : "", calc.hostDeath.threshold !== null ? calcCopy.deathFrom(calc.hostDeath.threshold) : "", calc.hostDeath.note].filter(Boolean).join(" · ")}</b></li>}
        {calc.nextCard && <li><span>{calcCopy.nextCard}</span><b>{calc.nextCard}</b></li>}
      </ul>
    </section>}
    {calc.withheld?.detail !== undefined && <p className="calc-locked">{calcCopy.details} · {calcCopy.closed(calc.withheld.detail)}</p>}
  </div>;
}

