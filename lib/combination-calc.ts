import type { CombinationCard, Virus } from "./portia-content.ts";
import { virusNameKey } from "./virus-catalog.ts";
import { CALC_PARAMS, calcResetLabels, type CalcAbility, type CalcParam, type CalcReset, type VirusCalc } from "./virus-calc.ts";
import { ruleBranches, type ChainEntry, type CombinationRule, type RuleBranch } from "./combination-rules.ts";

// Owner 2026-11-30 (round 5), rebuilt 2026-12-03: the calculator of combinations (26.2-CALC-RULES.md). It is a separate thing of the editor
// (components/portia-editor-calculator.tsx), not a block of a combination: the owner takes real records of «База вирусов» and joins them.
// The rules, in the order they apply:
//   1. The chain goes card by card. A card may reset parameters of the NEXT card (set on the card, never in a dossier): those parameters of every
//      entry of the next card are out of the count.
//   2. Viruses do NOT mix, they overwrite (owner 2026-12-02, model section 7): a number of the chain is the one of the LATEST entry that has it —
//      «позднее перезаписывает». Its name is kept, so the reader sees whose number stands. No averages.
//   3. Then the rules of combinations (lib/combination-rules.ts) apply on top: they set, lower, add or multiply, and split into mutations whose
//      chance is counted (1/N), never typed.
//   4. Abilities: every ability of an entry that counts (once by name), with the virus it comes from.
//   5. Death of the host: an entry's chance applies when the chain holds at least its threshold of viruses IN ALL (model section 8.2; no threshold:
//      always); survival = Π(1 − chance). The chance is the owner's own number.
//   Owner 2026-12-03: «хватит чисел» — there is no verdict and no score. Every entry with no data, and every closed one, is named, never guessed.

/** The number of a parameter as the chain gives it: the span of the record's own variants, and that record's name. */
export type CalcResultStat = { min: number; max: number; from: string };
export type CalcResultAbility = CalcAbility & { from: string };
export type CalcResultDeath = { from: string; chance: number; threshold: number | null; delay: number | null; note: string; active: boolean };
export type CalcResultReset = { card: number; by: string; what: CalcReset[] };
export type CalcResultInfection = { from: string; routes: string[]; reach: number | null };

export type CombinationCalcResult = {
  /** Viruses and pathogens in the chain (the counts summed), and how many of them have data. */
  total: number;
  counted: number;
  stats: Record<CalcParam, CalcResultStat | null>;
  /** One number per parameter for the rules (the lower end of the span that stands); no data is null. */
  base: Record<CalcParam, number | null>;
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
  /** What a reader must know about the mixture: deaths, infection, resets, missing and closed data. Facts, not a judgement. */
  notes: string[];
};

const cardName = (index: number) => `Карта ${String(index + 1).padStart(2, "0")}`;

/**
 * The data of a record by its name or code (the first record that carries it), and of its variations under their own keys (plan step 2): a card
 * naming «Гу вирус (вариация 3)» counts the variation's numbers, not the virus's.
 */
export function calcLookup(records: readonly Virus[] | undefined): (name: string, mutation?: string) => VirusCalc | undefined {
  const byKey = new Map<string, VirusCalc>();
  for (const virus of records ?? []) {
    for (const key of [virusNameKey(virus.name), virusNameKey(virus.code)]) {
      if (!key) continue;
      if (virus.calc && !byKey.has(key)) byKey.set(key, virus.calc);
      for (const mutation of virus.mutations) {
        const own = `${key}\u0000${virusNameKey(mutation.name)}`;
        if (mutation.calc && !byKey.has(own)) byKey.set(own, mutation.calc);
      }
    }
  }
  return (name, mutation) => byKey.get(mutation ? `${virusNameKey(name)}\u0000${virusNameKey(mutation)}` : virusNameKey(name));
}

