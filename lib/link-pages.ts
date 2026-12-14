// Owner 2026-12-14: the pages a text may link to, as the format panel offers them — one tab per app («Информация», «Справочник»), a search, and
// inside a tab the pages under their section with the level each needs. Pure: the editor builds the list from its draft, the panel filters it.
// The levels are the ones the server's redaction uses (lib/level-redact.ts): a link to a page a reader may not open reaches that reader as plain text.
import type { AccessLevel } from "./access-levels.ts";
import { effectiveLevel } from "./level-hierarchy.ts";
import type { PortiaContent } from "./portia-content.ts";
import { parseRichLink, richLinkValue, type RichLinkTarget } from "./rich-link.ts";
import { normalizeSearch } from "./search-index.ts";

export type LinkPageApp = RichLinkTarget["kind"];

/** One page in the panel: `section` is the heading it is listed under, `sub` marks a subsection (drawn indented under its section). */
export type LinkPage = { app: LinkPageApp; value: string; label: string; section: string; level: AccessLevel; sub: boolean };

export const LINK_PAGE_APPS: readonly LinkPageApp[] = ["info", "guide"];

const untitled = "Без названия";
const number = (index: number) => String(index + 1).padStart(2, "0");

/** Every page of the draft a link may lead to, in the order of the site: the sections of «Информация» with their subsections, then the cards of «Справочник». */
export function linkPagesOf(draft: Pick<PortiaContent, "infoSections" | "guideSections">): LinkPage[] {
  const info = draft.infoSections.flatMap((section, index) => {
    const sectionLevel = effectiveLevel(section.level, 1);
    const heading = `${number(index)} ${section.title || untitled}`;
    return [
      { app: "info" as const, value: richLinkValue({ kind: "info", id: section.id }), label: heading, section: heading, level: sectionLevel, sub: false },
      ...section.subsections.map((sub, subIndex) => ({ app: "info" as const, value: richLinkValue({ kind: "info", id: sub.id }), label: `${number(index)}.${subIndex + 1} ${sub.title || untitled}`, section: heading, level: effectiveLevel(sub.level, sectionLevel), sub: true })),
    ];
  });
  const guide = draft.guideSections.flatMap((section) => {
    const sectionLevel = effectiveLevel(section.level, 1);
    const heading = section.title || untitled;
    return section.cards.map((card) => ({ app: "guide" as const, value: richLinkValue({ kind: "guide", id: card.id }), label: card.title || untitled, section: heading, level: effectiveLevel(card.level, sectionLevel), sub: false }));
  });
  return [...info, ...guide];
}

/** The app a stored link leads to, so the panel opens on the tab of the link already set. */
export function linkPageApp(value: string | undefined): LinkPageApp | null {
  return parseRichLink(value)?.kind ?? null;
}

/**
 * The pages of one app that match the search, grouped under their sections in the site's order. A page matches by its own title or its
 * section's; a matching subsection brings no other page of its section.
 */
export function linkPageGroups(pages: readonly LinkPage[], app: LinkPageApp, query: string): { section: string; pages: LinkPage[] }[] {
  const term = normalizeSearch(query.trim());
  const groups: { section: string; pages: LinkPage[] }[] = [];
  for (const page of pages) {
    if (page.app !== app) continue;
    if (term && !normalizeSearch(page.label).includes(term) && !normalizeSearch(page.section).includes(term)) continue;
    const last = groups.at(-1);
    if (last && last.section === page.section) last.pages.push(page);
    else groups.push({ section: page.section, pages: [page] });
  }
  return groups;
}

/** Whether the page a link leads to is in this content (the viewer's own, already cut by the server's redaction). */
export function linkTargetPresent(content: Pick<PortiaContent, "infoSections" | "guideSections">, target: RichLinkTarget): boolean {
  if (target.kind === "info") return content.infoSections.some((section) => section.id === target.id || section.subsections.some((sub) => sub.id === target.id));
  return content.guideSections.some((section) => section.cards.some((card) => card.id === target.id));
}
