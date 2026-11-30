import assert from "node:assert/strict";
import test from "node:test";
import { normalizePortiaContent } from "./portia-content-normalize.ts";
import { emptyPortiaContent, type Virus } from "./portia-content.ts";
import { redactContentForViewer, withoutViewerMarkers } from "./level-redact.ts";
import { isViewerShapedContent } from "./level-placeholders.ts";
import { calcLevels, normalizeVirusCalc, numberText, redactVirusCalc, snapHp, spanText, MAX_CALC_ABILITIES, MAX_CALC_VARIANTS } from "./virus-calc.ts";

test("owner 2026-11-29 (round 4): HP is a number on the detailed grid — 5 to 100, 25 to 1000, 100 to 5000, 500 above", () => {
  assert.equal(snapHp(77), 75);
  assert.equal(snapHp(78), 80);
  assert.equal(snapHp(810), 800);
  assert.equal(snapHp(1999), 2000);
  assert.equal(snapHp(4140), 4100);
  assert.equal(snapHp(7300), 7500);
  assert.equal(snapHp("1 500"), 1500);
  assert.equal(snapHp(-5), 0);
  assert.equal(snapHp(10 ** 9), 100_000);
  for (const junk of [null, undefined, "", "abc", Number.NaN, Infinity, {}]) assert.equal(snapHp(junk), null);
});

test("owner 2026-11-30 (round 5): every number is a list of variants, smallest first, each with an optional label", () => {
  const calc = normalizeVirusCalc({
    stats: { hp: [{ value: 810, label: " крупный " }, 75, { value: 300 }, { value: 75 }, { value: "x" }], speed: ["16,25", { value: 24, label: "в  ярости" }], height: [5.55], damage: [-3], mana: [1] },
    junk: 1,
    abilities: [{ name: " Рывок ", cooldown: 12, duration: "3,5", description: "Бросок вперёд", extra: true }, { name: "  " }],
    infectionRisk: 140, hostDeath: { chance: 12.6, threshold: 0, delay: "10", note: "через 10 с" }, nextCard: { resets: ["hp", "mana", "abilities"], note: "сброс" }, basicLevel: 2, detailLevel: "x",
  })!;
  assert.deepEqual(calc.stats.hp, [{ value: 75, label: "" }, { value: 300, label: "" }, { value: 800, label: "крупный" }], "sorted, on the grid, one per value and label");
  assert.deepEqual(calc.stats.speed, [{ value: 16.3, label: "" }, { value: 24, label: "в ярости" }]);
  assert.deepEqual(calc.stats.height, [{ value: 5.6, label: "" }]);
  assert.deepEqual(calc.stats.damage, [{ value: 0, label: "" }]);
  assert.ok(!("mana" in calc.stats) && !("junk" in calc));
  assert.deepEqual(calc.abilities, [{ name: "Рывок", cooldown: 12, duration: 3.5, description: "Бросок вперёд" }]);
  assert.equal(calc.infectionRisk, 100);
  assert.deepEqual(calc.hostDeath, { chance: 13, threshold: 1, delay: 10, note: "через 10 с" });
  assert.deepEqual(calc.nextCard, { resets: ["hp", "abilities"], note: "сброс" });
  assert.equal(calc.basicLevel, 2);
  assert.equal(calc.detailLevel, 5, "a damaged level is the highest");
  assert.equal(normalizeVirusCalc({ stats: { hp: Array.from({ length: 40 }, (_, index) => index * 5) } })!.stats.hp.length, MAX_CALC_VARIANTS);
  assert.equal(normalizeVirusCalc({}), undefined);
  assert.equal(normalizeVirusCalc({ stats: { hp: [""] }, abilities: [{ name: "" }] }), undefined);
  assert.equal(normalizeVirusCalc("x"), undefined);
  assert.equal(normalizeVirusCalc({ abilities: Array.from({ length: 40 }, (_, index) => ({ name: `A${index}` })) })!.abilities.length, MAX_CALC_ABILITIES);
});

test("the data of round 4 (from–to, one number, changes with a condition, a text of the next card) is read into the variants", () => {
  const calc = normalizeVirusCalc({ hpMin: 1000, hpMax: 2000, speed: 16, changes: [{ param: "speed", value: 24, condition: "в ярости" }], nextCard: "Сбрасывает ХП" })!;
  assert.deepEqual(calc.stats.hp.map((variant) => variant.value), [1000, 2000]);
  assert.deepEqual(calc.stats.speed, [{ value: 16, label: "" }, { value: 24, label: "в ярости" }]);
  assert.deepEqual(calc.nextCard, { resets: [], note: "Сбрасывает ХП" });
});

