-- Retroactive baseline, recorded 2026-12-12.
--
-- public.page_views and public.guestbook_messages were originally created
-- by hand in the Supabase dashboard, before the first checked-in migration
-- (20260214_guestbook_and_counter_hardening.sql), so the migration sequence
-- could not bootstrap an empty database. This file records just those two
-- tables, in the shape the frontend uses, so an empty database can replay
-- the whole sequence in filename order.
--
-- It is dated before 20260214 because that is when the tables already
-- existed; it was NOT run on that date, and it must not be treated as
-- history of the live database. On a database that already has the tables
-- it is a no-op (create table if not exists) and changes nothing about
-- their existing columns or data. Constraints, indexes, RLS, rate limits
-- and the RPC functions are deliberately not defined here: they belong to
-- the later migrations, and the final state is defined in one place by
-- 20261212_fixed_window_rate_limits_and_convergence.sql.
--
-- Note for Supabase CLI users: this project applies SQL by hand (see
-- supabase/HARDENING.md). If the CLI ever tracks this directory against a
-- database that already applied 20260214+, the CLI will see this file as
-- out of order; mark it applied (supabase migration repair) instead of
-- replaying the sequence.

begin;

-- Read by assets/js/visitor-counter.js (select view_count where slug = ...)
-- and written only through the increment_page_view RPC.
create table if not exists public.page_views (
  slug text not null,
  view_count integer not null default 0
);

-- Read by assets/js/guestbook.js (select name, message, created_at order by
-- created_at desc) and written only through the submit_guestbook_message RPC.
create table if not exists public.guestbook_messages (
  id bigint generated always as identity primary key,
  name text not null,
  message text not null,
  created_at timestamptz not null default now()
);

commit;
