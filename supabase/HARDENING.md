# Supabase schema, migrations and hardening

The visitor counter and guestbook are the site's only database writes. Both
go through `SECURITY DEFINER` RPC functions; the browser's `anon` role can
read the two public tables and call those two functions, and nothing else.
Migrations are applied by hand in the Supabase SQL editor (as `postgres`) —
nothing in this repository connects to Supabase or executes SQL, and
`scripts/setup-supabase.js` only prints it.

## Which SQL to run

Full sequence, in filename order:

| File | What it is |
|---|---|
| `20260213_baseline_page_views_and_guestbook.sql` | Retroactive baseline recorded 2026-12-12: `page_views` and `guestbook_messages`, originally created by hand. No-op if they exist. |
| `20260214_guestbook_and_counter_hardening.sql` | Constraints, `request_limits`, first RPCs, RLS. **Not re-runnable** (unguarded constraints), despite its header. |
| `20260823_increment_page_view_return_count.sql` | `increment_page_view` returns the count. |
| `20260903_restrict_internal_rate_limit_helpers.sql` | Rate-limit helpers not callable by clients. |
| `20261212_fixed_window_rate_limits_and_convergence.sql` | Fixed rate-limit windows, slug and link validation, and the complete final schema, idempotently. |

- **Existing database** (tables already there, whatever has or has not been
  applied since): run **only the 20261212 migration**
  (`node scripts/setup-supabase.js --print`). It creates whatever is missing,
  guards every constraint and index, drops and recreates the policies,
  revokes before re-granting, and is safe to re-run. Do not replay the
  earlier files there: 20260214 fails, and 20260823/20260903 would revert the
  current functions and grants. The old files are kept as history, unedited.
- **Empty Supabase database**: run the whole sequence in order
  (`--print-empty`). The 20261212 file alone reaches the same working schema
  (its new check constraints stay NOT VALID), but the sequence is the
  documented path and keeps the history honest. The
  `anon`/`authenticated` roles are Supabase's; plain PostgreSQL needs them
  created first. This project has no Supabase CLI config; if the CLI is ever
  pointed at a database that already applied 20260214+, it will see the
  baseline as out of order — mark it applied (`supabase migration repair`)
  rather than replaying.

### Check the live database first

The live schema has not been inspected from this repository. Before applying
20261212, in the SQL editor:

```sql
-- Duplicate slugs abort the migration (by design; merging counts is manual).
select slug, count(*), sum(view_count) from public.page_views
group by slug having count(*) > 1;

-- 20261212 drops EVERY policy on these tables and revokes table privileges
-- before re-granting reads, so note anything added on purpose.
select tablename, policyname, cmd, roles, qual, with_check
from pg_policies where schemaname = 'public';
select table_name, grantee, privilege_type from information_schema.table_privileges
where table_schema = 'public' and grantee in ('anon', 'authenticated', 'PUBLIC');

-- Actual columns, constraints and function signatures, if in doubt.
select table_name, column_name, data_type from information_schema.columns
where table_schema = 'public' order by table_name, ordinal_position;
select conrelid::regclass, conname, convalidated from pg_constraint
where connamespace = 'public'::regnamespace;
select proname, pg_get_function_identity_arguments(oid), prosecdef
from pg_proc where pronamespace = 'public'::regnamespace;
```

Take a backup/snapshot first, and afterwards re-check the counter and
guestbook on the site. Data is otherwise preserved: no table is dropped, no
row is deleted, and the only rewrite is backfilling
`request_limits.window_start` from `last_seen`. Check constraints added by
20261212 are `NOT VALID` — enforced for new and updated rows, tolerant of
legacy ones; validate them by hand once any legacy rows are cleaned up.

## Rate limits: fixed windows

`request_limits(bucket, client_id, window_start, last_seen, hits)`, where
`client_id` is a hash of the forwarded IP plus a truncated user agent. The
first accepted hit opens a window; later accepted hits increment `hits`
without moving `window_start`; a **rejected attempt changes no column**, so
retrying can neither extend a cooldown nor keep a daily visitor suppressed
(the old code measured the window from `last_seen`, which every attempt
updated). Windows are intervals from that first hit, not calendar periods,
and expire exactly at `window_start + window`. An advisory transaction lock
per (bucket, client) plus a single `INSERT .. ON CONFLICT .. WHERE` makes
concurrent calls from one client serialize instead of racing; different
clients never wait on each other. A guestbook submission refused by either
cap raises, rolling back the transaction, so it consumes neither bucket.

| Bucket | Limit |
|---|---|
| `view:<slug>` | 1 increment per slug per client per 24 hours |
| `guestbook:30s` | 1 submission per client per 30 seconds |
| `guestbook:1h` | 8 submissions per client per hour |

Expired rows are reused in place, so stale buckets are only a size concern.
`select public.cleanup_request_limits();` deletes buckets whose window
started over 7 days ago (retention below 2 days is refused, so cleanup can
never reset a live limit). Run it by hand occasionally, or schedule it if
`pg_cron` is enabled on the project:

