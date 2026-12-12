-- Fixed-window rate limits, slug/link validation, and schema convergence.
--
-- This is the one migration to run on the existing database, whatever state
-- it is in (tables created by hand, some or all earlier migrations applied),
-- and it is safe to re-run. It also defines the complete final schema, so
-- it works on an empty Supabase database too; the documented empty-database
-- path nevertheless replays the full sequence in filename order (see
-- supabase/HARDENING.md), which ends here. Do NOT re-run the earlier
-- migrations after this one: 20260214 fails on its unguarded constraints,
-- and 20260823/20260903 would revert the functions and grants below.
--
-- What changes, and why:
--
-- 1) Rate-limit windows actually reset. The old take_rate_limit updated
--    last_seen on every attempt, accepted or rejected, and measured the
--    window from last_seen, so a client who kept trying never left the
--    window (a daily visitor could be suppressed indefinitely; guestbook
--    retries extended their own cooldown). Rows now carry window_start,
--    set only when a window opens; rejected attempts change nothing at
--    all, neither window_start, last_seen, nor hits.
-- 2) increment_page_view only accepts slugs shaped like this site's real
--    slugs, instead of creating a row for any string up to 240 characters.
-- 3) The guestbook link filter covers bare domains, www., other schemes,
--    IP URLs, markup and common obfuscations, not just http(s)://.
-- 4) Tables, constraints, indexes, RLS policies and grants converge to a
--    known state idempotently. In particular every existing policy on the
--    three tables is dropped and only the read policies below are created,
--    and table/function privileges are revoked before being re-granted, so
--    an unknown permissive policy or grant left over from dashboard setup
--    does not survive. If a custom policy on these tables was added on
--    purpose, this migration removes it; check first (HARDENING.md).
--
-- Data is preserved: no table is dropped, no row is deleted or rewritten
-- except backfilling request_limits.window_start from last_seen. Check
-- constraints are added NOT VALID when missing, so legacy rows that predate
-- the limits do not abort the migration while new and updated rows are
-- still checked. RPC signatures and return values are unchanged:
-- increment_page_view(text) returns integer, submit_guestbook_message
-- (text, text, text default '') returns void.
--
-- Run as the database owner (the Supabase SQL editor's postgres role).
-- The anon/authenticated roles are Supabase's; plain PostgreSQL needs them
-- created first.

begin;

-- 1) Tables. No-ops where they already exist; definitions match the
--    20260213 baseline so both bootstrap paths land on the same schema.
create table if not exists public.page_views (
  slug text not null,
  view_count integer not null default 0
);

create table if not exists public.guestbook_messages (
  id bigint generated always as identity primary key,
  name text not null,
  message text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.request_limits (
  bucket text not null,
  client_id text not null,
  window_start timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  hits integer not null default 1,
  primary key (bucket, client_id)
);

-- Fixed-window column for databases created by 20260214. Existing rows keep
-- their hit counts; their window is taken to have started at last_seen, so
-- a client mid-window stays limited for at most one window from its last
-- attempt under the old rules, and is then free regardless of retries.
alter table public.request_limits
  add column if not exists window_start timestamptz;
update public.request_limits
  set window_start = last_seen
  where window_start is null;
alter table public.request_limits
  alter column window_start set default now(),
  alter column window_start set not null;

-- 2) Constraints, guarded so re-runs and partially migrated databases work.
--    Lengths are PostgreSQL char_length: Unicode code points, not bytes,
--    not UTF-16 code units (JavaScript .length / maxlength), and not
--    grapheme clusters. An astral emoji is 1 here but 2 in the browser; a
--    combining or ZWJ sequence counts as its several code points.
do $$
begin
  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.page_views'::regclass
                   and conname = 'page_views_slug_not_empty') then
    alter table public.page_views
      add constraint page_views_slug_not_empty
      check (length(trim(slug)) > 0) not valid;
  end if;

  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.guestbook_messages'::regclass
                   and conname = 'guestbook_name_length') then
    alter table public.guestbook_messages
      add constraint guestbook_name_length
      check (char_length(name) between 1 and 50) not valid;
  end if;

  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.guestbook_messages'::regclass
                   and conname = 'guestbook_message_length') then
    alter table public.guestbook_messages
      add constraint guestbook_message_length
      check (char_length(message) between 2 and 500) not valid;
  end if;
end;
$$;

