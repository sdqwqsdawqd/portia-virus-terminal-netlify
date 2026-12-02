import { requiredLevelOf, type AccessLevel } from "./access-levels.ts";

// Owner 2026-11-29 (round 4, 26.2-VIRUS-CALCULATOR-PLAN.md stage (a)): «Данные для расчёта» of a virus or a pathogen — numbers the bioweapon calculator
// reads, kept in «База вирусов» so they are changed in one place.
// Owner 2026-11-30 (round 5): every number has VARIANTS, not «от–до»: «ХП бывает 3 вариации, 4 вариации — с малого до большого». Each parameter is a
// list of values (smallest first), each with an optional label («мелкий», «в ярости»). HP is on the detailed grid (5 to 100, 25 to 1000, 100 to 5000,
// 500 above), speed and height are numbers in Roblox studs. Then the details: abilities with their cooldown and duration, the risk of infecting those
// around, the death of the host (chance, from how many, after how long, a note), what the virus does to the NEXT card (resets of its parameters).
// Two levels (owner decision): the numbers from `basicLevel`, the details (the labels of the variants among them) from `detailLevel`; neither below the
// record's own level. The server sends a viewer only what their level opens (redactVirusCalc), the rest is a marker «closed from level N».

// Owner 2026-12-02 (round 8): «прыжок» is a parameter of its own — the owner's own examples give it («прыжок 9-10 стадов»), in Roblox studs.
export const CALC_PARAMS = ["hp", "speed", "jump", "height", "damage"] as const;
export type CalcParam = (typeof CALC_PARAMS)[number];
export const calcParamLabels: Record<CalcParam, string> = { hp: "ХП", speed: "Скорость", jump: "Прыжок", height: "Рост", damage: "Урон" };
/** The unit written after a number of the parameter. */
export const calcParamUnits: Record<CalcParam, string> = { hp: "ХП", speed: "ст/с", jump: "ст", height: "ст", damage: "ед." };

/** What a virus can reset in the next card of a combination. */
export const CALC_RESETS = ["hp", "speed", "jump", "height", "damage", "abilities"] as const;
export type CalcReset = (typeof CALC_RESETS)[number];
export const calcResetLabels: Record<CalcReset, string> = { hp: "ХП", speed: "скорость", jump: "прыжок", height: "рост", damage: "урон", abilities: "способности" };

export type CalcVariant = { value: number; label: string };
export type CalcAbility = { name: string; cooldown: number | null; duration: number | null; description: string };
export type CalcHostDeath = { chance: number | null; threshold: number | null; delay: number | null; note: string };
export type CalcNextCard = { resets: CalcReset[]; note: string };

