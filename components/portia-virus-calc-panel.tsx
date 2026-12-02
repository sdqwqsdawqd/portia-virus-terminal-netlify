"use client";

import type { ReactNode } from "react";
import { CALC_PARAMS, calcCategoryLabels, calcParamLabels, calcParamUnits, calcShows, numberText, spanText, type CalcCategory, type CalcParam, type CalcVariant, type VirusCalc } from "@/lib/virus-calc";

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
  infectsYes: "Заражает",
  abilityWays: "Заражает",
  infectsNo: "Не заражает",
  reach: "до",
  studs: "ст",
  death: "Гибель носителя",
  deathFrom: (threshold: number) => `от ${threshold} шт.`,
  deathAfter: (seconds: string) => `через ${seconds} с`,
  damage: "Урон",
  // the editor's words of round 9
  shownCategories: "Что показывать",
  infectionWays: "Как заражает",
  // the words of a variation (round 10)
  mutationDanger: "Опасность",
  mutationKind: "Что это",
  mutationTrigger: "Появляется",
  mutationChance: "шанс",
  mutationDelay: "через",
  mutationNote: "условие",
  mutationDuplicate: "Дублировать",
  mutationPaste: "Вставить списком",
  mutationPasteHint: "Строка на вариацию: 1500 Крупный",
  mutationPasteAdd: "Добавить",
  // the window of round 12, reworked in round 14 (owner 2026-12-02: «появляется нижняя полоса, где не рассказывается про вирус»,
  // «нужно, чтобы описание появлялось»): the window names the record it belongs to and carries its description.
  window: "ДАННЫЕ ДЛЯ РАСЧЁТА",
  windowEmpty: "пусто",
  windowFilled: "заполнено",
  windowClose: "Закрыть",
  windowNoName: "Без названия",
  windowDescription: "Описание",
  windowKind: { virus: "Вирус", pathogen: "Патоген" } as const,
  windowOfVirus: (name: string) => `вариация вируса «${name}»`,
  levelOf: (name: string) => `Допуск: ${name}`,
  // the editor's words
  variantAdd: "+ значение",
  variantLabel: "подпись",
  abilityAdd: "+ СПОСОБНОСТЬ",
  remove: "Убрать",
  abilityName: "Название способности",
  abilityDescription: "В чём суть",
  deathNote: "Заметка о гибели",
  // Owner 2026-12-02 (round 14): a part with nothing in it says so in one quiet line instead of leaving an empty strip.
  nothingHere: "Пока ничего не записано",
  abilitiesNone: "Ни одной способности",
  shownHint: "Чипом убирают или возвращают часть расчёта",
} as const;

/** The card module reads numbers only through here, so its import list stays the pure one (lib/portia-template-builder.test.ts D-55). */
export const calcNumberText = numberText;
export const calcSpanText = spanText;
export const calcParams = CALC_PARAMS;
export { calcParamLabels };

export const unitOf = (param: CalcParam) => (param === "hp" || param === "damage" ? "" : calcParamUnits[param]);

