import assert from "node:assert/strict";
import test from "node:test";
import { MEDIA_FOLDERS, mediaFolderOf, mediaFolderOfTab, uploadPath } from "./media-path.ts";
import { parsePortiaMediaUrl, retirableUrls } from "./media-rewrite.ts";

const UUID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const HOST = "https://example.supabase.co";
const publicUrl = (path: string) => `${HOST}/storage/v1/object/public/portia-media/${path}`;

// Owner 2026-11-24, item 6: every picture lands in a folder of its place, so the storage shows whose picture it is.
test("26.2-11: the folders are a fixed list; an unknown place goes to «other»", () => {
  assert.deepEqual([...MEDIA_FOLDERS], ["viruses", "guide", "info", "employees", "recycle-files", "other"]);
  assert.equal(mediaFolderOf("viruses"), "viruses");
  assert.equal(mediaFolderOf("guide"), "guide");
  for (const bad of ["", "recycle", "../viruses", "Viruses", "viruses/x", null, undefined, 7]) assert.equal(mediaFolderOf(bad), "other", String(bad));
});

test("26.2-11: the folder follows the editor tab of the upload", () => {
  assert.equal(mediaFolderOfTab("viruses"), "viruses");
  assert.equal(mediaFolderOfTab("guide"), "guide");
  assert.equal(mediaFolderOfTab("info"), "info");
  assert.equal(mediaFolderOfTab("employees"), "employees");
  assert.equal(mediaFolderOfTab("recycle"), "recycle-files");
  for (const other of ["broadcasts", "users", "constructor", "toString", ""]) assert.equal(mediaFolderOfTab(other), "other", other);
});

test("26.2-11: uploadPath builds <folder>/<uuid>.<ext>", () => {
  assert.equal(uploadPath("viruses", UUID, "webp"), `viruses/${UUID}.webp`);
});

test("26.2-11: the site's addresses in any folder and the old recycle/ ones pass; anything else is refused", () => {
  for (const folder of MEDIA_FOLDERS) assert.deepEqual(parsePortiaMediaUrl(publicUrl(`${folder}/${UUID}.webp`), HOST), { path: `${folder}/${UUID}.webp`, ext: "webp" });
  assert.deepEqual(parsePortiaMediaUrl(publicUrl(`recycle/${UUID}.png`), HOST), { path: `recycle/${UUID}.png`, ext: "png" });
  for (const bad of [`secret/${UUID}.webp`, `viruses/x/${UUID}.webp`, `viruses/${UUID}.svg`, `VIRUSES/${UUID}.webp`, `${UUID}.webp`]) assert.equal(parsePortiaMediaUrl(publicUrl(bad), HOST), null, bad);
  assert.deepEqual(retirableUrls([publicUrl(`guide/${UUID}.webp`)], ""), [publicUrl(`guide/${UUID}.webp`)]);
});
