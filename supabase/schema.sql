-- Phase 3: run this ENTIRE file in Supabase SQL Editor before enabling monitoring.
-- token_snapshots already exists; watched_tokens/watch_alerts and RPCs are new.
-- Idempotent DDL. No public policies; all RPCs are service-role only.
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

create table if not exists public.watched_tokens (
  mint text primary key check (mint ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  added_at timestamptz not null default now(),
  active boolean not null default true,
  last_checked_at timestamptz
);

create table if not exists public.watch_alerts (
  id text primary key,
  mint text not null references public.watched_tokens(mint),
  rule text not null check (rule in ('RESERVE_DROP', 'STATUS_ELEVATED', 'PRIMARY_POOL_DISAPPEARED', 'QUOTE_UNAVAILABLE')),
  headline text not null,
  evidence jsonb not null,
  interpretation text not null,
  previous_value jsonb not null,
  current_value jsonb not null,
  previous_inspected_at timestamptz not null,
  current_inspected_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (mint, rule, previous_inspected_at, current_inspected_at)
);
create index if not exists watch_alerts_time_idx on public.watch_alerts(created_at desc);

-- One durable gate shared by manual checks, daily cron, and serverless instances.
create table if not exists public.watch_control (
  id integer primary key check (id = 1),
  last_started_at timestamptz
);
insert into public.watch_control(id) values (1) on conflict do nothing;

alter table public.watched_tokens enable row level security;
alter table public.watch_alerts enable row level security;
alter table public.watch_control enable row level security;

-- Direct inspect inserts and monitor transactions share the same mint lock.
create or replace function public.lock_snapshot_mint() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.token_address, 0));
  return new;
end;
$$;
drop trigger if exists lock_snapshot_mint on public.token_snapshots;
create trigger lock_snapshot_mint before insert on public.token_snapshots
  for each row execute function public.lock_snapshot_mint();

create or replace function public.add_watched_token(p_mint text) returns void
language plpgsql security invoker set search_path = public as $$
begin
  -- Serialize adds so concurrent requests cannot exceed the two-mint cap.
  perform 1 from public.watch_control where id = 1 for update;
  if exists(select 1 from public.watched_tokens where mint = p_mint and active) then return; end if;
  if (select count(*) from public.watched_tokens where active) >= 2 then
    raise exception 'Watchlist capacity reached' using errcode = '23514';
  end if;
  insert into public.watched_tokens(mint) values(p_mint)
    on conflict(mint) do update set active = true;
end;
$$;

create or replace function public.claim_watch_check() returns boolean
language plpgsql security invoker set search_path = public as $$
begin
  update public.watch_control set last_started_at = clock_timestamp()
    where id = 1 and (last_started_at is null or last_started_at <= clock_timestamp() - interval '60 seconds');
  return found;
end;
$$;

create or replace function public.commit_watch_check(
  p_mint text, p_evidence jsonb, p_previous_at timestamptz, p_alerts jsonb, p_checked_at timestamptz
) returns void
language plpgsql security invoker set search_path = public as $$
declare
  latest_at timestamptz;
  current_at timestamptz := (p_evidence->>'inspectedAt')::timestamptz;
  alert jsonb;
begin
  -- Compare-and-commit: no snapshot can be committed without its alerts.
  perform 1 from public.watched_tokens where mint = p_mint and active for update;
  if not found then raise exception 'Inactive mint' using errcode = '23503'; end if;
  if p_evidence->'token'->>'address' is distinct from p_mint or current_at is null then
    raise exception 'Invalid evidence identity' using errcode = '23514';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_mint, 0));
  select inspected_at into latest_at from public.token_snapshots
    where token_address = p_mint order by inspected_at desc, id desc limit 1;
  if latest_at is distinct from current_at then
    if latest_at is distinct from p_previous_at or latest_at > current_at then
      raise exception 'Snapshot history changed' using errcode = '40001';
    end if;
    insert into public.token_snapshots(token_address, token_name, token_symbol, primary_liquidity_usd,
      primary_volume_24h_usd, pool_count, assessment_status, evidence, inspected_at)
    values(p_mint, left(p_evidence->'token'->>'name', 100), left(p_evidence->'token'->>'symbol', 100),
      (p_evidence->'metrics'->>'primaryLiquidityUsd')::numeric,
      (p_evidence->'metrics'->>'primaryVolume24hUsd')::numeric,
      (p_evidence->'metrics'->>'poolCount')::integer, p_evidence->'assessment'->>'status', p_evidence, current_at);
  end if;
  for alert in select value from jsonb_array_elements(p_alerts) loop
    if alert->>'mint' is distinct from p_mint
      or (alert->'previous'->>'inspectedAt')::timestamptz is distinct from p_previous_at
      or (alert->'current'->>'inspectedAt')::timestamptz is distinct from current_at then
      raise exception 'Invalid alert identity' using errcode = '23514';
    end if;
    insert into public.watch_alerts(id, mint, rule, headline, evidence, interpretation,
      previous_value, current_value, previous_inspected_at, current_inspected_at, created_at)
    values(alert->>'id', p_mint, alert->>'rule', alert->>'headline', alert->'evidence', alert->>'interpretation',
      alert->'previous', alert->'current', p_previous_at, current_at, current_at)
    on conflict (mint, rule, previous_inspected_at, current_inspected_at) do nothing;
  end loop;
  update public.watched_tokens set last_checked_at = p_checked_at where mint = p_mint;
end;
$$;

revoke all on function public.add_watched_token(text) from public, anon, authenticated;
revoke all on function public.claim_watch_check() from public, anon, authenticated;
revoke all on function public.commit_watch_check(text,jsonb,timestamptz,jsonb,timestamptz) from public, anon, authenticated;
grant execute on function public.add_watched_token(text) to service_role;
grant execute on function public.claim_watch_check() to service_role;
grant execute on function public.commit_watch_check(text,jsonb,timestamptz,jsonb,timestamptz) to service_role;