/** «Закрыто допуском · уровень N» for a category the viewer's level does not open. */
export function CalcClosed({ calc, category }: { calc: VirusCalc; category: CalcCategory }) {
  const level = calc.withheld?.[category];
  return level === undefined ? null : <p className="calc-locked">{calcCategoryLabels[category]} · {calcCopy.closed(level)}</p>;
}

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
  if (!calc) return <div className="calc-panel"><div className="calc-tiles">{CALC_PARAMS.map((param) => <section key={param} className="calc-tile">
    <h4>{calcParamLabels[param]}</h4>
    <strong className="calc-tile-value">—</strong>
    {param === "hp" ? noteOf(notes, "hp") : param === "speed" ? noteOf(notes, "speed") : null}
  </section>)}</div>{notes?.abilities !== undefined && <section className="calc-block"><h4>{calcCopy.abilities}</h4>{noteOf(notes, "abilities")}</section>}</div>;
  // Owner 2026-12-02 (round 9): a category the record leaves out is not drawn; one the level closes says from which level it opens.
  const shows = (category: CalcCategory) => calcShows(calc, category);
  const params = CALC_PARAMS.filter(shows);
  const death = calc.hostDeath;
  const infectionText = calc.infects === "no" ? calcCopy.infectsNo
    : [calc.infects === "yes" ? calcCopy.infectsYes : "", (calc.infectionRoutes ?? []).join(", "), calc.infectionReach !== null ? `${calcCopy.reach} ${numberText(calc.infectionReach)} ${calcCopy.studs}` : ""].filter(Boolean).join(" · ");
  const deathText = [death.chance !== null ? `${death.chance} %` : "", death.threshold !== null ? calcCopy.deathFrom(death.threshold) : "", death.delay !== null ? calcCopy.deathAfter(numberText(death.delay)) : "", death.note].filter(Boolean).join(" · ");
  return <div className="calc-panel">
    {!notes && <div className="calc-panel-head"><span>{calcCopy.title}</span></div>}
    {params.length > 0 && <div className="calc-tiles">
      {params.map((param) => <section key={param} className="calc-tile">
        <h4>{calcParamLabels[param]}</h4>
        {calc.withheld?.[param] !== undefined ? <CalcClosed calc={calc} category={param} /> : <>
          <strong className="calc-tile-value">{spanText(calc.stats[param])}{calc.stats[param].length > 0 && unitOf(param) && <small> {unitOf(param)}</small>}</strong>
          <VariantList variants={calc.stats[param]} />
        </>}
        {param === "hp" ? noteOf(notes, "hp") : param === "speed" ? noteOf(notes, "speed") : null}
      </section>)}
    </div>}
    {shows("abilities") && (calc.abilities.length > 0 || notes?.abilities !== undefined || calc.withheld?.abilities !== undefined) && <section className="calc-block">
      <h4>{calcCopy.abilities}</h4>
      <CalcClosed calc={calc} category="abilities" />
      {noteOf(notes, "abilities")}
      <ul className="calc-abilities">{calc.abilities.map((ability, index) => <li key={`${index}:${ability.name}`}>
        <strong>{ability.name}</strong>
        {(ability.cooldown !== null || ability.duration !== null || ability.damage !== null) && <span className="calc-ability-times">
          {ability.cooldown !== null && <span>{calcCopy.cooldown} {numberText(ability.cooldown)} {calcCopy.seconds}</span>}
          {ability.duration !== null && <span>{calcCopy.duration} {numberText(ability.duration)} {calcCopy.seconds}</span>}
          {/* Owner 2026-12-02 (round 9): «урон не отдельный от способностей» — the ability says how much it deals. */}
          {ability.damage !== null && <span>{calcCopy.damage} {numberText(ability.damage)}</span>}
        </span>}
        {/* Owner 2026-12-02 (round 13): an ability that spreads the virus says how, and how far it carries. */}
        {!!ability.ways?.length && <span className="calc-ability-ways">{calcCopy.abilityWays}: {ability.ways.join(", ")}{ability.reach !== null && ability.reach !== undefined ? ` · ${calcCopy.reach} ${numberText(ability.reach)} ${calcCopy.studs}` : ""}</span>}
        {ability.description && <p>{ability.description}</p>}
      </li>)}</ul>
    </section>}
    {(infectionText || deathText || calc.withheld?.infection !== undefined || calc.withheld?.death !== undefined) && <section className="calc-block">
      <h4>{calcCopy.risks}</h4>
      <ul className="calc-risks">
        {/* Owner 2026-12-02 (round 12): whether it infects those around at all, by which routes and from how far — no percent. */}
        {shows("infection") && infectionText && <li><span>{calcCopy.infection}</span><b>{infectionText}</b></li>}
        {shows("death") && deathText && <li><span>{calcCopy.death}</span><b>{deathText}</b></li>}
      </ul>
      <CalcClosed calc={calc} category="infection" />
      <CalcClosed calc={calc} category="death" />
    </section>}
  </div>;
}
