import { requiredLevelOf, type AccessLevel } from "./access-levels.ts";

// Owner 2026-11-29 (round 4, 26.2-VIRUS-CALCULATOR-PLAN.md stage (a)): «Данные для расчёта» of a virus or a pathogen — numbers the bioweapon calculator
// will read, kept in «База вирусов» so they are changed in one place. HP is a number on the detailed grid (5 to 100, 25 to 1000, 100 to 5000, 500
// above), speed and height are numbers in Roblox studs; then the detailed data: values that change with a condition, abilities with their cooldown
// and duration, the risk of infecting those around, the death of the host, the effect on the next card.
// Two levels (owner decision): the basic numbers (HP, speed, height, damage) from `basicLevel`, the details from `detailLevel`; neither below the
// record's own level. The server sends a viewer only what their level opens (redactVirusCalc), the rest is a marker «closed from level N».

export const CALC_PARAMS = ["hp", "speed", "height", "damage"] as const;
export type CalcParam = (typeof CALC_PARAMS)[number];
export const calcParamLabels: Record<CalcParam, string> = { hp: "ХП", speed: "Скорость", height: "Рост", damage: "Урон" };
/** The unit written after a number of the parameter. */
export const calcParamUnits: Record<CalcParam, string> = { hp: "ХП", speed: "ст/с", height: "ст", damage: "ед." };

export type CalcChange = { param: CalcParam; value: number; condition: string };
export type CalcAbility = { name: string; cooldown: number | null; duration: number | null; description: string };
export type CalcHostDeath = { chance: number | null; threshold: number | null; note: string };

export type VirusCalc = {
  hpMin: number | null;
  hpMax: number | null;
  speed: number | null;
  height: number | null;
  damage: number | null;
  changes: CalcChange[];
  abilities: CalcAbility[];
  infectionRisk: number | null;
  hostDeath: CalcHostDeath;
  nextCard: string;
  basicLevel?: AccessLevel;
  detailLevel?: AccessLevel;
  /** Set only by the server's redaction for a viewer: the level that opens the basic numbers, the details. Never stored. */
  withheld?: { basic?: AccessLevel; detail?: AccessLevel };
};

export const MAX_CALC_CHANGES = 20;
export const MAX_CALC_ABILITIES = 20;
export const MAX_HP = 100_000;
export const MAX_STUDS = 10_000;
export const MAX_SECONDS = 100_000;
export const MAX_COUNT_THRESHOLD = 999;
const MAX_CONDITION = 200;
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

/** HP as stored: a whole number on the grid, 0..MAX_HP; anything else is no value. */
export function snapHp(value: unknown): number | null {
  const number = numberOf(value);
  if (number === null) return null;
  const clamped = Math.min(MAX_HP, Math.max(0, number));
  const step = hpStep(clamped);
  return Math.min(MAX_HP, Math.round(clamped / step) * step);
}

function numberOf(value: unknown): number | null {
  if (typeof value === "string") {
    const text = value.trim().replace(",", ".");
    if (!text) return null;
    value = Number(text);
  }
  return typeof value === "number" && Number.isFinite(value) ? value : null;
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

function wholeIn(value: unknown, min: number, max: number): number | null {
  const number = numberOf(value);
  return number === null ? null : Math.round(Math.min(max, Math.max(min, number)));
}

const textOf = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim().slice(0, max) : "");
const lineOf = (value: unknown, max: number) => textOf(value, max).replace(/\s+/g, " ");
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/** A value of a parameter as stored: HP on its grid, the other three as numbers with one decimal. */
export function paramValue(param: CalcParam, value: unknown): number | null {
  if (param === "hp") return snapHp(value);
  return tenths(value, param === "damage" ? MAX_HP : MAX_STUDS);
}

export const emptyVirusCalc = (): VirusCalc => ({ hpMin: null, hpMax: null, speed: null, height: null, damage: null, changes: [], abilities: [], infectionRisk: null, hostDeath: { chance: null, threshold: null, note: "" }, nextCard: "" });

/** True when the data carries nothing (no number, no line, no level): no field is stored then. */
export function calcIsEmpty(calc: VirusCalc) {
  return calc.hpMin === null && calc.hpMax === null && calc.speed === null && calc.height === null && calc.damage === null
    && !calc.changes.length && !calc.abilities.length && calc.infectionRisk === null
    && calc.hostDeath.chance === null && calc.hostDeath.threshold === null && !calc.hostDeath.note && !calc.nextCard
    && calc.basicLevel === undefined && calc.detailLevel === undefined && calc.withheld === undefined;
}

/**
 * The strict shape of the stored data: every field built by name (an unknown key or the server's marker `withheld` never passes), numbers clamped to
 * their range and grid, texts trimmed and cut, lists capped. HP «от» above «до» is put in order. Nothing in it is no field (undefined).
 */
