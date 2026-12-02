import { requiredLevelOf, type AccessLevel } from "./access-levels.ts";
import { normalizeContagionWays } from "./contagion-ways.ts";
import { TRANSMISSION_ROUTES } from "./transmission-routes.ts";

// Owner 2026-11-29 (round 4, 26.2-VIRUS-CALCULATOR-PLAN.md stage (a)): «Данные для расчёта» of a virus or a pathogen — numbers the bioweapon calculator
// reads, kept in «База вирусов» so they are changed in one place.
// Owner 2026-11-30 (round 5): every number has VARIANTS, not «от–до»: «ХП бывает 3 вариации, 4 вариации — с малого до большого». Each parameter is a
// list of values (smallest first), each with an optional label («мелкий», «в ярости»). HP is on the detailed grid (5 to 100, 25 to 1000, 100 to 5000,
// 500 above), speed, jump and height are numbers in Roblox studs. Then the abilities (cooldown, how long it lasts, the damage it deals), the risk of
// infecting those around and the death of the host (chance, from how many, after how long, a note).
// Owner 2026-12-02 (round 9): a level PER CATEGORY, not two for the whole («выбирать для каждой категории уровни допуска»), never below the record's
// own; and a record may leave a category out altogether («некоторые аспекты можно убирать либо оставлять»). What the virus does to the NEXT card is
// gone from here: it is the state of a chain, so it belongs to the combination's card. The server sends a viewer only what their level opens
// (redactVirusCalc), the rest is a marker «closed from level N».

// Owner 2026-12-02 (round 8): «прыжок» is a parameter of its own — the owner's own examples give it («прыжок 9-10 стадов»), in Roblox studs.
export const CALC_PARAMS = ["hp", "speed", "jump", "height", "damage"] as const;
export type CalcParam = (typeof CALC_PARAMS)[number];
export const calcParamLabels: Record<CalcParam, string> = { hp: "ХП", speed: "Скорость", jump: "Прыжок", height: "Рост", damage: "Урон" };
/** The unit written after a number of the parameter. */
export const calcParamUnits: Record<CalcParam, string> = { hp: "ХП", speed: "ст/с", jump: "ст", height: "ст", damage: "ед." };

/** What a card of a combination can reset in the NEXT card. Owner 2026-12-02 (round 9): this belongs to the combination, not to the virus — it is
 *  the state of the chain, so it is set on the card (lib/portia-content.ts, CombinationCard.resets), never in the dossier. */
export const CALC_RESETS = ["hp", "speed", "jump", "height", "damage", "abilities"] as const;
export type CalcReset = (typeof CALC_RESETS)[number];
export const calcResetLabels: Record<CalcReset, string> = { hp: "ХП", speed: "скорость", jump: "прыжок", height: "рост", damage: "урон", abilities: "способности" };

/**
 * Owner 2026-12-02 (round 9, «выбирать для каждой категории уровни допуска» and «некоторые аспекты можно убирать либо оставлять»): the parts of the
 * data, each with a level of its own and each one the editor may leave out of this record altogether.
 */
export const CALC_CATEGORIES = [...CALC_PARAMS, "abilities", "infection", "death"] as const;
export type CalcCategory = (typeof CALC_CATEGORIES)[number];
export const calcCategoryLabels: Record<CalcCategory, string> = { ...calcParamLabels, abilities: "Способности", infection: "Заражение окружающих", death: "Гибель носителя" };

/**
 * Owner 2026-12-02 (round 11, «чтобы данные для расчёта не были на всех поставлены… сперва ХП, скорость и способности»): a record that has not said
 * otherwise asks for these three only. The rest appears when the editor presses its chip, or by itself once it holds something, so nothing already
 * written ever disappears.
 */
export const CALC_DEFAULT_CATEGORIES: readonly CalcCategory[] = Object.freeze(["hp", "speed", "abilities"]);

export type CalcVariant = { value: number; label: string };
/** Owner 2026-12-02 (round 9): «урон не отдельный от способностей» — an ability says how much damage it deals; the plate «Урон» stays for the rest. */
export type CalcAbility = {
  name: string;
  cooldown: number | null;
  duration: number | null;
  damage: number | null;
  description: string;
  /**
   * Owner 2026-12-02 (round 13): an ability may itself spread the virus — a spit of stomach acid, a trail that infects whoever steps on it. The ways
   * come from the one standard list (lib/contagion-ways.ts); `reach` is how far it carries, in Roblox studs. No way is an ability that infects nobody.
   */
  ways?: string[];
  reach?: number | null;
};
export type CalcHostDeath = { chance: number | null; threshold: number | null; delay: number | null; note: string };

