// Owner 2026-11-25: «Пользователи» and «Повышение» kept loading endlessly. One calm schedule for both tabs:
// - the first load runs once when the tab opens, whether the editor window is the active one or not;
// - a background refresh runs at a calm interval, only while the window is shown and the browser tab is visible, one request at a time;
// - a failed load stops the schedule: nothing retries by itself, the tab shows «Повторить» and a press starts it again;
// - a request that hangs is cut off after a timeout, so a loading state never lasts forever.

export const EDITOR_POLL_INTERVAL_MS = 30_000;
export const EDITOR_REQUEST_TIMEOUT_MS = 15_000;

/** What started a load: the tab opening, a timer or the window coming back, a press of «Повторить», or a new search that replaces the request. */
export type PollReason = "first" | "background" | "manual" | "restart";
/** "ok" keeps the schedule; "error" and "stop" (access closed) end it until a press of «Повторить». */
export type PollOutcome = "ok" | "error" | "stop";

type TimerHandle = unknown;
export type CalmPollerDeps = {
  run: (signal: AbortSignal, reason: PollReason) => Promise<PollOutcome>;
  intervalMs?: number;
  timeoutMs?: number;
  now?: () => number;
  setTimer?: (callback: () => void, ms: number) => TimerHandle;
  clearTimer?: (handle: TimerHandle) => void;
};

export type CalmPoller = {
  /** Starts a load now. A load already running is reused, except for "restart", which aborts it and starts a new one. */
  refresh: (reason: PollReason) => Promise<PollOutcome>;
  /** The window is shown and the browser tab is visible (true), or not (false): the background refresh runs only while true. */
  setActive: (active: boolean) => void;
  dispose: () => void;
  /** For tests and the views: is a request running, did the last one fail, when did the last one succeed. */
  state: () => { inFlight: boolean; stopped: boolean; lastOkAt: number | null; timerPending: boolean };
};

/** The background refresh is due when the window is active, nothing runs, the schedule did not stop, and the data is older than the interval. */
export function backgroundRefreshDue(input: { active: boolean; inFlight: boolean; stopped: boolean; lastOkAt: number | null; now: number; intervalMs: number }) {
  if (!input.active || input.inFlight || input.stopped) return false;
  return input.lastOkAt === null || input.now - input.lastOkAt >= input.intervalMs;
}

/** The time until the next background refresh, or null when none should be planned. */
export function nextRefreshDelay(input: { active: boolean; inFlight: boolean; stopped: boolean; lastOkAt: number | null; now: number; intervalMs: number }) {
  if (!input.active || input.inFlight || input.stopped || input.lastOkAt === null) return null;
  return Math.max(0, input.intervalMs - (input.now - input.lastOkAt));
}

/** The big loading state (skeleton) is only for a tab that has nothing to show yet; a refresh of shown data is silent. */
export function showsLoadingState(input: { hasData: boolean; failed: boolean }) {
  return !input.hasData && !input.failed;
}

export function createCalmPoller(deps: CalmPollerDeps): CalmPoller {
  const intervalMs = deps.intervalMs ?? EDITOR_POLL_INTERVAL_MS;
  const timeoutMs = deps.timeoutMs ?? EDITOR_REQUEST_TIMEOUT_MS;
  const now = deps.now ?? (() => Date.now());
  const setTimer = deps.setTimer ?? ((callback: () => void, ms: number) => setTimeout(callback, ms));
  const clearTimer = deps.clearTimer ?? ((handle: TimerHandle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  let active = false;
  let disposed = false;
  let stopped = false;
  let lastOkAt: number | null = null;
  let timer: TimerHandle | null = null;
  let current: { controller: AbortController; promise: Promise<PollOutcome> } | null = null;

  const cancelTimer = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
  };
  const plan = () => {
    cancelTimer();
    if (disposed) return;
    const delay = nextRefreshDelay({ active, inFlight: current !== null, stopped, lastOkAt, now: now(), intervalMs });
    if (delay === null) return;
    timer = setTimer(() => {
      timer = null;
      if (backgroundRefreshDue({ active, inFlight: current !== null, stopped, lastOkAt, now: now(), intervalMs })) void refresh("background");
      else plan();
    }, delay);
  };

  const refresh = (reason: PollReason): Promise<PollOutcome> => {
    if (disposed) return Promise.resolve("stop");
    if (current && reason !== "restart") return current.promise;
    if (current) current.controller.abort();
    cancelTimer();
    const controller = new AbortController();
    let timedOut = false;
    const cutoff = setTimer(() => { timedOut = true; controller.abort(); }, timeoutMs);
    const promise = (async (): Promise<PollOutcome> => {
      let outcome: PollOutcome;
      try {
        outcome = await deps.run(controller.signal, reason);
      } catch {
        outcome = "error";
      }
      clearTimer(cutoff);
      // A replaced request (restart, dispose) leaves the schedule to the request that replaced it.
      if (current?.controller !== controller) return outcome;
      if (timedOut && outcome === "ok") outcome = "error";
      current = null;
      if (outcome === "ok") {
        lastOkAt = now();
        stopped = false;
      } else {
        stopped = true;
      }
      plan();
      return outcome;
    })();
    current = { controller, promise };
    return promise;
  };

  return {
    refresh,
    setActive(next) {
      active = next;
      if (disposed) return;
      if (!active) return cancelTimer();
      if (backgroundRefreshDue({ active, inFlight: current !== null, stopped, lastOkAt, now: now(), intervalMs })) {
        // The window came back with old data: one quiet refresh. Before the first answer nothing is due here (the first load is running).
        if (lastOkAt !== null) void refresh("background");
        return;
      }
      plan();
    },
    dispose() {
      disposed = true;
      cancelTimer();
      current?.controller.abort();
      current = null;
    },
    state: () => ({ inFlight: current !== null, stopped, lastOkAt, timerPending: timer !== null }),
  };
}

/** A signal for a single request outside the schedule (a history, the banks): it is cut off after the same timeout. */
export function requestTimeoutSignal(ms = EDITOR_REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

/** Fetches with the poller's signal; a fetch aborted by the timeout or a replacement rejects and the caller drops it. */
export function isAbortError(error: unknown) {
  return typeof error === "object" && error !== null && (error as { name?: unknown }).name === "AbortError";
}