export type VirusCalc = {
  stats: Record<CalcParam, CalcVariant[]>;
  abilities: CalcAbility[];
  infectionRisk: number | null;
  hostDeath: CalcHostDeath;
  nextCard: CalcNextCard;
  basicLevel?: AccessLevel;
  detailLevel?: AccessLevel;
  /** Set only by the server's redaction for a viewer: the level that opens the numbers, the details. Never stored. */
  withheld?: { basic?: AccessLevel; detail?: AccessLevel };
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
export const emptyVirusCalc = (): VirusCalc => ({ stats: emptyStats(), abilities: [], infectionRisk: null, hostDeath: { chance: null, threshold: null, delay: null, note: "" }, nextCard: { resets: [], note: "" } });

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

/** True when the data carries nothing (no number, no line, no level): no field is stored then. */
export function calcIsEmpty(calc: VirusCalc) {
  return CALC_PARAMS.every((param) => !calc.stats[param].length) && !calc.abilities.length && calc.infectionRisk === null
    && calc.hostDeath.chance === null && calc.hostDeath.threshold === null && calc.hostDeath.delay === null && !calc.hostDeath.note
    && !calc.nextCard.resets.length && !calc.nextCard.note
    && calc.basicLevel === undefined && calc.detailLevel === undefined && calc.withheld === undefined;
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
  const next = isRecord(value.nextCard) ? value.nextCard : { note: value.nextCard };
  const calc: VirusCalc = {
    stats: Object.fromEntries(CALC_PARAMS.map((param) => [param, normalizeVariants(param, sourceStats[param])])) as Record<CalcParam, CalcVariant[]>,
    abilities: (Array.isArray(value.abilities) ? value.abilities : []).filter(isRecord).flatMap((ability): CalcAbility[] => {
      const name = lineOf(ability.name, MAX_ABILITY_NAME);
      return name ? [{ name, cooldown: tenths(ability.cooldown, MAX_SECONDS), duration: tenths(ability.duration, MAX_SECONDS), description: textOf(ability.description, MAX_DESCRIPTION) }] : [];
    }).slice(0, MAX_CALC_ABILITIES),
    infectionRisk: percent(value.infectionRisk),
    hostDeath: { chance: percent(death.chance), threshold: countOf(death.threshold), delay: tenths(death.delay, MAX_SECONDS), note: textOf(death.note, MAX_NOTE) },
    nextCard: { resets: CALC_RESETS.filter((reset) => Array.isArray(next.resets) && next.resets.includes(reset)), note: textOf(next.note, MAX_NOTE) },
    ...(value.basicLevel !== undefined ? { basicLevel: requiredLevelOf(value.basicLevel) } : {}),
    ...(value.detailLevel !== undefined ? { detailLevel: requiredLevelOf(value.detailLevel) } : {}),
    // The viewer's marker is kept (the visitor's own copy reads it to say what is closed), as the marker of a scientist record: a copy carrying it is a
    // viewer's copy, and the server refuses to save it (lib/level-placeholders.ts isViewerShapedContent). A damaged marker fails closed.
    ...(value.withheld !== undefined ? { withheld: withheldOf(value.withheld) } : {}),
  };
  return calcIsEmpty(calc) ? undefined : calc;
}

function withheldOf(value: unknown): NonNullable<VirusCalc["withheld"]> {
  const marker = isRecord(value) ? value : {};
  const out: NonNullable<VirusCalc["withheld"]> = {};
  if (marker.basic !== undefined) out.basic = requiredLevelOf(marker.basic);
  if (marker.detail !== undefined) out.detail = requiredLevelOf(marker.detail);
  return out.basic === undefined && out.detail === undefined ? { basic: 5 } : out;
}

/** The levels in force: the numbers never below the record, the details never below the numbers. */
export function calcLevels(calc: Pick<VirusCalc, "basicLevel" | "detailLevel">, recordLevel: unknown) {
  const record = requiredLevelOf(recordLevel);
  const basic = Math.max(record, calc.basicLevel ?? record) as AccessLevel;
  const detail = Math.max(basic, calc.detailLevel ?? basic) as AccessLevel;
  return { basic, detail };
}

export const calcHasNumbers = (calc: VirusCalc) => CALC_PARAMS.some((param) => calc.stats[param].length > 0);

/** True when the details hold anything (a label of a variant counts). */
export const calcHasDetails = (calc: VirusCalc) => calc.abilities.length > 0 || calc.infectionRisk !== null
  || calc.hostDeath.chance !== null || calc.hostDeath.threshold !== null || calc.hostDeath.delay !== null || calc.hostDeath.note !== ""
  || calc.nextCard.resets.length > 0 || calc.nextCard.note !== "" || CALC_PARAMS.some((param) => calc.stats[param].some((variant) => variant.label !== ""));

/**
 * The viewer's copy of the data of an open record: what the viewer's level opens, the rest emptied with the level that opens it. Below the details the
 * numbers go without their labels (the same value once). The levels themselves are not sent. A record with no data stays without it.
 */
export function redactVirusCalc(calc: VirusCalc | undefined, recordLevel: unknown, level: AccessLevel): VirusCalc | undefined {
  if (!calc) return undefined;
  const levels = calcLevels(calc, recordLevel);
  const out = emptyVirusCalc();
  const withheld: NonNullable<VirusCalc["withheld"]> = {};
  const details = levels.detail <= level;
  if (levels.basic <= level) {
    for (const param of CALC_PARAMS) {
      out.stats[param] = details ? calc.stats[param].map((variant) => ({ ...variant })) : [...new Set(calc.stats[param].map((variant) => variant.value))].map((value) => ({ value, label: "" }));
    }
  } else withheld.basic = levels.basic;
  if (details) Object.assign(out, { abilities: calc.abilities.map((ability) => ({ ...ability })), infectionRisk: calc.infectionRisk, hostDeath: { ...calc.hostDeath }, nextCard: { resets: [...calc.nextCard.resets], note: calc.nextCard.note } });
  else if (calcHasDetails(calc)) withheld.detail = levels.detail;
  return withheld.basic !== undefined || withheld.detail !== undefined ? { ...out, withheld } : out;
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
