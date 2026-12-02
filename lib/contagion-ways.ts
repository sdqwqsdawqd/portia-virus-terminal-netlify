// Owner 2026-12-02 (round 13): «способ распространения способностей есть разные — способность, позволяющая плевать желудочным соком; способность,
// оставляющая после себя след, наступив на который заражаешься». An ability can itself be the way the carrier infects those around, and the owner
// asked for one common standard instead of free text, so the ways live here, by name, as the routes of lib/transmission-routes.ts do.
// This module is pure: it imports nothing, so the model, the normalizer, the editor and the card all read the same list.

export type ContagionWay = { readonly name: string; readonly description: string };

/** The standard ways an ability spreads the virus. Names are stored; a value outside this list is dropped. */
export const CONTAGION_WAYS: readonly ContagionWay[] = Object.freeze([
  { name: "Брызги", description: "Выброс жидкости в цель: плевок, струя, желудочный сок." },
  { name: "След", description: "След на поверхности: наступивший на него заражается." },
  { name: "Облако", description: "Взвесь вокруг носителя: заражается тот, кто вошёл в неё." },
  { name: "Укус", description: "Прямое ранение зубами или жалом." },
  { name: "Прикосновение", description: "Касание кожи или одежды." },
  { name: "Материалы", description: "Оставленные биологические материалы: слизь, споры, кровь." },
].map((way) => Object.freeze(way)));

const names = new Set(CONTAGION_WAYS.map((way) => way.name));

/** The ways of a stored value: known names only, in the order of the standard list, each once, never more than the list holds. */
export function normalizeContagionWays(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const picked = new Set(value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter((item) => names.has(item)));
  return CONTAGION_WAYS.map((way) => way.name).filter((name) => picked.has(name));
}

export const contagionWayDescription = (name: string) => CONTAGION_WAYS.find((way) => way.name === name)?.description;
