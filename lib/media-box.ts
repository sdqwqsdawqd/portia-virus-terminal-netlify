// Owner 2026-11-22 item 6 (26.2-05, O22-06): the box of a wide window picture, known before the picture loads and the same after,
// so the shimmer stands in the right place and the text under it never jumps. Pure, no dependencies beyond the frame module: the site uses it
// through PortiaImage, the tests read it directly. Its input is untrusted content (the frame and the height of a block): only checked numbers leave it.
import { normalizeImageFraming } from "./image-framing.ts";

/** A wide picture place of a window: the photo block of a «Справочник» card, the photo of «Информация», a dossier picture (after infection, mutations). */
export type MediaBoxPlace = "guide-photo" | "info-photo" | "virus-photo";

/**
 * The box of a picture: `ratio` (a CSS aspect-ratio) or `height` (px) when the box is set by the content, neither when the place's own
 * `--portia-image-ratio` sets it; `fit` is how the picture sits in the box: `cover` for a chosen frame or height, `contain` (whole picture) otherwise.
 */
export type MediaBox = { ratio?: string; height?: number; fit: "cover" | "contain" };

/** The stored height of a photo block is 0..600 px (normalizePortiaContent); 0 means «no height». Anything else is not a height. */
export const mediaBoxHeightLimits = Object.freeze({ min: 1, max: 600 });

/** A reasonable proportion for a photo place whose picture is not known yet. */
export const mediaBoxDefaultRatio = "16 / 9";

function readHeight(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const rounded = Math.round(value);
  return rounded >= mediaBoxHeightLimits.min && rounded <= mediaBoxHeightLimits.max ? rounded : undefined;
}

export function mediaBox(place: MediaBoxPlace, { framing, height }: { framing?: unknown; height?: unknown }): MediaBox {
  // A frame «Видимая часть» of free proportions owns its box (the same number imageFramingStyles writes).
  const ratio = normalizeImageFraming(framing)?.ratio;
  if (ratio !== undefined) return { ratio: String(ratio / 1000), fit: "cover" };
  // A dossier place has its proportion in the style sheet (portrait on a PC, wide on a phone): the box keeps it, the whole picture shows.
  if (place === "virus-photo") return { fit: "contain" };
  const fixed = readHeight(height);
  if (fixed !== undefined) return { height: fixed, fit: "cover" };
  return { ratio: mediaBoxDefaultRatio, fit: "contain" };
}
