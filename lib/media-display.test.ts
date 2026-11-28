import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MEDIA_SLOW_MS, mediaLoadingAttrs, mediaSource, visibleTimerRunning } from "./media-display.ts";

test("visible media alone runs its pending timeout", () => {
  assert.equal(visibleTimerRunning("loading", true), true);
  assert.equal(visibleTimerRunning("loading", false), false);
  assert.equal(visibleTimerRunning("loaded", true), false);
  assert.equal(visibleTimerRunning("failed", true), false);
});

test("mediaSource sends empty and disallowed URLs straight to the placeholder (no request)", () => {
  for (const bad of ["", undefined, "   ", "javascript:alert(1)", "data:image/png;base64,AAAA", "//host/a.png", "/\\host/a.png", "http://a/b.png", "https://a/\nb.png", "/\t/host/a.png"]) {
    assert.deepEqual(mediaSource(bad), { kind: "placeholder" }, String(bad));
  }
});

test("mediaSource passes the exact trimmed string through, without re-encoding", () => {
  assert.deepEqual(mediaSource(" https://a/b.png "), { kind: "image", src: "https://a/b.png" });
  assert.deepEqual(mediaSource("/assets/portia-logo.png"), { kind: "image", src: "/assets/portia-logo.png" });
  const cyrillic = "https://example.org/изображение%20один.png?x=1&y=%D0%B0";
  assert.deepEqual(mediaSource(cyrillic), { kind: "image", src: cyrillic });
});

test("mediaLoadingAttrs separates the active hero from collections", () => {
  assert.deepEqual(mediaLoadingAttrs("hero"), { loading: "eager", decoding: "async", fetchPriority: "high" });
  // 26.2-05 (O22-12 г): a picture that is not the active hero loads lazily, decodes off the main thread and asks for a low priority.
  assert.deepEqual(mediaLoadingAttrs("lazy"), { loading: "lazy", decoding: "async", fetchPriority: "low" });
});

// Owner 2026-11-22 item 6 (26.2-05, O22-06): the other wide window pictures take their box before loading too.
const lf = (text: string) => text.replace(/\r\n/g, "\n");
const read = (path: string) => lf(readFileSync(new URL(path, import.meta.url), "utf8"));

test("the information photo and the dossier pictures pass their box", () => {
  const info = read("../components/portia-desktop-info.tsx");
  assert.ok(info.includes('box={mediaBox("info-photo", { framing: block.framing })}'));
  const dossier = read("../components/portia-desktop-dossier.tsx");
  const loading = dossier.slice(dossier.indexOf("function LoadingMedia("), dossier.indexOf("export function LoadingState("));
  // Owner 2026-11-26: the photo after infection alone in its column takes the picture's own proportion once its size is known; else the place's box.
  assert.ok(loading.includes('const box = mediaBox("virus-photo", { framing });') && loading.includes("box={shaped && frameRatio === undefined && natural ? { ...box, ratio: `${natural.width} / ${natural.height}` } : box}"), "the photo after infection and the mutation screenshots");
});

test("a dossier box is capped where the picture was capped, so the caption under it stays put", () => {
  const styles = read("../app/portia.css");
  assert.match(styles, /\.subject-media \.portia-image\[data-box="fixed"\] \{ max-height: min\(64vh, 620px\); \}/);
  assert.match(styles, /\.mutation-card \.subject-media \.portia-image\[data-box="fixed"\] \{ max-height: 360px; \}/);
  assert.match(styles, /@media \(max-width: 900px\) \{\n {2}\.subject-media \.portia-image\[data-box="fixed"\] \{ max-height: 42svh; \}/); // owner 2026-11-28 space audit (step 3)
  // The place keeps its proportion through --portia-image-ratio and keeps it after loading; the placeholder of a failed picture fills the same box.
  assert.match(styles, /\.portia-image \{[^}]*aspect-ratio: var\(--portia-image-ratio, 4 \/ 3\)/);
  assert.match(styles, /\.portia-image\.is-loaded:not\(\[data-box="fixed"\]\) \{ aspect-ratio: auto; \}/);
  assert.match(styles, /\.portia-image-skeleton, \.portia-image-placeholder \{ position: absolute; inset: 0; \}/);
});

test("bands, tile covers and avatars fill a box their parent holds (is-fill), so they never jump", () => {
  const documents = read("../components/portia-desktop-documents.tsx");
  assert.equal((documents.match(/className="guide-section-band is-fill is-quiet"/g) ?? []).length, 2);
  assert.ok(documents.includes('className="is-fill is-compact"'), "the tile cover");
  const styles = read("../app/portia.css");
  assert.match(styles, /\.portia-image\.is-fill \{ position: absolute; inset: 0;/);
});

test("a slow image gives up after 15 seconds", () => {
  assert.equal(MEDIA_SLOW_MS, 15000);
});
