"use client";

import { useLayoutEffect, type RefObject } from "react";
import { popoverFit, popoverRoom, type FitRect } from "@/lib/popover-fit";

// Owner 2026-11-25 (item 1): the shared way a custom pop-up stays on the screen (lib/popover-fit.ts). The pop-up keeps its CSS place; this hook
// measures it unshifted, then writes a `translate` (and a max-height / max-width with its own scroll) so it stays inside the screen, the window
// it belongs to (.app-window) and its nearest clipping box. It follows a resize of the screen or of the pop-up and a scroll under it.
const clips = (element: Element) => {
  const style = getComputedStyle(element);
  return /(hidden|clip|auto|scroll)/.test(`${style.overflowX} ${style.overflowY}`);
};

function roomOf(popup: HTMLElement): FitRect {
  const view = window.visualViewport;
  const boxes: FitRect[] = [{ left: 0, top: 0, right: view ? view.width : window.innerWidth, bottom: view ? view.height : window.innerHeight }];
  const frame = popup.closest(".app-window");
  if (frame) boxes.push(frame.getBoundingClientRect());
  for (let element = popup.parentElement; element && element !== document.body; element = element.parentElement) {
    // Owner 2026-11-26: a sticky bar before the pop-up's place (the editor's bar over the live mode, a record's header) is drawn over it, so the room starts under that bar.
    // A sticky column beside it (the side of the «Панель») is not over it: only a bar above the same columns counts.
    const own = element.getBoundingClientRect();
    for (let before = element.previousElementSibling; before; before = before.previousElementSibling) {
      if (getComputedStyle(before).position !== "sticky") continue;
      const bar = before.getBoundingClientRect();
      if (bar.left < own.right && bar.right > own.left && bar.bottom <= own.bottom) boxes.push({ left: -Infinity, top: bar.bottom, right: Infinity, bottom: Infinity });
    }
    if (clips(element)) { boxes.push(element.getBoundingClientRect()); break; }
  }
  return popoverRoom(boxes);
}

export function usePopoverFit(ref: RefObject<HTMLElement | null>, open: boolean, anchorRef?: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const popup = ref.current;
    if (!open || !popup) return;
    let frame = 0;
    const place = () => {
      frame = 0;
      popup.style.translate = "";
      popup.style.maxHeight = "";
      popup.style.maxWidth = "";
      popup.style.overflowY = "";
      // Owner 2026-11-28 (editor on phones): a pop-up the CSS lays out as a sheet fixed to the screen is placed by the CSS alone.
      if (getComputedStyle(popup).position === "fixed") return;
      const rect = popup.getBoundingClientRect();
      if (!rect.width && !rect.height) return;
      // The button that opened it: the one given, else the pop-up's own button beside it (the parent's direct button child).
      const opener = anchorRef?.current ?? popup.parentElement?.querySelector(":scope > button[aria-expanded], :scope > button") ?? null;
      const anchor = opener ? opener.getBoundingClientRect() : null;
      const fit = popoverFit(rect, anchor, roomOf(popup));
      if (fit.dx || fit.dy) popup.style.translate = `${fit.dx}px ${fit.dy}px`;
      if (fit.maxHeight !== undefined) { popup.style.maxHeight = `${fit.maxHeight}px`; popup.style.overflowY = "auto"; }
      if (fit.maxWidth !== undefined) popup.style.maxWidth = `${fit.maxWidth}px`;
    };
    const later = (event?: Event) => {
      // A scroll inside the pop-up (its own list once its height is capped) does not move it.
      if (event?.type === "scroll" && event.target instanceof Node && popup.contains(event.target)) return;
      if (!frame) frame = requestAnimationFrame(place);
    };
    place();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => later());
    observer?.observe(popup);
    window.addEventListener("resize", later);
    window.addEventListener("scroll", later, true);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", later);
      window.removeEventListener("scroll", later, true);
      popup.style.translate = "";
      popup.style.maxHeight = "";
      popup.style.maxWidth = "";
      popup.style.overflowY = "";
    };
  }, [ref, open, anchorRef]);
}
