import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { mediaBox } from "./media-box.ts";

// Owner 2026-11-22 item 6 (26.2-05, O22-06): a wide picture of a window takes its place before it loads and keeps it after, so the text under it never jumps.

const lf = (text: string) => text.replace(/\r\n/g, "\n");
const styles = lf(readFileSync(new URL("../app/portia.css", import.meta.url), "utf8"));
const media = lf(readFileSync(new URL("../components/portia-desktop-media.tsx", import.meta.url), "utf8"));
const documents = lf(readFileSync(new URL("../components/portia-desktop-documents.tsx", import.meta.url), "utf8"));

test("a frame with its own proportions keeps them and covers the box", () => {
  assert.deepEqual(mediaBox("guide-photo", { framing: { x: 40, y: 60, zoom: 120, ratio: 1778 }, height: 300 }), { ratio: "1.778", fit: "cover" });
  // owner 2026-11-25 (second request): the box of an «Информация» photo is the figure's cell (style sheet); a chosen part covers it.
  assert.deepEqual(mediaBox("info-photo", { framing: { x: 50, y: 50, zoom: 100, ratio: 500 } }), { fit: "cover" });
  assert.deepEqual(mediaBox("virus-photo", { framing: { x: 50, y: 50, zoom: 100, ratio: 1333 } }), { ratio: "1.333", fit: "cover" });
});

test("a card photo without a frame: its height when it has one, otherwise 16:9 with the whole picture inside", () => {
  assert.deepEqual(mediaBox("guide-photo", { height: 280 }), { height: 280, fit: "cover" });
  assert.deepEqual(mediaBox("guide-photo", { height: 279.6 }), { height: 280, fit: "cover" });
  assert.deepEqual(mediaBox("guide-photo", {}), { ratio: "16 / 9", fit: "contain" });
  // Owner 2026-11-26 (batch 11): a frame of position and zoom only is framed in the box the photo is shown in (the 4:3 strip thumbnail, the «Панель»
  // lead, measured by the editor): it covers that box around the editor's point.
  assert.deepEqual(mediaBox("guide-photo", { framing: { x: 20, y: 30, zoom: 150 }, height: 200 }), { ratio: "4 / 3", fit: "cover" });
});

// owner 2026-11-25 (second request): no 4:3 strip tile any more — the proportion comes from the figure's cell (.info-figures [data-cell]).
test("owner 2026-11-25: an information photo takes its figure's cell — the whole picture never enlarged, or the chosen part covering it", () => {
  assert.deepEqual(mediaBox("info-photo", {}), { fit: "scale-down" });
  assert.deepEqual(mediaBox("info-photo", { framing: { x: 20, y: 30, zoom: 150 } }), { fit: "cover" });
});

test("owner 2026-11-25: a virus photo keeps the proportion of its place; the whole picture is never enlarged, a chosen part covers the box", () => {
  assert.deepEqual(mediaBox("virus-photo", {}), { fit: "scale-down" });
  assert.deepEqual(mediaBox("virus-photo", { framing: { x: 10, y: 90, zoom: 200 } }), { fit: "cover" });
});

test("garbage numbers never reach the style (T-26.2-11)", () => {
  for (const height of [Number.NaN, 0, -5, Number.POSITIVE_INFINITY, 601, 1e9, "300" as unknown as number, null as unknown as number]) {
    assert.deepEqual(mediaBox("guide-photo", { height }), { ratio: "16 / 9", fit: "contain" }, String(height));
  }
  for (const ratio of [Number.NaN, Number.POSITIVE_INFINITY, "1778" as unknown as number]) {
    assert.deepEqual(mediaBox("guide-photo", { framing: { x: 50, y: 50, zoom: 100, ratio } }), { ratio: "16 / 9", fit: "contain" }, String(ratio));
  }
  // Out of range ratios are clamped as normalizeImageFraming clamps them, never passed through raw.
  assert.deepEqual(mediaBox("guide-photo", { framing: { x: 50, y: 50, zoom: 100, ratio: 1e9 } }), { ratio: "5", fit: "cover" });
  assert.deepEqual(mediaBox("guide-photo", { framing: { x: 50, y: 50, zoom: 100, ratio: -3 } }), { ratio: "0.2", fit: "cover" });
  assert.deepEqual(mediaBox("guide-photo", { framing: "x" as never }), { ratio: "16 / 9", fit: "contain" });
  const box = mediaBox("guide-photo", { framing: { x: 50, y: 50, zoom: 100, ratio: 1500 } });
  assert.match(box.ratio ?? "", /^[0-9.]+$/);
});

