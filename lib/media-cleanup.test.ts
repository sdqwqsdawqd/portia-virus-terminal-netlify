import test from "node:test";
import assert from "node:assert/strict";
import { droppedMediaKeys, MEDIA_CLEANUP_LIMIT, MEDIA_SWEEP_FOLDERS, mediaKeysIn, sweepCandidates, unusedMediaKeys } from "./media-cleanup.ts";
import { MEDIA_FOLDERS } from "./media-path.ts";

// Owner 2026-11-25: a picture nothing uses leaves the storage; a picture still used anywhere stays. Invented addresses only.
const HOST = "https://project.supabase.co";
const A = "viruses/0b9f1c2e-3d4a-4b5c-8d6e-7f8091a2b3c4.webp";
const B = "guide/1b9f1c2e-3d4a-4b5c-8d6e-7f8091a2b3c4.png";
const OLD = "recycle/2b9f1c2e-3d4a-4b5c-8d6e-7f8091a2b3c4.jpg";
const url = (key: string, host = HOST) => `${host}/storage/v1/object/public/portia-media/${key}`;

test("mediaKeysIn finds the site's keys by their public address only (not another host, not another bucket, not a look-alike)", () => {
  const text = JSON.stringify({ b: [url(B), url(B)], c: url(OLD), other: url(A, "https://evil.example"), bucket: `${HOST}/storage/v1/object/public/other/${A}`, longer: `${url(A)}x` });
  assert.deepEqual([...mediaKeysIn(text, HOST)].sort(), [B, OLD]);
  assert.deepEqual([...mediaKeysIn(text, "not a url")], []);
});

test("droppedMediaKeys: a picture removed from one place but still shown in another is not dropped", () => {
  const before = JSON.stringify({ virus: url(A), guide: url(B), info: url(B), recycle: url(OLD) });
  const after = JSON.stringify({ virus: "", guide: "", info: url(B), recycle: url(OLD) });
  assert.deepEqual(droppedMediaKeys(before, after, HOST), [A]);
  assert.deepEqual(droppedMediaKeys(after, after, HOST), []);
});

test("sweepCandidates: only files of the site's shape with a creation time older than a week (RLS25-22)", () => {
  const now = Date.parse("2026-11-25T12:00:00Z");
  const objects = [
    { folder: "viruses", name: A.split("/")[1], createdAt: "2026-11-17T12:00:00Z" },
    { folder: "info", name: "3b9f1c2e-3d4a-4b5c-8d6e-7f8091a2b3c4.png", createdAt: "2026-11-23T12:00:00Z" },
    { folder: "guide", name: B.split("/")[1], createdAt: "2026-11-25T11:00:00Z" },
    { folder: "other", name: "readme.txt", createdAt: "2026-01-01T00:00:00Z" },
    { folder: "recycle", name: OLD.split("/")[1], createdAt: null },
  ];
  assert.deepEqual(sweepCandidates(objects, now), [A]);
});

test("unusedMediaKeys: a key any stored text shows stays; garbage and duplicates never reach the list; the list is capped", () => {
  const stored = [JSON.stringify({ guide: url(B) }), url(OLD)];
  assert.deepEqual(unusedMediaKeys([A, B, OLD, A, "viruses/../x.png", "secret/x"], stored), [A]);
  const many = Array.from({ length: MEDIA_CLEANUP_LIMIT + 20 }, (_, index) => `other/${String(index).padStart(8, "0")}-3d4a-4b5c-8d6e-7f8091a2b3c4.png`);
  assert.equal(unusedMediaKeys(many, []).length, MEDIA_CLEANUP_LIMIT);
});

test("the sweep looks into the old recycle/ folder and every upload folder", () => {
  assert.deepEqual([...MEDIA_SWEEP_FOLDERS].sort(), ["recycle", ...MEDIA_FOLDERS].sort());
});

