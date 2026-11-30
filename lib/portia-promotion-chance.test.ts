import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { nextChanceNotice, parseSeenChances, promotionChance } from "./portia-promotion-chance.ts";

const part = (status: string, active: unknown = null, targetTitleId: string | null = "t2") => ({ eligibility: { status, targetTitleId }, active });
const body = (ordinary: unknown, qualification: unknown) => ({ nickname: "Agent_K", promotionRecord: { titleId: "t1" }, ordinary, qualification });

test("owner 2026-11-29 (round 4): a request that can be made now is a chance — the same rule as «ДОСТУПНО СЕЙЧАС»", () => {
  assert.deepEqual(promotionChance(body(part("eligible"), part("cooldown"))), { id: "agent_k:ordinary:t2", kind: "ordinary" });
  assert.deepEqual(promotionChance(body(part("special-task"), part("cooldown"))), { id: "agent_k:ordinary:t2", kind: "ordinary" });
  assert.deepEqual(promotionChance(body(part("qualification-required"), part("eligible", null, "q3"))), { id: "agent_k:qualification:q3", kind: "qualification" });
  assert.equal(promotionChance(body(part("eligible", { status: "running" }), part("cooldown"))), null, "a request already running is no new chance");
  assert.equal(promotionChance(body(part("cooldown"), part("special-task"))), null, "a special task is the ordinary path only");
  assert.equal(promotionChance({ nickname: "Agent_K", promotionRecord: null, workflowAvailable: false }), null, "no record in the table — no chance");
  for (const junk of [null, "x", [], {}, { nickname: 5 }]) assert.equal(promotionChance(junk), null);
});

test("a chance is shown once per person, kind and title on this device; a damaged list is empty", () => {
  const chance = promotionChance(body(part("eligible"), part("cooldown")));
  const first = nextChanceNotice([], chance);
  assert.deepEqual(first.notice, chance);
  assert.equal(nextChanceNotice(first.seen, chance).notice, null);
  assert.ok(nextChanceNotice(first.seen, promotionChance(body(part("eligible", null, "t3"), part("cooldown")))).notice, "the next title is a new chance");
  assert.deepEqual(nextChanceNotice(["a"], null), { notice: null, seen: ["a"] });
  assert.deepEqual(parseSeenChances("{"), []);
  assert.deepEqual(parseSeenChances(JSON.stringify(["a", 1, "b"])), ["a", "b"]);
  assert.equal(parseSeenChances(JSON.stringify(Array.from({ length: 80 }, (_, index) => `id${index}`))).length, 50);
});

test("the desktop asks only for an approved participant, reads the status in the background and shows the notice", () => {
  const desktop = readFileSync(new URL("../components/portia-desktop.tsx", import.meta.url), "utf8");
  assert.match(desktop, /if \(!viewerPerson\) return;/);
  assert.match(desktop, /fetch\("\/api\/promotion\/status", \{ cache: "no-store" \}\)/);
  assert.match(desktop, /<PromotionChanceToast /);
  assert.match(desktop, /ЕСТЬ ШАНС ПОВЫСИТЬСЯ/);
});
