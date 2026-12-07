-- Owner 2026-12-03 (bot, step 2 of the order): «/задания» in Discord and a private message when tasks are given. The person is found by the
-- Discord account CONFIRMED with their access request («Это я», 20261203000000_portia_access_discord.sql), never by a server nickname: a member
-- renamed to someone else's nickname gets nothing.
--
-- Depends on 20261130000000_portia_bot_bridge.sql and 20261203000000_portia_access_discord.sql. Apply only to an isolated test branch first
-- (CLAUDE.md). The reviewed promotion functions are not changed: a trigger on the request queues the message, and the tasks are read by a
-- separate signed function. No policies: every access goes through the functions below.

-- a. A new kind of job for the bot: 'tasks' — «вам выданы задания»; the bot reads the list itself (the payload stays small: up to 50 tasks would
-- not fit the 4 KB of a payload).
alter table public.portia_bot_jobs drop constraint if exists portia_bot_jobs_kind_check;
alter table public.portia_bot_jobs add constraint portia_bot_jobs_kind_check check (kind in ('promote', 'notice', 'dm', 'link', 'tasks'));
create unique index if not exists portia_bot_jobs_one_open_tasks on public.portia_bot_jobs (request_id)
  where kind = 'tasks' and status in ('queued', 'claimed');

-- b. The Discord account confirmed for a nickname of an active person: the newest approved access request of that nickname that names a Discord
-- at all decides, and only if THAT request was confirmed («Это я»). Review 2026-12-07 (M1): a newer request with another handle (not yet
-- confirmed, or answered «не я») cuts the older account off at once; a device approved without a handle leaves the link as it was.
create or replace function public.portia_bot_confirmed_discord(p_nickname_key text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when r.discord_confirmed_at is not null then r.discord_id end
    from public.portia_access_requests r
    join public.portia_access_people p on p.id = r.person_id and p.nickname_key = r.nickname_key and p.status = 'active'
    where r.nickname_key = p_nickname_key and r.status = 'approved' and r.discord is not null
    order by r.decided_at desc nulls last, r.created_at desc
    limit 1;
$$;
revoke all on function public.portia_bot_confirmed_discord(text) from public, anon, authenticated;

-- c. Tasks given (a request becomes 'assigned'): one 'tasks' job for the bot, only when the person has a confirmed Discord. The owner's switch
-- of private messages is obeyed by the bot (the claim carries it). A failure here never fails the assignment.
create or replace function public.portia_bot_tasks_queue()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  confirmed text;
begin
  if new.status <> 'assigned' or old.status is not distinct from 'assigned' then return new; end if;
  begin
    confirmed := public.portia_bot_confirmed_discord(new.nickname_key);
    if confirmed is null then return new; end if;
    insert into public.portia_bot_jobs (kind, payload, request_id)
      values ('tasks', jsonb_build_object('requestId', new.id, 'nickname', new.nickname, 'discordId', confirmed, 'targetTitleId', new.target_title_id), new.id)
      on conflict do nothing;
  exception when others then
    return new;
  end;
  return new;
end; $$;
revoke all on function public.portia_bot_tasks_queue() from public, anon, authenticated;
drop trigger if exists portia_bot_tasks_queue on public.portia_promo_requests;
create trigger portia_bot_tasks_queue after update of status on public.portia_promo_requests
  for each row execute function public.portia_bot_tasks_queue();

-- d. The tasks of the active request of the person behind a Discord account (signed through the site server; «/задания» and the message of c).
-- Only the person's own confirmed account reads them: the bot passes the id of the member who asked, Discord vouches for it.
create or replace function public.portia_bot_tasks(p_discord_id text, p_issued_at bigint, p_signature text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  person record;
  request public.portia_promo_requests%rowtype;
  tasks jsonb;
begin
  if p_discord_id is null or p_discord_id !~ '^[0-9]{17,20}$' then return jsonb_build_object('code', 'invalid'); end if;
  if not public.portia_bot_signed('tasks', p_discord_id, p_issued_at, p_signature) then return jsonb_build_object('code', 'unauthorized'); end if;
  -- The newest approved request this account confirmed (of an active person); the nickname counts only while this account is still the one its
  -- newest handle names and confirmed (b) — a nickname moved to another Discord is not this person's.
  select r.nickname, r.nickname_key into person from public.portia_access_requests r
    join public.portia_access_people p on p.id = r.person_id and p.nickname_key = r.nickname_key and p.status = 'active'
    where r.discord_id = p_discord_id and r.status = 'approved' and r.discord_confirmed_at is not null
    order by r.decided_at desc nulls last, r.created_at desc
    limit 1;
  if not found then return jsonb_build_object('code', 'not-linked'); end if;
  if public.portia_bot_confirmed_discord(person.nickname_key) is distinct from p_discord_id then return jsonb_build_object('code', 'not-linked'); end if;
  select * into request from public.portia_promo_requests
    where nickname_key = person.nickname_key and status in ('pending', 'claimed', 'assigned', 'awaiting-sheet-change')
    order by created_at desc limit 1;
  if not found then return jsonb_build_object('code', 'ok', 'nickname', person.nickname, 'status', 'none', 'tasks', '[]'::jsonb); end if;
  -- Review 2026-12-07 (L6): a task longer than 1000 characters is cut here and says so.
  select coalesce(jsonb_agg(case when length(ai.snapshot_text) > 1000 then left(ai.snapshot_text, 999) || '…' else ai.snapshot_text end order by ai.sort_order), '[]'::jsonb) into tasks
    from public.portia_promo_assignments assignment
    join public.portia_promo_assignment_items ai on ai.assignment_id = assignment.id
    where assignment.request_id = request.id and request.status = 'assigned';
  return jsonb_build_object('code', 'ok', 'nickname', person.nickname, 'status', request.status, 'targetTitleId', request.target_title_id, 'tasks', tasks);
end; $$;
revoke all on function public.portia_bot_tasks(text, bigint, text) from public, anon, authenticated;
grant execute on function public.portia_bot_tasks(text, bigint, text) to anon, authenticated;
