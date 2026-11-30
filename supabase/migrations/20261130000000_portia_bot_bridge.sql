-- Owner 2026-11-30: the site and the Portia Discord bot work together.
--   * «ПОВЫСИТЬ» on an accepted promotion request puts a job in a queue; the bot takes it and does what /повысить does (sheet, Discord roles), then
--     writes the result back. The bot sits behind NAT, so it asks the site; the site server signs each call to the database (HMAC, the secret row
--     'bot' of portia_access_secrets, inserted by the owner at apply time — never by this migration), as access requests are signed (RLS21-01).
--   * Notices of new access requests and promotion requests go to a Discord channel; the owner turns them (and the private messages to participants)
--     on and off on the site.
--   * A person admitted «из таблицы» who has vanished from the sheet entirely loses access automatically: the site server, which reads the sheet,
--     asks this database (signed) to revoke exactly that one person.
-- Apply only to an isolated test branch first (CLAUDE.md). No policies: every access goes through the functions below.

-- a. The secret row 'bot' becomes allowed.
alter table public.portia_access_secrets drop constraint if exists portia_access_secrets_name_check;
alter table public.portia_access_secrets add constraint portia_access_secrets_name_check check (name in ('submit', 'bot'));

-- b. The queue of jobs for the bot.
create table if not exists public.portia_bot_jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('promote', 'notice', 'dm')),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 4096),
  status text not null default 'queued' check (status in ('queued', 'claimed', 'done', 'failed')),
  result jsonb check (result is null or (jsonb_typeof(result) = 'object' and pg_column_size(result) <= 4096)),
  attempts smallint not null default 0 check (attempts between 0 and 10),
  request_id uuid null,
  created_by uuid null,
  created_at timestamptz not null default now(),
  claimed_at timestamptz null,
  finished_at timestamptz null
);
create index if not exists portia_bot_jobs_open on public.portia_bot_jobs (status, created_at);
-- One open promotion job per request: a second press of «ПОВЫСИТЬ» does not queue the same promotion twice.
create unique index if not exists portia_bot_jobs_one_open_promotion on public.portia_bot_jobs (request_id)
  where kind = 'promote' and status in ('queued', 'claimed');
alter table public.portia_bot_jobs enable row level security;
revoke all on table public.portia_bot_jobs from public, anon, authenticated;

-- c. The owner's switches (one row).
create table if not exists public.portia_bot_settings (
  id text primary key default 'main' check (id = 'main'),
  notify_access boolean not null default true,
  notify_promotion boolean not null default true,
  dm_participants boolean not null default true,
  updated_by uuid null,
  updated_at timestamptz not null default now()
);
insert into public.portia_bot_settings (id) values ('main') on conflict (id) do nothing;
alter table public.portia_bot_settings enable row level security;
revoke all on table public.portia_bot_settings from public, anon, authenticated;

-- d. The journal may record an automatic revocation (actor: the zero uuid, «система»).
alter table public.portia_access_journal drop constraint if exists portia_access_journal_event_type_check;
alter table public.portia_access_journal add constraint portia_access_journal_event_type_check
  check (event_type in ('approve', 'reject', 'level-change', 'revoke', 'cooldown-clear', 'auto-revoke'));

