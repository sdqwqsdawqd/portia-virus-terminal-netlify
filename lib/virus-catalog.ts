// Owner 2026-11-29: the viruses a card of a «Комбинация» may name. For now a fixed list of names from the owner's document; later it may be
// replaced by «База вирусов» itself, so every reader goes through `combinationVirusChoices` and nothing else knows the list.
// These names are public (they are the game's own); a name that only a closed record of the base carries is withheld by the server
// redaction (lib/level-redact.ts), never by this module.
import { normalizeSearch } from "./search-index.ts";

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
 * The key two names are the same by: only letters and digits count — case, ё/е, spaces, hyphens, dots and any other punctuation do not
 * («Omega-Red» = «omega red» = «OmegaRed», «H.H.C.2164» = «HHC 2164»). Security review 2026-11-29 (Low-3): the redaction withholds a card
 * typed as any such variant of a closed name or code.
 */
export const virusNameKey = (name: string) => normalizeSearch(name).replace(/[^\p{L}\p{N}]+/gu, "");

// SECURITY (Info-1): the catalog exception of the redaction (a card naming a closed record stays visible when the name is a catalog one) is
// safe only because these keys are built from the fixed list above and nothing else. Never add the names of «База вирусов» (or any stored
// content) here or to `isCatalogVirusName`: a closed base name would then pass as public. combinationVirusChoices merges the base names into a
// separate list for the editor's picker only. A canary test (lib/virus-combinations.test.ts) holds this.
const catalogKeys: ReadonlySet<string> = new Set(VIRUS_CATALOG_NAMES.map(virusNameKey));

/** True when the name is one of the fixed public names of the catalog (never a name of the base, see above). */
export function isCatalogVirusName(name: string): boolean {
  return catalogKeys.has(virusNameKey(name));
}

/**
 * The names a card may pick: the catalog first in its own order, then the names of «База вирусов» (viruses and pathogens) the catalog does
 * not hold, in the order of the base. Merged by name: a base virus called like a catalog one is that one; empty names are left out.
 */
export function combinationVirusChoices(baseNames: readonly string[] = []): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const name of [...VIRUS_CATALOG_NAMES, ...baseNames]) {
    const key = virusNameKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(name.trim());
  }
  return result;
}
