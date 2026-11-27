// Owner 2026-11-27: «Сделать копию» of a «Информация» subsection or section in the editor. The copy takes the title with « (копия)», the level and
// every block, each with a NEW id (the subsection, every block and every table row): an id is unique across the whole content, since the server's
// redaction keeps a formatted text by its block id (RLS25-31: a duplicated block id would let the text of one page ride on another). The formatted
// text of a copied text block (and of a section's body) is copied under the new key. Pure: it changes only the `content` it is given.
import { MAX_BLOCKS, MAX_SUBSECTIONS } from "./content-limits.ts";
import { makeId } from "./editor-items.ts";
import { portiaTextKey, type InfoBlock, type InfoSection, type InfoSubsection, type PortiaContent } from "./portia-content.ts";

export const COPY_SUFFIX = " (копия)";
/** A section limit of its own does not exist; the copy of a section stays within the count the editor's lists are drawn for. */
export const MAX_INFO_SECTIONS = 150;

/** Every id the content already uses in «Информация» and «Справочник» (sections, subsections, cards, blocks, rows). */
function usedIds(content: PortiaContent): Set<string> {
  const ids = new Set<string>();
  const blocks = (list: readonly { id: string; type: string; rows?: { id: string }[] }[] | undefined) => {
    for (const block of list ?? []) { ids.add(block.id); for (const row of block.rows ?? []) ids.add(row.id); }
  };
  for (const section of content.infoSections) {
    ids.add(section.id);
    blocks(section.blocks);
    for (const sub of section.subsections) { ids.add(sub.id); blocks(sub.blocks); }
  }
  for (const section of content.guideSections) {
    ids.add(section.id);
    for (const card of section.cards) { ids.add(card.id); blocks(card.blocks); }
  }
  return ids;
}

function freshId(prefix: string, used: Set<string>): string {
  let id = makeId(prefix);
  while (used.has(id)) id = makeId(prefix);
  used.add(id);
  return id;
}

function copyBlocks(content: PortiaContent, list: readonly InfoBlock[], used: Set<string>): InfoBlock[] {
  return list.map((block) => {
    const id = freshId("block", used);
    if (block.type === "text") {
      const document = content.formattedText[portiaTextKey.infoBlock(block.id)];
      if (document) content.formattedText[portiaTextKey.infoBlock(id)] = structuredClone(document);
    }
    if (block.type === "table") return { ...block, id, rows: block.rows.map((row) => ({ ...row, id: freshId("row", used) })) };
    return { ...structuredClone(block), id };
  });
}

function copiedSubsection(content: PortiaContent, sub: InfoSubsection, used: Set<string>, suffix: string, id?: string): InfoSubsection {
  return { ...sub, id: id && !used.has(id) ? (used.add(id), id) : freshId("info", used), title: `${sub.title}${suffix}`, blocks: copyBlocks(content, sub.blocks, used) };
}

/**
 * The copy of a subsection, right after it in its section; its id, or null when the section is full or the id is unknown. `id` is the copy's id when
 * the caller needs it before the change runs (a reducer may run the change twice).
 */
export function copyInfoSubsection(content: PortiaContent, subsectionId: string, id?: string): string | null {
  for (const section of content.infoSections) {
    const index = section.subsections.findIndex((sub) => sub.id === subsectionId);
    if (index < 0) continue;
    if (section.subsections.length >= MAX_SUBSECTIONS || section.subsections[index].blocks.length > MAX_BLOCKS) return null;
    const copy = copiedSubsection(content, section.subsections[index], usedIds(content), COPY_SUFFIX, id);
    section.subsections.splice(index + 1, 0, copy);
    return copy.id;
  }
  return null;
}

/** The copy of a section with its body, its blocks and every subsection, right after it; its id, or null. */
export function copyInfoSection(content: PortiaContent, sectionId: string, wanted?: string): string | null {
  const index = content.infoSections.findIndex((section) => section.id === sectionId);
  if (index < 0 || content.infoSections.length >= MAX_INFO_SECTIONS) return null;
  const section = content.infoSections[index];
  const used = usedIds(content);
  const id = wanted && !used.has(wanted) ? (used.add(wanted), wanted) : freshId("info", used);
  const body = content.formattedText[portiaTextKey.info(section.id)];
  if (body) content.formattedText[portiaTextKey.info(id)] = structuredClone(body);
  const copy: InfoSection = {
    ...section,
    id,
    title: `${section.title}${COPY_SUFFIX}`,
    ...(section.blocks ? { blocks: copyBlocks(content, section.blocks, used) } : {}),
    // the subsections keep their titles: they are copied with the section, under its new title
    subsections: section.subsections.map((sub) => copiedSubsection(content, sub, used, "")),
  };
  content.infoSections.splice(index + 1, 0, copy);
  return id;
}
