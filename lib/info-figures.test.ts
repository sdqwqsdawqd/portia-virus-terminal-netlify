import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { infoFigureCells, infoSingleStyle, infoYoutubeThumb } from "./info-figures.ts";

const lf = (text: string) => text.replace(/\r\n/g, "\n");
const info = lf(readFileSync(new URL("../components/portia-desktop-info.tsx", import.meta.url), "utf8"));
const css = lf(readFileSync(new URL("../app/portia.css", import.meta.url), "utf8"));

// Owner decision 2026-11-27 (batch 14), replacing «a lone picture full width and tall»: a lone photo is «single», at most its own size.
test("owner 2026-11-25 (third pass): a run of Info photos takes its cells by count — single, pairs, one wide before pairs", () => {
  assert.deepEqual(infoFigureCells(1), ["single"], "owner 2026-11-27: a lone photo, alone in its subsection or not, is «single»");
  assert.deepEqual(infoFigureCells(2), ["half", "half"]);
  assert.deepEqual(infoFigureCells(3), ["wide", "half", "half"]);
  assert.deepEqual(infoFigureCells(4), ["half", "half", "half", "half"]);
  assert.deepEqual(infoFigureCells(5), ["wide", "half", "half", "half", "half"]);
  for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "2" as unknown as number]) assert.deepEqual(infoFigureCells(bad), [], String(bad));
  assert.equal(infoFigureCells(10_000).length, 500);
});

test("owner 2026-11-25: the video preview is YouTube's 320px picture of a checked id, nothing else", () => {
  assert.equal(infoYoutubeThumb("dQw4w9WgXcQ"), "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg");
  for (const bad of ["", "short", "dQw4w9WgXcQ/../x", "dQw4w9WgXc\"", "https://youtu.be/dQw4w9WgXcQ"]) assert.equal(infoYoutubeThumb(bad), "", bad);
});

test("owner 2026-11-25: the Info article draws figures by cell and a compact video card that plays in a dialog; owner 2026-11-26: the editor opens both too", () => {
  assert.ok(info.includes("const cells = infoFigureCells(run.ids.length);"));
  assert.ok(info.includes('className="info-figures"'));
  assert.ok(info.includes("data-cell={cell}"));
  assert.ok(info.includes("<InfoVideoViewer videoId={video}"));
  assert.ok(info.includes("<YoutubeFigure videoId={videoId} title={title} autoplay />"), "the one shared player");
  // Owner 2026-11-26 («Информация» is the site itself): a press on a photo or on «Смотреть» in the editor opens the same viewer as for a visitor.
  assert.ok(info.includes("onViewPhoto={openView} onPlayVideo={setVideo}"));
  assert.ok(!info.includes("<iframe"), "Info has no frame of its own");
  // Boxes come from the cell, never from the picture; the small window and the phone get one column (a container query, no maximized rule).
  assert.match(css, /\.info-figures \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  assert.match(css, /\.info-blocks \{ container: info-blocks \/ inline-size; \}/);
  assert.match(css, /@container info-blocks \(max-width: 599px\) \{\n  \.info-figures \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  assert.doesNotMatch(css, /is-maximized[^{]*\.info-figures/, "no maximized rule for the figures");
  assert.match(css, /\.info-video-card \{ display: grid; grid-template-columns: clamp\(128px, 26%, 240px\) minmax\(0, 1fr\);/);
});

test("owner decision 2026-11-27 (batch 14): a lone photo is never enlarged — its own width and proportion, capped by the style sheet", () => {
  assert.deepEqual(infoSingleStyle({ width: 800, height: 1100 }), { "--info-single-w": "800px", "--info-single-ratio": "800 / 1100" });
  for (const bad of [{ width: 0, height: 10 }, { width: Number.NaN, height: 1 }, { width: 10, height: -1 }]) assert.equal(infoSingleStyle(bad), null);
  assert.ok(css.includes(".info-figure[data-cell=\"single\"] { justify-self: start; width: min(var(--info-single-w, 640px), calc(var(--info-single-cap) * (var(--info-single-ratio, 16 / 9)))); max-width: 100%;"), "at most its own width, within the column and the height cap");
  assert.ok(info.includes('cell === "single" ? single : undefined'), "the visitor's figure and the editor's carry the same size");
});
