-- =============================================================================
-- Inicio Financial — Supabase schema
-- Applied by `supabase db push` (CI does it on push to main, see supabase/README.md).
-- Safe to re-run: every statement is idempotent. Later changes go in new migration files.
--
-- Security model
--   * The website only ever holds the public *anon* key.
--   * Row Level Security (RLS) is on for every table. Signed-in users can read:
--       - their own profile and their own transactions;
--       - fund-level data (NAV history, holdings), which every client sees.
--   * Nobody can write through the public API. Data changes go through the
--     SQL editor / Table editor, or a server-side script using the
--     service_role key (which bypasses RLS and must never reach the browser).
-- =============================================================================

-- ---------------------------------------------------------------- tables

create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text,
  company     text,
  created_at  timestamptz not null default now()
);
comment on table public.profiles is 'One row per client, created automatically at sign-up.';

create table if not exists public.fund_nav (
  date        date primary key,
  nav         numeric(14, 4) not null check (nav > 0),
  benchmark   numeric(14, 4) check (benchmark > 0)
);
comment on table public.fund_nav is 'Daily NAV per unit (base 100 at inception) and the benchmark on the same base.';

create table if not exists public.fund_holdings (
  ticker       text primary key,
  name         text,
  region       text,
  asset_class  text,
  weight       numeric(8, 6) not null check (weight >= 0 and weight <= 1)
);
comment on table public.fund_holdings is 'Current model portfolio weights (fractions that sum to 1).';

create table if not exists public.client_transactions (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  trade_date  date not null,
  type        text not null check (type in ('subscription', 'redemption')),
  amount      numeric(14, 2) not null check (amount > 0),   -- EUR, always positive
  units       numeric(18, 6) not null check (units > 0),    -- units bought or sold
  created_at  timestamptz not null default now()
);
comment on table public.client_transactions is 'Subscriptions and redemptions. Units = amount / NAV on trade_date.';

create index if not exists client_transactions_user_date_idx
  on public.client_transactions (user_id, trade_date);

-- ---------------------------------------------------------------- table privileges

-- Newer Supabase projects don't grant table access to the API roles
-- automatically, and older ones grant everything. Be explicit either way:
-- signed-in clients may only read; anonymous visitors get nothing.
-- (Which rows a client can read is then decided by the policies below.)
revoke all on public.profiles, public.fund_nav, public.fund_holdings, public.client_transactions
  from anon, authenticated;
grant usage on schema public to authenticated;
grant select on public.profiles, public.fund_nav, public.fund_holdings, public.client_transactions
  to authenticated;

-- ---------------------------------------------------------------- row level security

alter table public.profiles            enable row level security;
alter table public.fund_nav            enable row level security;
alter table public.fund_holdings       enable row level security;
alter table public.client_transactions enable row level security;

drop policy if exists "Clients read their own profile" on public.profiles;
create policy "Clients read their own profile"
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "Clients read the fund NAV" on public.fund_nav;
create policy "Clients read the fund NAV"
  on public.fund_nav for select to authenticated
  using (true);

drop policy if exists "Clients read the fund holdings" on public.fund_holdings;
create policy "Clients read the fund holdings"
  on public.fund_holdings for select to authenticated
  using (true);

drop policy if exists "Clients read their own transactions" on public.client_transactions;
create policy "Clients read their own transactions"
  on public.client_transactions for select to authenticated
  using ((select auth.uid()) = user_id);

-- No insert/update/delete policies: with RLS on, the public API cannot write.

-- ---------------------------------------------------------------- helpers

-- NAV on a given day, or the last one before it (weekends, holidays).
create or replace function public.nav_on(p_date date)
returns numeric
language sql stable
set search_path = ''
as $$
  select nav from public.fund_nav where date <= p_date order by date desc limit 1
$$;

-- Record a subscription or redemption for a client, pricing units at the NAV.
-- Usage (SQL editor):
--   select public.record_transaction('jane@company.com', '2025-06-02', 'subscription', 2500);
create or replace function public.record_transaction(
  p_email text, p_date date, p_type text, p_amount numeric
)
returns public.client_transactions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_nav  numeric := public.nav_on(p_date);
  v_row  public.client_transactions;
begin
  select id into v_user from auth.users where lower(email) = lower(p_email);
  if v_user is null then raise exception 'No user with email %', p_email; end if;
  if v_nav  is null then raise exception 'No NAV on or before %', p_date; end if;

  insert into public.client_transactions (user_id, trade_date, type, amount, units)
  values (v_user, p_date, p_type, p_amount, round(p_amount / v_nav, 6))
  returning * into v_row;
  return v_row;
end
$$;

-- Only the dashboard owner (SQL editor / service role) may call it.
revoke execute on function public.record_transaction(text, date, text, numeric) from public, anon, authenticated;

-- ---------------------------------------------------------------- new clients

-- When an account is created (Authentication → Users → Add user), create the
-- profile and an opening position so the dashboard is never empty:
-- €10,000 at the first NAV and a €5,000 top-up a year before the latest NAV.
-- Edit or delete those rows afterwards to personalise each client.
-- Optional user metadata: full_name, company, initial_investment.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_initial numeric := coalesce(nullif(new.raw_user_meta_data ->> 'initial_investment', '')::numeric, 10000);
  v_first   date;
  v_topup   date;
begin
  insert into public.profiles (id, full_name, company)
  values (new.id, new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'company')
  on conflict (id) do nothing;

  select min(date) into v_first from public.fund_nav;
  if v_first is null or v_initial <= 0 then
    return new;  -- no NAV yet: the client starts with an empty account
  end if;

  insert into public.client_transactions (user_id, trade_date, type, amount, units)
  values (new.id, v_first, 'subscription', v_initial, round(v_initial / public.nav_on(v_first), 6));

  select min(date) into v_topup
  from public.fund_nav
  where date >= (select max(date) from public.fund_nav) - interval '1 year';
  if v_topup is not null and v_topup > v_first then
    insert into public.client_transactions (user_id, trade_date, type, amount, units)
    values (new.id, v_topup, 'subscription', v_initial / 2, round((v_initial / 2) / public.nav_on(v_topup), 6));
  end if;

  return new;
end
$$;

-- Trigger-only function: must not be callable via /rest/v1/rpc (Supabase security advisor).
-- The trigger still fires because it runs as the table owner, not the caller.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
