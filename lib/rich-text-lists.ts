// Owner 2026-11-24 (26.2-13, item 15): bulleted and numbered lists in the formatted text. A list item is a line that starts with «• » or «N. »,
// so the stored text and RichTextDocument stay as they are and older texts never change meaning. These pure functions edit the text and keep
// the style of every character that stays; a marker takes the style of the first character of its line (plain on an empty line).
import type { RichTextDocument, RichTextStyle } from "./portia-content.ts";
import { compactRuns, expandStyles } from "./rich-text-style.ts";

export type ListKind = "bullet" | "number";
export type TextSelection = { start: number; end: number };

const BULLET = "• ";
const NUMBERED = /^(\d{1,3})\. /u;

/** The marker of a line, if the line is a list item. */
export function listMarker(line: string): { kind: ListKind; length: number; number?: number } | null {
  if (line.startsWith(BULLET)) return { kind: "bullet", length: BULLET.length };
  const numbered = NUMBERED.exec(line);
  return numbered ? { kind: "number", length: numbered[0].length, number: Number(numbered[1]) } : null;
}

type Edit = { at: number; remove: number; insert: string };

function applyEdits(document: RichTextDocument, edits: Edit[], selection: TextSelection) {
  const text = document.runs.map((run) => run.text).join("");
  const styles = expandStyles(document);
  let nextText = text;
  const nextStyles = styles.slice();
  let { start, end } = selection;
  for (const edit of [...edits].sort((a, b) => b.at - a.at)) {
    const after = edit.at + edit.remove;
    const style: RichTextStyle = styles[after] && text[after] !== "\n" ? { ...styles[after] } : {};
    nextText = nextText.slice(0, edit.at) + edit.insert + nextText.slice(after);
    nextStyles.splice(edit.at, edit.remove, ...Array.from({ length: edit.insert.length }, () => ({ ...style })));
    const shift = (position: number) => (position <= edit.at ? position : Math.max(edit.at + edit.insert.length, position + edit.insert.length - edit.remove));
    start = shift(start);
    end = shift(end);
  }
  return { document: compactRuns(nextText, nextStyles), selection: { start, end } };
}

function lineRanges(text: string) {
  const lines: { from: number; to: number }[] = [];
  let from = 0;
  for (const part of text.split("\n")) {
    lines.push({ from, to: from + part.length });
    from += part.length + 1;
  }
  return lines;
}

/**
 * Makes the lines of the selection (or the line of the caret) a list of `kind`, or removes the list when every one of them already is one.
 * A numbered list continues the number of a numbered line right above it.
 */
export function toggleList(document: RichTextDocument, selection: TextSelection, kind: ListKind) {
  const text = document.runs.map((run) => run.text).join("");
  const lines = lineRanges(text);
  const last = selection.end > selection.start && text[selection.end - 1] === "\n" ? selection.end - 1 : selection.end;
  const touched = lines.filter((line) => line.to >= selection.start && line.from <= Math.max(selection.start, last));
  const markers = touched.map((line) => listMarker(text.slice(line.from, line.to)));
  const remove = markers.every((marker) => marker?.kind === kind);
  const above = lines[lines.indexOf(touched[0]) - 1];
  const aboveMarker = above ? listMarker(text.slice(above.from, above.to)) : null;
  let number = kind === "number" && aboveMarker?.kind === "number" ? (aboveMarker.number ?? 0) + 1 : 1;
  const edits: Edit[] = touched.map((line, index) => {
    const marker = markers[index];
    if (remove) return { at: line.from, remove: marker?.length ?? 0, insert: "" };
    return { at: line.from, remove: marker?.length ?? 0, insert: kind === "bullet" ? BULLET : `${number++}. ` };
  });
  return applyEdits(document, edits, selection);
}

/**
 * Enter inside a list item: a new item under it (the next number), or, on an item with nothing after its marker, the end of the list
 * (the marker is removed). null: the caret is not in a list item, so Enter works as usual.
 */
export function continueList(document: RichTextDocument, caret: number) {
  const text = document.runs.map((run) => run.text).join("");
  const line = lineRanges(text).find((range) => caret >= range.from && caret <= range.to);
  if (!line) return null;
  const marker = listMarker(text.slice(line.from, line.to));
  if (!marker || caret < line.from + marker.length) return null;
  if (line.to - line.from === marker.length) return applyEdits(document, [{ at: line.from, remove: marker.length, insert: "" }], { start: line.from, end: line.from });
  const next = marker.kind === "bullet" ? BULLET : `${(marker.number ?? 0) + 1}. `;
  const result = applyEdits(document, [{ at: caret, remove: 0, insert: `\n${next}` }], { start: caret, end: caret });
  const after = caret + 1 + next.length;
  return { document: result.document, selection: { start: after, end: after } };
}

/** Backspace right after the marker of an empty item removes the marker; null otherwise. */
export function removeEmptyMarker(document: RichTextDocument, caret: number) {
  const text = document.runs.map((run) => run.text).join("");
  const line = lineRanges(text).find((range) => caret >= range.from && caret <= range.to);
  if (!line) return null;
  const marker = listMarker(text.slice(line.from, line.to));
  if (!marker || caret !== line.from + marker.length || line.to !== caret) return null;
  return applyEdits(document, [{ at: line.from, remove: marker.length, insert: "" }], { start: line.from, end: line.from });
}
