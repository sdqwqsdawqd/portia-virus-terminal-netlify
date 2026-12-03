import assert from "node:assert/strict";
import test from "node:test";
import { calcLookup, calculateCombination, calculateWithRules, chainEntriesOf } from "./combination-calc.ts";
import { normalizeVirusCalc, type VirusCalc } from "./virus-calc.ts";
import type { CombinationRule } from "./combination-rules.ts";
import type { Virus } from "./portia-content.ts";

const data: Record<string, VirusCalc> = {
  Z: normalizeVirusCalc({ stats: { hp: [{ value: 75, label: "мелкий" }, { value: 300 }, { value: 800, label: "крупный" }], speed: [16, 20] }, abilities: [{ name: "Ярость", cooldown: 30 }] })!,
  Parasite: normalizeVirusCalc({ stats: { hp: [300, 700], speed: [12] }, infects: "yes", infectionRoutes: ["Аэрозольный"] })!,
  Cold: normalizeVirusCalc({ stats: { hp: [50, 100], speed: [10] } })!,
  X: normalizeVirusCalc({ stats: { hp: [80, 100] }, hostDeath: { chance: 100, delay: 10 } })!,
  Pact: normalizeVirusCalc({ stats: { hp: [500] }, hostDeath: { chance: 50, threshold: 3 } })!,
  Vendetta: normalizeVirusCalc({ stats: { hp: [5000], speed: [20] } })!,
  Ghost: normalizeVirusCalc({ stats: { hp: [800] } })!,
};
const of = (name: string) => data[name];
const card = (...entries: [string, number][]) => ({ entries: entries.map(([name, count]) => ({ source: "catalog" as const, name, count })) });

test("owner 2026-12-02/03: viruses do not mix — every number is the one of the LATEST entry that has it, and it says whose", () => {
  const result = calculateCombination({ cards: [card(["Z", 2]), card(["Parasite", 1])] }, of);
  // No averages any more: Parasite stands later in the chain, so its HP and speed stand.
  assert.deepEqual(result.stats.hp, { min: 300, max: 700, from: "Parasite" });
  assert.deepEqual(result.stats.speed, { min: 12, max: 12, from: "Parasite" });
  assert.equal(result.stats.height, null, "no data — no number");
  assert.equal(result.base.hp, 300, "the rules get one number: the lower end of what stands");
  assert.equal(result.base.height, null);
  assert.deepEqual(result.abilities.map((ability) => [ability.name, ability.from]), [["Ярость", "Z"]], "abilities still add up from every card");
  assert.deepEqual(result.infects.map((item) => [item.from, item.routes]), [["Parasite", ["Аэрозольный"]]]);
  assert.equal(result.survival, 100);
  assert.equal(result.total, 3);
  // Owner 2026-12-03: «хватит чисел» — no verdict, no score.
  assert.equal("verdict" in result, false);
  assert.equal("score" in result, false);
  // A record that has no number of a parameter does not wipe the earlier one.
  const kept = calculateCombination({ cards: [card(["Vendetta", 1]), card(["Ghost", 1])] }, of);
  assert.deepEqual(kept.stats.hp, { min: 800, max: 800, from: "Ghost" });
  assert.deepEqual(kept.stats.speed, { min: 20, max: 20, from: "Vendetta" }, "Ghost has no speed, so Vendetta's stays");
});

test("owner 2026-12-02 (round 9): a CARD of the combination resets the next card — the rule lives on the card, not in a virus's dossier", () => {
  const result = calculateCombination({ cards: [{ ...card(["Cold", 1]), resets: ["hp", "abilities"] as const }, card(["Z", 1]), card(["Parasite", 1])] }, of);
  // Card 2 (Z): its HP and abilities are out of the count; its speed counts; Parasite on card 3 is not reset.
  assert.deepEqual(result.stats.hp, { min: 300, max: 700, from: "Parasite" });
  const skipped = calculateCombination({ cards: [{ ...card(["Cold", 1]), resets: ["hp"] as const }, card(["Z", 1])] }, of);
  assert.deepEqual(skipped.stats.hp, { min: 50, max: 100, from: "Cold" }, "Z's HP is reset, so Cold's stays");
  assert.deepEqual(skipped.stats.speed, { min: 16, max: 20, from: "Z" }, "the speed of Z is not reset");
  assert.deepEqual(result.abilities, []);
  assert.deepEqual(result.resets, [{ card: 2, by: "Карта 01", what: ["hp", "abilities"] }]);
  assert.ok(result.notes.some((line) => line.startsWith("Карта 01 сбрасывает у карты 02")));
  const last = calculateCombination({ cards: [card(["Z", 1]), { ...card(["Cold", 1]), resets: ["hp"] as const }] }, of);
  assert.deepEqual(last.resets, [], "the last card resets nothing");
  assert.deepEqual(calculateCombination({ cards: [card(["Cold", 1]), card(["Z", 1])] }, of).resets, [], "no rule on the card — no reset");
});

