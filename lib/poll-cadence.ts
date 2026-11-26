// Audit 2026-11-27 (step 2): how often the gate asks /api/access/status. The timer ticks every ACCESS_POLL_TICK_MS while the tab
// is visible; a tick asks only when the wait for the current answer has passed. Someone who is waiting (no answer yet, a pending
// request, a closed site without access, a failed check) is asked every 5 s, so an approval opens the site at once. Someone
// already let in is asked once a minute: a loss of access still shows at once, because /api/content answers 401 and the desktop
// asks the gate immediately (onAccessLost), and the tab asks again when it becomes visible or comes back online.
import type { GateDecision } from "./access-gate.ts";

export const ACCESS_POLL_TICK_MS = 5_000;
export const ACCESS_WAITING_POLL_MS = 5_000;
export const ACCESS_SETTLED_POLL_MS = 60_000;

/** True when the device is let in and nothing is waiting for a reviewer's answer. */
export function accessSettled(decision: GateDecision | null): boolean {
  if (!decision) return false;
  if (decision.state.state === "pending") return false;
  return decision.mode === "open" || decision.allowed;
}

export function accessPollWaitMs(decision: GateDecision | null): number {
  return accessSettled(decision) ? ACCESS_SETTLED_POLL_MS : ACCESS_WAITING_POLL_MS;
}

/** A tick asks again when the wait of the last answer has passed (a tick may run a little early, so 1 s of slack). */
export function accessPollDue(decision: GateDecision | null, lastAskedAt: number, now: number): boolean {
  return now - lastAskedAt >= accessPollWaitMs(decision) - 1_000;
}
