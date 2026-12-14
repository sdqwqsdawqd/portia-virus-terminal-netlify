-- Owner 2026-12-14: the «Пользователи» tab shows the Discord given with an access request and whether its owner confirmed it
-- («Это я» in the bot's private message, 20261203000000_portia_access_discord.sql). Forward-only, idempotent.
-- APPLIED NOWHERE by the agent. Depends on 20261203000000_portia_access_discord.sql (the discord_* columns); apply after it,
-- on an isolated test branch first (CLAUDE.md), then production (ОЖИДАЕТ ВЛАДЕЛЬЦА). Without it the tab shows no Discord, as before.
--
-- 1. portia_access_discord_info: one shape for the tab — null without a handle, else {handle, id, state}; state is 'confirmed'
--    («Это я»), 'denied' («Не я») or 'waiting' (not confirmed yet: no answer, or the bot did not ask). The confirmed numeric
--    id is given only when confirmed and only to the owner (review M1: other editors see actor emails masked, so a permanent
--    Discord id is the owner's alone; the handle the applicant typed is shown to every editor with the tab).
--    Internal helper: no grant to anon or authenticated (called only from the security definer list below).
-- 2. portia_access_list: pending rows carry 'discord' of that request; active people carry 'discord' of their newest approved
--    request that has one. Everything else, the guards and the grants are unchanged (20261118000000_portia_owner_self_decision.sql).
--    The list is readable only by an editor with the «Пользователи» tab, as before; nothing here is shown to visitors.

create or replace function public.portia_access_discord_info(p_discord text, p_discord_id text, p_confirmed boolean, p_denied boolean)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when p_discord is null then null else jsonb_build_object(
    'handle', p_discord,
    'id', case when p_confirmed and p_discord_id is not null then p_discord_id else null end,
    'state', case when p_confirmed then 'confirmed' when p_denied then 'denied' else 'waiting' end
  ) end
$$;

revoke all on function public.portia_access_discord_info(text, text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.portia_access_discord_info(text, text, boolean, boolean) to service_role;

create or replace function public.portia_access_list(p_query text, p_limit integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  row_limit integer;
  query_text text;
  caller_is_owner boolean;
  pending_total_all integer;
  pending_total integer;
  pending_rows jsonb;
  people_total integer;
  people_rows jsonb;
  closed_total integer;
  closed_rows jsonb;
begin
  if not public.portia_can_edit_tab('users') then raise exception 'forbidden'; end if;
  row_limit := least(greatest(coalesce(p_limit, 50), 0), 50);
  query_text := coalesce(p_query, '');
  caller_is_owner := public.portia_is_owner();

  select count(*)::integer into pending_total_all
  from public.portia_access_requests r where r.status = 'pending';

  if pg_catalog.octet_length(query_text) > 20 or query_text collate "C" !~ '^[A-Za-z0-9_]{0,20}$' then
    pending_total := 0; pending_rows := '[]'::jsonb;
    people_total := 0; people_rows := '[]'::jsonb;
    closed_total := 0; closed_rows := '[]'::jsonb;
  else
    query_text := pg_catalog.lower(query_text);
    select count(*)::integer into pending_total
    from public.portia_access_requests r
    where r.status = 'pending'
      and (query_text = '' or pg_catalog.strpos(r.nickname_key, query_text) > 0);

    select coalesce(jsonb_agg(jsonb_build_object(
      'id', rows.id, 'nickname', rows.nickname, 'nicknameKey', rows.nickname_key,
      'origin', rows.origin, 'createdAt', rows.created_at, 'existingLevel', rows.existing_level,
      'canDecide', not rows.self_guard and not rows.owner_guard,
      'reason', case when rows.self_guard then 'self' when rows.owner_guard then 'owner' else null end,
      'discord', rows.discord_info
    ) order by rows.created_at asc, rows.id asc), '[]'::jsonb) into pending_rows
    from (
      select r.id, r.nickname, r.nickname_key, r.origin, r.created_at,
        active_person.level as existing_level,
        public.portia_access_discord_info(r.discord, case when caller_is_owner then r.discord_id end, r.discord_confirmed_at is not null, r.discord_denied_at is not null) as discord_info,
        (not caller_is_owner and ((r.requested_by is not null and r.requested_by = auth.uid()) or exists (
          select 1 from public.portia_access_people self_person
          where self_person.nickname_key = r.nickname_key
            and self_person.status in ('active', 'revoked')
            and self_person.account_id = auth.uid()
        ))) as self_guard,
        (not caller_is_owner and exists (
          select 1 from auth.users owner_user
          where pg_catalog.lower(owner_user.email) = public.portia_owner_email()
            and (r.requested_by = owner_user.id or exists (
              select 1 from public.portia_access_people owner_person
              where owner_person.nickname_key = r.nickname_key
                and owner_person.status in ('active', 'revoked')
                and owner_person.account_id = owner_user.id
            ))
        )) as owner_guard
      from public.portia_access_requests r
      left join lateral (
        select p.level from public.portia_access_people p
        where p.nickname_key = r.nickname_key and p.status = 'active'
        order by p.id limit 1
      ) active_person on true
      where r.status = 'pending'
        and (query_text = '' or pg_catalog.strpos(r.nickname_key, query_text) > 0)
      order by r.created_at asc, r.id asc limit row_limit
    ) rows;

    select count(*)::integer into people_total
    from public.portia_access_people p
    where p.status = 'active'
      and (query_text = '' or pg_catalog.strpos(p.nickname_key, query_text) > 0);

    select coalesce(jsonb_agg(jsonb_build_object(
      'id', rows.id, 'nickname', rows.nickname, 'nicknameKey', rows.nickname_key,
      'origin', rows.origin, 'level', rows.level, 'approvedAt', rows.approved_at,
      'canSetLevel', not rows.self_guard and not rows.owner_guard,
      'canRevoke', not rows.self_guard and not rows.owner_guard,
      'reason', case when rows.self_guard then 'self' when rows.owner_guard then 'owner' else null end,
      'lastEvent', rows.last_event,
      'discord', rows.discord_info
    ) order by rows.level desc, rows.nickname_key asc), '[]'::jsonb) into people_rows
    from (
      select p.id, p.nickname, p.nickname_key, p.origin, p.level, p.approved_at,
        person_discord.info as discord_info,
        (not caller_is_owner and coalesce(p.account_id = auth.uid(), false)) as self_guard,
        (not caller_is_owner and exists (
          select 1 from auth.users owner_user
          where pg_catalog.lower(owner_user.email) = public.portia_owner_email()
            and p.account_id = owner_user.id
        )) as owner_guard,
        case when last_event.event_type is null then null else jsonb_build_object(
          'type', last_event.event_type, 'at', last_event.created_at,
          'actor', case when public.portia_is_owner() then actor_user.email
            else public.portia_access_mask_email(actor_user.email) end
        ) end as last_event
      from public.portia_access_people p
      left join lateral (
        select j.event_type, j.created_at, j.actor_id
        from public.portia_access_journal j
        where j.nickname_key = p.nickname_key order by j.id desc limit 1
      ) last_event on true
      left join auth.users actor_user on actor_user.id = last_event.actor_id
      left join lateral (
        select public.portia_access_discord_info(r.discord, case when caller_is_owner then r.discord_id end, r.discord_confirmed_at is not null, r.discord_denied_at is not null) as info
        from public.portia_access_requests r
        where r.nickname_key = p.nickname_key and r.status = 'approved' and r.discord is not null
        order by r.decided_at desc nulls last, r.created_at desc limit 1
      ) person_discord on true
      where p.status = 'active'
        and (query_text = '' or pg_catalog.strpos(p.nickname_key, query_text) > 0)
      order by p.level desc, p.nickname_key asc limit row_limit
    ) rows;

    with newest_closed as (
      select distinct on (r.nickname_key)
        r.id, r.nickname, r.nickname_key, r.status, r.decided_at, r.cooldown_cleared_at
      from public.portia_access_requests r
      where r.status in ('rejected', 'revoked') and r.decided_at is not null
        and not exists (
          select 1 from public.portia_access_people active_person
          where active_person.nickname_key = r.nickname_key and active_person.status = 'active'
        )
      order by r.nickname_key, r.decided_at desc, r.id desc
    )
    select count(*)::integer into closed_total from newest_closed c
    where query_text = '' or pg_catalog.strpos(c.nickname_key, query_text) > 0;

    select coalesce(jsonb_agg(jsonb_build_object(
      'nickname', rows.nickname, 'nicknameKey', rows.nickname_key, 'status', rows.status,
      'decidedAt', rows.decided_at, 'retryAt', rows.retry_at, 'lastEvent', rows.last_event
    ) order by rows.decided_at desc, rows.id desc), '[]'::jsonb) into closed_rows
    from (
      select c.id, c.nickname, c.nickname_key, c.status, c.decided_at,
        case when c.cooldown_cleared_at is null and c.decided_at > now() - interval '1 hour'
          then c.decided_at + interval '1 hour' else null end as retry_at,
        case when last_event.event_type is null then null else jsonb_build_object(
          'type', last_event.event_type, 'at', last_event.created_at,
          'actor', case when public.portia_is_owner() then actor_user.email
            else public.portia_access_mask_email(actor_user.email) end
        ) end as last_event
      from (
        select distinct on (r.nickname_key)
          r.id, r.nickname, r.nickname_key, r.status, r.decided_at, r.cooldown_cleared_at
        from public.portia_access_requests r
        where r.status in ('rejected', 'revoked') and r.decided_at is not null
          and not exists (
            select 1 from public.portia_access_people active_person
            where active_person.nickname_key = r.nickname_key and active_person.status = 'active'
          )
        order by r.nickname_key, r.decided_at desc, r.id desc
      ) c
      left join lateral (
        select j.event_type, j.created_at, j.actor_id
        from public.portia_access_journal j
        where j.nickname_key = c.nickname_key order by j.id desc limit 1
      ) last_event on true
      left join auth.users actor_user on actor_user.id = last_event.actor_id
      where query_text = '' or pg_catalog.strpos(c.nickname_key, query_text) > 0
      order by c.decided_at desc, c.id desc limit row_limit
    ) rows;
  end if;

  return jsonb_build_object(
    'callerIsOwner', caller_is_owner, 'pendingTotalAll', pending_total_all, 'serverNow', now(),
    'pending', jsonb_build_object('total', pending_total, 'rows', pending_rows),
    'people', jsonb_build_object('total', people_total, 'rows', people_rows),
    'closed', jsonb_build_object('total', closed_total, 'rows', closed_rows)
  );
end; $$;

revoke all on function public.portia_access_list(text, integer) from public, anon, authenticated;
grant execute on function public.portia_access_list(text, integer) to authenticated;
grant execute on function public.portia_access_list(text, integer) to service_role;
