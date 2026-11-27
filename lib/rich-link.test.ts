// Owner 2026-11-27: links between articles — only internal targets, and a viewer never receives a link to a page closed to them.
import assert from "node:assert/strict";
import test from "node:test";
import { slotKeyFactory } from "./content-response.ts";
import { redactContentForViewer } from "./level-redact.ts";
import { normalizePortiaContent } from "./portia-content-normalize.ts";
import { portiaTextKey, type PortiaContent } from "./portia-content.ts";
import { parseRichLink, withoutLinks } from "./rich-link.ts";
import { compactRuns, expandStyles } from "./rich-text-style.ts";
import { portiaContentFixture } from "./testing/portia-content-fixture.ts";

test("a link is only `info:<id>` or `guide:<id>`", () => {
  assert.deepEqual(parseRichLink("info:what-is-virus"), { kind: "info", id: "what-is-virus" });
  assert.deepEqual(parseRichLink("guide:card-1"), { kind: "guide", id: "card-1" });
  for (const bad of ["javascript:alert(1)", "https://evil.example", "info:", "info:a b", "info:a/../b", "virus:x", 42, null, `info:${"a".repeat(121)}`]) {
    assert.equal(parseRichLink(bad), null, String(bad));
  }
});

test("the normalisation keeps an internal link and drops any other value", () => {
  const raw = structuredClone(portiaContentFixture) as unknown as Record<string, unknown>;
  raw.formattedText = {
    [portiaTextKey.info("what-is-virus")]: { runs: [{ text: "см. ", style: {} }, { text: "Классификация", style: { link: "info:classification", color: "#ff0000" } }, { text: " и ", style: { link: "javascript:alert(1)" } }, { text: "сайт", style: { link: "https://evil.example" } }] },
  };
  const content = normalizePortiaContent(raw)!;
  const runs = content.formattedText[portiaTextKey.info("what-is-virus")].runs;
  assert.equal(runs.find((run) => run.text === "Классификация")?.style?.link, "info:classification");
  assert.equal(runs.find((run) => run.text === " и ")?.style?.link, undefined);
  assert.equal(runs.find((run) => run.text === "сайт")?.style?.link, undefined);
});

test("a link to a page closed to the viewer reaches them as plain text; an open one stays", () => {
  const content = structuredClone(portiaContentFixture) as PortiaContent;
  content.infoSections[1].level = 3; // «Способы распространения» is closed below level 3
  content.formattedText = {
    [portiaTextKey.info("what-is-virus")]: { runs: [{ text: "открытая", style: { link: "info:classification" } }, { text: " ", style: {} }, { text: "закрытая", style: { link: "info:spread-methods", color: "#ff0000" } }, { text: " ", style: {} }, { text: "нет такой", style: { link: "guide:missing" } }] },
  };
  const slotOf = slotKeyFactory("s".repeat(48));
  const low = redactContentForViewer(content, 1, slotOf);
  const runs = low.formattedText[portiaTextKey.info("what-is-virus")].runs;
  assert.equal(runs[0].style?.link, "info:classification");
  assert.deepEqual(runs[2], { text: "закрытая", style: { color: "#ff0000" } }, "the closed link goes, its other styles stay");
  assert.deepEqual(runs[4], { text: "нет такой" }, "a link to a card that does not exist goes");
  assert.ok(!JSON.stringify(low).includes("spread-methods"), "the closed page's id is nowhere in the answer");
  const high = redactContentForViewer(content, 3, slotOf);
  assert.equal(high.formattedText[portiaTextKey.info("what-is-virus")].runs[2].style?.link, "info:spread-methods");
});

test("withoutLinks keeps the object when nothing changes, and a link survives typing inside it", () => {
  const document = { runs: [{ text: "abc", style: { link: "info:x" } }] };
  assert.equal(withoutLinks(document, () => true), document);
  assert.deepEqual(compactRuns("abc", expandStyles(document)), document);
});
