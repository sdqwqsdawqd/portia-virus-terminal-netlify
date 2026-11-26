"use client";

import { useCallback, useEffect, useRef } from "react";
import { createCalmPoller, type CalmPoller, type PollOutcome, type PollReason } from "@/lib/editor-poll";

/**
 * Owner 2026-11-25: the calm schedule of «Пользователи» and «Повышение» (lib/editor-poll.ts) inside a React tab.
 * The first load runs once on mount; `active` (window shown, not minimized) and document.visibilityState gate only the background refresh.
 * The loader is read through a ref, so a new loader on a render never restarts the schedule.
 */
export function useCalmPoll(run: (signal: AbortSignal, reason: PollReason) => Promise<PollOutcome>, active: boolean) {
  const runRef = useRef(run);
  const pollerRef = useRef<CalmPoller | null>(null);
  useEffect(() => { runRef.current = run; });

  useEffect(() => {
    const poller = createCalmPoller({ run: (signal, reason) => runRef.current(signal, reason) });
    pollerRef.current = poller;
    void poller.refresh("first");
    return () => {
      poller.dispose();
      if (pollerRef.current === poller) pollerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const sync = () => pollerRef.current?.setActive(active && document.visibilityState === "visible");
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      pollerRef.current?.setActive(false);
    };
  }, [active]);

  return useCallback((reason: PollReason = "manual") => pollerRef.current?.refresh(reason) ?? Promise.resolve<PollOutcome>("stop"), []);
}
