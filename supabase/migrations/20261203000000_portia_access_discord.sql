-- Owner 2026-12-03: «человеку нужно кидать свой Discord username/id в запросе доступа». The person gives their Discord with an access request; the
-- Portia bot asks THAT Discord account in a private message «это вы подали заявку с ником X?»; only a press of «Это я» links the account to the
-- request. A typed handle alone proves nothing (anyone can type someone else's), the press does: in a private message only its owner can press.
--
-- Depends on 20261130000000_portia_bot_bridge.sql (portia_bot_jobs, portia_bot_signed, the secret row 'bot'). Apply only to an isolated test
-- branch first (CLAUDE.md). No policies: every access goes through the functions below. The reviewed access submit function is not changed:
-- the site server signs a separate call right after a request is made.
-- Review 2026-12-03 (supabase-rls-reviewer, before pinning): M1 — a cap per handle, per «не я» and in all, so nobody can make the bot flood one
-- person with questions; L1 — the handle goes to the request of THIS device (token hash), not to any pending request of the nickname; L2 — the
-- answer names the question (the link job), the newest one only, and an older signed answer cannot undo a newer one; L3 — for a username the
-- presser's own current username must equal it; L5 — a withdrawn question is deleted, so it never looks like an answer of the bot.

-- a. What the request keeps: the handle the person typed and — once the owner of that Discord account pressed a button — the account id, which
-- answer it gave and the time of the signed answer applied (an older one is refused). A new handle clears the earlier answer.
alter table public.portia_access_requests add column if not exists discord text null;
alter table public.portia_access_requests add column if not exists discord_id text null;
alter table public.portia_access_requests add column if not exists discord_confirmed_at timestamptz null;
alter table public.portia_access_requests add column if not exists discord_denied_at timestamptz null;
alter table public.portia_access_requests add column if not exists discord_answer_issued_at bigint null;
alter table public.portia_access_requests drop constraint if exists portia_access_requests_discord_check;
alter table public.portia_access_requests add constraint portia_access_requests_discord_check
  check (discord is null or discord ~ '^([a-z0-9_.]{2,32}|[0-9]{17,20})$' and discord !~ '\.\.');
alter table public.portia_access_requests drop constraint if exists portia_access_requests_discord_id_check;
alter table public.portia_access_requests add constraint portia_access_requests_discord_id_check
  check (discord_id is null or discord_id ~ '^[0-9]{17,20}$');
alter table public.portia_access_requests drop constraint if exists portia_access_requests_discord_answer_check;
alter table public.portia_access_requests add constraint portia_access_requests_discord_answer_check
  check (
    not (discord_confirmed_at is not null and discord_denied_at is not null)
    and (discord_confirmed_at is null or discord_id is not null)
    and (discord is not null or (discord_id is null and discord_confirmed_at is null and discord_denied_at is null))
    and (discord is null or discord !~ '^[0-9]{17,20}$' or discord_id is null or discord_id = discord)
  );

-- b. A new kind of job for the bot: 'link' — ask the Discord account «это вы?».
alter table public.portia_bot_jobs drop constraint if exists portia_bot_jobs_kind_check;
alter table public.portia_bot_jobs add constraint portia_bot_jobs_kind_check check (kind in ('promote', 'notice', 'dm', 'link'));
create unique index if not exists portia_bot_jobs_one_open_link on public.portia_bot_jobs (request_id)
  where kind = 'link' and status in ('queued', 'claimed');
create index if not exists portia_bot_jobs_link_discord on public.portia_bot_jobs ((payload ->> 'discord'), created_at) where kind = 'link';

-- c. The handle of the pending request of THIS device (nickname key and token hash; signed through the site server right after the request is
-- made). The same handle again changes nothing; a different one clears the earlier answer and asks again. The question itself is capped (M1):
-- not twice an hour for one request, not twice an hour for one handle, not for a handle that answered «не я» within a day, and at most
-- 20 questions in 10 minutes in all. A capped handle is still stored — the leaders see it — only the bot does not write.
create or replace function public.portia_access_set_discord(p_nickname_key text, p_token_hash text, p_discord text, p_issued_at bigint, p_signature text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  normalized_key text := public.portia_access_nickname_key(p_nickname_key);
  request public.portia_access_requests%rowtype;
begin
  if normalized_key is null or normalized_key <> p_nickname_key then return jsonb_build_object('code', 'invalid'); end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then return jsonb_build_object('code', 'invalid'); end if;
  if p_discord is null or p_discord !~ '^([a-z0-9_.]{2,32}|[0-9]{17,20})$' or p_discord ~ '\.\.' then return jsonb_build_object('code', 'invalid'); end if;
  if not public.portia_bot_signed('discord', normalized_key || '|' || p_token_hash || '|' || p_discord, p_issued_at, p_signature) then
    return jsonb_build_object('code', 'unauthorized');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('access:nickname:' || normalized_key, 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('access:discord:' || p_discord, 0));
  select * into request from public.portia_access_requests
    where nickname_key = normalized_key and token_hash = p_token_hash and status = 'pending'
    order by created_at desc limit 1
    for update;
  if not found then return jsonb_build_object('code', 'not-found'); end if;
  if request.discord is not distinct from p_discord then return jsonb_build_object('code', 'unchanged'); end if;
  update public.portia_access_requests
    set discord = p_discord, discord_id = null, discord_confirmed_at = null, discord_denied_at = null, discord_answer_issued_at = null
    where id = request.id;
  -- The question about the old handle is withdrawn: a queued one was never seen and is deleted; a claimed one is left to the bot, and its answer is
  -- refused because it is no longer the newest question of the request.
  delete from public.portia_bot_jobs where kind = 'link' and request_id = request.id and status = 'queued';
  if exists (select 1 from public.portia_bot_jobs j where j.kind = 'link' and j.request_id = request.id and j.created_at > now() - interval '1 hour')
     or exists (select 1 from public.portia_bot_jobs j where j.kind = 'link' and j.payload ->> 'discord' = p_discord and j.created_at > now() - interval '1 hour')
     or exists (select 1 from public.portia_access_requests r where r.discord = p_discord and r.discord_denied_at > now() - interval '1 day') then
    return jsonb_build_object('code', 'stored-not-asked');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('bot:link', 0));
  if (select count(*) from public.portia_bot_jobs where kind = 'link' and created_at > now() - interval '10 minutes') >= 20 then
    return jsonb_build_object('code', 'stored-not-asked');
  end if;
  insert into public.portia_bot_jobs (kind, payload, request_id)
  values ('link', jsonb_build_object('requestId', request.id, 'nickname', request.nickname, 'discord', p_discord), request.id);
  return jsonb_build_object('code', 'queued');
end; $$;
revoke all on function public.portia_access_set_discord(text, text, text, bigint, text) from public, anon, authenticated;
grant execute on function public.portia_access_set_discord(text, text, text, bigint, text) to anon, authenticated;

-- d. The answer to one question (the link job; signed through the site server after the bot's token). It counts only when the question is the
-- newest one of its request, was finished by the bot (the private message was sent), still names the request's handle, and the request is
-- pending or approved. For a username the presser's current username must be that username; for an id, the presser's id. A signed answer older
-- than the one applied is refused, so a replay cannot undo a later press.
create or replace function public.portia_access_discord_answer(p_job_id uuid, p_discord_id text, p_username text, p_confirmed boolean, p_issued_at bigint, p_signature text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  job public.portia_bot_jobs%rowtype;
  request public.portia_access_requests%rowtype;
begin
  if p_job_id is null or p_confirmed is null or p_discord_id is null or p_discord_id !~ '^[0-9]{17,20}$' then return jsonb_build_object('code', 'invalid'); end if;
  if p_username is null or p_username !~ '^[a-z0-9_.]{2,32}$' then return jsonb_build_object('code', 'invalid'); end if;
  if not public.portia_bot_signed('discord-answer', p_job_id::text || '|' || p_discord_id || '|' || p_username || '|' || p_confirmed::text, p_issued_at, p_signature) then
    return jsonb_build_object('code', 'unauthorized');
  end if;
  select * into job from public.portia_bot_jobs where id = p_job_id and kind = 'link';
  if not found or job.status <> 'done' or job.request_id is null then return jsonb_build_object('code', 'stale'); end if;
  select * into request from public.portia_access_requests where id = job.request_id for update;
  if not found or request.discord is null or request.status not in ('pending', 'approved') then return jsonb_build_object('code', 'stale'); end if;
  if job.payload ->> 'discord' is distinct from request.discord then return jsonb_build_object('code', 'stale'); end if;
  if exists (select 1 from public.portia_bot_jobs j where j.kind = 'link' and j.request_id = request.id and j.created_at > job.created_at) then
    return jsonb_build_object('code', 'stale');
  end if;
  if request.discord ~ '^[0-9]{17,20}$' then
    if request.discord <> p_discord_id then return jsonb_build_object('code', 'other-account'); end if;
  elsif request.discord <> p_username then
    return jsonb_build_object('code', 'other-account');
  end if;
  if request.discord_answer_issued_at is not null and p_issued_at <= request.discord_answer_issued_at then return jsonb_build_object('code', 'stale'); end if;
  if p_confirmed then
    update public.portia_access_requests
      set discord_id = p_discord_id, discord_confirmed_at = now(), discord_denied_at = null, discord_answer_issued_at = p_issued_at
      where id = request.id;
    return jsonb_build_object('code', 'confirmed', 'nickname', request.nickname, 'discord', request.discord);
  end if;
  update public.portia_access_requests
    set discord_id = null, discord_confirmed_at = null, discord_denied_at = now(), discord_answer_issued_at = p_issued_at
    where id = request.id;
  return jsonb_build_object('code', 'denied', 'nickname', request.nickname, 'discord', request.discord);
end; $$;
revoke all on function public.portia_access_discord_answer(uuid, text, text, boolean, bigint, text) from public, anon, authenticated;
grant execute on function public.portia_access_discord_answer(uuid, text, text, boolean, bigint, text) to anon, authenticated;
