import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import postcss from "postcss";

// Owner 2026-11-27 (audit step 5): no text of the site is drawn below 11px (the assistant bubble was 9px, the «нет фото» of a mutation
// 7px, the record status on a phone 8px, phone labels 9px, the assistant field 10px), and the Greek of the virus codes has a mono face.
const files = ["app/portia.css", "app/portia-promotion-editor.css"];

test("no font size below 11px in the style sheets", () => {
  const small: string[] = [];
  for (const path of files) {
    postcss.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8")).walkDecls((decl) => {
      const size = decl.prop === "font-size" ? /^(\d+(?:\.\d+)?)px/.exec(decl.value.trim()) : decl.prop === "font" ? /(?:^|\s)(\d+(?:\.\d+)?)px(?=[\s/])/.exec(decl.value) : null;
      if (size && Number(size[1]) < 11) small.push(`${path}: ${(decl.parent as postcss.Rule).selector} { ${decl} }`);
    });
  }
  assert.deepEqual(small, []);
});

test("the Greek of the virus codes comes from a mono face that covers only the Greek blocks, before Plex Mono", () => {
  const css = readFileSync(new URL("../app/portia.css", import.meta.url), "utf8");
  assert.match(css, /@font-face \{ font-family: "Portia Greek Mono"; src: url\("\/fonts\/jetbrains-mono-greek\.woff2"\) format\("woff2"\); font-weight: 100 800; font-style: normal; font-display: swap; unicode-range: U\+0370-03FF, U\+1F00-1FFF; \}/);
  for (const token of ["--mono", "--sans", "--display"]) {
    assert.ok(css.includes(`  ${token}: "Portia Greek Mono", var(--font-plex-mono), `), token);
  }
  assert.ok(existsSync(new URL("../public/fonts/jetbrains-mono-greek.woff2", import.meta.url)));
  assert.equal(readFileSync(new URL("../public/fonts/jetbrains-mono-greek.woff2", import.meta.url)).subarray(0, 4).toString("latin1"), "wOF2");
});
