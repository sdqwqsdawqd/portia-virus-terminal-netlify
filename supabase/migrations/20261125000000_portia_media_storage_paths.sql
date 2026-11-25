-- RLS25-09 (quick 261125-sec, owner decision 2026-11-25): the rules of the bucket portia-media live in the database, not only in
-- app/api/uploads/route.ts. Before this migration the insert, update and delete policies checked only the bucket and
-- portia_can_edit(), so a signed-in editor could call the Storage REST API directly, write any key, overwrite a file or delete a
-- picture a saved record still shows.
--
-- After it:
--   * insert: only a key of the shape the site writes, <folder>/<uuid>.<ext> from the fixed folder list (lib/media-path.ts) or the
--     old recycle/ folder, ext png|jpg|webp|gif (the copy of an old recycle/ file stays in recycle/);
--   * update: no policy at all — the site never overwrites (upload upsert:false, rewrite copies under a new name);
--   * delete: only a key of that shape, and only while no saved record shows it (the content row and the employee photos),
--     the same rule D-13 the route checks before it removes a file.
-- Read policies are not touched (Phase 25 contract). Applied nowhere by the agent; the owner applies it by hand on an isolated
-- test project first (ОЖИДАЕТ ВЛАДЕЛЬЦА).

-- The key shapes the site writes. Immutable, no table read; anyone may evaluate a regular expression.
create or replace function public.portia_media_path_allowed(p_name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_name ~ '^(recycle|viruses|guide|info|employees|recycle-files|other)/[0-9a-f-]{36}\.(png|jpg|webp|gif)$', false);
$$;

revoke all on function public.portia_media_path_allowed(text) from public, anon, authenticated;
grant execute on function public.portia_media_path_allowed(text) to authenticated;
grant execute on function public.portia_media_path_allowed(text) to service_role;

-- True when a saved record shows the file: the content row or an employee photo holds the key. A caller who is not an editor
-- always gets true (fail closed: nothing to learn, nothing to delete). strpos, not LIKE, so the key carries no wildcard.
create or replace function public.portia_media_in_use(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not public.portia_can_edit() then true
    when p_name is null or p_name = '' then true
    else exists (select 1 from public.portia_content c where pg_catalog.strpos(c.payload::text, p_name) > 0)
      or exists (select 1 from public.portia_employee_profiles p where pg_catalog.strpos(p.photo_url, p_name) > 0)
  end;
$$;

revoke all on function public.portia_media_in_use(text) from public, anon, authenticated;
grant execute on function public.portia_media_in_use(text) to authenticated;
grant execute on function public.portia_media_in_use(text) to service_role;

drop policy if exists "Editors can upload PORTIA media" on storage.objects;
create policy "Editors can upload PORTIA media"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'portia-media'
  and (select public.portia_can_edit())
  and public.portia_media_path_allowed(name)
);

drop policy if exists "Owner can update PORTIA media" on storage.objects;
drop policy if exists "Editors can update PORTIA media" on storage.objects;

drop policy if exists "Editors can delete PORTIA media" on storage.objects;
create policy "Editors can delete PORTIA media"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'portia-media'
  and (select public.portia_can_edit())
  and public.portia_media_path_allowed(name)
  and not public.portia_media_in_use(name)
);

notify pgrst, 'reload schema';