test("the levels: the numbers never below the record, the details never below the numbers", () => {
  assert.deepEqual(calcLevels({}, undefined), { basic: 1, detail: 1 });
  assert.deepEqual(calcLevels({ basicLevel: 1, detailLevel: 1 }, 3), { basic: 3, detail: 3 });
  assert.deepEqual(calcLevels({ basicLevel: 2, detailLevel: 4 }, 1), { basic: 2, detail: 4 });
  assert.deepEqual(calcLevels({ basicLevel: 4, detailLevel: 2 }, 1), { basic: 4, detail: 4 });
});

const virus = (id: string, extra: Partial<Virus> = {}) => ({ id, code: id.toUpperCase(), name: `Name ${id}`, status: "", infectedImage: "", external: "", ppu: { health: "", speed: "", abilities: "" }, physiology: "", mutations: [], classification: { danger: "", spread: "", transmission: "", escapeRisk: "", mind: "", appearance: "", behavior: "" }, scientistLogs: [], ...extra });

test("security: a viewer gets only the part their level opens; below the details the numbers lose their labels; the marker is never stored", () => {
  const content = normalizePortiaContent({
    ...emptyPortiaContent,
    viruses: [virus("v1", { calc: { stats: { hp: [{ value: 1000, label: "" }, { value: 3000, label: "секретная ярость" }], speed: [{ value: 16, label: "" }] }, abilities: [{ name: "Рывок", cooldown: 12, duration: 3, description: "секрет" }], infectionRisk: 30, hostDeath: { chance: 50, threshold: 3, delay: null, note: "" }, nextCard: { resets: ["hp"], note: "" }, basicLevel: 2, detailLevel: 4 } as never })],
  })!;
  const slot = (id: string) => `slot-${id}`;
  const one = redactContentForViewer(content, 1, slot).viruses[0].calc!;
  assert.deepEqual(one.stats.hp, []);
  assert.deepEqual(one.abilities, []);
  assert.deepEqual(one.withheld, { basic: 2, detail: 4 });
  assert.ok(!JSON.stringify(one).includes("секрет") && !JSON.stringify(one).includes("3000"));
  const three = redactContentForViewer(content, 3, slot).viruses[0].calc!;
  assert.deepEqual(three.stats.hp, [{ value: 1000, label: "" }, { value: 3000, label: "" }], "the numbers without their labels");
  assert.deepEqual(three.nextCard.resets, []);
  assert.equal(three.infectionRisk, null);
  assert.deepEqual(three.withheld, { detail: 4 });
  assert.ok(!JSON.stringify(three).includes("секрет"));
  assert.ok(!("basicLevel" in three) && !("detailLevel" in three), "the levels are not sent");
  const five = redactContentForViewer(content, 5, slot).viruses[0].calc!;
  assert.equal(five.abilities[0].description, "секрет");
  assert.equal(five.stats.hp[1].label, "секретная ярость");
  assert.equal(five.withheld, undefined);
  const stored = withoutViewerMarkers(redactContentForViewer(content, 1, slot));
  assert.equal(stored.viruses[0].calc?.withheld, undefined, "a viewer's marker is never stored");
  const visitorCopy = normalizePortiaContent(redactContentForViewer(content, 1, slot))!;
  assert.deepEqual(visitorCopy.viruses[0].calc!.withheld, { basic: 2, detail: 4 }, "the visitor's copy keeps its marker through the client's normalizer");
  assert.ok(isViewerShapedContent({ ...visitorCopy, redaction: undefined }), "a copy carrying the marker is a viewer's copy: its save is refused");
  assert.deepEqual(normalizeVirusCalc({ withheld: "junk" })!.withheld, { basic: 5 }, "a damaged marker fails closed");
  assert.equal(redactVirusCalc(undefined, 1, 5), undefined, "a record with no data stays without it");
  assert.equal(redactVirusCalc(normalizeVirusCalc({ stats: { hp: [50] } })!, 1, 1)!.withheld, undefined, "no details — nothing is said closed");
});

test("the visitor's words: the span of the variants, a decimal comma", () => {
  assert.equal(spanText([{ value: 75, label: "" }, { value: 800, label: "" }]), "75–800");
  assert.equal(spanText([{ value: 1500, label: "" }]), "1500");
  assert.equal(spanText([]), "—");
  assert.equal(numberText(5.5), "5,5");
  assert.equal(numberText(null), "—");
});
