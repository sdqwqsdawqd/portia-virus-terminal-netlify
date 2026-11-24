// Owner 2026-11-24, item 6 (26.2-11): a picture is stored in a folder of its place, so the storage shows whose picture it is:
// <folder>/<uuid>.<ext>. The folder is a fixed list (an unknown value is «other»), the uuid comes from the server. Files uploaded
// before have recycle/<uuid>.<ext> and keep working (lib/media-rewrite.ts accepts both); they are not moved.
export const MEDIA_FOLDERS = ["viruses", "mutations", "guide-sections", "guide-cards", "guide-photos", "info", "employees", "recycle-files", "other"] as const;
export type MediaFolder = (typeof MEDIA_FOLDERS)[number];

export function mediaFolderOf(value: unknown): MediaFolder {
  return (MEDIA_FOLDERS as readonly unknown[]).includes(value) ? (value as MediaFolder) : "other";
}

export function uploadPath(folder: MediaFolder, uuid: string, ext: string): string {
  return `${folder}/${uuid}.${ext}`;
}

// The folder part of the paths the site may read, copy or remove: the new folders and the old recycle/.
export const MEDIA_PATH_FOLDERS = ["recycle", ...MEDIA_FOLDERS].join("|");
