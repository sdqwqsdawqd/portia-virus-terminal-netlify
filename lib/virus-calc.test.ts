import assert from "node:assert/strict";
import test from "node:test";
import { normalizePortiaContent } from "./portia-content-normalize.ts";
import { emptyPortiaContent, type Virus } from "./portia-content.ts";
import { redactContentForViewer, withoutViewerMarkers } from "./level-redact.ts";
import { isViewerShapedContent } from "./level-placeholders.ts";
import { calcLevels, hpText, normalizeVirusCalc, numberText, redactVirusCalc, snapHp, MAX_CALC_ABILITIES } from "./virus-calc.ts";

test("owner 2026-11-29 (round 4): HP is a number on the detailed grid — 5 to 100, 25 to 1000, 100 to 5000, 500 above", () => {
  assert.equal(snapHp(77), 75);
  assert.equal(snapHp(78), 80);
  assert.equal(snapHp(810), 800);
  assert.equal(snapHp(1999), 2000);
  assert.equal(snapHp(4140), 4100);
  assert.equal(snapHp(7300), 7500);
  assert.equal(snapHp("1 500".replace(" ", "")), 1500);
  assert.equal(snapHp(-5), 0);
  assert.equal(snapHp(10 ** 9), 100_000);
  for (const junk of [null, undefined, "", "abc", Number.NaN, Infinity, {}]) assert.equal(snapHp(junk), null);
});

test("the data is a strict shape: numbers clamped, texts cut, unknown keys and the viewer's marker dropped, nothing is no field", () => {
  const calc = normalizeVirusCalc({
    hpMin: 800, hpMax: 75, speed: "16,25", height: 5.55, damage: -3, junk: 1,
    changes: [{ param: "speed", value: 24, condition: "  в  ярости " }, { param: "hp", value: 1499, condition: "после мутации 2" }, { param: "mana", value: 1 }, { param: "hp", value: "x" }],
    abilities: [{ name: " Рывок ", cooldown: 12, duration: "3,5", description: "Бросок вперёд", extra: true }, { name: "  " }],
    infectionRisk: 140, hostDeath: { chance: 12.6, threshold: 0, note: "через 10 с" }, nextCard: "Сбрасывает ХП следующей карты", basicLevel: 2, detailLevel: "x",
  })!;
  assert.equal(calc.hpMin, 75, "«от» above «до» is put in order");
  assert.equal(calc.hpMax, 800);
  assert.equal(calc.speed, 16.3);
  assert.equal(calc.height, 5.6);
  assert.equal(calc.damage, 0);
  assert.deepEqual(calc.changes, [{ param: "speed", value: 24, condition: "в ярости" }, { param: "hp", value: 1500, condition: "после мутации 2" }]);
  assert.deepEqual(calc.abilities, [{ name: "Рывок", cooldown: 12, duration: 3.5, description: "Бросок вперёд" }]);
  assert.equal(calc.infectionRisk, 100);
  assert.deepEqual(calc.hostDeath, { chance: 13, threshold: 1, note: "через 10 с" });
  assert.equal(calc.basicLevel, 2);
  assert.equal(calc.detailLevel, 5, "a damaged level is the highest");
  assert.ok(!("withheld" in calc) && !("junk" in calc));
  assert.equal(normalizeVirusCalc({}), undefined);
  assert.equal(normalizeVirusCalc({ hpMin: "", changes: [], abilities: [{ name: "" }] }), undefined);
  assert.equal(normalizeVirusCalc("x"), undefined);
  assert.equal(normalizeVirusCalc({ abilities: Array.from({ length: 40 }, (_, index) => ({ name: `A${index}` })) })!.abilities.length, MAX_CALC_ABILITIES);
});

test("the levels: the basic numbers never below the record, the details never below the basic numbers", () => {
  assert.deepEqual(calcLevels({}, undefined), { basic: 1, detail: 1 });
  assert.deepEqual(calcLevels({ basicLevel: 1, detailLevel: 1 }, 3), { basic: 3, detail: 3 });
  assert.deepEqual(calcLevels({ basicLevel: 2, detailLevel: 4 }, 1), { basic: 2, detail: 4 });
  assert.deepEqual(calcLevels({ basicLevel: 4, detailLevel: 2 }, 1), { basic: 4, detail: 4 });
});

