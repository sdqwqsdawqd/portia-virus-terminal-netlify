-- RLS25-14 (quick 261125-sec, owner decision 2026-11-25): after 20261125000000 any editor could still delete any file no saved record
-- shows, including a fresh upload of another editor that is not saved yet (it would vanish before that editor saves). Now a file may
-- be deleted by the editor who uploaded it, by the owner, or by any editor once it is older than one day (the D-13 clean-up of old
-- files that no record shows keeps working). Everything else of the delete rule stays: the bucket, portia_can_edit(), the key shape
-- and «no record shows it». Applied nowhere by the agent; the owner applies it by hand on an isolated test project first, after
-- 20261125000000 (ОЖИДАЕТ ВЛАДЕЛЬЦА).

drop policy if exists "Editors can delete PORTIA media" on storage.objects;
create policy "Editors can delete PORTIA media"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'portia-media'
  and (select public.portia_can_edit())
  and public.portia_media_path_allowed(name)
  and not public.portia_media_in_use(name)
  and (
    owner_id = (select auth.uid()::text)
    or (select public.portia_is_owner())
    or created_at < pg_catalog.now() - interval '1 day'
  )
);

notify pgrst, 'reload schema';
