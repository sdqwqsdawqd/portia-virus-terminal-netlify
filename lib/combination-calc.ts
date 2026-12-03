import type { VirusCombination } from "./portia-content.ts";
import { CALC_PARAMS, calcResetLabels, paramValue, type CalcAbility, type CalcParam, type CalcReset, type VirusCalc } from "./virus-calc.ts";

// Owner 2026-11-30 (round 5): «калькулятор, чтобы именно расчёт работал хорошо». The calculator of a combination, from «Данные для расчёта» of «База
// вирусов» (the viewer's own copy: what is closed to them is not counted, and the result says so). Transparent rules, each step shown:
//   1. The chain goes card by card. A card may reset parameters of the NEXT card (its own «Сбрасывает у следующей карты»): those parameters of every
//      entry of the next card are then out of the count (owner: «некоторые вирусы сбрасывают параметры следующей карты»; the first card is not the
//      main one). Owner 2026-12-02 (round 9): this is set on the card of the combination, never in a virus's dossier — it is the state of this chain.
//   2. A parameter is the average of the entries that count, weighted by their count (×N): the smallest variants give «от», the largest «до».
//   3. Abilities: every ability of an entry that counts (once by name), with the virus it comes from.
//   4. Risk of infecting those around: 1 − Π(1 − p)^count over the entries. Death of the host: an entry's chance applies when the chain holds at
//      least its threshold of viruses IN ALL (model section 8.2; no threshold: always); survival = Π(1 − chance).
//   5. The verdict (an estimate): survival × (1 − infection risk) — «Провал» below 25 %, «Рискованно» below 50 %, «Пригодно» below 75 %, «Надёжно».
//      Every entry with no data, and every closed one, is listed: the estimate is then approximate.

export type CalcSpan = { min: number; max: number };
export type CalcResultAbility = CalcAbility & { from: string };
export type CalcResultDeath = { from: string; chance: number; threshold: number | null; delay: number | null; note: string; active: boolean };
export type CalcResultReset = { card: number; by: string; what: CalcReset[] };
export type CalcResultInfection = { from: string; routes: string[]; reach: number | null };
export type CalcVerdict = "fail" | "risky" | "fit" | "reliable";
export const calcVerdictLabels: Record<CalcVerdict, string> = { fail: "Провал", risky: "Рискованно", fit: "Пригодно", reliable: "Надёжно" };

export type CombinationCalcResult = {
  /** Viruses and pathogens in the chain (the counts summed), and how many of them have data. */
  total: number;
  counted: number;
  stats: Record<CalcParam, CalcSpan | null>;
  abilities: CalcResultAbility[];
  infects: CalcResultInfection[];
  infectionKnown: boolean;
  survival: number;
  deaths: CalcResultDeath[];
  resets: CalcResultReset[];
  /** Names with no data at all. */
  missing: string[];
  /** Something was not counted because the viewer's level closes it (a closed name, closed numbers or details). */
  closed: boolean;
  score: number;
  verdict: CalcVerdict;
  /** The minuses of the bioweapon (owner: «мало минусов по скорости, урону и ХП и нет шанса случайного заражения»). */
  minuses: string[];
};

const round1 = (value: number) => Math.round(value * 10) / 10;
const cardName = (index: number) => `Карта ${String(index + 1).padStart(2, "0")}`;

