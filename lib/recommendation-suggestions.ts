// Owner 2026-11-26 (batch 9): «Рекомендации» suggests what of the site could be recommended — the names of the viruses, the titles of the sections
// and subsections of «Информация», the sections and cards of «Справочника» — that are not in the list yet, and one press adds a suggestion at its end.
// Pure: the editor's draft in, the suggestions out; adding writes the list and its one formatting document the way the editor's field does.
import { portiaTextKey, type PortiaContent, type RichTextDocument } from "./portia-content.ts";

export type RecommendationSuggestionKind = "virus" | "info" | "guide";
export type RecommendationSuggestion = { text: string; kind: RecommendationSuggestionKind };

/** The visitor's word for where a suggestion comes from (the chip's tip). */
export const recommendationKindLabel: Record<RecommendationSuggestionKind, string> = { virus: "Вирус", info: "Информация", guide: "Справочник" };

/** The words a new item is born with: never worth recommending. */
const PLACEHOLDERS = new Set(["НОВЫЙ РАЗДЕЛ", "НОВЫЙ ПОДРАЗДЕЛ", "НОВАЯ КАРТОЧКА", "НОВЫЙ ВИРУС", "БЕЗ НАЗВАНИЯ"]);
const SUGGESTION_LENGTH = 80;

const keyOf = (text: string) => text.trim().replace(/\s+/g, " ").toLocaleLowerCase("ru");

/** What could be added, in the order of the site's apps, each once, without what the list already holds (case and spaces ignored). */
export function recommendationSuggestions(content: Pick<PortiaContent, "viruses" | "infoSections" | "guideSections" | "searchRecommendations">, limit = 24): RecommendationSuggestion[] {
  const taken = new Set(content.searchRecommendations.map(keyOf).filter(Boolean));
  const found: RecommendationSuggestion[] = [];
  const offer = (raw: string, kind: RecommendationSuggestionKind) => {
    const text = raw.trim().replace(/\s+/g, " ");
    const key = keyOf(text);
    if (!text || text.length > SUGGESTION_LENGTH || PLACEHOLDERS.has(text.toLocaleUpperCase("ru")) || taken.has(key)) return;
    taken.add(key);
    found.push({ text, kind });
  };
  for (const virus of content.viruses) offer(virus.name, "virus");
  for (const section of content.infoSections) {
    offer(section.title, "info");
    for (const subsection of section.subsections) offer(subsection.title, "info");
  }
  for (const section of content.guideSections) {
    offer(section.title, "guide");
    for (const card of section.cards) offer(card.title, "guide");
  }
  return found.slice(0, Math.max(0, limit));
}

/**
 * Adds one recommendation at the end of the list (empty lines at the end go first), keeping the formatting of the lines before it: the list's one
 * document gets the new line as plain text. The list's own sections are dropped, as the editor's field does on every change. False when the
 * text is empty or already in the list.
 */
export function addRecommendation(content: PortiaContent, raw: string): boolean {
  const text = raw.trim().replace(/\s+/g, " ");
  if (!text || content.searchRecommendations.some((line) => keyOf(line) === keyOf(text))) return false;
  const lines = [...content.searchRecommendations];
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const key = portiaTextKey.searchRecommendations;
  const document: RichTextDocument | undefined = content.formattedText[key];
  if (document) {
    // The document holds the field's text; it is cut to the kept lines, then the new line follows a plain line break.
    const kept = lines.join("\n");
    const runs: RichTextDocument["runs"] = [];
    let left = kept.length;
    for (const run of document.runs) {
      if (left <= 0) break;
      const part = run.text.slice(0, left);
      runs.push(run.style ? { text: part, style: run.style } : { text: part });
      left -= part.length;
    }
    runs.push({ text: `${lines.length ? "\n" : ""}${text}` });
    content.formattedText[key] = { runs };
  }
  content.searchRecommendations = [...lines, text];
  content.searchRecommendationSections = [];
  return true;
}
