// Phase 24: the body of GET /api/content, built per viewer. Server only.
import { createHmac } from "node:crypto";
import type { Viewer } from "./access-viewer.ts";
import { embeddedDocuments } from "./embedded-documents.ts";
import { redactContentForViewer, withoutViewerMarkers, type SlotKey } from "./level-redact.ts";
import { emptyPortiaContent, LEVELED_APP_IDS, type DocumentLinks, type PortiaContent } from "./portia-content.ts";
import { normalizePortiaContent } from "./portia-content-normalize.ts";

export const contentAccessRequired = { error: "Нет доступа к содержимому.", code: "access-required" } as const;

// D-22: the one body for "there is no data to show" (no row, an unreadable payload, a failed read): one text, one code.
export const contentUnavailable = { error: "Данные временно недоступны.", code: "content-unavailable" } as const;

export type ContentRow = { payload: unknown; revision: number; updated_at: string } | null;

// True when the row holds a payload the normalizer accepts. A visitor with nothing readable is refused, never shown a seed.
export function contentReadable(row: ContentRow): boolean {
  return Boolean(row?.payload) && normalizePortiaContent(row?.payload) !== null;
}

export type ContentBody = {
  content: PortiaContent;
  revision: number;
  updatedAt: string | null;
  viewer: { level: Viewer["level"]; editor: boolean };
  // D-11: the address of a leveled document, only for a viewer whose level opens it (the editor gets all of them).
  documents: DocumentLinks;
};

// D-09: the opaque key of a record. HMAC-SHA256 of the id with the session secret, 22 base64url characters: stable between
// polls, cannot be turned back into the id, and different for every secret.
export function slotKeyFactory(secret: string): SlotKey {
  if (secret.length < 32) throw new Error("Slot secret must contain at least 32 characters.");
  return (id) => createHmac("sha256", secret).update(`slot:${id}`).digest("base64url").slice(0, 22);
}

export function contentBodyFor(viewer: Viewer, row: ContentRow, options: { slotOf: SlotKey }): ContentBody {
  const stored = (row?.payload ? normalizePortiaContent(row.payload) : null) ?? normalizePortiaContent(emptyPortiaContent) ?? emptyPortiaContent;
  // Markers are never trusted from storage: the viewer's own are built below.
  const clean = withoutViewerMarkers(stored);
  const content = viewer.editor ? clean : redactContentForViewer(clean, viewer.level, options.slotOf);
  const documents: DocumentLinks = {};
  for (const id of LEVELED_APP_IDS) {
    // A visitor copy without its marker gets nothing (fail closed).
    if (viewer.editor || (content.redaction && !content.redaction.apps[id])) documents[id] = embeddedDocuments[id];
  }
  return {
    content,
    revision: row?.revision ?? 0,
    updatedAt: row?.updated_at ?? null,
    viewer: { level: viewer.level, editor: viewer.editor },
    documents,
  };
}

// Audit 2026-11-27 (step 2): the tag of one viewer's copy, so a poll that already holds it is answered with { unchanged: true }
// instead of the whole content. HMAC-SHA256 with the session secret of the revision, the time of the save, the viewer key (editor
// or level-N) and the document links that viewer gets: a copy of another level or another revision has another tag, and the tag
// says nothing about the content (it cannot be turned back, and without the secret it cannot be made for a guessed revision).
// The bump of CONTENT_TAG_VERSION invalidates every tag when the shape of the answer changes.
export const CONTENT_TAG_HEADER = "x-portia-content-tag";
const CONTENT_TAG_VERSION = "v1";

export function contentTagFor(body: Pick<ContentBody, "revision" | "updatedAt" | "viewer" | "documents">, secret: string): string {
  if (secret.length < 32) throw new Error("Content tag secret must contain at least 32 characters.");
  const viewer = body.viewer.editor ? "editor" : `level-${body.viewer.level}`;
  const documents = LEVELED_APP_IDS.filter((id) => body.documents[id]).join(",");
  return createHmac("sha256", secret)
    .update(`content-tag:${CONTENT_TAG_VERSION}|${body.revision}|${body.updatedAt ?? ""}|${viewer}|${documents}`)
    .digest("base64url").slice(0, 22);
}

/** The tag a poll presented, if it has the shape of a tag; anything else is no tag (the whole copy is sent). */
export function presentedContentTag(headers: Headers): string | null {
  const value = headers.get(CONTENT_TAG_HEADER)?.trim() ?? "";
  return /^[A-Za-z0-9_-]{22}$/.test(value) ? value : null;
}
