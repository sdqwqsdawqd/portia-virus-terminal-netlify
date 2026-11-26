import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ACCESS_POLL_TICK_MS, ACCESS_SETTLED_POLL_MS, ACCESS_WAITING_POLL_MS, accessPollDue, accessPollWaitMs, accessSettled } from "./poll-cadence.ts";
import type { GateDecision } from "./access-gate.ts";

// Audit 2026-11-27 (step 2): the gate asks every 5 s while someone waits and once a minute after they are let in.
const approved: GateDecision = { mode: "closed", state: { state: "approved", nickname: "A", level: 3, origin: "sheet" }, allowed: true, level: 3, editor: false };
const editor: GateDecision = { mode: "closed", state: { state: "none" }, allowed: true, level: 5, editor: true };
const pending: GateDecision = { mode: "closed", state: { state: "pending", nickname: "A" }, allowed: false, level: null, editor: false };
const refused: GateDecision = { mode: "closed", state: { state: "rejected", nickname: "A", retryAt: null }, allowed: false, level: null, editor: false };
const open: GateDecision = { mode: "open", state: { state: "none" } };
const openPending: GateDecision = { mode: "open", state: { state: "pending", nickname: "A" } };

test("waits: 5 s while waiting or failed, 60 s once let in", () => {
  assert.equal(ACCESS_POLL_TICK_MS, 5_000);
  assert.equal(ACCESS_WAITING_POLL_MS, 5_000);
  assert.equal(ACCESS_SETTLED_POLL_MS, 60_000);
  for (const decision of [approved, editor, open]) assert.equal(accessSettled(decision), true);
  for (const decision of [pending, refused, openPending, null]) assert.equal(accessSettled(decision), false);
  assert.equal(accessPollWaitMs(approved), 60_000);
  assert.equal(accessPollWaitMs(pending), 5_000);
  assert.equal(accessPollWaitMs(null), 5_000);
});

test("ticks over a visible minute: 12 asks while pending, 1 after approval", () => {
  const asks = (decision: GateDecision | null) => {
    let last = 0; let count = 0;
    for (let now = ACCESS_POLL_TICK_MS; now <= 60_000; now += ACCESS_POLL_TICK_MS) {
      if (accessPollDue(decision, last, now)) { count += 1; last = now; }
    }
    return count;
  };
  assert.equal(asks(pending), 12);
  assert.equal(asks(approved), 1);
  // A tick a little early still counts (timers drift).
  assert.equal(accessPollDue(approved, 0, 59_500), true);
  assert.equal(accessPollDue(approved, 0, 55_000), false);
});

test("the gate uses the cadence and still asks at once on visibility, online and a 401 of the content", () => {
  const gate = readFileSync(new URL("../components/portia-access-gate.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(gate, /accessPollDue\(lastDecision\.current, lastAskedAt\.current, Date\.now\(\)\)\) void refresh\(\);\n {4}\}, ACCESS_POLL_TICK_MS\);/);
  assert.match(gate, /const onVisible = \(\) => \{ if \(document\.visibilityState === "visible"\) void refresh\(\); \};/);
  assert.match(gate, /const onOnline = \(\) => \{ void refresh\(\); \};/);
  assert.match(gate, /const onAccessLost = useCallback\(\(\) => \{ void refresh\(\); \}, \[refresh\]\);/);
});