-- The unique index cannot be NOT VALID. Fail with an explanation rather
-- than a bare index error if hand-created data has duplicate slugs; merging
-- counts is a human decision, not something to do silently here.
do $$
begin
  if exists (select 1 from public.page_views
             group by slug having count(*) > 1) then
    raise exception 'page_views has duplicate slugs; merge them manually, then re-run this migration';
  end if;
end;
$$;

create unique index if not exists page_views_slug_key
  on public.page_views (slug);
create index if not exists guestbook_messages_created_at_idx
  on public.guestbook_messages (created_at desc);
create index if not exists request_limits_window_start_idx
  on public.request_limits (window_start);

-- 3) Internal helpers. None of these is callable by anon/authenticated
--    (section 6); the browser reaches only the two RPCs in section 4.

-- Unchanged from 20260214: coarse client identity from the forwarded IP
-- plus a truncated user agent, hashed. Rotating either evades the limit;
-- that is accepted for a public counter (see HARDENING.md).
create or replace function public.extract_client_id()
returns text
language plpgsql
stable
as $$
declare
  headers jsonb;
  forwarded_for text;
  user_agent text;
  ip text;
begin
  headers := coalesce(current_setting('request.headers', true), '{}')::jsonb;
  forwarded_for := coalesce(headers ->> 'x-forwarded-for', '');
  user_agent := coalesce(headers ->> 'user-agent', '');
  ip := split_part(forwarded_for, ',', 1);
  ip := trim(ip);
  if ip = '' then
    ip := 'unknown-ip';
  end if;
  return md5(ip || '|' || left(user_agent, 160));
end;
$$;

