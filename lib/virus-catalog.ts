// Owner 2026-11-29: the viruses a card of a «Комбинация» may name — the names of the owner's document. Owner 2026-11-29 (round 2): the list is the
// owner's own and editable (add, rename, delete) in `content.virusCatalog`; absent, it is the 23 names of the document below. Every reader goes
// through `catalogNames` and `combinationVirusChoices`; nothing else knows the list.
// SECURITY (RLS25-51, RLS25-53): only the owner can put a name into the catalog — the server refuses any other editor's save that changes it
// (lib/content-save.ts catalogSaveRefusal, app/api/content/route.ts). The catalog is therefore owner-trusted: a card naming a catalog name stays
// visible to a visitor even when a closed record of the base carries the same name (lib/level-redact.ts). A name that only a closed record of the
// base carries is withheld by the server redaction, never by this module.
import { normalizeSearch } from "./search-index.ts";

/** The names of the owner's document: the catalog while `content.virusCatalog` is absent. */
export const VIRUS_CATALOG_NAMES: readonly string[] = Object.freeze([
  "Omega Red",
  "Z-zombie",
  "Parasite",
  "VID-91",
  "Plague",
  "X virus",
  "Gost",
  "Chakram",
  "Cat",
  "Coldsnap",
  "Crystall",
  "Death Pact",
  "Goo Virus",
  "Halloween",
  "Midnight Pulse",
  "Overgrowth",
  "Vendetta",
  "Titan",
  "Not Stable",
  "Deleted",
  "Shadow King",
  "H.H.C.2164",
  "Spirit Halloween",
]);

/**
 * Owner 2026-11-29 (round 3): «УКРЕПЛЕНИЕ», «ПАРЕГОРИЯ», «ЛИКВИДАЦИЯ» are pathogens, not statuses — the owner's catalog of pathogen names
 * (`content.pathogenCatalog`, the same rules as the catalog of virus names: owner-only, strict, never sent to a visitor); absent, these three.
 */
export const PATHOGEN_CATALOG_NAMES: readonly string[] = Object.freeze(["УКРЕПЛЕНИЕ", "ПАРЕГОРИЯ", "ЛИКВИДАЦИЯ"]);

/** Owner 2026-11-29 (round 2): the most names the catalog keeps and the longest name (a longer one is cut). */
export const MAX_VIRUS_CATALOG_NAMES = 200;
export const MAX_VIRUS_CATALOG_NAME_LENGTH = 60;

/**
 * The key two names are the same by: only letters and digits count — case, ё/е, spaces, hyphens, dots and any other punctuation do not
 * («Omega-Red» = «omega red» = «OmegaRed», «H.H.C.2164» = «HHC 2164»). Security review 2026-11-29 (Low-3): the redaction withholds a card
 * typed as any such variant of a closed name or code.
 */
export const virusNameKey = (name: string) => normalizeSearch(name).replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * The stored catalog as the server and the editor keep it: strings only, trimmed, spaces folded, cut to MAX_VIRUS_CATALOG_NAME_LENGTH, no name
 * without a letter or a digit, each name once by `virusNameKey` (the first wins), at most MAX_VIRUS_CATALOG_NAMES. Not a list: undefined (the
 * content has no catalog of its own; the document's names are used).
 */
export function normalizeVirusCatalog(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const names: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const name = item.replace(/\s+/g, " ").trim().slice(0, MAX_VIRUS_CATALOG_NAME_LENGTH).trim();
    const key = virusNameKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    names.push(name);
    if (names.length >= MAX_VIRUS_CATALOG_NAMES) break;
  }
  return names;
}

/** The catalog in force: the stored one, else the names of the document. */
export function catalogNames(stored: readonly string[] | undefined): readonly string[] {
  return stored ?? VIRUS_CATALOG_NAMES;
}

/** The catalog of pathogen names in force: the stored one, else the three names of the owner (round 3). */
export function pathogenCatalogNames(stored: readonly string[] | undefined): readonly string[] {
  return stored ?? PATHOGEN_CATALOG_NAMES;
}

/** True when two catalogs in force are the same list (the same names in the same order); `kind` picks the default of an absent one. */
export function sameCatalog(a: readonly string[] | undefined, b: readonly string[] | undefined, kind: "virus" | "pathogen" = "virus"): boolean {
  const inForce = kind === "pathogen" ? pathogenCatalogNames : catalogNames;
  const left = inForce(a);
  const right = inForce(b);
  return left.length === right.length && left.every((name, index) => name === right[index]);
}

// SECURITY (Info-1, RLS25-51): the catalog exception of the redaction (a card naming a closed record stays visible when the name is a catalog one) is
// safe only because the keys are built from the catalog in force — the owner's own list — and nothing else. Never pass the names of «База вирусов»
// (or any other stored text) here: a closed base name would then pass as public. combinationVirusChoices merges the base names into a separate list
// for the editor's picker only. A canary test (lib/virus-combinations.test.ts) holds this.
/** True when the name is one of the names of the catalog in force (`catalog`, default the document's), never a name of the base, see above. */
export function isCatalogVirusName(name: string, catalog: readonly string[] = VIRUS_CATALOG_NAMES): boolean {
  const key = virusNameKey(name);
  return key !== "" && catalog.some((entry) => virusNameKey(entry) === key);
}

/**
 * The names a card may pick: the catalog first in its own order, then the names of «База вирусов» (viruses and pathogens) the catalog does
 * not hold, in the order of the base. Merged by name: a base virus called like a catalog one is that one; empty names are left out.
 */
export function combinationVirusChoices(baseNames: readonly string[] = [], catalog: readonly string[] = VIRUS_CATALOG_NAMES): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const name of [...catalog, ...baseNames]) {
    const key = virusNameKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(name.trim());
  }
  return result;
}
