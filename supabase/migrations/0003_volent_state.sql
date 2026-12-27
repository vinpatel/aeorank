-- History for AEOrank's VOLENT endpoints (/api/volent/v1/*).
-- ---------------------------------------------------------------
-- packages/volent keeps scan, fix and digest history for agents on a VOLENT
-- volary. On Vercel a file or memory does not survive between requests, so
-- with AEORANK_VOLENT_STORE=supabase the history is one JSON row here
-- (SupabaseStore in packages/volent/src/store.ts). `version` makes writes
-- optimistic: a write only lands if the row is still the version it read.
--
-- Purely additive: one new table and one seed row. Touches no existing table.
-- Row-level security is on with no policies, so only the service role (which
-- bypasses RLS) can read or write it; anon and authenticated keys get nothing.
--
-- Idempotent. Run in the Supabase SQL Editor (privileged role), or with
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/0003_volent_state.sql
-- ---------------------------------------------------------------

create table if not exists public.volent_state (
	key text primary key,
	state jsonb not null default '{"scans":[],"fixes":[],"digests":[]}'::jsonb,
	version bigint not null default 0,
	updated_at timestamptz not null default now()
);

alter table public.volent_state enable row level security;

revoke all on table public.volent_state from anon, authenticated;

insert into public.volent_state (key) values ('default') on conflict (key) do nothing;
