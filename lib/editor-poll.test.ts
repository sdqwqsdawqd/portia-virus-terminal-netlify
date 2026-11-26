import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { backgroundRefreshDue, createCalmPoller, nextRefreshDelay, showsLoadingState, type PollOutcome, type PollReason } from "./editor-poll.ts";

// Owner 2026-11-25: «Пользователи» and «Повышение» kept loading endlessly. These tests pin the calm schedule both tabs now share.

function fakeClock() {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; callback: () => void }>();
  return {
    now: () => now,
    setTimer: (callback: () => void, ms: number) => { const id = nextId++; timers.set(id, { at: now + ms, callback }); return id; },
    clearTimer: (handle: unknown) => { timers.delete(handle as number); },
    pending: () => timers.size,
    async advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].callback();
        await flush();
      }
      now = end;
      await flush();
    },
  };
}

const flush = async () => { for (let index = 0; index < 5; index += 1) await Promise.resolve(); };

function setup(outcomes: Array<PollOutcome | "hang"> = []) {
  const clock = fakeClock();
  const calls: Array<{ reason: PollReason; signal: AbortSignal }> = [];
  const poller = createCalmPoller({
    intervalMs: 30_000,
    timeoutMs: 15_000,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    run: (signal, reason) => {
      calls.push({ reason, signal });
      const next = outcomes.shift() ?? "ok";
      if (next !== "hang") return Promise.resolve(next);
      return new Promise<PollOutcome>((_, reject) => signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))));
    },
  });
  return { clock, calls, poller };
}

test("the pure rules: refresh only while active, idle and not stopped; the skeleton only without data", () => {
  const base = { active: true, inFlight: false, stopped: false, lastOkAt: 0, now: 30_000, intervalMs: 30_000 };
  assert.equal(backgroundRefreshDue(base), true);
  assert.equal(backgroundRefreshDue({ ...base, now: 29_999 }), false);
  assert.equal(backgroundRefreshDue({ ...base, active: false }), false);
  assert.equal(backgroundRefreshDue({ ...base, inFlight: true }), false);
  assert.equal(backgroundRefreshDue({ ...base, stopped: true }), false);
  assert.equal(nextRefreshDelay({ ...base, now: 10_000 }), 20_000);
  assert.equal(nextRefreshDelay({ ...base, lastOkAt: null }), null);
  assert.equal(nextRefreshDelay({ ...base, stopped: true }), null);
  assert.equal(showsLoadingState({ hasData: false, failed: false }), true);
  assert.equal(showsLoadingState({ hasData: true, failed: false }), false);
  assert.equal(showsLoadingState({ hasData: false, failed: true }), false);
});

test("the first load runs once on open even while the window is not active, and nothing follows until it is", async () => {
  const { clock, calls, poller } = setup();
  await poller.refresh("first");
  assert.deepEqual(calls.map((call) => call.reason), ["first"]);
  await clock.advance(120_000);
  assert.equal(calls.length, 1, "no background refresh while the window is not active");
});

test("an active window refreshes every 30 s — 2 requests in 60 s after the first, never 10 s polls", async () => {
  const { clock, calls, poller } = setup();
  await poller.refresh("first");
  poller.setActive(true);
  await clock.advance(60_000);
  assert.deepEqual(calls.map((call) => call.reason), ["first", "background", "background"]);
});

test("re-renders that report the same active state do not add requests", async () => {
  const { clock, calls, poller } = setup();
  await poller.refresh("first");
  for (let index = 0; index < 20; index += 1) poller.setActive(true);
  await clock.advance(29_000);
  assert.equal(calls.length, 1);
});

test("a hidden or minimized window stops the schedule; coming back with old data refreshes once", async () => {
  const { clock, calls, poller } = setup();
  await poller.refresh("first");
  poller.setActive(true);
  poller.setActive(false);
  await clock.advance(300_000);
  assert.equal(calls.length, 1);
  poller.setActive(true);
  await flush();
  assert.deepEqual(calls.map((call) => call.reason), ["first", "background"]);
  poller.setActive(false);
  poller.setActive(true);
  await flush();
  assert.equal(calls.length, 2, "fresh data is not asked for again");
});

test("a failure stops the schedule until a press of «Повторить»", async () => {
  const { clock, calls, poller } = setup(["error"]);
  assert.equal(await poller.refresh("first"), "error");
  poller.setActive(true);
  await clock.advance(300_000);
  assert.equal(calls.length, 1, "no retry loop after a failure");
  assert.equal(poller.state().stopped, true);
  assert.equal(await poller.refresh("manual"), "ok");
  await clock.advance(30_000);
  assert.deepEqual(calls.map((call) => call.reason), ["first", "manual", "background"]);
});

test("a closed access (stop) also ends the schedule", async () => {
  const { clock, calls, poller } = setup(["ok", "stop"]);
  await poller.refresh("first");
  poller.setActive(true);
  await clock.advance(300_000);
  assert.equal(calls.length, 2);
});

test("a request that hangs is cut off by the timeout and counts as a failure: no endless loading", async () => {
  const { clock, calls, poller } = setup(["hang"]);
  const first = poller.refresh("first");
  poller.setActive(true);
  assert.equal(poller.state().inFlight, true);
  await clock.advance(15_000);
  assert.equal(await first, "error");
  assert.equal(calls[0].signal.aborted, true);
  assert.equal(poller.state().inFlight, false);
  await clock.advance(120_000);
  assert.equal(calls.length, 1);
});

test("one request at a time: a refresh during a load reuses it; a new search replaces it", async () => {
  const { calls, poller } = setup(["hang"]);
  const first = poller.refresh("first");
  const again = poller.refresh("manual");
  assert.equal(calls.length, 1);
  assert.equal(first, again);
  const restarted = poller.refresh("restart");
  assert.equal(calls.length, 2);
  assert.equal(calls[0].signal.aborted, true);
  assert.equal(await restarted, "ok");
  await first;
  assert.equal(poller.state().stopped, false, "the replaced request does not stop the schedule");
});

test("dispose aborts the running request and plans nothing", async () => {
  const { clock, calls, poller } = setup(["hang"]);
  void poller.refresh("first");
  poller.setActive(true);
  poller.dispose();
  assert.equal(calls[0].signal.aborted, true);
  await clock.advance(300_000);
  assert.equal(calls.length, 1);
  assert.equal(clock.pending(), 0);
});

test("both tabs use the calm schedule and no longer poll every 10 s", () => {
  for (const file of ["components/portia-users-tab.tsx", "components/portia-promotion-editor-main.tsx"]) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.match(source, /useCalmPoll\(/u, file);
    assert.doesNotMatch(source, /setInterval\([^)]*10_000/u, file);
  }
});
