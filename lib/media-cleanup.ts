// Owner 2026-11-25: «if a picture is used nowhere, it is removed from the storage — but only when nothing uses it: a picture one section still
// shows stays when another section drops it». Pure and server-safe (no I/O): the route reads what is stored, these functions decide which files
// may go; the database decides again (Storage policies RLS25-09 / RLS25-14: the key shape, «no record shows it», uploader / owner / a day old).
import { MEDIA_PATH_FOLDERS } from "./media-path.ts";
import { PORTIA_MEDIA_BUCKET } from "./media-rewrite.ts";

const KEY = `(?:${MEDIA_PATH_FOLDERS})/[0-9a-f-]{36}\\.(?:png|jpg|webp|gif)`;
const PUBLIC_PATH = `/storage/v1/object/public/${PORTIA_MEDIA_BUCKET}/`;
// A key the site wrote, followed by something that cannot continue it (so `viruses/<uuid>.png` inside a longer word does not count).
const KEY_AT = new RegExp(`(${KEY})(?![0-9A-Za-z._-])`, "g");

/** The folders the sweep looks into: the old recycle/ and the folders of lib/media-path.ts. */
export const MEDIA_SWEEP_FOLDERS: readonly string[] = MEDIA_PATH_FOLDERS.split("|");
/** A file nobody saved is kept this long: it may be the upload of a draft left open (RLS25-22: a week, not the policy's one day). */
export const MEDIA_SWEEP_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** At most this many files go in one save, so a save never waits on a long clean-up. */
export const MEDIA_CLEANUP_LIMIT = 100;

/** The storage keys of this site's bucket that a stored text (a JSON payload, a photo address) shows, by their public address. */
export function mediaKeysIn(text: string, supabaseUrl: string): Set<string> {
  const keys = new Set<string>();
  let origin = "";
  try { origin = new URL(supabaseUrl).origin; } catch { return keys; }
  const prefix = `${origin}${PUBLIC_PATH}`;
  let from = text.indexOf(prefix);
  while (from >= 0) {
    KEY_AT.lastIndex = 0;
    const match = KEY_AT.exec(text.slice(from + prefix.length, from + prefix.length + 80));
    if (match && match.index === 0) keys.add(match[1]);
    from = text.indexOf(prefix, from + prefix.length);
  }
  return keys;
}

/** The keys a save dropped: shown before, not shown after. A key the new content still shows anywhere is not dropped. */
export function droppedMediaKeys(before: string, after: string, supabaseUrl: string): string[] {
  const kept = mediaKeysIn(after, supabaseUrl);
  return [...mediaKeysIn(before, supabaseUrl)].filter((key) => !kept.has(key)).sort();
}

export type StoredObject = { folder: string; name: string; createdAt: string | null };

/** The files of the bucket old enough to be swept (a name of the site's shape, a known creation time older than MEDIA_SWEEP_AGE_MS). */
export function sweepCandidates(objects: readonly StoredObject[], now: number): string[] {
  const shape = new RegExp(`^${KEY}$`);
  return objects.flatMap((object) => {
    const key = `${object.folder}/${object.name}`;
    const created = object.createdAt ? Date.parse(object.createdAt) : Number.NaN;
    return shape.test(key) && Number.isFinite(created) && now - created > MEDIA_SWEEP_AGE_MS ? [key] : [];
  });
}

/**
 * The files that may go: the candidates no stored text shows (the content row, every employee photo). A key is compared as a plain substring,
 * never as a pattern, so nothing in a key can widen the match. The list is unique, sorted and at most MEDIA_CLEANUP_LIMIT long.
 */
export function unusedMediaKeys(candidates: Iterable<string>, storedTexts: readonly string[]): string[] {
  const shape = new RegExp(`^${KEY}$`);
  const unique = [...new Set(candidates)].filter((key) => shape.test(key)).sort();
  return unique.filter((key) => !storedTexts.some((text) => text.includes(key))).slice(0, MEDIA_CLEANUP_LIMIT);
}

/**
 * RLS25-21 (review of 2026-11-25): a dropped picture is not removed at once — an undo, a second editor's conflict copy or a draft left open
 * may bring it back. It is written down with the time it was dropped and removed only when it is still unused this long after.
 * The note lives only in the stored row (`mediaTrash`, read and written by the server; normalizePortiaContent drops it, so neither a visitor
 * nor the editor ever gets it). Folder and name are kept apart, so the key itself never appears in the stored text and nothing that looks
 * for it (unusedMediaKeys, portia_media_in_use) mistakes the note for a use.
 */
export const MEDIA_GRACE_MS = 7 * 24 * 60 * 60 * 1000;
const MEDIA_TRASH_LIMIT = 500;
export type MediaTrashEntry = { folder: string; name: string; at: string };

export function normalizeMediaTrash(value: unknown, now = Date.now()): MediaTrashEntry[] {
  if (!Array.isArray(value)) return [];
  const shape = new RegExp(`^${KEY}$`);
  const seen = new Set<string>();
  const entries: MediaTrashEntry[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const { folder, name, at } = item as Record<string, unknown>;
    if (typeof folder !== "string" || typeof name !== "string" || typeof at !== "string") continue;
    const key = `${folder}/${name}`;
    if (!shape.test(key) || seen.has(key) || !Number.isFinite(Date.parse(at))) continue;
    seen.add(key);
    // RLS25-29: the row can be written directly, so a note is untrusted: a time in the future is taken as now.
    entries.push({ folder, name, at: new Date(Math.min(Date.parse(at), now)).toISOString() });
    if (entries.length >= MEDIA_TRASH_LIMIT) break;
  }
  return entries;
}

/**
 * The notes after a save: a noted picture the new content shows again is forgotten (restored); one noted at least MEDIA_GRACE_MS ago is `due`
 * (it leaves the note and may be removed if nothing shows it); the pictures this save dropped are noted now.
 */
export function nextMediaTrash(previous: readonly MediaTrashEntry[], dropped: readonly string[], newContentText: string, supabaseUrl: string, now: number): { trash: MediaTrashEntry[]; due: string[] } {
  const shown = mediaKeysIn(newContentText, supabaseUrl);
  const trash: MediaTrashEntry[] = [];
  const due: string[] = [];
  const noted = new Set<string>();
  for (const entry of previous) {
    const key = `${entry.folder}/${entry.name}`;
    if (shown.has(key)) continue;
    noted.add(key);
    if (now - Date.parse(entry.at) >= MEDIA_GRACE_MS) due.push(key);
    else trash.push(entry);
  }
  const at = new Date(now).toISOString();
  for (const key of dropped) {
    if (noted.has(key) || shown.has(key)) continue;
    const slash = key.indexOf("/");
    trash.push({ folder: key.slice(0, slash), name: key.slice(slash + 1), at });
  }
  return { trash: trash.slice(-MEDIA_TRASH_LIMIT), due: due.sort() };
}