-- Fixed window, opened by the first accepted hit and never moved by later
-- ones: hits 2..p_max_hits inside the window are accepted without touching
-- window_start, and a rejected attempt updates no column, so retrying can
-- neither extend the window nor inflate hits. The window is an interval
-- from that first hit (24 hours for the counter), not a calendar day, as
-- before. Concurrency: an advisory transaction lock serializes callers for
-- the same (bucket, client) -- different clients never wait on each other --
-- and the single INSERT .. ON CONFLICT .. WHERE statement then either
-- opens, increments, or leaves the row untouched, returning a row only
-- when the hit was accepted. Callers that raise on rejection (guestbook)
-- roll back their whole transaction, so a submission refused by the hourly
-- cap does not consume the 30-second bucket either.
create or replace function public.take_rate_limit(
  p_bucket text,
  p_window interval,
  p_max_hits integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_client_id text;
  v_now timestamptz := now();
  v_hits integer;
begin
  if coalesce(p_bucket, '') = ''
     or p_window is null or p_window <= interval '0'
     or p_max_hits is null or p_max_hits < 1 then
    raise exception 'invalid rate limit';
  end if;

  v_client_id := public.extract_client_id();
  perform pg_advisory_xact_lock(
    hashtextextended(p_bucket || ':' || v_client_id, 0));

  insert into public.request_limits as rl
    (bucket, client_id, window_start, last_seen, hits)
  values (p_bucket, v_client_id, v_now, v_now, 1)
  on conflict (bucket, client_id) do update set
    window_start = case
      when rl.window_start <= v_now - p_window then v_now
      else rl.window_start
    end,
    hits = case
      when rl.window_start <= v_now - p_window then 1
      else rl.hits + 1
    end,
    last_seen = v_now
  where rl.window_start <= v_now - p_window
     or rl.hits < p_max_hits
  returning rl.hits into v_hits;

  return v_hits is not null;
end;
$$;

-- Stale buckets are harmless (an expired row is reused in place) but grow
-- with the number of distinct clients ever seen. This is the cleanup the
-- old checklist asked for; run it by hand or from pg_cron (HARDENING.md).
-- It is deliberately not called from the request path: a bulk delete there
-- would lock rows other requests are upserting. Retention must stay well
-- above the longest window (1 day), or cleanup itself would reset limits.
create or replace function public.cleanup_request_limits(
  p_retention interval default interval '7 days'
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer;
begin
  if p_retention is null or p_retention < interval '2 days' then
    raise exception 'retention must be at least 2 days';
  end if;
  delete from public.request_limits
  where window_start < now() - p_retention;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

-- Guestbook link detection. Cheap spam filtering, not a security boundary:
-- messages are rendered as escaped text, so the aim is only to keep obvious
-- link drops out without rejecting normal Chinese, English or mathematics.
-- The probe copy is NFKC-normalized (full-width ｈｔｔｐ：／／ and ｗｗｗ． become
-- ASCII), lower-cased, stripped of zero-width characters, and has 。 and
-- [dot]/(dot)/{dot} folded to a plain dot. Deliberately NOT matched: a
-- spaced "example dot com" or "example . com" (matching those also kills
-- "the dot com bubble" and ordinary sentences), decimals and versions
-- (3.14, 1.2.3), file names whose extension is not a TLD (paper.pdf,
-- main.py, node.js), abbreviations (e.g., U.S.), "data:" and set/function
-- notation. A bare domain needs a tight dot and a listed TLD, so an email
-- address at such a domain is rejected along with the domain.
create or replace function public.guestbook_text_has_link(p_text text)
returns boolean
language plpgsql
stable
as $$
declare
  v text;
begin
  v := lower(normalize(coalesce(p_text, ''), NFKC));
  v := translate(v, '。', '.');
  v := regexp_replace(v, U&'[\200B\200C\200D\2060\FEFF\00AD]', '', 'g');
  v := regexp_replace(v, '[[:space:]]*(\[dot\]|\(dot\)|\{dot\})[[:space:]]*', '.', 'g');

  return
    -- Any scheme://, plus the schemes worth catching without slashes.
    v ~ '[a-z][a-z0-9+.-]*[[:space:]]*://'
    or v ~ '(^|[^a-z])(https?|hxxps?|mailto)[[:space:]]*:'
    or v ~ '(^|[^a-z])(javascript|vbscript):[^[:space:]]'
    -- www. (space before the dot allowed), BBCode, and href= (which covers
    -- a useful HTML anchor without matching the mathematics <a> or <a, b>).
    or v ~ '(^|[^a-z0-9])www[[:space:]]*\.'
    or v ~ '\[url(\]|=)'
    or v ~ 'href[[:space:]]*='
    -- Bare domain: tight dot, common or spam-prone TLD, TLD not continued
    -- by more label characters (so "ai. computer" and "x.community" pass).
    or v ~ ('(^|[^a-z0-9-])[a-z0-9]([a-z0-9-]*[a-z0-9])?\.('
            || 'com|cn|net|org|edu|gov|io|ai|co|me|tv|cc|uk|tw|hk|jp|kr|ru'
            || '|xyz|top|info|biz|online|site|vip|link|click|shop|store|pro'
            || '|live|fun|icu|wang|dev|app|tech|wiki|bet|win|stream|download'
            || '|club|blog)([^a-z0-9-]|$)')
    -- Shorteners whose TLD is not in the list above.
    or v ~ '(^|[^a-z0-9-])(bit\.ly|discord\.gg|goo\.gl|rb\.gy|amzn\.to)([^a-z0-9-]|$)'
    -- IP-literal URL: address plus port or path, so a bare 1.2.3.4 in
    -- prose or a version number is not enough.
    or v ~ '(^|[^0-9.])([0-9]{1,3}\.){3}[0-9]{1,3}[[:space:]]*[:/]';
end;
$$;

-- 4) Browser-facing RPCs. Signatures unchanged.

-- The return type changed once already (void in 20260214, integer in
-- 20260823), so drop first to converge databases in either state; the
-- transaction means callers never observe it missing.
drop function if exists public.increment_page_view(text);

create function public.increment_page_view(page_slug text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slug text;
  v_ok boolean;
  v_count integer := 0;
begin
  v_slug := trim(coalesce(page_slug, ''));

  -- The slugs this site actually sends (assets/js/visitor-counter.js) are
  -- 'site-total' from the footer badge and window.location.pathname for a
  -- post counter, e.g. /posts/2026-12-08-strong-rsi.html, or the same path
  -- without .html. The pattern allows exactly that shape, generalized one
  -- step: site-total, or a lower-case path of at most two segments made of
  -- [a-z0-9_-], optionally ending in .html or a directory slash (/, /posts/).
  -- Future posts and top-level pages named like the current ones need no
  -- migration; an upper-case, non-ASCII, query-string or deeper path is
  -- rejected, as is arbitrary junk. This bounds the shape of rows an
  -- anonymous caller can create, not their number: /posts/invented still
  -- passes, and only an allowlist updated per post could stop that.
  -- Validation is in the RPC, not a table constraint, so any legacy row
  -- outside the pattern is preserved and still readable.
  if char_length(v_slug) > 240
     or not (v_slug = 'site-total'
             or v_slug ~ '^/(?:[a-z0-9][a-z0-9_-]*/)?(?:[a-z0-9][a-z0-9_-]*(?:\.html)?)?$') then
    raise exception 'invalid page_slug';
  end if;

  -- 1 increment per slug/client per fixed 24-hour window.
  v_ok := public.take_rate_limit('view:' || v_slug, interval '1 day', 1);
  if v_ok then
    insert into public.page_views (slug, view_count)
    values (v_slug, 1)
    on conflict (slug)
    do update set view_count = public.page_views.view_count + 1
    returning view_count into v_count;
  else
    -- Already counted for this client in this window; report the total.
    select view_count into v_count
    from public.page_views
    where slug = v_slug;
    if not found then
      v_count := 0;
    end if;
  end if;

  return v_count;
end;
$$;

create or replace function public.submit_guestbook_message(
  p_name text,
  p_message text,
  p_honeypot text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_message text;
  v_ok boolean;
begin
  -- Honey pot is expected to stay empty.
  if coalesce(trim(p_honeypot), '') <> '' then
    raise exception 'blocked';
  end if;

  -- Server limits, in Unicode code points after trimming (char_length;
  -- see section 2): name 1..50, silently truncated to 50 and defaulted to
  -- 'Anonymous' when empty, as before; message 2..500, rejected outside
  -- that range. The frontend counts code points the same way (maxlength
  -- and JavaScript .length would count UTF-16 code units instead).
  v_name := left(trim(coalesce(p_name, 'Anonymous')), 50);
  if v_name = '' then
    v_name := 'Anonymous';
  end if;

  v_message := trim(coalesce(p_message, ''));
  if char_length(v_message) < 2 or char_length(v_message) > 500 then
    raise exception 'invalid message length';
  end if;

  -- No links in the message, and none smuggled in as the display name.
  if public.guestbook_text_has_link(v_message)
     or public.guestbook_text_has_link(v_name) then
    raise exception 'links are not allowed';
  end if;

  -- Fixed windows: 1 submission per 30 seconds, 8 per hour, per client.
  -- Raising rolls the transaction back, so a refused submission consumes
  -- neither bucket.
  v_ok := public.take_rate_limit('guestbook:30s', interval '30 seconds', 1);
  if not v_ok then
    raise exception 'rate limited';
  end if;
  v_ok := public.take_rate_limit('guestbook:1h', interval '1 hour', 8);
  if not v_ok then
    raise exception 'hourly limit reached';
  end if;

  insert into public.guestbook_messages (name, message)
  values (v_name, v_message);
end;
$$;

-- 5) RLS. Drop every policy on the three tables, known or not, then create
--    only public reads. With RLS enabled and no write policy, direct
--    INSERT/UPDATE/DELETE by anon/authenticated is denied by default; the
--    old explicit "using (false)" policies added nothing. request_limits
--    gets no policy at all. The SECURITY DEFINER RPCs run as the table
--    owner and are not subject to RLS (it is enabled, not forced).
alter table public.page_views enable row level security;
alter table public.guestbook_messages enable row level security;
alter table public.request_limits enable row level security;

do $$
declare
  r record;
begin
  for r in select policyname, tablename from pg_policies
           where schemaname = 'public'
             and tablename in ('page_views', 'guestbook_messages', 'request_limits')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end;
$$;

create policy page_views_read_anon
  on public.page_views
  for select
  to anon, authenticated
  using (true);

create policy guestbook_read_anon
  on public.guestbook_messages
  for select
  to anon, authenticated
  using (true);

-- 6) Privileges, revoked before re-granting so dashboard-era grants (and
--    PostgreSQL's default EXECUTE to PUBLIC on new functions, which
--    20260903 left in place for the RPCs) do not survive. Clients may read
--    the two public tables and call the two RPCs, nothing else.
revoke all on public.page_views, public.guestbook_messages, public.request_limits
  from public, anon, authenticated;
grant select on public.page_views, public.guestbook_messages
  to anon, authenticated;

revoke execute on function public.extract_client_id() from public, anon, authenticated;
revoke execute on function public.take_rate_limit(text, interval, integer) from public, anon, authenticated;
revoke execute on function public.cleanup_request_limits(interval) from public, anon, authenticated;
revoke execute on function public.guestbook_text_has_link(text) from public, anon, authenticated;

revoke execute on function public.increment_page_view(text) from public;
revoke execute on function public.submit_guestbook_message(text, text, text) from public;
grant execute on function public.increment_page_view(text) to anon, authenticated;
grant execute on function public.submit_guestbook_message(text, text, text) to anon, authenticated;

commit;
