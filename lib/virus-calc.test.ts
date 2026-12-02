import assert from "node:assert/strict";
import test from "node:test";
import { normalizePortiaContent } from "./portia-content-normalize.ts";
import { emptyPortiaContent, type Virus } from "./portia-content.ts";
import { redactContentForViewer, withoutViewerMarkers } from "./level-redact.ts";
import { isViewerShapedContent } from "./level-placeholders.ts";
import { calcLevelOf, calcShows, normalizeVirusCalc, numberText, redactVirusCalc, snapHp, spanText, MAX_CALC_ABILITIES, MAX_CALC_VARIANTS } from "./virus-calc.ts";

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
    infects: "yes", infectionReach: 18.44, infectionRoutes: ["Аэрозольный", "Чужое"], hostDeath: { chance: 12.6, threshold: 0, delay: "10", note: "через 10 с" }, levels: { hp: 2, abilities: "x", mana: 3 }, shown: ["speed", "hp", "mana"],
  })!;
  assert.deepEqual(calc.stats.hp, [{ value: 75, label: "" }, { value: 300, label: "" }, { value: 800, label: "крупный" }], "sorted, on the grid, one per value and label");
  assert.deepEqual(calc.stats.speed, [{ value: 16.3, label: "" }, { value: 24, label: "в ярости" }]);
  assert.deepEqual(calc.stats.height, [{ value: 5.6, label: "" }]);
  assert.deepEqual(calc.stats.damage, [{ value: 0, label: "" }]);
  assert.ok(!("mana" in calc.stats) && !("junk" in calc));
  assert.deepEqual(calc.abilities, [{ name: "Рывок", cooldown: 12, duration: 3.5, damage: null, description: "Бросок вперёд" }]);
  // Owner 2026-12-02 (round 13): an ability may spread the virus itself — known ways only, in the order of the standard list.
  const spitting = normalizeVirusCalc({ abilities: [{ name: "Плевок", ways: ["След", "Брызги", "Чужое", "Брызги"], reach: 12.34 }, { name: "Тихая", ways: [], reach: 5 }] })!;
  assert.deepEqual(spitting.abilities[0].ways, ["Брызги", "След"]);
  assert.equal(spitting.abilities[0].reach, 12.3);
  assert.ok(!("ways" in spitting.abilities[1]), "no way is an ability that infects nobody");
  assert.equal(calc.infects, "yes");
  assert.equal(calc.infectionReach, 18.4);
  assert.deepEqual(calc.infectionRoutes, ["Аэрозольный"], "only the routes of the classification, by name");
  assert.deepEqual(calc.hostDeath, { chance: 13, threshold: 1, delay: 10, note: "через 10 с" });
  assert.ok(!("nextCard" in calc), "owner 2026-12-02: what the next card loses belongs to the combination's card, not here");
  assert.deepEqual(calc.levels, { hp: 2, abilities: 5 }, "a level per category; a damaged one is the highest and an unknown name is dropped");
  assert.deepEqual(calc.shown, ["hp", "speed"], "the categories the record shows, by name and in their order");
  assert.equal(normalizeVirusCalc({ stats: { hp: Array.from({ length: 40 }, (_, index) => index * 5) } })!.stats.hp.length, MAX_CALC_VARIANTS);
  assert.equal(normalizeVirusCalc({}), undefined);
  assert.equal(normalizeVirusCalc({ stats: { hp: [""] }, abilities: [{ name: "" }] }), undefined);
  assert.equal(normalizeVirusCalc("x"), undefined);
  assert.equal(normalizeVirusCalc({ abilities: Array.from({ length: 40 }, (_, index) => ({ name: `A${index}` })) })!.abilities.length, MAX_CALC_ABILITIES);
});

test("the data of round 4 (from–to, one number, changes with a condition) is read into the variants", () => {
  const calc = normalizeVirusCalc({ hpMin: 1000, hpMax: 2000, speed: 16, changes: [{ param: "speed", value: 24, condition: "в ярости" }] })!;
  assert.deepEqual(calc.stats.hp.map((variant) => variant.value), [1000, 2000]);
  assert.deepEqual(calc.stats.speed, [{ value: 16, label: "" }, { value: 24, label: "в ярости" }]);
});

