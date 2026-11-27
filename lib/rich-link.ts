// Owner 2026-11-27: a link between articles — a fragment of a formatted text points at another page of the site: a «Информация» section or
// subsection, or a «Справочник» card. Only these internal targets exist: the value is `info:<id>` or `guide:<id>`, never a URL, so no
// `javascript:` or outside address can ride in it. The server's normalisation keeps a link only in this form; the redaction for a viewer drops a
// link whose page that viewer may not open (the fragment stays as plain text), so a link never names a closed page.
import type { RichTextDocument } from "./portia-content.ts";

export type RichLinkTarget = { kind: "info" | "guide"; id: string };

const LINK = /^(info|guide):([A-Za-z0-9_-]{1,120})$/;

export function parseRichLink(value: unknown): RichLinkTarget | null {
  if (typeof value !== "string") return null;
  const match = LINK.exec(value);
  return match ? { kind: match[1] as RichLinkTarget["kind"], id: match[2] } : null;
}

export function richLinkValue(target: RichLinkTarget): string {
  return `${target.kind}:${target.id}`;
}

/** The document without the links `keep` refuses (their text stays, plain of the link); the same object when nothing changes. */
export function withoutLinks(document: RichTextDocument, keep: (target: RichLinkTarget) => boolean): RichTextDocument {
  if (!document.runs.some((run) => run.style?.link !== undefined)) return document;
  let changed = false;
  const runs = document.runs.map((run) => {
    if (run.style?.link === undefined) return run;
    const target = parseRichLink(run.style.link);
    if (target && keep(target)) return run;
    changed = true;
    const style = { ...run.style };
    delete style.link;
    return Object.keys(style).length ? { text: run.text, style } : { text: run.text };
  });
  return changed ? { runs } : document;
}
