import type { WindowState } from "./window-open.ts";

type CoverState = Pick<WindowState, "open" | "minimized" | "maximized" | "exiting">;

/**
 * Owner 2026-11-22 item 12: whether a window hides the whole desktop, so the wallpaper and the assistant behind it can pause.
 * On a phone every window fills the screen, so any window in view covers the desktop; on a PC only a maximized one does.
 * A window that is closing or minimizing is already leaving and never counts.
 */
export function desktopCovered({ windows, phone }: { windows: Record<string, CoverState>; phone: boolean }): boolean {
  return Object.values(windows).some((state) => state.open && !state.minimized && !state.exiting && (phone || state.maximized));
}