```sql
select cron.schedule('cleanup-request-limits', '17 4 * * 0',
                     $$select public.cleanup_request_limits()$$);
```

It is deliberately not called from the request path.

## What a public counter cannot prevent

`anon` must be able to call `increment_page_view`, and client identity is
only IP + user agent, so **inflation cannot be fully prevented**: rotating
either, or calling the RPC directly, counts again. There is no CAPTCHA and
none is wanted for a page-view number. The limits raise the cost of casual
abuse and stop accidents (reloads, retries, double submits); they are not a
measurement guarantee, and the numbers should be read that way.

## Slugs

The frontend sends `site-total` (footer badge, every page) and
`window.location.pathname` for a post counter — currently
`/posts/2025-10-03-markdown.html`, `…-10-04-latex`, `…-10-08-leibniz-quotes`,
`…-10-27-music`, `/posts/2026-12-08-strong-rsi.html`, with or without
`.html`. The RPC accepts that shape generalized one step, up to 240
characters:

```
site-total
^/(?:[a-z0-9][a-z0-9_-]*/)?(?:[a-z0-9][a-z0-9_-]*(?:\.html)?)?$
```

That is `/`, a top-level page, or one directory plus a page, lower-case
`[a-z0-9_-]`, optional `.html` or trailing slash. Future posts and pages
named like the current ones need no migration; an upper-case, non-ASCII,
query-string or deeper path is rejected (the counter hides itself), so keep
new file names in the present convention. This bounds the *shape* of rows an
anonymous caller can create, not their number — `/posts/invented` still
passes, and only an allowlist updated with every post could stop that.
Validation lives in the RPC, not a table constraint, so legacy rows outside
the pattern survive and stay readable. Alias stubs under `/blog/…` run no
counter, so they need no slug.

## Guestbook limits and link filter

Server limits are authoritative, after trimming, in **Unicode code points**
(PostgreSQL `char_length`) — not bytes, not UTF-16 code units, not grapheme
clusters:

| Field | Limit | Outside it |
|---|---|---|
| `name` | 1–50 code points | truncated to 50; empty becomes `Anonymous` |
| `message` | 2–500 code points | rejected |
| `page_slug` | ≤ 240, pattern above (ASCII, so code points = bytes) | rejected |

An astral emoji is 1 code point; a combining or ZWJ sequence counts as its
several code points. The frontend matches this exactly (`[...text].length`,
no `maxlength` attributes), because `maxlength` and JavaScript `.length`
count UTF-16 code units — 2 for that emoji — and slicing by units can split a
surrogate pair. The server enforces the table above regardless.

Links are rejected in the message and in the display name. Messages render as
escaped text, so this is spam hygiene, not a security boundary. The probe is
NFKC-normalized (full-width `ｈｔｔｐ：／／`, `ｗｗｗ．`), lower-cased, stripped of
zero-width characters, with `。` and `[dot]`/`(dot)`/`{dot}` folded to a dot.
Matched: any `scheme://`, `http(s):`/`hxxp:`/`mailto:`/`javascript:…`,
`www.`, `[url]`, `href=`, a bare domain with a tight dot and a common or
spam-prone TLD (so an email at such a domain goes too), known shorteners, and
an IP address with a port or path. Deliberately not matched, so normal
Chinese, English and mathematics survive: spaced `example dot com` /
`example . com` (matching those kills “the dot com bubble” and ordinary
sentences), decimals and versions (`3.14`, `1.2.3`, a bare `10.0.0.1`), file
names (`paper.pdf`, `main.py`, `node.js`), `e.g.`/`U.S.`, `data:`,
`JavaScript: the good parts`, `<a>`, `<a, b>`, `[0,1]`, `下午3点AI讲座`.
Homograph and otherwise inventive spam will still get through; the rate
limits and the honeypot are the other two layers, and deleting a message in
the dashboard is the last.

## Access, in one place

- RLS enabled (not forced) on all three tables. `anon`/`authenticated` get a
  `SELECT` policy on `page_views` and `guestbook_messages` and no policy at
  all on `request_limits`; with no write policy, direct writes are denied by
  default.
- Table privileges match: `SELECT` on the two public tables, nothing else.
- `EXECUTE` on `increment_page_view(text)` and
  `submit_guestbook_message(text, text, text)` for `anon`/`authenticated`
  only — not `PUBLIC`, which PostgreSQL grants by default and 20260903 had
  left in place. `extract_client_id`, `take_rate_limit`,
  `guestbook_text_has_link` and `cleanup_request_limits` are callable by
  nobody but the owner; the RPCs reach them as `SECURITY DEFINER`.
- RPC signatures and returns are unchanged: `increment_page_view` returns
  the current count as `integer` (also when the hit was rate-limited),
  `submit_guestbook_message` returns `void` and raises on refusal.

Not done, on purpose: CAPTCHA, an allowlist of slugs, alerting on bursts, and
a schema framework. Supabase's own logs cover RPC failures if they ever need
looking at.
