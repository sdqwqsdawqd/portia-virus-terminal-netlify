// Owner 2026-12-03: «ЛС „можно подавать на повышение“, говоря на какое звание» — who the bot writes to, by the sheet and the «Повышение» rule.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { botEligibleOf, MAX_BOT_ELIGIBLE } from "./bot-eligible.ts";
import type { PromotionRosterEntry, PromotionTitleId } from "./portia-promotion.ts";

const now = new Date("2026-12-03T12:00:00.000Z");
const person = (nickname: string, titleId: PromotionTitleId, nextTitleId: PromotionTitleId | null, availableFrom: string): PromotionRosterEntry => ({
  nickname, nicknameKey: nickname.toLowerCase(), title: "", titleId, nextTitle: "", nextTitleId, antiSpeedrun: "", availableFrom,
});

test("the bot gets everyone whose wait is over, with the next title and the way to it; nobody still waiting", () => {
  const roster = [
    person("Ready", "laboratory-assistant", "researcher", "2026-12-01T21:00:00.000Z"),
    person("Waiting", "laboratory-assistant", "researcher", "2026-12-10T21:00:00.000Z"),
    person("Quali", "trainee", "laboratory-assistant", "2026-12-01T21:00:00.000Z"),
    person("Special", "virologist-specialist", "expert-virologist", "2026-11-01T21:00:00.000Z"),
    person("Top", "expert-virologist", null, "2026-11-01T21:00:00.000Z"),
  ];
  assert.deepEqual(botEligibleOf(roster, now), [
    { nickname: "Ready", title: "Лаборант", nextTitle: "Исследователь", way: "ordinary", since: "2026-12-01T21:00:00.000Z" },
    { nickname: "Quali", title: "Стажёр", nextTitle: "Лаборант", way: "qualification", since: "2026-12-01T21:00:00.000Z" },
    { nickname: "Special", title: "Специалист вирусолог", nextTitle: "Эксперт вирусолог", way: "special", since: "2026-11-01T21:00:00.000Z" },
  ], "the next title is named; «Waiting» and the top title are not listed");
});

test("a broken date is skipped, never sent; the answer is capped so a broken sheet never makes the bot write to everyone at once", () => {
  assert.deepEqual(botEligibleOf([person("Broken", "laboratory-assistant", "researcher", "не дата")], now), []);
  const many = Array.from({ length: MAX_BOT_ELIGIBLE + 50 }, (_, at) => person(`P${at}`, "laboratory-assistant", "researcher", "2026-11-01T21:00:00.000Z"));
  assert.equal(botEligibleOf(many, now).length, MAX_BOT_ELIGIBLE);
});

test("the route opens only with the bot's token and answers with no-store; nothing but the sheet's own fields leaves", () => {
  const route = readFileSync(new URL("../app/api/bot/eligible/route.ts", import.meta.url), "utf8");
  assert.match(route, /if \(!botTokenValid\(request\.headers\)\) return Response\.json\(\{ code: "unauthorized" \}, \{ status: 401, headers: noStoreHeaders \}\);/);
  assert.ok(route.indexOf("botTokenValid(") < route.indexOf("loadPromotionRoster("), "the token is checked before the sheet is read");
  const code = route.split(/\r?\n/).filter((line) => !line.trim().startsWith("//")).join(" ").toLowerCase();
  for (const word of ["supabase", "cookie", "device", "accesshash"]) assert.ok(!code.includes(word), `no ${word} in the route`);
  const keys = Object.keys(botEligibleOf([person("Ready", "laboratory-assistant", "researcher", "2026-12-01T21:00:00.000Z")], now)[0]).sort();
  assert.deepEqual(keys, ["nextTitle", "nickname", "since", "title", "way"]);
});
