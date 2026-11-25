// 26.2-15 (O24-21): the editor's «смотреть как уровень» is the server's own redaction over the draft. Values are invented.
import test from "node:test";
import assert from "node:assert/strict";
import { slotKeyFactory } from "./content-response.ts";
import { PREVIEW_LEVELS, previewContentAtLevel } from "./level-preview.ts";
import { redactContentForViewer, withoutViewerMarkers } from "./level-redact.ts";
import { normalizePortiaContent } from "./portia-content-normalize.ts";
import type { PortiaContent } from "./portia-content.ts";
import { portiaContentFixture } from "./testing/portia-content-fixture.ts";

function draftOf(): PortiaContent {
  const base = structuredClone(portiaContentFixture) as unknown as Record<string, unknown>;
  const viruses = [0, 2, 4].map((n) => ({
    id: `V${n}`, code: `CODE_${n}`, name: `NAME_${n}`, status: "", infectedImage: "", external: `EXT_${n}`,
    ppu: { health: "", speed: "", abilities: "" }, physiology: "", mutations: [], classification: {},
    scientistLogs: [{ id: `LOG_${n}`, title: `LOG_TITLE_${n}`, scientist: "S", lockedLevel: 3, content: [{ type: "text", text: `LOG_TEXT_${n}` }] }],
    ...(n === 0 ? {} : { level: n }),
  }));
  const broadcasts = [
    { id: "pub", type: "news", title: "PUBLISHED", body: "", published: true, important: false, startsAt: "", endsAt: "", conditions: "" },
    { id: "draft", type: "news", title: "UNPUBLISHED", body: "", published: false, important: false, startsAt: "", endsAt: "", conditions: "" },
  ];
  const content = normalizePortiaContent({ ...base, viruses, recycledViruses: [], recycleFiles: [], recycleOrder: [], broadcasts });
  assert.ok(content);
  return content;
}

test("O24-21: the levels of the preview are the visitor's levels 1..5", () => {
  assert.deepEqual([...PREVIEW_LEVELS], [1, 2, 3, 4, 5]);
});

test("O24-21: the preview of level N holds exactly what the server sends a visitor of level N (records, order, placeholders)", () => {
  const draft = draftOf();
  const serverSlot = slotKeyFactory("p".repeat(48));
  for (const level of PREVIEW_LEVELS) {
    const preview = previewContentAtLevel(draft, level);
    const server = redactContentForViewer(withoutViewerMarkers(draft), level, serverSlot);
    // The slot keys differ by design (the server's are an HMAC); everything else is the same answer.
    const withoutSlots = (content: PortiaContent) => JSON.parse(JSON.stringify(content, (key, value) => (key === "slot" || key === "slots" ? undefined : value)));
    assert.deepEqual(withoutSlots(preview), withoutSlots(server), `level ${level}`);
  }
});

test("O24-21: a closed virus is a placeholder in its place, an open one stays; a closed scientist record keeps only its head", () => {
  const preview = previewContentAtLevel(draftOf(), 2);
  assert.deepEqual(preview.viruses.map((virus) => virus.id), ["V0", "V2"]);
  assert.deepEqual(preview.redaction?.viruses.map((node) => [node.at, node.requiredLevel]), [[2, 4]]);
  assert.ok(!JSON.stringify(preview).includes("NAME_4"), "nothing of the closed virus is in the copy");
  const log = preview.viruses[0].scientistLogs[0];
  assert.equal(log.withheld, true);
  assert.deepEqual(log.content, []);
  assert.ok(!JSON.stringify(preview).includes("LOG_TEXT_0"));
  assert.equal(preview.redaction?.level, 2);
});

test("O24-21: level 5 sees every record, but a draft broadcast stays unseen, as on the site", () => {
  const preview = previewContentAtLevel(draftOf(), 5);
  assert.deepEqual(preview.viruses.map((virus) => virus.id), ["V0", "V2", "V4"]);
  assert.deepEqual(preview.redaction?.viruses, []);
  assert.deepEqual(preview.broadcasts.map((item) => item.id), ["pub"]);
});

test("O24-21: viewing never changes the draft, and markers left in a draft are not trusted", () => {
  const draft = draftOf();
  const marked = { ...draft, redaction: { level: 5, slots: {}, viruses: [], recycle: [], infoSections: [], infoSubsections: {}, guideSections: [], guideCards: {}, apps: {} } } as PortiaContent;
  const snapshot = structuredClone(marked);
  const preview = previewContentAtLevel(marked, 1);
  assert.deepEqual(marked, snapshot, "the draft is not changed");
  assert.equal(preview.redaction?.level, 1, "the level comes from the choice, not from a marker in the draft");
  assert.deepEqual(preview.viruses.map((virus) => virus.id), ["V0"]);
});

test("O24-21: the slot keys are stable between two runs and distinct per record", () => {
  const draft = draftOf();
  const first = previewContentAtLevel(draft, 1).redaction?.viruses.map((node) => node.slot);
  const second = previewContentAtLevel(draft, 1).redaction?.viruses.map((node) => node.slot);
  assert.deepEqual(first, second);
  assert.equal(new Set(first).size, first?.length);
});
