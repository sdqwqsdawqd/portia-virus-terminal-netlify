import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MEDIA_PATH_FOLDERS } from "./media-path.ts";

// RLS25-09 (quick 261125-sec): the rules of the bucket portia-media in the database. Offline text check; Postgres and Storage are BLOCKED.
const sql = readFileSync(new URL("../supabase/migrations/20261125000000_portia_media_storage_paths.sql", import.meta.url), "utf8").replace(/\r/g, "");

test("RLS25-09: the folders and extensions of the SQL key shape are the site's own (lib/media-path.ts, lib/media-rewrite.ts)", () => {
  const shape = /p_name ~ '\^\(([a-z|-]+)\)\/\[0-9a-f-\]\{36\}\\\.\(png\|jpg\|webp\|gif\)\$'/.exec(sql);
  assert.ok(shape, "the key shape is in the migration");
  assert.deepEqual(shape[1].split("|").sort(), MEDIA_PATH_FOLDERS.split("|").sort());
  const check = new RegExp(`^(${shape[1]})/[0-9a-f-]{36}\\.(png|jpg|webp|gif)$`);
  assert.ok(check.test("viruses/0b9f1c2e-3d4a-4b5c-8d6e-7f8091a2b3c4.webp"));
  assert.ok(check.test("recycle/0b9f1c2e-3d4a-4b5c-8d6e-7f8091a2b3c4.png"));
  for (const bad of ["viruses/0b9f1c2e-3d4a-4b5c-8d6e-7f8091a2b3c4/png", "secret/0b9f1c2e-3d4a-4b5c-8d6e-7f8091a2b3c4.png", "viruses/../0b9f1c2e-3d4a-4b5c-8d6e-7f8091a.png", "viruses/x.png"]) {
    assert.ok(!check.test(bad), bad);
  }
});

test("RLS25-09: insert needs the key shape, there is no update policy, delete needs the key shape and a file no record shows", () => {
  const insert = sql.slice(sql.indexOf('create policy "Editors can upload PORTIA media"'), sql.indexOf('drop policy if exists "Owner can update PORTIA media"'));
  assert.match(insert, /for insert\nto authenticated\nwith check \(\n {2}bucket_id = 'portia-media'\n {2}and \(select public\.portia_can_edit\(\)\)\n {2}and public\.portia_media_path_allowed\(name\)\n\);/);
  assert.ok(sql.includes('drop policy if exists "Editors can update PORTIA media" on storage.objects;'));
  assert.ok(!/for update/.test(sql), "no update policy is created");
  const remove = sql.slice(sql.indexOf('create policy "Editors can delete PORTIA media"'));
  assert.match(remove, /and public\.portia_media_path_allowed\(name\)\n {2}and not public\.portia_media_in_use\(name\)\n\);/);
  assert.ok(!/create policy[^;]*for select/.test(sql), "the read policies of the Phase 25 contract are not touched");
});

test("RLS25-09: the in-use function fails closed, reads both places the site stores a picture, and is not a wildcard match", () => {
  const fn = sql.slice(sql.indexOf("create or replace function public.portia_media_in_use"), sql.indexOf("revoke all on function public.portia_media_in_use"));
  assert.match(fn, /security definer\nset search_path = ''/);
  assert.match(fn, /when not public\.portia_can_edit\(\) then true/);
  assert.match(fn, /when p_name is null or p_name = '' then true/);
  assert.ok(fn.includes("pg_catalog.strpos(c.payload::text, p_name) > 0") && fn.includes("pg_catalog.strpos(p.photo_url, p_name) > 0"));
  assert.ok(!/\blike\b/i.test(fn));
});

test("RLS25-09: both functions are revoked from public, anon and authenticated before the grants; no anon grant", () => {
  for (const name of ["portia_media_path_allowed", "portia_media_in_use"]) {
    const revoke = sql.indexOf(`revoke all on function public.${name}(text) from public, anon, authenticated;`);
    const grant = sql.indexOf(`grant execute on function public.${name}(text) to authenticated;`);
    assert.ok(revoke > 0 && grant > revoke, name);
  }
  assert.ok(!/to anon\b/.test(sql));
  assert.ok(!/^(begin|commit);$/m.test(sql));
});

test("RLS25-13: the route treats an empty answer of remove (the delete policy refused it) as «still in use», not as success", () => {
  const route = readFileSync(new URL("../app/api/uploads/route.ts", import.meta.url), "utf8").replace(/\r/g, "");
  const del = route.slice(route.indexOf("export async function DELETE"));
  assert.ok(del.includes("const { data: removed, error } = await supabase.storage.from(PORTIA_MEDIA_BUCKET).remove([parsed.path]);"));
  const refuse = del.indexOf('if ((removed?.length ?? 0) !== 1) return Response.json({ error: mediaRewriteRefusal.notYours, code: "media-not-yours" }, { status: 409');
  assert.ok(refuse > 0 && refuse < del.indexOf("removed: true"), "the 409 comes before the success answer");
});

const deleteOwn = readFileSync(new URL("../supabase/migrations/20261125000100_portia_media_delete_own.sql", import.meta.url), "utf8").replace(/\r/g, "");

test("RLS25-14: delete keeps every rule of 20261125000000 and adds «uploader, owner, or a day old»; nothing else changes", () => {
  assert.equal((deleteOwn.match(/create policy/g) ?? []).length, 1, "only the delete policy is replaced");
  const policy = deleteOwn.slice(deleteOwn.indexOf('create policy "Editors can delete PORTIA media"'));
  assert.match(policy, /for delete\nto authenticated\nusing \(\n {2}bucket_id = 'portia-media'\n {2}and \(select public\.portia_can_edit\(\)\)\n {2}and public\.portia_media_path_allowed\(name\)\n {2}and not public\.portia_media_in_use\(name\)\n {2}and \(\n {4}owner_id = \(select auth\.uid\(\)::text\)\n {4}or \(select public\.portia_is_owner\(\)\)\n {4}or created_at < pg_catalog\.now\(\) - interval '1 day'\n {2}\)\n\);/);
  assert.ok(!/grant|revoke|create or replace function|for (insert|update|select)/i.test(deleteOwn));
});
