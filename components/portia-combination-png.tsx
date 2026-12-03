"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { CombinationRecord, statsLookup } from "@/components/portia-desktop-combinations";
import { captureCard, measureCardPage } from "@/lib/portia-export-capture";
import {
  downloadTemplateBlob,
  isTemplatePngTooLargeError,
  renderTemplateCardPng,
  templateCardDocument,
  templateCardSvg,
  templateCardWidth,
  templateDownloadName,
  templateExportError,
  templateExportViolations,
  templatePngTooLargeError,
} from "@/lib/portia-template-export";
import type { Virus, VirusCombination } from "@/lib/portia-content";

/**
 * Owner 2026-12-02 (plan 26.2-NEXT-PLAN, step 1): «комбинации именно выводить как формат PNG, фотографии карточки». The button hands the
 * editor the combination as one picture: the same record the reader sees, drawn once more in a hidden frame of the card's width, turned into
 * a single page, measured, and rastered through the «Шаблон» path (lib/portia-template-export.ts, lib/portia-export-capture.ts).
 *
 * Nothing is uploaded and nothing is fetched: the page is checked by the closed policy of D-23 / D-24 before it is drawn, and that policy
 * allows an image only as a `data:` URL inside the file. The photo of the result lives on the site's storage, by its address, so it cannot
 * travel into the file — the export copy leaves the photo out and the button says so.
 */
export const combinationPngCopy = {
  button: "PNG",
  label: "Скачать комбинацию картинкой PNG",
  preparing: "Готовим картинку…",
  /** The owner must not wonder where the photo went: it is said with the result, when it matters, not as a caption that always stands there. */
  done: "Картинка скачана, без фото результата.",
  noPhoto: "Фото результата в картинку не попадает.",
  error: templateExportError,
  tooLarge: templatePngTooLargeError,
} as const;

type PngPhase = "idle" | "preparing" | "done" | "error" | "too-large";

export function CombinationPngButton({ combination, records }: { combination: VirusCombination; records: readonly Virus[] | undefined }) {
  const [phase, setPhase] = useState<PngPhase>("idle");
  // The combination the hidden frame draws while the picture is being made; null the rest of the time, so the frame does not exist.
  const [shot, setShot] = useState<VirusCombination | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const busyRef = useRef(false);

  const run = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setPhase("preparing");
    // The picture is made from this snapshot, so an edit made while it is being prepared never mixes two versions.
    const snapshot = structuredClone(combination);
    const name = snapshot.name.trim() === "" ? combination.id : snapshot.name.trim();
    try {
      let card;
      try {
        flushSync(() => setShot(snapshot));
        card = captureCard(frameRef.current, name);
      } finally {
        setShot(null);
      }
      // A file that breaks the closed policy is never drawn and never downloaded.
      const page = templateCardDocument(card.html, card.css, card.title);
      if (templateExportViolations(page, "html").length > 0) throw new Error(templateExportError);
      const height = await measureCardPage(page);
      const svg = templateCardSvg(card.xhtml, card.css, templateCardWidth, height);
      if (templateExportViolations(svg, "svg").length > 0) throw new Error(templateExportError);
      const picture = await renderTemplateCardPng(svg, height);
      // D-61: downloadTemplateBlob throws only while the file has not been handed to the browser.
      downloadTemplateBlob(picture, templateDownloadName(name, "png"));
      setPhase("done");
    } catch (error) {
      setPhase(isTemplatePngTooLargeError(error) ? "too-large" : "error");
    } finally {
      busyRef.current = false;
    }
  };

  const status = phase === "preparing" ? combinationPngCopy.preparing
    : phase === "done" ? combinationPngCopy.done
    : phase === "error" ? combinationPngCopy.error
    : phase === "too-large" ? combinationPngCopy.tooLarge
    : "";
  return <span className="combo-png">
    <button type="button" className="live-button combo-png-button" disabled={phase === "preparing"} aria-label={`${combinationPngCopy.label}. ${combinationPngCopy.noPhoto}`} title={`${combinationPngCopy.label}. ${combinationPngCopy.noPhoto}`}
      onClick={() => { void run(); }}>{combinationPngCopy.button}</button>
    {/* The line exists only once there is something to say, so the tools stay one short row. */}
    <small className="combo-png-status" role="status">{status}</small>
    {shot && <div ref={frameRef} className="template-export-frame" aria-hidden="true" inert>
      <article className="record-view template-export-card is-export">
        <CombinationRecord combination={shot} statsOf={statsLookup(records)} exporting />
      </article>
    </div>}
  </span>;
}
