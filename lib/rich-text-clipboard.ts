// Owner 2026-11-24 (26.2-13, item 16): text copied from a field of the editor carries its style to another field of the editor. The clipboard
// is untrusted input (any page or program may put anything there): only our own type is read, it is parsed strictly, and every style goes
// through the same rules as stored text (safeTemplateRunStyle = normalizeRichText). A style the target field cannot show is dropped; the text
// is always pasted. HTML from the clipboard is never read.
import type { RichTextDocument, RichTextRun, RichTextStyle } from "./portia-content.ts";
import { safeTemplateRunStyle } from "./portia-template-dossier.ts";
import { compactRuns, expandStyles } from "./rich-text-style.ts";

export const PORTIA_RUNS_TYPE = "application/x-portia-runs";
const MAX_CLIPBOARD_CHARS = 100_000;

/** The runs of the selection [from, to) as the payload of our clipboard type. */
export function runsForClipboard(document: RichTextDocument, from: number, to: number): string {
  const text = document.runs.map((run) => run.text).join("");
  const start = Math.max(0, Math.min(from, to));
  const end = Math.min(text.length, Math.max(from, to));
  const part = compactRuns(text.slice(start, end), expandStyles(document).slice(start, end));
  return JSON.stringify({ v: 1, runs: part.runs });
}

/** The keys of style a field shows: the assistant's phrases show none (owner note in the panel), every other field shows all. */
export function clipboardStyleKeys(area: string): (keyof RichTextStyle)[] {
  return area === "assistant" ? [] : ["color", "fontSize", "fontWeight", "backgroundColor", "backgroundOpacity"];
}

/** Our payload back as clean runs; null when it is not our payload (then the plain text is pasted). */
export function runsFromClipboard(raw: string, allowed: readonly (keyof RichTextStyle)[]): RichTextRun[] | null {
  if (typeof raw !== "string" || !raw || raw.length > MAX_CLIPBOARD_CHARS * 4) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || (parsed as { v?: unknown }).v !== 1 || !Array.isArray((parsed as { runs?: unknown }).runs)) return null;
  const runs: RichTextRun[] = [];
  let total = 0;
  for (const item of (parsed as { runs: unknown[] }).runs) {
    if (!item || typeof item !== "object" || typeof (item as { text?: unknown }).text !== "string") return null;
    const text = (item as { text: string }).text.replace(/\r\n?/g, "\n").replace(/ /g, " ");
    total += text.length;
    if (total > MAX_CLIPBOARD_CHARS) return null;
    const safe = safeTemplateRunStyle((item as { style?: unknown }).style);
    const style: RichTextStyle = {};
    for (const key of allowed) if (safe[key] !== undefined) (style as Record<string, unknown>)[key] = safe[key];
    if (text) runs.push(Object.keys(style).length ? { text, style } : { text });
  }
  return runs;
}

/** The document with `runs` in place of [from, to); the rest keeps its own style. */
export function insertRuns(document: RichTextDocument, from: number, to: number, runs: readonly RichTextRun[]): { document: RichTextDocument; caret: number } {
  const text = document.runs.map((run) => run.text).join("");
  const styles = expandStyles(document);
  const insertText = runs.map((run) => run.text).join("");
  const insertStyles = runs.flatMap((run) => Array.from({ length: run.text.length }, () => ({ ...(run.style ?? {}) })));
  return {
    document: compactRuns(text.slice(0, from) + insertText + text.slice(to), [...styles.slice(0, from), ...insertStyles, ...styles.slice(to)]),
    caret: from + insertText.length,
  };
}