const virus = (id: string, extra: Partial<Virus> = {}) => ({ id, code: id.toUpperCase(), name: `Name ${id}`, status: "", infectedImage: "", external: "", ppu: { health: "", speed: "", abilities: "" }, physiology: "", mutations: [], classification: { danger: "", spread: "", transmission: "", escapeRisk: "", mind: "", appearance: "", behavior: "" }, scientistLogs: [], ...extra });

test("security: a viewer gets only the part their level opens; the levels are not sent; the marker is never stored", () => {
  const content = normalizePortiaContent({
    ...emptyPortiaContent,
    viruses: [virus("v1", { calc: { hpMin: 1000, hpMax: 2000, speed: 16, height: 7, damage: 40, changes: [{ param: "hp", value: 3000, condition: "в ярости" }], abilities: [{ name: "Рывок", cooldown: 12, duration: 3, description: "секрет" }], infectionRisk: 30, hostDeath: { chance: 50, threshold: 3, note: "" }, nextCard: "сброс", basicLevel: 2, detailLevel: 4 } as never })],
  })!;
  const slot = (id: string) => `slot-${id}`;
  const one = redactContentForViewer(content, 1, slot).viruses[0].calc!;
  assert.deepEqual([one.hpMin, one.hpMax, one.speed, one.height, one.damage], [null, null, null, null, null]);
  assert.deepEqual(one.abilities, []);
  assert.deepEqual(one.withheld, { basic: 2, detail: 4 });
  assert.ok(!JSON.stringify(one).includes("секрет") && !JSON.stringify(one).includes("3000"));
  const three = redactContentForViewer(content, 3, slot).viruses[0].calc!;
  assert.deepEqual([three.hpMin, three.hpMax, three.speed], [1000, 2000, 16]);
  assert.deepEqual(three.changes, []);
  assert.equal(three.infectionRisk, null);
  assert.deepEqual(three.withheld, { detail: 4 });
  assert.ok(!("basicLevel" in three) && !("detailLevel" in three), "the levels are not sent");
  const five = redactContentForViewer(content, 5, slot).viruses[0].calc!;
  assert.equal(five.abilities[0].description, "секрет");
  assert.equal(five.withheld, undefined);
  const stored = withoutViewerMarkers(redactContentForViewer(content, 1, slot));
  assert.equal(stored.viruses[0].calc?.withheld, undefined, "a viewer's marker is never stored");
  const visitorCopy = normalizePortiaContent(redactContentForViewer(content, 1, slot))!;
  assert.deepEqual(visitorCopy.viruses[0].calc!.withheld, { basic: 2, detail: 4 }, "the visitor's copy keeps its marker through the client's normalizer");
  assert.ok(isViewerShapedContent({ ...visitorCopy, redaction: undefined }), "a copy carrying the marker is a viewer's copy: its save is refused");
  assert.deepEqual(normalizeVirusCalc({ withheld: "junk" })!.withheld, { basic: 5 }, "a damaged marker fails closed");
  assert.equal(redactVirusCalc(undefined, 1, 5), undefined, "a record with no data stays without it");
  assert.deepEqual(redactVirusCalc({ ...normalizeVirusCalc({ hpMin: 50 })! }, 1, 1)!.withheld, undefined, "no details — nothing is said closed");
});

test("the visitor's words: HP «75–800», one value, none; a decimal comma", () => {
  assert.equal(hpText({ hpMin: 75, hpMax: 800 }), "75–800");
  assert.equal(hpText({ hpMin: 1500, hpMax: 1500 }), "1500");
  assert.equal(hpText({ hpMin: null, hpMax: 600 }), "600");
  assert.equal(hpText({ hpMin: null, hpMax: null }), "—");
  assert.equal(numberText(5.5), "5,5");
  assert.equal(numberText(null), "—");
});