test("PortiaImage holds a fixed box: data-box, the size in the frame style, the fit on the picture; without a box nothing changes", () => {
  assert.match(media, /import \{ type MediaBox \} from "@\/lib\/media-box"/);
  assert.match(media, /box\?: MediaBox;/);
  assert.ok(media.includes('data-box={box ? "fixed" : undefined}'));
  assert.ok(media.includes("box.ratio ? { aspectRatio: box.ratio } : {}"));
  assert.ok(media.includes("box.height ? { height: `${box.height}px` } : {}"));
  assert.ok(media.includes("objectFit: box.fit"));
});

test("the card photo of «Справочник» passes its box", () => {
  const guidePhoto = documents.slice(documents.indexOf("function GuidePhoto("), documents.indexOf("export function YoutubeFigure("));
  // Owner 2026-11-25: the author's width, side and height are no longer read; the place sets one thumbnail height.
  assert.ok(guidePhoto.includes('mediaBox("guide-photo", { framing: block.framing })'));
  assert.ok(!guidePhoto.includes("block.width") && !guidePhoto.includes("block.align"));
  assert.equal((guidePhoto.match(/box=\{box\}/g) ?? []).length, 2, "the framed and the plain picture both get the box");
  assert.ok(!guidePhoto.includes("height: block.height ? `${block.height}px`"), "the height is the box's, not the picture's");
  // The cap of the photo height stays.
  assert.match(styles, /\.guide-photo \.portia-image\[data-box="fixed"\] \{ max-height: min\(45svh, 400px\); \}/);
});

test("the box keeps its size after loading and the picture fills it (CSS)", () => {
  assert.match(styles, /\.portia-image\.is-loaded \{ background: transparent; \}/);
  assert.match(styles, /\.portia-image\.is-loaded:not\(\[data-box="fixed"\]\) \{ aspect-ratio: auto; \}/);
  // The general rule never frees a fixed box; owner 2026-11-24 (26.2-11) frees it only for a photo of the wide «Панель», scoped under .is-panel.
  assert.doesNotMatch(styles, /(?:^|\n)\.portia-image\.is-loaded \{[^}]*aspect-ratio: auto/);
  for (const match of styles.matchAll(/^[^\n{]*\.portia-image\.is-loaded \{[^}]*aspect-ratio: auto[^}]*\}/gmu)) assert.match(match[0], /^\.guide-photo:not\(\.is-framed\) \.portia-image\.is-loaded/u, match[0]); /* owner 2026-11-24 item 18: a guide photo hugs its picture in every window */
  assert.match(styles, /\.portia-image\[data-box="fixed"\] img \{ position: absolute; inset: 0; width: 100%; height: 100%;/);
  // A failed picture draws its placeholder inside the same box (absolute, inset 0), no jump.
  assert.match(styles, /\.portia-image-skeleton, \.portia-image-placeholder \{ position: absolute; inset: 0; \}/);
  // The box rules come before the users-tab block.
  assert.ok(styles.indexOf('.portia-image[data-box="fixed"] img') < styles.indexOf("/* users-tab:start"));
});

test("the picture fades in under the motion setting: ~240ms when on, short when reduced, at once when off; shimmer only when on", () => {
  assert.match(styles, /html\[data-motion="full"\] \.portia-image img \{ transition: opacity var\(--motion-base\)/);
  assert.match(styles, /html\[data-motion="reduced"\] \.portia-image img \{ transition: opacity var\(--motion-fast\)/);
  assert.doesNotMatch(styles, /html\[data-motion="off"\] \.portia-image img \{ transition/);
  assert.match(styles, /html\[data-motion="full"\] \.portia-image-skeleton \{[^}]*personnel-image-loading/);
});

test("owner 2026-11-26 (batch 11), owner 2026-12-02: a place that crops is framed in its measured proportions; a place that shows the picture whole is framed in the picture's own", () => {
  const live = readFileSync(new URL("../components/portia-editor-live.tsx", import.meta.url), "utf8");
  assert.match(live, /framingAspect=\{frameBoxOf\[target\.kind\] === "natural" && !placeCrops \? undefined : placeAspect\}/, "the measured box goes to the picture panel, except where the place shows the picture whole");
  // Owner 2026-12-08: a «natural» place that crops after all (the wide dossier stretches the photo to the classification) is measured too.
  assert.match(live, /setPlaceCrops\(!!picture && getComputedStyle\(picture\)\.objectFit === "cover"\)/);
  assert.match(live, /place\.querySelector\("\.portia-image:not\(\.guide-photo-blur\)"\)/, "the box is the visitor's own picture box of the place");
  const block = readFileSync(new URL("../components/portia-image-framing.tsx", import.meta.url), "utf8");
  assert.match(block, /box=\{fixed \? "tile" : box\} fixedAspect=\{fixed\}/, "a measured box is a fixed frame (no free proportions stored)");
});
