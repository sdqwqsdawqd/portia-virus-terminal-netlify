// Owner 2026-11-25 (third pass: «Информация» is not «Справочник»): the photos of an article are its figures.
// A run of photos that follow each other (guideBlockRuns) becomes cells by its count alone: an even count → pairs of «half»; an odd count → one
// «wide», then pairs. The style sheet gives each cell its proportion and height cap (app/portia.css, .info-figures).
// Owner decision 2026-11-27 (batch 14, replacing «a lone picture full width and tall»): a LONE photo (a run of one) is a «single» figure — shown at
// most at its own size (never enlarged), within the column and a sensible height, at the start of the column; its size comes from the picture
// itself (infoSingleStyle), the same in the visitor's window and in the editor. Several photos keep their cells.
export type InfoFigureCell = "single" | "wide" | "half";

/** The cells of a run of `count` photos. Untrusted numbers give no cells. */
export function infoFigureCells(count: number): InfoFigureCell[] {
  if (!Number.isInteger(count) || count < 1) return [];
  const n = Math.min(count, 500);
  if (n === 1) return ["single"];
  return Array.from({ length: n }, (_, index): InfoFigureCell => (n % 2 === 1 && index === 0 ? "wide" : "half"));
}

/** Owner decision 2026-11-27 (batch 14): the size of a «single» figure — the picture's own width and proportion as CSS custom properties
 *  (the style sheet caps it by the column and by a height); null for a size that is not two positive finite numbers (only checked numbers reach the style). */
export function infoSingleStyle(size: { width: number; height: number }): Record<"--info-single-w" | "--info-single-ratio", string> | null {
  const ratio = infoFrameRatio(size);
  if (!ratio) return null;
  return { "--info-single-w": `${Math.min(Math.round(size.width), 10000)}px`, "--info-single-ratio": ratio };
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

/**
 * Owner 2026-12-14 («фото стоят криво: сверху слева, снизу вообще не по тексту»): where a lone photo of an article stands. The editor's choice
 * (`align`) wins; without one, a photo followed by a text, a heading or a table stands on the left beside it (the text flows on its right), and
 * a photo with no text after it stands alone in the middle of the column instead of hanging at its left edge.
 */
export function infoPhotoPlace(photo: { align?: "left" | "center" | "right" }, next: { type: string } | undefined): "left" | "center" | "right" {
  if (photo.align === "left" || photo.align === "center" || photo.align === "right") return photo.align;
  return next && (next.type === "text" || next.type === "heading" || next.type === "table") ? "left" : "center";
}