export type VirusCalc = {
  stats: Record<CalcParam, CalcVariant[]>;
  abilities: CalcAbility[];
  /**
   * Owner 2026-12-02 (round 12, «лучше поменять не на проценты, а на то, как он именно заражает окружающих, либо вообще заражает ли он»): no percent
   * any more. The record says whether it infects at all, by which routes, and from how far (Roblox studs; nothing is contact only).
   */
  infects?: "yes" | "no";
  infectionReach: number | null;
  hostDeath: CalcHostDeath;
  /** The level each category needs, when it is above the record's own. */
  levels?: Partial<Record<CalcCategory, AccessLevel>>;
  /** The categories this record shows, when it is not the default three. No field means the default (plus whatever already holds something). */
  shown?: CalcCategory[];
  /** Owner 2026-12-02 (round 11): how the carrier infects those around — the routes of lib/transmission-routes.ts by name, beside the percent. */
  infectionRoutes?: string[];
  /** Set only by the server's redaction for a viewer: the level that opens each category it closed. Never stored. */
  withheld?: Partial<Record<CalcCategory, AccessLevel>>;
};

export const MAX_CALC_VARIANTS = 12;
export const MAX_CALC_ABILITIES = 20;
export const MAX_HP = 100_000;
export const MAX_STUDS = 10_000;
export const MAX_SECONDS = 100_000;
export const MAX_COUNT_THRESHOLD = 999;
const MAX_LABEL = 80;
const MAX_ABILITY_NAME = 80;
const MAX_DESCRIPTION = 1000;
const MAX_NOTE = 300;

/** The step of the HP grid at a value (owner decision: the detailed scale). */
export function hpStep(value: number) {
  if (value <= 100) return 5;
  if (value <= 1000) return 25;
  if (value <= 5000) return 100;
  return 500;
}

function numberOf(value: unknown): number | null {
  if (typeof value === "string") {
    const text = value.trim().replace(/\s+/g, "").replace(",", ".");
    if (!text) return null;
    value = Number(text);
  }
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** HP as stored: a whole number on the grid, 0..MAX_HP; anything else is no value. */
export function snapHp(value: unknown): number | null {
  const number = numberOf(value);
  if (number === null) return null;
  const clamped = Math.min(MAX_HP, Math.max(0, number));
  const step = hpStep(clamped);
  return Math.min(MAX_HP, Math.round(clamped / step) * step);
}

/** A number of studs or seconds: 0..max, one decimal. */
export function tenths(value: unknown, max: number): number | null {
  const number = numberOf(value);
  return number === null ? null : Math.round(Math.min(max, Math.max(0, number)) * 10) / 10;
}

/** A percent: a whole number 0..100. */
export function percent(value: unknown): number | null {
  const number = numberOf(value);
  return number === null ? null : Math.round(Math.min(100, Math.max(0, number)));
}

/** A whole count 1..MAX_COUNT_THRESHOLD. */
export function countOf(value: unknown): number | null {
  const number = numberOf(value);
  return number === null ? null : Math.round(Math.min(MAX_COUNT_THRESHOLD, Math.max(1, number)));
}

/** A value of a parameter as stored: HP on its grid, the other three as numbers with one decimal. */
export function paramValue(param: CalcParam, value: unknown): number | null {
  if (param === "hp") return snapHp(value);
  return tenths(value, param === "damage" ? MAX_HP : MAX_STUDS);
}

const textOf = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim().slice(0, max) : "");
const lineOf = (value: unknown, max: number) => textOf(value, max).replace(/\s+/g, " ");
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

const emptyStats = (): Record<CalcParam, CalcVariant[]> => ({ hp: [], speed: [], jump: [], height: [], damage: [] });
export const emptyVirusCalc = (): VirusCalc => ({ stats: emptyStats(), abilities: [], infectionReach: null, hostDeath: { chance: null, threshold: null, delay: null, note: "" } });

