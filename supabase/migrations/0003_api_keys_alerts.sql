-- API keys, alert channels, and stored crawler access per scan
-- ---------------------------------------------------------------
-- Powers:
--   * Public REST API (/api/v1/*) authenticated with hashed API keys
--   * Alerts (webhook / Slack / email) fired after each scan completes
--   * crawler.blocked alerts, which need each scan's robots.txt verdict
--
-- Idempotent: safe to run more than once in the Supabase SQL Editor.
-- All three tables are read and written only by the server with the
-- service-role key; RLS stays on with owner-only select for safety.
-- ---------------------------------------------------------------

-- 1) Per-scan crawler access (bot -> allow | block | unknown, as in the CLI JSON)
alter table scans add column if not exists crawler_access jsonb;

-- 2) API keys. Only the SHA-256 hash is stored; the plaintext key is
--    shown to the user once at creation time.
create table if not exists api_keys (
  id            uuid primary key default uuid_generate_v4(),
  user_id       text not null,
  name          text not null,
  key_prefix    text not null,          -- first 12 chars, for display (aeo_live_xxx)
  key_hash      text not null unique,   -- hex sha256 of the full key
  created_at    timestamptz default now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz
);

create index if not exists api_keys_user_id_idx on api_keys(user_id);

alter table api_keys enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where policyname = 'users_read_own_api_keys') then
    create policy "users_read_own_api_keys" on api_keys
      for select using ((select auth.jwt()->>'sub') = user_id);
  end if;
end $$;

-- 3) Alert channels. site_id null = all of the user's sites.
create table if not exists alert_channels (
  id                uuid primary key default uuid_generate_v4(),
  user_id           text not null,
  site_id           uuid references sites(id) on delete cascade,
  type              text not null check (type in ('webhook', 'slack', 'email')),
  target            text not null,      -- https URL or email address
  secret            text,               -- webhook signing secret (webhook only)
  events            text[] not null default array['score.dropped', 'crawler.blocked', 'scan.failed'],
  score_drop_threshold integer not null default 5,
  enabled           boolean not null default true,
  created_at        timestamptz default now(),
  last_delivery_at  timestamptz,
  last_error        text
);

create index if not exists alert_channels_user_id_idx on alert_channels(user_id);

alter table alert_channels enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where policyname = 'users_read_own_alert_channels') then
    create policy "users_read_own_alert_channels" on alert_channels
      for select using ((select auth.jwt()->>'sub') = user_id);
  end if;
end $$;