export function normalizeVirusCalc(value: unknown): VirusCalc | undefined {
  if (!isRecord(value)) return undefined;
  let hpMin = snapHp(value.hpMin);
  let hpMax = snapHp(value.hpMax);
  if (hpMin !== null && hpMax !== null && hpMin > hpMax) [hpMin, hpMax] = [hpMax, hpMin];
  const death = isRecord(value.hostDeath) ? value.hostDeath : {};
  const calc: VirusCalc = {
    hpMin,
    hpMax,
    speed: tenths(value.speed, MAX_STUDS),
    height: tenths(value.height, MAX_STUDS),
    damage: tenths(value.damage, MAX_HP),
    changes: (Array.isArray(value.changes) ? value.changes : []).filter(isRecord).flatMap((change): CalcChange[] => {
      const param = (CALC_PARAMS as readonly unknown[]).includes(change.param) ? change.param as CalcParam : null;
      const number = param ? paramValue(param, change.value) : null;
      return param && number !== null ? [{ param, value: number, condition: lineOf(change.condition, MAX_CONDITION) }] : [];
    }).slice(0, MAX_CALC_CHANGES),
    abilities: (Array.isArray(value.abilities) ? value.abilities : []).filter(isRecord).flatMap((ability): CalcAbility[] => {
      const name = lineOf(ability.name, MAX_ABILITY_NAME);
      return name ? [{ name, cooldown: tenths(ability.cooldown, MAX_SECONDS), duration: tenths(ability.duration, MAX_SECONDS), description: textOf(ability.description, MAX_DESCRIPTION) }] : [];
    }).slice(0, MAX_CALC_ABILITIES),
    infectionRisk: percent(value.infectionRisk),
    hostDeath: { chance: percent(death.chance), threshold: wholeIn(death.threshold, 1, MAX_COUNT_THRESHOLD), note: textOf(death.note, MAX_NOTE) },
    nextCard: textOf(value.nextCard, MAX_NOTE),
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

/** The levels in force: the basic numbers never below the record, the details never below the basic numbers. */
export function calcLevels(calc: Pick<VirusCalc, "basicLevel" | "detailLevel">, recordLevel: unknown) {
  const record = requiredLevelOf(recordLevel);
  const basic = Math.max(record, calc.basicLevel ?? record) as AccessLevel;
  const detail = Math.max(basic, calc.detailLevel ?? basic) as AccessLevel;
  return { basic, detail };
}

/** True when the details hold anything (the visitor's panel shows their part only then). */
export const calcHasDetails = (calc: VirusCalc) => calc.changes.length > 0 || calc.abilities.length > 0 || calc.infectionRisk !== null
  || calc.hostDeath.chance !== null || calc.hostDeath.threshold !== null || calc.hostDeath.note !== "" || calc.nextCard !== "";

/**
 * The viewer's copy of the data of an open record: what the viewer's level opens, the rest emptied with the level that opens it. The levels themselves
 * are not sent. A record with no data stays without it.
 */
export function redactVirusCalc(calc: VirusCalc | undefined, recordLevel: unknown, level: AccessLevel): VirusCalc | undefined {
  if (!calc) return undefined;
  const levels = calcLevels(calc, recordLevel);
  const out = emptyVirusCalc();
  const withheld: NonNullable<VirusCalc["withheld"]> = {};
  if (levels.basic <= level) Object.assign(out, { hpMin: calc.hpMin, hpMax: calc.hpMax, speed: calc.speed, height: calc.height, damage: calc.damage });
  else withheld.basic = levels.basic;
  if (levels.detail <= level) Object.assign(out, { changes: calc.changes.map((change) => ({ ...change })), abilities: calc.abilities.map((ability) => ({ ...ability })), infectionRisk: calc.infectionRisk, hostDeath: { ...calc.hostDeath }, nextCard: calc.nextCard });
  else if (calcHasDetails(calc)) withheld.detail = levels.detail;
  return withheld.basic !== undefined || withheld.detail !== undefined ? { ...out, withheld } : out;
}

/** «75–800», «1500», «—»: HP as the visitor reads it. */
export function hpText(calc: Pick<VirusCalc, "hpMin" | "hpMax">) {
  const { hpMin, hpMax } = calc;
  if (hpMin === null && hpMax === null) return "—";
  if (hpMin === null || hpMax === null || hpMin === hpMax) return String(hpMin ?? hpMax);
  return `${hpMin}–${hpMax}`;
}

/** A number as the visitor reads it: a decimal comma, «—» for none. */
export const numberText = (value: number | null) => (value === null ? "—" : String(value).replace(".", ","));