test("RLS25-21: a dropped picture is noted, not removed; it is due only a week later and forgotten when shown again", async () => {
  const { MEDIA_GRACE_MS, nextMediaTrash, normalizeMediaTrash } = await import("./media-cleanup.ts");
  const now = Date.parse("2026-11-25T12:00:00Z");
  const content = (keys: string[]) => JSON.stringify(keys.map((key) => url(key)));
  // A save drops A: A is noted, nothing is due.
  const first = nextMediaTrash([], [A], content([B]), HOST, now);
  assert.deepEqual(first.due, []);
  assert.deepEqual(first.trash, [{ folder: "viruses", name: A.split("/")[1], at: new Date(now).toISOString() }]);
  assert.ok(!JSON.stringify(first.trash).includes(A), "the note never holds the key itself");
  // An undo brings A back within the week: the note is forgotten.
  assert.deepEqual(nextMediaTrash(first.trash, [], content([A, B]), HOST, now + 1000).trash, []);
  // Still unused a week later: due, and out of the notes.
  const later = nextMediaTrash(first.trash, [], content([B]), HOST, now + MEDIA_GRACE_MS);
  assert.deepEqual(later, { trash: [], due: [A] });
  // Not yet a week: still waiting.
  assert.deepEqual(nextMediaTrash(first.trash, [], content([B]), HOST, now + MEDIA_GRACE_MS - 1).due, []);
  // The stored notes are untrusted: garbage, look-alikes and duplicates go.
  assert.deepEqual(normalizeMediaTrash([{ folder: "viruses", name: A.split("/")[1], at: "2026-11-25T12:00:00Z" }, { folder: "viruses", name: A.split("/")[1], at: "2026-11-25T12:00:00Z" }, { folder: "secret", name: "x.png", at: "2026-11-25" }, { folder: "guide", name: "../x.png", at: "x" }, "x", null]).length, 1);
  assert.deepEqual(normalizeMediaTrash("x"), []);
  // RLS25-29: a note dated in the future (written directly into the row) is taken as now, so it cannot shield a file forever.
  assert.equal(normalizeMediaTrash([{ folder: "viruses", name: A.split("/")[1], at: "2099-01-01T00:00:00Z" }], now)[0].at, new Date(now).toISOString());
});

test("the content save notes and removes after the write, with the editor's own session; a failure never fails the save", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r/g, "");
  const content = read("app/api/content/route.ts");
  const put = content.slice(content.indexOf("export async function PUT"));
  assert.ok(put.indexOf('.select("payload, revision")') < put.indexOf(".update(row)"), "the stored copy is read before the write");
  // Owner 2026-11-28: Netlify → Vercel; the anchor was the CDN purge, now it is the check of the stored save itself.
  assert.ok(put.indexOf("await removeUnusedMedia(") > put.indexOf("if (saveError || !saved) throw saveError;"), "removal only after the save is stored");
  assert.ok(put.includes("sweep: !restricted"), "RLS25-26: only an editor with every tab open sweeps");
  assert.ok(put.includes("if (readError) throw readError;"), "RLS25-30: a failed read fails the save, so the notes are never erased by a blind write");
  assert.ok(!put.includes("mediaRemoved"), "RLS25-28: the answer says nothing about removed files");
  assert.ok(!/body\.content\.mediaTrash|body\.mediaTrash/.test(put), "the notes never come from the client");
  assert.doesNotMatch(read("app/api/employees/route.ts"), /removeUnusedMedia/, "a replaced employee photo waits for the week-long sweep");
  const run = read("lib/media-cleanup-run.ts");
  // Never a privileged key: the step only imports a client type and the pure modules, and is handed the route's own session client.
  assert.deepEqual([...run.matchAll(/^import .* from "([^"]+)";$/gm)].map((match) => match[1]), ["@supabase/supabase-js", "./media-cleanup.ts", "./media-rewrite.ts"]);
  assert.doesNotMatch(run, /process\.env/, "no key is read here");
  assert.match(run, /catch \(error\) \{\n\s+console\.error\("PORTIA media clean-up failed", error\);\n\s+return 0;/);
  assert.ok(run.includes('if (!content.data.some((row: { id: unknown }) => row.id === "main")) return null;'), "RLS25-23: an empty read removes nothing");
  assert.ok(run.includes("if (photos.count === null || photos.count !== photos.data.length) return null;"), "RLS25-23: a cut-short read removes nothing");
  assert.ok(run.includes(".filter((key) => !waiting.has(key))"), "the sweep never takes a picture still waiting its week");
  assert.ok(run.includes("unusedMediaKeys([...due.filter((key) => old.has(key)), ...swept], texts)"), "RLS25-29: a due key goes only when its file is a week old too");
  assert.ok(run.includes("delete rest.mediaTrash;"), "the notes are not read as a use");
});

test("the visitor and the editor never get the notes: the content they read is normalized, which keeps no mediaTrash", async () => {
  const { normalizePortiaContent } = await import("./portia-content-normalize.ts");
  const { portiaContentFixture } = await import("./testing/portia-content-fixture.ts");
  const normalized = normalizePortiaContent({ ...structuredClone(portiaContentFixture), mediaTrash: [{ folder: "viruses", name: A.split("/")[1], at: "2026-11-25T12:00:00Z" }] });
  assert.ok(normalized && !("mediaTrash" in normalized));
});
