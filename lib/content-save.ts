import { levelCopy } from "./level-copy.ts";
import { raiseChildLevels } from "./level-hierarchy.ts";
import { isViewerShapedContent } from "./level-placeholders.ts";
import type { PortiaContent } from "./portia-content.ts";
import { normalizeVirusCatalog, sameCatalog } from "./virus-catalog.ts";

export type ContentSavePlan =
  | { kind: "refuse"; status: 422; body: { error: string; code: "viewer-copy" } }
  | { kind: "save"; content: PortiaContent; levelsRaised: number };

// Phase 24, LVL-08 / D-17. Pure: the input is never changed, so a repeated send of the same body gives the same answer.
// The editor works only with the full content (D-05); a copy built for a viewer, with records withheld from them, is never
// written over the stored content (LVL-08). A full copy has the levels of subsections and cards lifted to their section (D-17)
// before it is written, so a broken hierarchy is not stored whatever client sent it.
//
// `submitted` is the body as it arrived, before normalization. The normalizer turns `redaction: null` (or a marker with
// nothing in it) into "no marker", so the normalized copy alone cannot tell such a viewer copy from a full one (review round
// 1, L-3): the key itself, with any value, marks a copy that was built for a viewer.
export function prepareContentSave(normalized: PortiaContent, submitted?: unknown): ContentSavePlan {
  const carriesMarkerKey = typeof submitted === "object" && submitted !== null && !Array.isArray(submitted) && "redaction" in submitted;
  if (carriesMarkerKey || isViewerShapedContent(normalized)) {
    return { kind: "refuse", status: 422, body: { error: levelCopy.putRefused, code: "viewer-copy" } };
  }
  const { content, raised } = raiseChildLevels(normalized);
  return { kind: "save", content, levelsRaised: raised };
}

export const catalogOwnerOnly = "Каталог имён вирусов меняет только владелец.";
export type CatalogSaveRefusal = { status: 403; body: { error: string; code: "catalog-owner" } };

/**
 * Owner 2026-11-29 (round 2, RLS25-53): the catalog of virus names of «Комбинации» (`virusCatalog`) is the owner's alone. A save by any other editor
 * that would change the catalog in force (lib/virus-catalog.ts catalogNames: the stored list, else the document's names) is refused before the write.
 * `owner` is the server's own answer (getEditorAccess: `canManageEditors`, true only for portia_is_owner). `storedPayload` is the row as read.
 * Every save is judged, whatever its revision (RLS25-55): the route answers 409 to a non-owner whose base is not the revision it read, so
 * `storedPayload` is the very copy the conditional write replaces. Pure: the inputs are never changed.
 */
// Owner 2026-11-29 (round 3): the catalog of pathogen names (`pathogenCatalog`) is the owner's alone too, judged the same way in the same call.
export function catalogSaveRefusal(input: { owner: boolean; storedPayload: unknown; next: Pick<PortiaContent, "virusCatalog" | "pathogenCatalog"> }): CatalogSaveRefusal | null {
  if (input.owner) return null;
  const payload = input.storedPayload;
  const row = typeof payload === "object" && payload !== null && !Array.isArray(payload) ? (payload as { virusCatalog?: unknown; pathogenCatalog?: unknown }) : {};
  const same = sameCatalog(normalizeVirusCatalog(row.virusCatalog), input.next.virusCatalog)
    && sameCatalog(normalizeVirusCatalog(row.pathogenCatalog), input.next.pathogenCatalog, "pathogen");
  return same ? null : { status: 403, body: { error: catalogOwnerOnly, code: "catalog-owner" } };
}
