"use client";

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { preconnect, preload } from "react-dom";
import { imageFramingStyles, normalizeImageFraming, type ImageFraming } from "@/lib/image-framing";
import { type MediaBox } from "@/lib/media-box";
import { MEDIA_SLOW_MS, mediaLoadingAttrs, mediaSource, visibleTimerRunning } from "@/lib/media-display";
import { PortiaIcon, PortiaIllustration, type PortiaIconName, type PortiaIllustrationName } from "@/components/portia-icons";

export type PortiaImageIcon = PortiaIconName | PortiaIllustrationName;

const isIllustration = (name: PortiaImageIcon): name is PortiaIllustrationName => name === "flaskEmpty" || name === "microscopeGuide";

// The active hero opens its connection and starts its fetch before the image element mounts. Called from PortiaImage only.
function prioritizeImage(src: string) {
  if (!src.startsWith("https://")) return;
  try {
    preconnect(new URL(src).origin);
    preload(src, { as: "image", fetchPriority: "high", referrerPolicy: "no-referrer" });
  } catch { /* mediaSource rejects malformed links before they reach this surface. */ }
}

const unavailableLabel = "Изображение недоступно";

type ImageState = "loading" | "loaded" | "failed";

export function useVisibleTimeout(target: RefObject<Element | null>, state: ImageState, ms: number, onTimeout: () => void): boolean {
  const [visible, setVisible] = useState(false);
  const callback = useRef(onTimeout);
  useEffect(() => { callback.current = onTimeout; }, [onTimeout]);

  useEffect(() => {
    const element = target.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") {
      let active = true;
      queueMicrotask(() => { if (active) setVisible(true); });
      return () => { active = false; };
    }
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      root: null, rootMargin: "0px", threshold: 0,
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [target]);

  useEffect(() => {
    if (!visibleTimerRunning(state, visible)) return;
    const timer = window.setTimeout(() => callback.current(), ms);
    return () => window.clearTimeout(timer);
  }, [state, visible, ms]);

  return visible;
}

type PortiaImageProps = {
  src: string | undefined;
  alt: string;
  // The record the picture belongs to: a new record mounts a fresh frame, so the previous record's picture is never shown as the new one (D-15).
  recordId: string;
  priority: "hero" | "lazy";
  icon?: PortiaImageIcon;
  className?: string;
  caption?: string;
  style?: CSSProperties;
  // D-63: the visible part chosen by the editor. Without it the picture and its markup are exactly as before.
  framing?: ImageFraming;
  // Owner 2026-11-22 item 6 (26.2-05): the box of a wide window picture (mediaBox), the same before and after loading. Without it the frame is as before.
  box?: MediaBox;
  /** Owner 2026-11-25: called once the picture has loaded, with its own pixels (the «Панель» lead caps its frame by it). */
  onNaturalSize?: (size: { width: number; height: number }) => void;
};

// Every record picture goes through here: link check before any request, a quiet skeleton, the PORTIA placeholder on error, block or 15 seconds.
const preventMenu = (event: { preventDefault: () => void }) => event.preventDefault();

export function PortiaImage({ src, recordId, ...rest }: PortiaImageProps) {
  const source = mediaSource(src);
  const link = source.kind === "image" ? source.src : "";
  return <PortiaImageFrame key={`${recordId}|${link}`} link={link} {...rest} />;
}

function PortiaImageFrame({ link, alt, priority, icon = "microscopeGuide", className, caption, style, framing, box, onNaturalSize }: Omit<PortiaImageProps, "src" | "recordId"> & { link: string }) {
  const [state, setState] = useState<ImageState>(link ? "loading" : "failed");
  const image = useRef<HTMLImageElement>(null);
  const frameRef = useRef<HTMLSpanElement>(null);
  const visible = useVisibleTimeout(frameRef, state, MEDIA_SLOW_MS, () => setState((current) => current === "loading" ? "failed" : current));
  if (link && priority === "hero") prioritizeImage(link);

  useEffect(() => {
    if (state !== "loading") return;
    // A picture that finished before hydration attached onLoad is already complete.
    if (image.current?.complete && image.current.naturalWidth > 0) {
      setState("loaded");
      return;
    }
  }, [state]);

  const reportSize = useRef(onNaturalSize);
  useEffect(() => { reportSize.current = onNaturalSize; }, [onNaturalSize]);
  useEffect(() => {
    const element = image.current;
    if (state === "loaded" && element && element.naturalWidth > 0) reportSize.current?.({ width: element.naturalWidth, height: element.naturalHeight });
  }, [state]);

  const trimmedCaption = caption?.trim() ?? "";
  // Second line of defence: whatever arrives here is normalized again, and only numbers reach the style (the server already did it once).
  const framed = imageFramingStyles(normalizeImageFraming(framing));
  // A fixed box: its size is in the frame style (a ratio or a height, numbers checked by mediaBox) or the place's --portia-image-ratio,
  // and the style sheet keeps it after loading ([data-box="fixed"]); the picture fills it with the fit of the box.
  const frameStyle = box ? { ...framed.frame, ...(box.ratio ? { aspectRatio: box.ratio } : {}), ...(box.height ? { height: `${box.height}px` } : {}) } : framed.frame;
  const imageStyle = box ? { ...style, ...framed.image, objectFit: box.fit } : framed.image ? { ...style, ...framed.image } : style;
  return <>
    {/* Owner 2026-11-29 (round 3): a picture of the site is not offered for saving — no context menu, no drag, no selection (portia.css); a press
        still opens the viewer and the editor's tools around it still work. It only deters a casual save: the address is in the page. */}
    <span ref={frameRef} onContextMenu={preventMenu} className={`portia-image is-${state}${className ? ` ${className}` : ""}`} data-media-state={state} data-media-armed={String(visible && state === "loading")} data-framing={framed.frame ? "true" : undefined} data-box={box ? "fixed" : undefined} style={frameStyle}>
      {state !== "failed" && <>
        <span className="portia-image-skeleton" aria-hidden="true" />
        <img
          ref={image}
          src={link}
          alt={alt}
          style={imageStyle}
          {...mediaLoadingAttrs(priority)}
          referrerPolicy="no-referrer"
          draggable={false}
          onLoad={() => setState("loaded")}
          onError={() => setState((current) => (current === "loaded" ? current : "failed"))}
        />
      </>}
      {state === "failed" && <span className="portia-image-placeholder" title={unavailableLabel}>
        {isIllustration(icon) ? <PortiaIllustration name={icon} /> : <PortiaIcon name={icon} />}
        <span className="portia-image-placeholder-label">{unavailableLabel}</span>
      </span>}
    </span>
    {trimmedCaption && <span className="portia-image-caption">{caption}</span>}
  </>;
}