test("owner 2026-12-02 (round 9): the two levels of rounds 4-8 are read as a level per category — the numbers from basicLevel, the rest from detailLevel", () => {
  const calc = normalizeVirusCalc({ stats: { hp: [100] }, abilities: [{ name: "Рывок" }], basicLevel: 2, detailLevel: 4 })!;
  assert.deepEqual(calc.levels, { hp: 2, speed: 2, jump: 2, height: 2, damage: 2, abilities: 4, infection: 4, death: 4 });
});

test("owner 2026-12-02 (round 9): a category's level is its own but never below the record's, and a hidden category is read by name", () => {
  assert.equal(calcLevelOf({}, "hp", undefined), 1);
  assert.equal(calcLevelOf({}, "hp", 3), 3, "never below the record");
  assert.equal(calcLevelOf({ levels: { hp: 2 } }, "hp", 4), 4);
  assert.equal(calcLevelOf({ levels: { hp: 4 } }, "hp", 1), 4);
  assert.equal(calcLevelOf({ levels: { hp: 4 } }, "death", 1), 1, "one category's level says nothing about another");
  const base = normalizeVirusCalc({ stats: { hp: [100] } })!;
  assert.equal(calcShows(base, "hp"), true);
  assert.equal(calcShows(base, "speed"), true, "owner 2026-12-02 (round 11): ХП, скорость и способности — the default three");
  assert.equal(calcShows(base, "abilities"), true);
  assert.equal(calcShows(base, "height"), false, "the rest is asked for only when it is wanted");
  assert.equal(calcShows(normalizeVirusCalc({ stats: { height: [5] } })!, "height"), true, "a category that already holds something is never hidden by a default");
  assert.equal(calcShows(normalizeVirusCalc({ stats: { hp: [100] }, shown: ["hp"] })!, "speed"), false, "an explicit list wins over the default");
  assert.equal(calcShows(undefined, "hp"), true);
});

const virus = (id: string, extra: Partial<Virus> = {}) => ({ id, code: id.toUpperCase(), name: `Name ${id}`, status: "", infectedImage: "", external: "", ppu: { health: "", speed: "", abilities: "" }, physiology: "", mutations: [], classification: { danger: "", spread: "", transmission: "", escapeRisk: "", mind: "", appearance: "", behavior: "" }, scientistLogs: [], ...extra });

test("security (round 9): a viewer gets only the categories their level opens, each said closed by name; the marker is never stored", () => {
  const content = normalizePortiaContent({
    ...emptyPortiaContent,
    viruses: [virus("v1", { calc: { stats: { hp: [{ value: 1000, label: "" }, { value: 3000, label: "секретная ярость" }], speed: [{ value: 16, label: "" }] }, abilities: [{ name: "Рывок", cooldown: 12, duration: 3, damage: 40, description: "секрет" }], infects: "yes", hostDeath: { chance: 50, threshold: 3, delay: null, note: "" }, levels: { hp: 2, speed: 2, abilities: 4, infection: 4, death: 4 } } as never })],
  })!;
  const slot = (id: string) => `slot-${id}`;
  const one = redactContentForViewer(content, 1, slot).viruses[0].calc!;
  assert.deepEqual(one.stats.hp, []);
  assert.deepEqual(one.abilities, []);
  assert.deepEqual(one.withheld, { hp: 2, speed: 2, abilities: 4, infection: 4, death: 4 });
  assert.ok(!JSON.stringify(one).includes("секрет") && !JSON.stringify(one).includes("3000"));
  const three = redactContentForViewer(content, 3, slot).viruses[0].calc!;
  assert.deepEqual(three.stats.hp, [{ value: 1000, label: "" }, { value: 3000, label: "секретная ярость" }], "an open category comes whole");
  assert.deepEqual(three.abilities, [], "a closed one stays empty");
  assert.equal(three.infects, undefined);
  assert.deepEqual(three.withheld, { abilities: 4, infection: 4, death: 4 });
  assert.ok(!JSON.stringify(three.abilities).includes("секрет"), "the closed ability does not travel; the open label of ХП does");
  assert.ok(!("levels" in three), "the levels are not sent");
  const five = redactContentForViewer(content, 5, slot).viruses[0].calc!;
  assert.equal(five.abilities[0].description, "секрет");
  assert.equal(five.abilities[0].damage, 40);
  assert.equal(five.withheld, undefined);
  const stored = withoutViewerMarkers(redactContentForViewer(content, 1, slot));
  assert.equal(stored.viruses[0].calc?.withheld, undefined, "a viewer's marker is never stored");
  const visitorCopy = normalizePortiaContent(redactContentForViewer(content, 1, slot))!;
  assert.deepEqual(visitorCopy.viruses[0].calc!.withheld, { hp: 2, speed: 2, abilities: 4, infection: 4, death: 4 }, "the visitor's copy keeps its marker through the client's normalizer");
  assert.ok(isViewerShapedContent({ ...visitorCopy, redaction: undefined }), "a copy carrying the marker is a viewer's copy: its save is refused");
  assert.deepEqual(normalizeVirusCalc({ withheld: "junk" })!.withheld, { hp: 5, speed: 5, jump: 5, height: 5, damage: 5, abilities: 5, infection: 5, death: 5 }, "a damaged marker fails closed");
  assert.equal(redactVirusCalc(undefined, 1, 5), undefined, "a record with no data stays without it");
  assert.equal(redactVirusCalc(normalizeVirusCalc({ stats: { hp: [50] } })!, 1, 1)!.withheld, undefined, "everything open — nothing is said closed");
  const narrowed = redactVirusCalc(normalizeVirusCalc({ stats: { hp: [50] }, shown: ["hp"], levels: { death: 5, speed: 5 } })!, 1, 1)!;
  assert.equal(narrowed.withheld, undefined, "a category the record leaves out and never filled in is absent, not withheld");
  // Owner 2026-12-02 (round 13): a category left out of the list goes even when it holds data — and the data itself stays in the record.
  const dropped = normalizeVirusCalc({ stats: { hp: [50] }, shown: ["hp"], hostDeath: { chance: 50 }, levels: { death: 5 } })!;
  assert.equal(dropped.hostDeath.chance, 50, "what was written is kept");
  const kept = redactVirusCalc(dropped, 1, 1)!;
  assert.equal(kept.withheld, undefined, "it is simply not sent, and nothing is said about its level");
  assert.equal(kept.hostDeath.chance, null);
});

