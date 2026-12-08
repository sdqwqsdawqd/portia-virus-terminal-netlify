import assert from "node:assert/strict";
import test from "node:test";
import { applyCatalogMigration, catalogMigrationPlan } from "./virus-catalog-migrate.ts";
import { blankVirus } from "./editor-items.ts";
import type { PortiaContent } from "./portia-content.ts";

const content = () => ({
  viruses: [{ ...blankVirus("v1"), name: "Вендета" }],
  combinations: [{ id: "c1", name: "", image: "", pros: [], cons: [], notes: "", cards: [
    { entries: [{ source: "virus", name: "Вендета", count: 1 }, { source: "catalog", name: "Гост", count: 2 }] },
    { entries: [{ source: "catalog", name: "ПАРЕГОРИЯ", count: 1 }, { source: "catalog", name: "гост", count: 1 }] },
  ] }],
  combinationRules: [{ id: "r1", parts: [{ name: "Тень" }], outcomes: [] }],
  virusCatalog: ["Гост", "Тень", "Забытый"],
  pathogenCatalog: ["ПАРЕГОРИЯ", "ЛИКВИДАЦИЯ"],
}) as unknown as PortiaContent;

test("owner 2026-12-08: every name a card or a rule uses without a record becomes one record; unused catalog names are dropped", () => {
  const plan = catalogMigrationPlan(content());
  assert.deepEqual(plan.create, [
    { name: "Гост", kind: "virus", uses: 2 },
    { name: "ПАРЕГОРИЯ", kind: "pathogen", uses: 1 },
    { name: "Тень", kind: "virus", uses: 1 },
  ]);
  assert.deepEqual(plan.drop, ["Забытый", "ЛИКВИДАЦИЯ"]);
  const defaults = content(); delete (defaults as { virusCatalog?: unknown }).virusCatalog;
  assert.ok(catalogMigrationPlan(defaults).drop.length > 10, "no stored catalog: the document's names in force are listed to go");
});

test("the press makes level-5 records, marks the cards and stores both catalogs empty (not absent)", () => {
  const draft = content();
  let n = 0;
  const made = applyCatalogMigration(draft, () => `new-${++n}`);
  assert.deepEqual(made, ["new-1", "new-2", "new-3"]);
  const byId = new Map(draft.viruses.map((virus) => [virus.id, virus]));
  assert.equal(byId.get("new-1")?.name, "Гост");
  assert.equal(byId.get("new-1")?.level, 5);
  assert.equal((byId.get("new-2") as { kind?: string }).kind, "pathogen");
  assert.deepEqual(draft.combinations![0].cards.flatMap((card) => card.entries.map((entry) => entry.source)), ["virus", "virus", "pathogen", "virus"]);
  assert.deepEqual([draft.virusCatalog, draft.pathogenCatalog], [[], []]);
  assert.deepEqual(catalogMigrationPlan(draft).create, [], "a second press has nothing to do");
});
