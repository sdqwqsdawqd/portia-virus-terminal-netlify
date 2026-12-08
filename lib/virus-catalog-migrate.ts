// Owner 2026-12-08: the owner's catalog of names (lib/virus-catalog.ts) is to go. A card of a combination keeps only a NAME; a name the base has no
// record of is read from the catalog. Before the catalog can be removed, every such name becomes a record of the base — a blank virus or pathogen
// with that name at level 5 (only the senior level sees it until it is filled), so no card and no rule of a combination loses its name. The names
// of the catalog no card or rule uses are dropped. The catalog is then stored empty ([] — absent would bring back the document's names).
import { blankVirus } from "./editor-items.ts";
import type { PortiaContent } from "./portia-content.ts";
import { catalogNames, pathogenCatalogNames, virusNameKey } from "./virus-catalog.ts";

export type CatalogMigrationPlan = { create: { name: string; kind: "virus" | "pathogen"; uses: number }[]; drop: string[] };

/** The names the combinations and the rules use, each with how many times. */
function usedNames(content: PortiaContent): Map<string, { name: string; uses: number }> {
  const used = new Map<string, { name: string; uses: number }>();
  const count = (name: string) => {
    const key = virusNameKey(name);
    if (!key) return;
    const seen = used.get(key);
    if (seen) seen.uses += 1; else used.set(key, { name: name.trim(), uses: 1 });
  };
  for (const combination of content.combinations ?? []) for (const card of combination.cards) for (const entry of card.entries) count(entry.name);
  for (const rule of content.combinationRules ?? []) for (const part of rule.parts) count(part.name);
  return used;
}

/** What one press would do: the records to make and the catalog names to drop. Nothing changes. */
export function catalogMigrationPlan(content: PortiaContent): CatalogMigrationPlan {
  const records = new Set(content.viruses.map((virus) => virusNameKey(virus.name)).filter(Boolean));
  const pathogens = new Set(pathogenCatalogNames(content.pathogenCatalog).map(virusNameKey));
  const used = usedNames(content);
  const create = [...used.entries()].filter(([key]) => !records.has(key))
    .map(([key, value]) => ({ name: value.name, kind: pathogens.has(key) ? "pathogen" as const : "virus" as const, uses: value.uses }));
  // The catalog in force: a content that never stored one uses the document's names, and those go too.
  const catalog = [...catalogNames(content.virusCatalog), ...pathogenCatalogNames(content.pathogenCatalog)];
  const drop = catalog.filter((name) => !used.has(virusNameKey(name)));
  return { create, drop };
}

/** Makes the records, marks the cards that name them with their kind and empties both catalogs. Returns the ids made, in order. */
export function applyCatalogMigration(content: PortiaContent, makeId: () => string): string[] {
  const plan = catalogMigrationPlan(content);
  const made: string[] = [];
  const kindOf = new Map<string, "virus" | "pathogen">();
  for (const item of plan.create) {
    const id = makeId();
    const virus = blankVirus(id);
    Object.assign(virus, { name: item.name, level: 5, ...(item.kind === "pathogen" ? { kind: "pathogen" } : {}) });
    content.viruses.push(virus);
    kindOf.set(virusNameKey(item.name), item.kind);
    made.push(id);
  }
  for (const combination of content.combinations ?? []) for (const card of combination.cards) for (const entry of card.entries) {
    const kind = kindOf.get(virusNameKey(entry.name));
    if (kind) entry.source = kind;
  }
  content.virusCatalog = [];
  content.pathogenCatalog = [];
  return made;
}