-- e. The signature check of the bot channel: HMAC-SHA256 over 'bot-v1|<action>|<body>|<issued_at>' with the secret 'bot', five minutes of grace.
create or replace function public.portia_bot_signed(p_action text, p_body text, p_issued_at bigint, p_signature text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  signing_secret text;
  now_epoch bigint := floor(extract(epoch from now()))::bigint;
  expected text;
begin
  select s.secret into signing_secret from public.portia_access_secrets s where s.name = 'bot';
  if signing_secret is null or length(signing_secret) < 32 or p_action is null or p_body is null
    or p_issued_at is null or p_signature is null or p_signature !~ '^[0-9a-f]{64}$'
    or p_issued_at < now_epoch - 300 or p_issued_at > now_epoch + 60 then
    return false;
  end if;
  expected := encode(extensions.hmac('bot-v1|' || p_action || '|' || p_body || '|' || p_issued_at::text, signing_secret, 'sha256'), 'hex');
  return extensions.digest(p_signature, 'sha256') = extensions.digest(expected, 'sha256');
end; $$;
revoke all on function public.portia_bot_signed(text, text, bigint, text) from public, anon, authenticated;

-- f. «ПОВЫСИТЬ»: a reviewer of «Повышение» (the same grant as the queue) queues the promotion of a request whose tasks were accepted. The nickname
-- and the titles come from the request row, never from the caller.
create or replace function public.portia_bot_enqueue_promote(p_request_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  request public.portia_promo_requests%rowtype;
begin
  if not public.portia_has_tab_grant('promo') then raise exception 'forbidden'; end if;
  select * into request from public.portia_promo_requests where id = p_request_id for update;
  if not found then return jsonb_build_object('code', 'not-found'); end if;
  if request.status <> 'awaiting-sheet-change' then return jsonb_build_object('code', 'not-ready'); end if;
  -- Review 2026-11-30 (M3): as every other reviewer action, only the reviewer of this request (or the owner).
  if request.reviewer_id is distinct from auth.uid() and not public.portia_is_owner() then raise exception 'forbidden'; end if;
  if exists (select 1 from public.portia_bot_jobs j where j.request_id = request.id and j.kind = 'promote' and j.status in ('queued', 'claimed')) then
    return jsonb_build_object('code', 'already-queued');
  end if;
  -- Review 2026-11-30 (H1c): a request the bot promoted once is never promoted again (the sheet then moves it on).
  if exists (select 1 from public.portia_bot_jobs j where j.request_id = request.id and j.kind = 'promote' and j.status = 'done') then
    return jsonb_build_object('code', 'already-done');
  end if;
  insert into public.portia_bot_jobs (kind, payload, request_id, created_by)
  values ('promote', jsonb_build_object('nickname', request.nickname, 'titleId', request.title_id, 'targetTitleId', request.target_title_id), request.id, auth.uid());
  return jsonb_build_object('code', 'queued');
end; $$;
revoke all on function public.portia_bot_enqueue_promote(uuid) from public, anon, authenticated;
grant execute on function public.portia_bot_enqueue_promote(uuid) to authenticated;

-- g. The promotion jobs of the requests a reviewer sees (the last one per request), for «ПОВЫШАЕТСЯ…», «ПОВЫШЕН», «ОШИБКА БОТА».
create or replace function public.portia_bot_promotion_jobs()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.portia_has_tab_grant('promo') then raise exception 'forbidden'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('requestId', j.request_id, 'status', j.status, 'result', j.result, 'createdAt', j.created_at, 'finishedAt', j.finished_at))
    from (
      select distinct on (request_id) * from public.portia_bot_jobs
      where kind = 'promote' and request_id is not null and created_at > now() - interval '30 days'
      order by request_id, created_at desc
    ) j
  ), '[]'::jsonb);
end; $$;
revoke all on function public.portia_bot_promotion_jobs() from public, anon, authenticated;
grant execute on function public.portia_bot_promotion_jobs() to authenticated;

-- h. The owner's switches: anyone with the promotion or users grant reads them, only the owner changes them.
create or replace function public.portia_bot_settings_get()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare settings public.portia_bot_settings%rowtype;
begin
  if not (public.portia_is_owner() or public.portia_has_tab_grant('promo') or public.portia_can_edit_tab('users')) then raise exception 'forbidden'; end if;
  select * into settings from public.portia_bot_settings where id = 'main';
  return jsonb_build_object('notifyAccess', coalesce(settings.notify_access, true), 'notifyPromotion', coalesce(settings.notify_promotion, true),
    'dmParticipants', coalesce(settings.dm_participants, true), 'updatedAt', settings.updated_at,
    'queued', (select count(*) from public.portia_bot_jobs where status = 'queued'),
    'lastFinishedAt', (select max(finished_at) from public.portia_bot_jobs));
end; $$;
revoke all on function public.portia_bot_settings_get() from public, anon, authenticated;
grant execute on function public.portia_bot_settings_get() to authenticated;

