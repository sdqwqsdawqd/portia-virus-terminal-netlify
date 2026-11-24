// Owner 2026-11-22, item 11 («Информация», approved): a maximized window on a screen of 1000px or wider shows «В этой статье» on the right — the
// articles of the current section: «Обзор раздела» when the section has its own text, then its subsections. Only what the visitor already has
// is listed (the server removed closed subsections); a closed place keeps its number, so the numbers match the sections list on the left.
import { infoOverviewVisible } from "./info-phone-nav.ts";
import type { InfoSection } from "./portia-content.ts";

export type InfoTocItem = { id: string; title: string; number: string; current: boolean };

export function infoArticleToc(section: InfoSection, currentId: string, sectionPosition: number, subsectionPosition?: (id: string) => number): InfoTocItem[] | null {
  if (!section.subsections.length) return null;
  const sectionNumber = String(sectionPosition + 1).padStart(2, "0");
  const items: InfoTocItem[] = [];
  if (infoOverviewVisible(section)) items.push({ id: section.id, title: "Обзор раздела", number: sectionNumber, current: currentId === section.id });
  section.subsections.forEach((subsection, index) => {
    const place = subsectionPosition ? subsectionPosition(subsection.id) : index;
    items.push({ id: subsection.id, title: subsection.title.trim() ? subsection.title : "БЕЗ НАЗВАНИЯ", number: `${sectionNumber}.${place + 1}`, current: currentId === subsection.id });
  });
  return items;
}