// Owner 2026-12-02 (plan step 2): an entry may name a variation of its record, and then the numbers counted are the variation's own.
export function calculateCombination(combination: Pick<VirusCombination, "cards">, dataOf: (name: string, mutation?: string) => VirusCalc | undefined): CombinationCalcResult {
  const sums = Object.fromEntries(CALC_PARAMS.map((param) => [param, { weight: 0, min: 0, max: 0 }])) as Record<CalcParam, { weight: number; min: number; max: number }>;
  const abilities: CalcResultAbility[] = [];
  const deathsRaw: { from: string; chance: number; threshold: number | null; delay: number | null; note: string }[] = [];
  const resets: CalcResultReset[] = [];
  const missing: string[] = [];
  const infects: CalcResultInfection[] = [];
  let infectionKnown = false;
  let total = 0;
  let counted = 0;
  let closed = false;
  let carried = new Set<CalcReset>();
  combination.cards.forEach((card, cardIndex) => {
    const resetHere = carried;
    const next = new Set<CalcReset>();
    for (const entry of card.entries) {
      total += entry.count;
      if (entry.withheld) { closed = true; continue; }
      const data = dataOf(entry.name, entry.mutation);
      if (!data) { if (!missing.includes(entry.name)) missing.push(entry.name); continue; }
      if (data.withheld) closed = true;
      counted += entry.count;
      for (const param of CALC_PARAMS) {
        const variants = data.stats[param];
        if (!variants.length || resetHere.has(param)) continue;
        sums[param].weight += entry.count;
        sums[param].min += entry.count * variants[0].value;
        sums[param].max += entry.count * variants[variants.length - 1].value;
      }
      if (!resetHere.has("abilities")) for (const ability of data.abilities) if (!abilities.some((item) => item.name.toLocaleLowerCase("ru") === ability.name.toLocaleLowerCase("ru"))) abilities.push({ ...ability, from: entry.name });
      // Owner 2026-12-02 (round 12): the risk is no longer a percent — an entry that infects those around is a minus of the mixture, by its routes.
      if (data.infects) { infectionKnown = true; if (data.infects === "yes") infects.push({ from: entry.name, routes: data.infectionRoutes ?? [], reach: data.infectionReach }); }
      if (data.hostDeath.chance !== null && !deathsRaw.some((death) => death.from === entry.name)) deathsRaw.push({ from: entry.name, chance: data.hostDeath.chance, threshold: data.hostDeath.threshold, delay: data.hostDeath.delay, note: data.hostDeath.note });
    }
    if (card.resets?.length && cardIndex < combination.cards.length - 1) {
      resets.push({ card: cardIndex + 2, by: cardName(cardIndex), what: [...card.resets] });
      for (const reset of card.resets) next.add(reset);
    }
    carried = next;
  });
  const stats = Object.fromEntries(CALC_PARAMS.map((param) => {
    const sum = sums[param];
    if (!sum.weight) return [param, null];
    const at = (value: number) => (param === "hp" ? paramValue("hp", value) ?? 0 : round1(value));
    return [param, { min: at(sum.min / sum.weight), max: at(sum.max / sum.weight) }];
  })) as Record<CalcParam, CalcSpan | null>;
  // Owner 2026-12-02 (model 26.2, section 8.2 — fixed in plan step 3): the threshold counts the TOTAL number of viruses the host carries, not how
  // many of that one virus. «От трёх вирусов — 50 %» means three viruses in the chain, whichever they are. Withheld entries count too: the host
  // carries them whether the reader may name them or not.
  const deaths = deathsRaw.map((death) => ({ ...death, active: death.threshold === null || total >= death.threshold }));
  const survivalKeep = deaths.reduce((keep, death) => (death.active ? keep * (1 - death.chance / 100) : keep), 1);
  const survival = Math.round(survivalKeep * 100);
  // A mixture that infects those around is worth less as a bioweapon: each entry that does takes a fifth off, down to a half.
  const infectionKeep = Math.max(0.5, 1 - 0.2 * infects.length);
  const score = Math.round(survivalKeep * infectionKeep * 100);
  const verdict: CalcVerdict = survival === 0 || score < 25 ? "fail" : score < 50 ? "risky" : score < 75 ? "fit" : "reliable";
  const minuses: string[] = [];
  for (const death of deaths) if (death.active && death.chance > 0) minuses.push(`Носитель может погибнуть от ${death.from}: ${death.chance} %${death.delay !== null ? ` через ${String(death.delay).replace(".", ",")} с` : ""}`);
  for (const item of infects) minuses.push(`${item.from} заражает окружающих${item.routes.length ? `: ${item.routes.join(", ")}` : ""}${item.reach !== null ? ` · до ${String(item.reach).replace(".", ",")} ст` : ""}`);
  for (const reset of resets) minuses.push(`${reset.by} сбрасывает у карты ${String(reset.card).padStart(2, "0")}: ${reset.what.map((what) => calcResetLabels[what]).join(", ")}`);
  if (missing.length) minuses.push(`Нет данных: ${missing.join(", ")}`);
  if (closed) minuses.push("Часть данных закрыта допуском");
  return { total, counted, stats, abilities, infects, infectionKnown, survival, deaths, resets, missing, closed, score, verdict, minuses };
}