/** The variants of a parameter as stored: valid numbers, smallest first, one per (value, label), capped. */
export function normalizeVariants(param: CalcParam, value: unknown): CalcVariant[] {
  const seen = new Set<string>();
  return (Array.isArray(value) ? value : []).flatMap((item): CalcVariant[] => {
    const raw: Record<string, unknown> = isRecord(item) ? item : { value: item };
    const number = paramValue(param, raw.value);
    if (number === null) return [];
    const label = lineOf(raw.label, MAX_LABEL);
    const key = `${number}\u0000${label.toLocaleLowerCase("ru")}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ value: number, label }];
  }).sort((a, b) => a.value - b.value).slice(0, MAX_CALC_VARIANTS);
}

/** True when the data carries nothing (no number, no line, no level, no hidden category): no field is stored then. */
export function calcIsEmpty(calc: VirusCalc) {
  return CALC_PARAMS.every((param) => !calc.stats[param].length) && !calc.abilities.length && calc.infects === undefined && calc.infectionReach === null
    && calc.hostDeath.chance === null && calc.hostDeath.threshold === null && calc.hostDeath.delay === null && !calc.hostDeath.note
    && !calc.infectionRoutes?.length && calc.levels === undefined && calc.shown === undefined && calc.withheld === undefined;
}

/** The data stored before round 5 (hpMin/hpMax, one speed, height and damage, `changes`) read as variants. */
function legacyStats(value: Record<string, unknown>): Record<CalcParam, unknown[]> {
  const stats: Record<CalcParam, unknown[]> = { hp: [value.hpMin, value.hpMax], speed: [value.speed], jump: [value.jump], height: [value.height], damage: [value.damage] };
  for (const change of Array.isArray(value.changes) ? value.changes.filter(isRecord) : []) {
    if ((CALC_PARAMS as readonly unknown[]).includes(change.param)) stats[change.param as CalcParam].push({ value: change.value, label: change.condition });
  }
  return stats;
}

/**
 * The strict shape of the stored data: every field built by name (an unknown key never passes), numbers clamped to their range and grid, texts trimmed
 * and cut, lists capped and the variants sorted. The data of round 4 is read into the variants. Nothing in it is no field (undefined).
 */
export function normalizeVirusCalc(value: unknown): VirusCalc | undefined {
  if (!isRecord(value)) return undefined;
  const sourceStats: Record<string, unknown> = isRecord(value.stats) ? value.stats : legacyStats(value);
  const death = isRecord(value.hostDeath) ? value.hostDeath : {};
  // Owner 2026-12-02 (round 11): the ways the carrier infects those around are the routes of the classification, by name and in their own order.
  const routes = TRANSMISSION_ROUTES.map((route) => route.name).filter((name) => Array.isArray(value.infectionRoutes) && value.infectionRoutes.includes(name));
  const calc: VirusCalc = {
    stats: Object.fromEntries(CALC_PARAMS.map((param) => [param, normalizeVariants(param, sourceStats[param])])) as Record<CalcParam, CalcVariant[]>,
    abilities: (Array.isArray(value.abilities) ? value.abilities : []).filter(isRecord).flatMap((ability): CalcAbility[] => {
      const name = lineOf(ability.name, MAX_ABILITY_NAME);
      if (!name) return [];
      const ways = normalizeContagionWays(ability.ways);
      const reach = tenths(ability.reach, MAX_STUDS);
      return [{
        name,
        cooldown: tenths(ability.cooldown, MAX_SECONDS),
        duration: tenths(ability.duration, MAX_SECONDS),
        damage: tenths(ability.damage, MAX_HP),
        description: textOf(ability.description, MAX_DESCRIPTION),
        ...(ways.length ? { ways } : {}),
        ...(reach === null ? {} : { reach }),
      }];
    }).slice(0, MAX_CALC_ABILITIES),
    ...(value.infects === "yes" || value.infects === "no" ? { infects: value.infects } : {}),
    infectionReach: tenths(value.infectionReach, MAX_STUDS),
    hostDeath: { chance: percent(death.chance), threshold: countOf(death.threshold), delay: tenths(death.delay, MAX_SECONDS), note: textOf(death.note, MAX_NOTE) },
    ...(routes.length ? { infectionRoutes: routes } : {}),
    ...levelsOf(value),
    ...shownOf(value),
    // The viewer's marker is kept (the visitor's own copy reads it to say what is closed), as the marker of a scientist record: a copy carrying it is a
    // viewer's copy, and the server refuses to save it (lib/level-placeholders.ts isViewerShapedContent). A damaged marker fails closed.
    ...(value.withheld !== undefined ? { withheld: withheldOf(value.withheld) } : {}),
  };
  return calcIsEmpty(calc) ? undefined : calc;
}

function withheldOf(value: unknown): NonNullable<VirusCalc["withheld"]> {
  const marker = isRecord(value) ? value : {};
  const out: NonNullable<VirusCalc["withheld"]> = {};
  for (const category of CALC_CATEGORIES) if (marker[category] !== undefined) out[category] = requiredLevelOf(marker[category]);
  // A damaged marker fails closed: every category is then treated as closed at the highest level.
  return Object.keys(out).length ? out : Object.fromEntries(CALC_CATEGORIES.map((category) => [category, 5 as AccessLevel]));
}

/** The level of each category as stored. The data of rounds 4-8 carried two: `basicLevel` for the numbers, `detailLevel` for everything else. */
function levelsOf(value: Record<string, unknown>): Pick<VirusCalc, "levels"> {
  const source: Record<string, unknown> = isRecord(value.levels) ? value.levels
    : { ...Object.fromEntries(CALC_PARAMS.map((param) => [param, value.basicLevel])), abilities: value.detailLevel, infection: value.detailLevel, death: value.detailLevel };
  const levels: NonNullable<VirusCalc["levels"]> = {};
  for (const category of CALC_CATEGORIES) if (source[category] !== undefined) levels[category] = requiredLevelOf(source[category]);
  return Object.keys(levels).length ? { levels } : {};
}

/** The categories this record shows, by name and in their own order. An empty list is a field too: a record may show nothing at all. */
function shownOf(value: Record<string, unknown>): Pick<VirusCalc, "shown"> {
  const source = value.shown;
  if (!Array.isArray(source)) return {};
  return { shown: CALC_CATEGORIES.filter((category) => source.includes(category)) };
}

/** The level a category needs: its own, never below the record's own. */
export function calcLevelOf(calc: Pick<VirusCalc, "levels">, category: CalcCategory, recordLevel: unknown): AccessLevel {
  const record = requiredLevelOf(recordLevel);
  return Math.max(record, calc.levels?.[category] ?? record) as AccessLevel;
}

/**
 * True when the record shows this category (owner 2026-12-02: «некоторые аспекты можно убирать либо оставлять»). With no list of its own a record
 * shows the default three, and any category that already holds something — data written once is never hidden by a default.
 */
export function calcShows(calc: VirusCalc | undefined, category: CalcCategory): boolean {
  if (!calc) return CALC_DEFAULT_CATEGORIES.includes(category);
  // Owner 2026-12-02 (round 13, «не можешь убрать заражение окружающих, пока не уберёшь "не заражает"»): a list the editor wrote says exactly what
  // this record shows — a category left out of it goes even when something is written in it, and the writing itself is kept, not thrown away.
  if (calc.shown) return calc.shown.includes(category);
  return CALC_DEFAULT_CATEGORIES.includes(category) || calcCategoryHas(calc, category);
}

export const calcHasNumbers = (calc: VirusCalc) => CALC_PARAMS.some((param) => calc.stats[param].length > 0);

/** True when anything outside the five numbers holds something. */
export const calcHasDetails = (calc: VirusCalc) => calc.abilities.length > 0 || calc.infects !== undefined || calc.infectionReach !== null
  || calc.hostDeath.chance !== null || calc.hostDeath.threshold !== null || calc.hostDeath.delay !== null || calc.hostDeath.note !== "";

/** True when the category holds anything at all. */
export function calcCategoryHas(calc: VirusCalc, category: CalcCategory): boolean {
  if (category === "abilities") return calc.abilities.length > 0;
  if (category === "infection") return calc.infects !== undefined || calc.infectionReach !== null || !!calc.infectionRoutes?.length;
  if (category === "death") return calc.hostDeath.chance !== null || calc.hostDeath.threshold !== null || calc.hostDeath.delay !== null || calc.hostDeath.note !== "";
  return calc.stats[category].length > 0;
}

/**
 * Owner 2026-12-02 (round 9): the viewer's copy, category by category. A category the viewer's level opens is copied whole; one it does not is left
 * empty and its level written in `withheld`, so the dossier says from which level it opens and the calculator says it counted without it. A category
 * the record leaves out is simply absent, and its absence is no withholding. The levels themselves are never sent.
 */
export function redactVirusCalc(calc: VirusCalc | undefined, recordLevel: unknown, level: AccessLevel): VirusCalc | undefined {
  if (!calc) return undefined;
  const out = emptyVirusCalc();
  const withheld: NonNullable<VirusCalc["withheld"]> = {};
  for (const category of CALC_CATEGORIES) {
    if (!calcShows(calc, category)) continue;
    const needed = calcLevelOf(calc, category, recordLevel);
    if (needed > level) {
      if (calcCategoryHas(calc, category)) withheld[category] = needed;
      continue;
    }
    if (category === "abilities") out.abilities = calc.abilities.map((ability) => ({ ...ability }));
    else if (category === "infection") { if (calc.infects) out.infects = calc.infects; out.infectionReach = calc.infectionReach; if (calc.infectionRoutes?.length) out.infectionRoutes = [...calc.infectionRoutes]; }
    else if (category === "death") out.hostDeath = { ...calc.hostDeath };
    else out.stats[category] = calc.stats[category].map((variant) => ({ ...variant }));
  }
  if (calc.shown) out.shown = [...calc.shown];
  return Object.keys(withheld).length ? { ...out, withheld } : out;
}

/** «75–800», «1500», «—»: the span of a parameter's variants. */
export function spanText(variants: readonly CalcVariant[]) {
  if (!variants.length) return "—";
  const low = variants[0].value;
  const high = variants[variants.length - 1].value;
  return low === high ? numberText(low) : `${numberText(low)}–${numberText(high)}`;
}

/** A number as the visitor reads it: a decimal comma, «—» for none. */
export const numberText = (value: number | null) => (value === null ? "—" : String(Math.round(value * 10) / 10).replace(".", ","));
