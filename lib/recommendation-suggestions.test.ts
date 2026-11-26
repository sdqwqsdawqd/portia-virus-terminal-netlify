// Owner 2026-11-26 (batch 9): «Рекомендации» suggests what of the site is not recommended yet, and one press adds it.
import test from "node:test";
import assert from "node:assert/strict";
import { addRecommendation, recommendationSuggestions } from "./recommendation-suggestions.ts";
import { emptyPortiaContent, portiaTextKey, type PortiaContent } from "./portia-content.ts";
import { blankVirus } from "./editor-items.ts";

function content(): PortiaContent {
  const draft: PortiaContent = JSON.parse(JSON.stringify(emptyPortiaContent));
  draft.viruses = [{ ...blankVirus("v1"), name: "МОРОК" }, { ...blankVirus("v2"), name: "  Арахна  " }, blankVirus("v3")];
  draft.infoSections = [{ id: "i1", title: "Что такое вирусы?", body: "", subsections: [{ id: "s1", title: "Строение вируса", blocks: [] }, { id: "s2", title: "НОВЫЙ ПОДРАЗДЕЛ", blocks: [] }] }];
  draft.guideSections = [{ id: "g1", title: "Протоколы", photo: "", cards: [{ id: "c1", title: "Карантин", cover: "", blocks: [] }, { id: "c2", title: "морок", cover: "", blocks: [] }] }];
  draft.searchRecommendations = ["Протоколы", ""];
  return draft;
}

test("suggestions: the site's names and titles not yet in the list, each once, without the words a new item is born with", () => {
  assert.deepEqual(recommendationSuggestions(content()), [
    { text: "МОРОК", kind: "virus" },
    { text: "Арахна", kind: "virus" },
    { text: "Что такое вирусы?", kind: "info" },
    { text: "Строение вируса", kind: "info" },
    { text: "Карантин", kind: "guide" },
  ]);
  assert.equal(recommendationSuggestions(content(), 2).length, 2);
});

test("adding a suggestion puts it at the end (trailing empty lines go), keeps the formatting of the lines before and drops the list's sections", () => {
  const draft = content();
  draft.formattedText[portiaTextKey.searchRecommendations] = { runs: [{ text: "Прото", style: { fontWeight: 700 } }, { text: "колы\n" }] };
  draft.searchRecommendationSections = [{ id: "x", title: "x", items: [] }] as unknown as PortiaContent["searchRecommendationSections"];
  assert.ok(addRecommendation(draft, " МОРОК "));
  assert.deepEqual(draft.searchRecommendations, ["Протоколы", "МОРОК"]);
  assert.deepEqual(draft.formattedText[portiaTextKey.searchRecommendations], { runs: [{ text: "Прото", style: { fontWeight: 700 } }, { text: "колы" }, { text: "\nМОРОК" }] });
  assert.deepEqual(draft.searchRecommendationSections, []);
  assert.equal(addRecommendation(draft, "морок"), false, "already there");
  assert.equal(addRecommendation(draft, "   "), false);
  assert.equal(recommendationSuggestions(draft).some((item) => item.text === "МОРОК"), false, "an added one is no longer suggested");
});

test("adding to an empty list without formatting writes just the line", () => {
  const draft: PortiaContent = JSON.parse(JSON.stringify(emptyPortiaContent));
  assert.ok(addRecommendation(draft, "Карантин"));
  assert.deepEqual(draft.searchRecommendations, ["Карантин"]);
  assert.equal(draft.formattedText[portiaTextKey.searchRecommendations], undefined);
});
