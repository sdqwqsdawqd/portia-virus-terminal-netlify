// Owner 2026-11-25: the server step that removes pictures nothing uses. It runs after a content save, with the editor's own session — never a
// privileged key — so the Storage policies decide once more (RLS25-09: the key shape and «no record shows it»; RLS25-14: the uploader, the owner
// or a day old). It never fails the save: an error, an empty or a cut-short read removes nothing (RLS25-23).
import type { SupabaseClient } from "@supabase/supabase-js";
import { MEDIA_SWEEP_FOLDERS, sweepCandidates, unusedMediaKeys, type StoredObject } from "./media-cleanup.ts";
import { PORTIA_MEDIA_BUCKET } from "./media-rewrite.ts";

/** The stored text of a content row without the server's own notes (mediaTrash keeps folder and name apart, but it is left out all the same). */
function contentText(payload: unknown): string {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return JSON.stringify(payload ?? null);
  const rest = { ...(payload as Record<string, unknown>) };
  delete rest.mediaTrash;
  return JSON.stringify(rest);
}

/** Everything that may show a picture today: every content row and every employee photo. null when a read failed, came back without the main
 *  row, or was cut short (then nothing is removed). */
async function storedTexts(supabase: SupabaseClient): Promise<string[] | null> {
  const [content, photos] = await Promise.all([
    supabase.from("portia_content").select("id, payload"),
    supabase.from("portia_employee_profiles").select("photo_url", { count: "exact" }),
  ]);
  if (content.error || photos.error || !content.data || !photos.data) return null;
  if (!content.data.some((row: { id: unknown }) => row.id === "main")) return null;
  if (photos.count === null || photos.count !== photos.data.length) return null;
  return [
    ...content.data.map((row: { payload: unknown }) => contentText(row.payload)),
    ...photos.data.map((row: { photo_url: unknown }) => (typeof row.photo_url === "string" ? row.photo_url : "")),
  ];
}

/** The files of the bucket in the site's folders, listed together (RLS25-25). null when a listing failed. */
async function storedObjects(supabase: SupabaseClient): Promise<StoredObject[] | null> {
  const lists = await Promise.all(MEDIA_SWEEP_FOLDERS.map((folder) => supabase.storage.from(PORTIA_MEDIA_BUCKET).list(folder, { limit: 1000 })));
  const objects: StoredObject[] = [];
  for (const [index, { data, error }] of lists.entries()) {
    if (error || !data) return null;
    for (const item of data) objects.push({ folder: MEDIA_SWEEP_FOLDERS[index], name: item.name, createdAt: item.created_at ?? null });
  }
  return objects;
}

/**
 * Removes the `due` keys (dropped at least a week ago and still noted) and, when `sweep` is on, files nobody saved that are older than a week —
 * except the ones still `pending` in the notes. A key any stored text shows stays. Returns how many files Storage really removed.
 */
export async function removeUnusedMedia(supabase: SupabaseClient, { due, pending, sweep }: { due: readonly string[]; pending: readonly string[]; sweep: boolean }, now = Date.now()): Promise<number> {
  try {
    if (!due.length && !sweep) return 0;
    const texts = await storedTexts(supabase);
    if (!texts) return 0;
    const objects = await storedObjects(supabase);
    if (!objects) return 0;
    // RLS25-29: a note can be forged by writing the row directly, so a due key goes only when its file is itself older than a week — the
    // same rule as the sweep; a fresh file of another editor is never taken because of a note.
    const old = new Set(sweepCandidates(objects, now));
    const waiting = new Set(pending);
    const swept = sweep ? [...old].filter((key) => !waiting.has(key)) : [];
    const keys = unusedMediaKeys([...due.filter((key) => old.has(key)), ...swept], texts);
    if (!keys.length) return 0;
    const { data, error } = await supabase.storage.from(PORTIA_MEDIA_BUCKET).remove(keys);
    if (error) throw error;
    return data?.length ?? 0;
  } catch (error) {
    console.error("PORTIA media clean-up failed", error);
    return 0;
  }
}
