-- Phase 2 persistence schema. Run in Supabase SQL Editor.
create table if not exists public.token_snapshots (
  id bigint generated always as identity primary key,
  token_address text not null,
  token_name text,
  token_symbol text,
  primary_liquidity_usd numeric,
  primary_volume_24h_usd numeric,
  pool_count integer not null default 0,
  assessment_status text not null,
  evidence jsonb not null default '{}'::jsonb,
  inspected_at timestamptz not null default now()
);

create index if not exists token_snapshots_address_time_idx
  on public.token_snapshots (token_address, inspected_at desc);

alter table public.token_snapshots enable row level security;

-- No public policies are created. Server-side service role access only.
