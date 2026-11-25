// Owner 2026-11-25 (third pass: «Информация» is not «Справочник»): the photos of an article are its figures, as large as the pane allows.
// A run of photos that follow each other (guideBlockRuns) becomes cells by its count alone, so every box is known before any picture loads:
// the only block of a subsection → one tall «solo» figure; one photo → a full-width «wide» figure; an even count → pairs of «half»;
// an odd count → one «wide», then pairs. The style sheet gives each cell its proportion and height cap (app/portia.css, .info-figures).
export type InfoFigureCell = "solo" | "wide" | "half";

/** The cells of a run of `count` photos; `alone`: the run is the only block of its subsection. Untrusted numbers give no cells. */
export function infoFigureCells(count: number, alone = false): InfoFigureCell[] {
  if (!Number.isInteger(count) || count < 1) return [];
  const n = Math.min(count, 500);
  if (n === 1) return [alone ? "solo" : "wide"];
  return Array.from({ length: n }, (_, index): InfoFigureCell => (n % 2 === 1 && index === 0 ? "wide" : "half"));
}

/** The 320×180 preview of a YouTube video (never enlarged: the card shows it at most 240px wide); "" for anything that is not a video id. */
export function infoYoutubeThumb(videoId: string): string {
  return /^[\w-]{11}$/.test(videoId) ? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` : "";
}

/** Owner 2026-11-25 (item 2): the CSS ratio of a framed «Информация» photo's frame — the picture's own proportions, as the editor's «Видимая часть»
 *  (box "natural") draws it; null for a size that is not two positive finite numbers (only checked numbers reach the style). */
export function infoFrameRatio(size: { width: number; height: number }): string | null {
  const { width, height } = size;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  return `${Math.round(width)} / ${Math.round(height)}`;
}
