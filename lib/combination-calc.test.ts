import assert from "node:assert/strict";
import test from "node:test";
import { calculateCombination } from "./combination-calc.ts";
import { normalizeVirusCalc, type VirusCalc } from "./virus-calc.ts";

const data: Record<string, VirusCalc> = {
  Z: normalizeVirusCalc({ stats: { hp: [{ value: 75, label: "мелкий" }, { value: 300 }, { value: 800, label: "крупный" }], speed: [16, 20] }, abilities: [{ name: "Ярость", cooldown: 30 }] })!,
  Parasite: normalizeVirusCalc({ stats: { hp: [300, 700], speed: [12] }, infects: "yes", infectionRoutes: ["Аэрозольный"] })!,
  Cold: normalizeVirusCalc({ stats: { hp: [50, 100], speed: [10] } })!,
  X: normalizeVirusCalc({ stats: { hp: [80, 100] }, hostDeath: { chance: 100, delay: 10 } })!,
  Pact: normalizeVirusCalc({ stats: { hp: [500] }, hostDeath: { chance: 50, threshold: 3 } })!,
};
const of = (name: string) => data[name];
const card = (...entries: [string, number][]) => ({ entries: entries.map(([name, count]) => ({ source: "catalog" as const, name, count })) });

test("owner 2026-11-30 (round 5): every parameter is the average of the entries weighted by ×N, the smallest variants «от», the largest «до»", () => {
  const result = calculateCombination({ cards: [card(["Z", 2]), card(["Parasite", 1])] }, of);
  // HP from: (2×75 + 1×300) / 3 = 150; to: (2×800 + 700) / 3 ≈ 766.7 → 775 on the grid.
  assert.deepEqual(result.stats.hp, { min: 150, max: 775 });
  assert.deepEqual(result.stats.speed, { min: 14.7, max: 17.3 });
  assert.equal(result.stats.height, null, "no data — no number");
  assert.deepEqual(result.abilities.map((ability) => [ability.name, ability.from]), [["Ярость", "Z"]]);
  assert.deepEqual(result.infects.map((item) => [item.from, item.routes]), [["Parasite", ["Аэрозольный"]]]);
  assert.equal(result.survival, 100);
  assert.equal(result.score, 80);
  assert.equal(result.verdict, "reliable");
  assert.equal(result.total, 3);
});

test("owner 2026-12-02 (round 9): a CARD of the combination resets the next card — the rule lives on the card, not in a virus's dossier", () => {
  const result = calculateCombination({ cards: [{ ...card(["Cold", 1]), resets: ["hp", "abilities"] as const }, card(["Z", 1]), card(["Parasite", 1])] }, of);
  // Card 2 (Z): its HP and abilities are out of the count; its speed counts.
  assert.deepEqual(result.stats.hp, { min: 175, max: 400 }, "(50 + 300) / 2, (100 + 700) / 2");
  assert.deepEqual(result.abilities, []);
  assert.deepEqual(result.resets, [{ card: 2, by: "Карта 01", what: ["hp", "abilities"] }]);
  assert.ok(result.minuses.some((line) => line.startsWith("Карта 01 сбрасывает у карты 02")));
  const last = calculateCombination({ cards: [card(["Z", 1]), { ...card(["Cold", 1]), resets: ["hp"] as const }] }, of);
  assert.deepEqual(last.resets, [], "the last card resets nothing");
  assert.deepEqual(calculateCombination({ cards: [card(["Cold", 1]), card(["Z", 1])] }, of).resets, [], "no rule on the card — no reset");
});

test("the death of the host: always, or from a threshold of viruses in the chain IN ALL; survival and the verdict", () => {
  assert.equal(calculateCombination({ cards: [card(["X", 1])] }, of).verdict, "fail");
  assert.equal(calculateCombination({ cards: [card(["X", 1])] }, of).survival, 0);
  const below = calculateCombination({ cards: [card(["Pact", 2])] }, of);
  assert.equal(below.survival, 100, "two viruses of three — the rule does not apply yet");
  assert.equal(below.deaths[0].active, false);
  const above = calculateCombination({ cards: [card(["Pact", 2]), card(["Pact", 1])] }, of);
  assert.equal(above.survival, 50);
  assert.equal(above.verdict, "fit");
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
  assert.deepEqual(plain.stats.hp, { min: 75, max: 800 }, "the virus itself");
  assert.deepEqual(picked.stats.hp, { min: 900, max: 900 }, "its variation");
  assert.deepEqual(picked.stats.speed, { min: 30, max: 30 });
});

test("no data and closed data are listed, never guessed", () => {
  const result = calculateCombination({ cards: [{ entries: [{ source: "catalog", name: "", count: 2, withheld: true }, { source: "catalog", name: "Ghost", count: 1 }] }, card(["Z", 1])] }, (name) => (name === "Z" ? { ...data.Z, withheld: { abilities: 4 as const } } : undefined));
  assert.deepEqual(result.missing, ["Ghost"]);
  assert.equal(result.closed, true);
  assert.equal(result.total, 4);
  assert.equal(result.counted, 1);
  assert.ok(result.minuses.includes("Нет данных: Ghost") && result.minuses.includes("Часть данных закрыта допуском"));
});