test("the death of the host: always, or from a threshold of viruses in the chain IN ALL; survival is a number", () => {
  assert.equal(calculateCombination({ cards: [card(["X", 1])] }, of).survival, 0);
  const below = calculateCombination({ cards: [card(["Pact", 2])] }, of);
  assert.equal(below.survival, 100, "two viruses of three — the rule does not apply yet");
  assert.equal(below.deaths[0].active, false);
  const above = calculateCombination({ cards: [card(["Pact", 2]), card(["Pact", 1])] }, of);
  assert.equal(above.survival, 50);
  // Owner 2026-12-02 (model section 8.2): the threshold is the host's total count, not the count of that one virus — two Pacts and one other
  // virus already make three, so the rule applies. Before plan step 3 this case was counted as two and let the host live.
  const mixed = calculateCombination({ cards: [card(["Pact", 2]), card(["Z", 1])] }, of);
  assert.equal(mixed.total, 3);
  assert.equal(mixed.deaths.find((death) => death.from === "Pact")?.active, true, "three viruses in all reach the threshold");
  assert.equal(mixed.survival, 50);
  // A withheld entry is carried by the host too, so it counts towards the threshold even when the reader may not name it.
  const withWithheld = calculateCombination({ cards: [card(["Pact", 2]), { entries: [{ source: "catalog" as const, name: "", count: 1, withheld: true as const }] }] }, of);
  assert.equal(withWithheld.deaths.find((death) => death.from === "Pact")?.active, true);
});

test("owner 2026-12-02 (plan step 2): an entry that names a variation is counted by the variation's own numbers", () => {
  const variation = normalizeVirusCalc({ stats: { hp: [900], speed: [30] } })!;
  const withVariation = (name: string, mutation?: string) => (mutation === "вариация 3" ? variation : of(name));
  const plain = calculateCombination({ cards: [card(["Z", 1])] }, withVariation);
  const picked = calculateCombination({ cards: [{ entries: [{ source: "catalog" as const, name: "Z", count: 1, mutation: "вариация 3" }] }] }, withVariation);
  assert.deepEqual(plain.stats.hp, { min: 75, max: 800, from: "Z" }, "the virus itself");
  assert.deepEqual(picked.stats.hp, { min: 900, max: 900, from: "Z (вариация 3)" }, "its variation, and it says so");
  assert.deepEqual(picked.stats.speed, { min: 30, max: 30, from: "Z (вариация 3)" });
});

test("no data and closed data are listed, never guessed", () => {
  const result = calculateCombination({ cards: [{ entries: [{ source: "catalog", name: "", count: 2, withheld: true }, { source: "catalog", name: "Ghost", count: 1 }] }, card(["Z", 1])] }, (name) => (name === "Z" ? { ...data.Z, withheld: { abilities: 4 as const } } : undefined));
  assert.deepEqual(result.missing, ["Ghost"]);
  assert.equal(result.closed, true);
  assert.equal(result.total, 4);
  assert.equal(result.counted, 1);
  assert.ok(result.notes.includes("Нет данных: Ghost") && result.notes.includes("Часть данных закрыта допуском"));
});

test("owner 2026-12-03: the calculator takes real records — the lookup finds a record by name or code, and its variation by its own key", () => {
  const records = [
    { id: "v1", name: "Вендета", code: "VND", mutations: [{ name: "вариация 2", description: "", image: "", calc: normalizeVirusCalc({ stats: { hp: [7000] } })! }], calc: data.Vendetta },
    { id: "v2", name: "Гост", code: "GST", mutations: [], calc: data.Ghost },
    { id: "v3", name: "Пустой", code: "", mutations: [] },
  ] as unknown as Virus[];
  const lookup = calcLookup(records);
  assert.equal(lookup("Вендета"), data.Vendetta);
  assert.equal(lookup("vnd"), data.Vendetta, "by code, whatever the case");
  assert.equal(lookup("Вендета", "вариация 2")?.stats.hp[0].value, 7000);
  assert.equal(lookup("Вендета", "нет такой"), undefined, "a variation that is not there has no numbers, the virus's are not taken instead");
  assert.equal(lookup("Пустой"), undefined, "a record without data has none");
  assert.equal(calcLookup(undefined)("Вендета"), undefined);
});

test("owner 2026-12-03: the chain's numbers, then the rules on top — Вендета + Гост gives two branches of 1/2", () => {
  const cards = [card(["Vendetta", 1]), card(["Ghost", 1])];
  assert.deepEqual(chainEntriesOf(cards), [{ name: "Vendetta", count: 1, card: 0 }, { name: "Ghost", count: 1, card: 1 }]);
  const rule: CombinationRule = {
    id: "ghost",
    parts: [{ name: "Vendetta" }, { name: "Ghost" }],
    outcomes: [
      { name: "1500 ХП", actions: [{ param: "hp", kind: "set", value: 1500 }] },
      { name: "300 ХП", actions: [{ param: "hp", kind: "set", value: 300 }] },
    ],
  };
  const { calc, branches, cut } = calculateWithRules(cards, of, [rule]);
  assert.deepEqual(calc.stats.hp, { min: 800, max: 800, from: "Ghost" }, "without the rule the later record stands");
  assert.equal(cut, false);
  assert.deepEqual(branches.map((branch) => [branch.stats.hp, branch.chanceText]), [[1500, "1/2"], [300, "1/2"]]);
  assert.deepEqual(branches[0].stats.speed, 20, "a parameter the rule does not touch keeps the chain's number");
  // No rule for the chain — no branch, the chain's own numbers are the answer.
  assert.deepEqual(calculateWithRules([card(["Z", 1])], of, [rule]).branches, []);
  // A withheld entry has no name, so it can never satisfy a part of a rule.
  assert.deepEqual(chainEntriesOf([{ entries: [{ source: "catalog", name: "", count: 1, withheld: true }] }]), []);
});
