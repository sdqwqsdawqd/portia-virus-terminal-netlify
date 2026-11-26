import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import postcss from "postcss";

// Owner 2026-11-27 (audit step 4): on a touch screen a tapped button kept its :hover look, and the hover of an option was the same as
// its selection. Every :hover rule now lives in @media (hover: hover), and a hover beside a selection is a subtler look than it.
const sheets = ["app/portia.css", "app/portia-promotion-editor.css"].map((path) => ({ path, root: postcss.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8")) }));
// Left as they are: the scrollbar thumb (not a control), the «motion off» resets (they only cancel a hover) and the phone rule that pins the
// width of the format pencil.
const allowed = (selector: string) => selector.startsWith("::-webkit-scrollbar") || selector.startsWith('html[data-motion="off"]') || selector.startsWith(".global-format-launch");

function mediaOf(rule: postcss.Rule) {
  const queries: string[] = [];
  for (let parent = rule.parent; parent && parent.type !== "root"; parent = parent.parent) if (parent.type === "atrule") queries.push((parent as postcss.AtRule).params);
  return queries.join(" ");
}

test("every :hover selector is inside @media (hover: hover)", () => {
  const loose: string[] = [];
  for (const { path, root } of sheets) {
    root.walkRules((rule) => {
      for (const selector of rule.selectors) {
        if (selector.includes(":hover") && !allowed(selector) && !/\(hover: hover\)/.test(mediaOf(rule))) loose.push(`${path}: ${selector}`);
      }
    });
  }
  assert.deepEqual(loose, []);
});

test("an option's hover is subtler than its selection", () => {
  const css = sheets[0].root;
  const body = (selector: string, hover: boolean) => {
    let found = "";
    css.walkRules((rule) => {
      if (rule.selectors.includes(selector) && /\(hover: hover\)/.test(mediaOf(rule)) === hover) found += `${rule.nodes.map(String).join("; ")}; `;
    });
    return found;
  };
  for (const [hover, selected] of [
    [".setting-options > button:hover", ".setting-options > button.selected"],
    [".format-choice-row > button:not(:disabled):hover", ".format-choice-row > button.selected"],
    [".editor-tabs button:hover", ".editor-tabs button.active"],
    [".template-view button:hover", '.template-view button[aria-pressed="true"]'],
  ]) {
    const hoverLook = body(hover, true);
    const selectedLook = body(selected, false);
    assert.ok(hoverLook && selectedLook, hover);
    assert.notEqual(hoverLook, selectedLook, `${hover} must differ from ${selected}`);
    assert.match(hoverLook, /background: rgba\(var\(--desktop-glow\), \.06\)/, hover);
    assert.match(selectedLook, /background: var\(--teal-soft\)/, selected);
  }
});
