// 26.2-15 (owner 2026-11-24, item 21, O24-21): «Смотреть как уровень доступа» in the editor's live mode.
// The editor already holds the full draft, so nothing is asked of the server and no session of another person is used:
// the very function the server runs for a visitor (lib/level-redact.ts, Phase 24) runs here over the editor's draft.
// Only the editor's preview (components/portia-level-preview.tsx) may import this file; the visitor's interface never
// filters by itself (T-24-05, lib/level-ui.test.ts keeps that rule and names this one exception).
// Pure: no node: imports, never mutates its input, no storage, no request.
import { ACCESS_LEVELS, type AccessLevel } from "./access-levels.ts";
import { redactContentForViewer, withoutViewerMarkers, type SlotKey } from "./level-redact.ts";
import type { PortiaContent } from "./portia-content.ts";

/** The levels a visitor can hold (1..5). «No access at all» is the gate screen, previewed by the gate states. */
export const PREVIEW_LEVELS: readonly AccessLevel[] = ACCESS_LEVELS;

// The server keys a slot by an HMAC so a visitor cannot turn it back into the id; the editor sees every id anyway,
// so here the key only has to be stable and distinct (it is a React key and a selection key).
const previewSlot: SlotKey = (id) => `preview:${id}`;

/** The draft as a visitor of `level` would receive it from /api/content: closed records gone, their places in `redaction`. */
export function previewContentAtLevel(draft: PortiaContent, level: AccessLevel): PortiaContent {
  return redactContentForViewer(withoutViewerMarkers(draft), level, previewSlot);
}