create or replace function public.portia_bot_settings_set(p_notify_access boolean, p_notify_promotion boolean, p_dm_participants boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.portia_is_owner() then raise exception 'forbidden'; end if;
  if p_notify_access is null or p_notify_promotion is null or p_dm_participants is null then return jsonb_build_object('code', 'invalid'); end if;
  insert into public.portia_bot_settings (id, notify_access, notify_promotion, dm_participants, updated_by, updated_at)
  values ('main', p_notify_access, p_notify_promotion, p_dm_participants, auth.uid(), now())
  on conflict (id) do update set notify_access = excluded.notify_access, notify_promotion = excluded.notify_promotion,
    dm_participants = excluded.dm_participants, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  return jsonb_build_object('code', 'updated');
end; $$;
revoke all on function public.portia_bot_settings_set(boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.portia_bot_settings_set(boolean, boolean, boolean) to authenticated;

-- i. A notice from the site server (signed): a new access request or promotion request. Dropped when its switch is off; a flood is capped.
create or replace function public.portia_bot_notice(p_topic text, p_nickname text, p_detail text, p_issued_at bigint, p_signature text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare settings public.portia_bot_settings%rowtype;
begin
  if p_topic is null or p_topic not in ('access-request', 'editor-request', 'promotion-request') then return jsonb_build_object('code', 'invalid'); end if;
  if p_nickname is null or length(p_nickname) not between 1 and 64 or p_detail is null or length(p_detail) > 200 then return jsonb_build_object('code', 'invalid'); end if;
  if not public.portia_bot_signed('notice', p_topic || '|' || p_nickname || '|' || p_detail, p_issued_at, p_signature) then return jsonb_build_object('code', 'unauthorized'); end if;
  select * into settings from public.portia_bot_settings where id = 'main';
  if (p_topic = 'promotion-request' and not coalesce(settings.notify_promotion, true))
    or (p_topic <> 'promotion-request' and not coalesce(settings.notify_access, true)) then
    return jsonb_build_object('code', 'off');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('bot:notice:' || p_topic, 0));
  if (select count(*) from public.portia_bot_jobs where kind = 'notice' and payload ->> 'topic' = p_topic and created_at > now() - interval '1 minute') >= 20 then
    return jsonb_build_object('code', 'throttled');
  end if;
  insert into public.portia_bot_jobs (kind, payload) values ('notice', jsonb_build_object('topic', p_topic, 'nickname', p_nickname, 'detail', p_detail));
  return jsonb_build_object('code', 'queued');
end; $$;
revoke all on function public.portia_bot_notice(text, text, text, bigint, text) from public, anon, authenticated;
grant execute on function public.portia_bot_notice(text, text, text, bigint, text) to anon, authenticated;

-- j. The bot takes up to ten jobs (signed through the site server). A job claimed more than five minutes ago and not finished is given again, at
-- most five times. The answer carries the switch of private messages.
create or replace function public.portia_bot_claim(p_issued_at bigint, p_signature text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  settings public.portia_bot_settings%rowtype;
  taken jsonb;
begin
  if not public.portia_bot_signed('claim', '', p_issued_at, p_signature) then return jsonb_build_object('code', 'unauthorized'); end if;
  -- Review 2026-11-30 (H1b): a promotion the bot took and did not answer is never given again (it may have been done): it fails and asks a human.
  update public.portia_bot_jobs set status = 'failed', finished_at = now(), result = jsonb_build_object('error', 'Бот не ответил — проверьте звание в таблице.')
    where status = 'claimed' and claimed_at < now() - interval '5 minutes' and (kind = 'promote' or attempts >= 5);
  update public.portia_bot_jobs set status = 'queued'
    where status = 'claimed' and claimed_at < now() - interval '5 minutes' and kind <> 'promote';
  -- Old finished jobs are kept 30 days.
  delete from public.portia_bot_jobs where status in ('done', 'failed') and finished_at < now() - interval '30 days';
  -- Review 2026-11-30 (H1a): only the rows this very call claimed are returned.
  with picked as (
    select id from public.portia_bot_jobs where status = 'queued' order by created_at limit 10 for update skip locked
  ), claimed as (
    update public.portia_bot_jobs j set status = 'claimed', claimed_at = now(), attempts = j.attempts + 1
      from picked where j.id = picked.id
      returning j.id, j.kind, j.payload, j.created_at
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'payload', payload) order by created_at), '[]'::jsonb) into taken from claimed;
  select * into settings from public.portia_bot_settings where id = 'main';
  return jsonb_build_object('code', 'ok', 'jobs', taken, 'dmParticipants', coalesce(settings.dm_participants, true));
end; $$;
revoke all on function public.portia_bot_claim(bigint, text) from public, anon, authenticated;
grant execute on function public.portia_bot_claim(bigint, text) to anon, authenticated;

-- k. The bot's answer for one job (signed through the site server). The result travels as the exact JSON text that was signed.
create or replace function public.portia_bot_finish(p_job_id uuid, p_ok boolean, p_result text, p_issued_at bigint, p_signature text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare parsed jsonb;
begin
  if p_job_id is null or p_ok is null or p_result is null or length(p_result) > 4000 then return jsonb_build_object('code', 'invalid'); end if;
  if not public.portia_bot_signed('finish', p_job_id::text || '|' || p_ok::text || '|' || p_result, p_issued_at, p_signature) then
    return jsonb_build_object('code', 'unauthorized');
  end if;
  begin parsed := p_result::jsonb; exception when others then return jsonb_build_object('code', 'invalid'); end;
  if jsonb_typeof(parsed) <> 'object' or pg_column_size(parsed) > 4096 then return jsonb_build_object('code', 'invalid'); end if;
  update public.portia_bot_jobs set status = case when p_ok then 'done' else 'failed' end, result = parsed, finished_at = now()
    where id = p_job_id and status = 'claimed';
  return jsonb_build_object('code', case when found then 'updated' else 'not-claimed' end);
end; $$;
revoke all on function public.portia_bot_finish(uuid, boolean, text, bigint, text) from public, anon, authenticated;
grant execute on function public.portia_bot_finish(uuid, boolean, text, bigint, text) to anon, authenticated;

-- l0. The watch of people admitted from the sheet and seen missing from it (review 2026-11-30, M2).
create table if not exists public.portia_access_sheet_missing (
  nickname_key text primary key check (length(nickname_key) between 1 and 64),
  first_missing_at timestamptz not null default now(),
  last_missing_at timestamptz not null default now()
);
alter table public.portia_access_sheet_missing enable row level security;
revoke all on table public.portia_access_sheet_missing from public, anon, authenticated;

-- l. Automatic revocation (signed through the site server, which read the sheet): only an active person admitted «из таблицы»; the
-- request rows follow as in portia_access_revoke; the journal says 'auto-revoke' with the zero uuid as the actor.
create or replace function public.portia_access_auto_revoke(p_nickname_key text, p_issued_at bigint, p_signature text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  normalized_key text := public.portia_access_nickname_key(p_nickname_key);
  person public.portia_access_people%rowtype;
begin
  if normalized_key is null or normalized_key <> p_nickname_key then return jsonb_build_object('code', 'invalid'); end if;
  if not public.portia_bot_signed('auto-revoke', normalized_key, p_issued_at, p_signature) then return jsonb_build_object('code', 'unauthorized'); end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('access:nickname:' || normalized_key, 0));
  select * into person from public.portia_access_people where nickname_key = normalized_key for update;
  if not found then return jsonb_build_object('code', 'not-found'); end if;
  if person.status <> 'active' then return jsonb_build_object('code', 'not-active'); end if;
  if person.origin <> 'sheet' then return jsonb_build_object('code', 'not-sheet'); end if;
  -- Review 2026-11-30 (M2): seen missing for the first time, or after a gap of an hour — the watch starts again; revoked only after 30 minutes.
  insert into public.portia_access_sheet_missing as m (nickname_key) values (normalized_key)
  on conflict (nickname_key) do update set
    first_missing_at = case when m.last_missing_at < now() - interval '1 hour' then now() else m.first_missing_at end,
    last_missing_at = now();
  if (select first_missing_at from public.portia_access_sheet_missing where nickname_key = normalized_key) > now() - interval '30 minutes' then
    return jsonb_build_object('code', 'watching');
  end if;
  delete from public.portia_access_sheet_missing where nickname_key = normalized_key;
  update public.portia_access_people set status = 'revoked', updated_at = now(), updated_by = '00000000-0000-0000-0000-000000000000' where id = person.id;
  update public.portia_access_requests set status = 'revoked', decided_at = now() where person_id = person.id and status = 'approved';
  insert into public.portia_access_journal (event_type, actor_id, nickname_key, person_id, details)
  values ('auto-revoke', '00000000-0000-0000-0000-000000000000', person.nickname_key, person.id, jsonb_build_object('level', person.level, 'reason', 'sheet-missing'));
  return jsonb_build_object('code', 'revoked');
end; $$;
revoke all on function public.portia_access_auto_revoke(text, bigint, text) from public, anon, authenticated;
grant execute on function public.portia_access_auto_revoke(text, bigint, text) to anon, authenticated;

-- m. A person admitted from the sheet was seen in it: the watch of m. ends (signed through the site server).
create or replace function public.portia_access_sheet_seen(p_nickname_key text, p_issued_at bigint, p_signature text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_nickname_key is null or length(p_nickname_key) not between 1 and 64 then return jsonb_build_object('code', 'invalid'); end if;
  if not public.portia_bot_signed('sheet-seen', p_nickname_key, p_issued_at, p_signature) then return jsonb_build_object('code', 'unauthorized'); end if;
  delete from public.portia_access_sheet_missing where nickname_key = p_nickname_key;
  return jsonb_build_object('code', 'cleared');
end; $$;
revoke all on function public.portia_access_sheet_seen(text, bigint, text) from public, anon, authenticated;
grant execute on function public.portia_access_sheet_seen(text, bigint, text) to anon, authenticated;