test("owner 2026-12-02 (round 10): a variation's own data is cut by the same levels, and its marker makes the copy a viewer's", () => {
  const content = normalizePortiaContent({
    ...emptyPortiaContent,
    viruses: [virus("v1", { level: 2, mutations: [{ name: "Призрак", description: "", image: "", danger: "Протей", trigger: { chance: 25, delay: 9, note: "после боя" }, calc: { stats: { hp: [{ value: 300, label: "" }] }, abilities: [{ name: "Прозрачность", description: "секрет мутации" }], levels: { abilities: 4 } } }] } as never)],
  })!;
  const slot = (id: string) => `slot-${id}`;
  const stored = normalizePortiaContent(content)!.viruses[0].mutations[0];
  assert.deepEqual(stored.marks, ["Протей"], "owner 2026-12-02 (round 16): a danger written before the marks reads as the first mark");
  assert.deepEqual(stored.trigger, { chance: 25, note: "после боя" }, "owner 2026-12-02 (round 12): no «через сколько»");
  const two = redactContentForViewer(content, 2, slot).viruses[0].mutations[0];
  assert.deepEqual(two.calc!.stats.hp, [{ value: 300, label: "" }], "the numbers open at the record's own level");
  assert.deepEqual(two.calc!.abilities, []);
  assert.deepEqual(two.calc!.withheld, { abilities: 4 });
  assert.ok(!JSON.stringify(two).includes("секрет мутации"));
  const five = redactContentForViewer(content, 5, slot).viruses[0].mutations[0];
  assert.equal(five.calc!.abilities[0].description, "секрет мутации");
  const visitorCopy = normalizePortiaContent(redactContentForViewer(content, 2, slot))!;
  assert.ok(isViewerShapedContent({ ...visitorCopy, redaction: undefined }), "a copy closed only inside a variation is still a viewer's copy");
  assert.equal(normalizePortiaContent({ ...emptyPortiaContent, viruses: [virus("v2", { mutations: [{ name: "X", description: "", image: "", danger: "Чужое", trigger: { chance: "x" } }] } as never)] })!.viruses[0].mutations[0].marks, undefined, "an unknown mark is no field");
});

test("the visitor's words: the span of the variants, a decimal comma", () => {
  assert.equal(spanText([{ value: 75, label: "" }, { value: 800, label: "" }]), "75–800");
  assert.equal(spanText([{ value: 1500, label: "" }]), "1500");
  assert.equal(spanText([]), "—");
  assert.equal(numberText(5.5), "5,5");
  assert.equal(numberText(null), "—");
});
