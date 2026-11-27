// Owner 2026-11-27: the editor's contents of «Информация» — a level chip on every page and a search over the titles and the texts of the pages.
// Only the editor uses it; the visitor's window is not filtered.
import type { AccessLevel } from "./access-levels.ts";
import { effectiveLevel } from "./level-hierarchy.ts";
import type { InfoBlock, InfoSection } from "./portia-content.ts";
import { normalizeSearch } from "./search-index.ts";

/** «все» for the level everyone has, «N+» for a page that needs a level N or higher. */
export function levelChipText(level: AccessLevel): string {
  return level <= 1 ? "все" : `${level}+`;
}

/** The effective levels of a section and of each of its subsections (a subsection is never below its section). */
export function infoPageLevels(section: InfoSection): { section: AccessLevel; subsections: Map<string, AccessLevel> } {
  const own = effectiveLevel(section.level, 1);
  return { section: own, subsections: new Map(section.subsections.map((sub) => [sub.id, effectiveLevel(sub.level, own)])) };
}

function blocksText(blocks: readonly InfoBlock[] | undefined): string {
  return (blocks ?? []).map((block) => block.type === "text" || block.type === "heading" ? block.text : block.type === "table" ? block.rows.map((row) => `${row.key} ${row.value}`).join(" ") : "").join(" ");
}

/**
 * Which pages the search shows: null without a query (everything); else the ids of the sections to show, each with the subsections that match
 * (a section is shown when its own title or text matches, or when one of its subsections does).
 */
export function filterInfoIndex(sections: readonly InfoSection[], query: string): Map<string, Set<string>> | null {
  const term = normalizeSearch(query.trim());
  if (!term) return null;
  const hit = (...texts: string[]) => texts.some((text) => normalizeSearch(text).includes(term));
  const shown = new Map<string, Set<string>>();
  for (const section of sections) {
    const subs = new Set(section.subsections.filter((sub) => hit(sub.title, blocksText(sub.blocks))).map((sub) => sub.id));
    if (subs.size || hit(section.title, section.body, blocksText(section.blocks))) shown.set(section.id, subs);
  }
  return shown;
}