// Owner 2026-12-02 (plan step 2): an entry may name a variation of its record, and then the numbers counted are the variation's own.
export function calculateCombination(combination: { cards: readonly CombinationCard[] }, dataOf: (name: string, mutation?: string) => VirusCalc | undefined): CombinationCalcResult {
  const stats = Object.fromEntries(CALC_PARAMS.map((param) => [param, null])) as Record<CalcParam, CalcResultStat | null>;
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
      const label = entry.mutation ? `${entry.name} (${entry.mutation})` : entry.name;
      if (!data) { if (!missing.includes(label)) missing.push(label); continue; }
      if (data.withheld) closed = true;
      counted += entry.count;
      // «Позднее перезаписывает»: the latest entry that has the parameter takes it, whatever stood before.
      for (const param of CALC_PARAMS) {
        const variants = data.stats[param];
        if (!variants.length || resetHere.has(param)) continue;
        stats[param] = { min: variants[0].value, max: variants[variants.length - 1].value, from: label };
      }
      if (!resetHere.has("abilities")) for (const ability of data.abilities) if (!abilities.some((item) => item.name.toLocaleLowerCase("ru") === ability.name.toLocaleLowerCase("ru"))) abilities.push({ ...ability, from: label });
      // Owner 2026-12-02 (round 12): the risk is no longer a percent — an entry that infects those around is said, by its routes.
      if (data.infects) { infectionKnown = true; if (data.infects === "yes") infects.push({ from: label, routes: data.infectionRoutes ?? [], reach: data.infectionReach }); }
      if (data.hostDeath.chance !== null && !deathsRaw.some((death) => death.from === label)) deathsRaw.push({ from: label, chance: data.hostDeath.chance, threshold: data.hostDeath.threshold, delay: data.hostDeath.delay, note: data.hostDeath.note });
    }
    if (card.resets?.length && cardIndex < combination.cards.length - 1) {
      resets.push({ card: cardIndex + 2, by: cardName(cardIndex), what: [...card.resets] });
      for (const reset of card.resets) next.add(reset);
    }
    carried = next;
  });
  const base = Object.fromEntries(CALC_PARAMS.map((param) => [param, stats[param]?.min ?? null])) as Record<CalcParam, number | null>;
  // Owner 2026-12-02 (model 26.2, section 8.2 — fixed in plan step 3): the threshold counts the TOTAL number of viruses the host carries, not how
  // many of that one virus. «От трёх вирусов — 50 %» means three viruses in the chain, whichever they are. Withheld entries count too: the host
  // carries them whether the reader may name them or not.
  const deaths = deathsRaw.map((death) => ({ ...death, active: death.threshold === null || total >= death.threshold }));
  const survival = Math.round(deaths.reduce((keep, death) => (death.active ? keep * (1 - death.chance / 100) : keep), 1) * 100);
  const notes: string[] = [];
  for (const death of deaths) if (death.active && death.chance > 0) notes.push(`Носитель может погибнуть от ${death.from}: ${death.chance} %${death.delay !== null ? ` через ${String(death.delay).replace(".", ",")} с` : ""}`);
  for (const item of infects) notes.push(`${item.from} заражает окружающих${item.routes.length ? `: ${item.routes.join(", ")}` : ""}${item.reach !== null ? ` · до ${String(item.reach).replace(".", ",")} ст` : ""}`);
  for (const reset of resets) notes.push(`${reset.by} сбрасывает у карты ${String(reset.card).padStart(2, "0")}: ${reset.what.map((what) => calcResetLabels[what]).join(", ")}`);
  if (missing.length) notes.push(`Нет данных: ${missing.join(", ")}`);
  if (closed) notes.push("Часть данных закрыта допуском");
  return { total, counted, stats, base, abilities, infects, infectionKnown, survival, deaths, resets, missing, closed, notes };
}

/** The entries of the chain as the rules see them: name, variation, count and the card they stand on. A withheld entry has no name to match. */
export function chainEntriesOf(cards: readonly CombinationCard[]): ChainEntry[] {
  return cards.flatMap((card, index) => card.entries.filter((entry) => !entry.withheld && entry.name.trim() !== "").map((entry) => ({
    name: entry.name,
    count: entry.count,
    card: index,
    ...(entry.mutation ? { mutation: entry.mutation } : {}),
  })));
}

/** The whole answer of the calculator: the chain's own numbers, then the branches the rules of combinations make of it. */
export function calculateWithRules(
  cards: readonly CombinationCard[],
  dataOf: (name: string, mutation?: string) => VirusCalc | undefined,
  rules: readonly CombinationRule[],
): { calc: CombinationCalcResult; branches: RuleBranch[]; cut: boolean } {
  const calc = calculateCombination({ cards }, dataOf);
  const { branches, cut } = ruleBranches(rules, chainEntriesOf(cards), calc.base);
  return { calc, branches, cut };
}
