-- =============================================================================
-- Assets and market data
--
--   assets               one row per instrument: equities, ETFs, funds, options,
--                        bonds... Options point at their underlying asset; bonds
--                        carry their coupon and maturity.
--   asset_prices         daily bars per asset (close and adjusted close).
--   option_quotes        option-chain snapshots: bid/ask, open interest, IV.
--   portfolio_trades     trades in a client's portfolio; each client reads only
--                        theirs. The AlgoTrading history belongs to the Guest
--                        demo client.
--   fund_holdings        now keyed by asset_id instead of a free-text ticker.
--   client_transactions  now carry the asset traded, the Inicio fund by default.
--
-- The AlgoTrading data pipeline (AlgoTrading/Database, AlgoTrading/DataFetching)
-- writes these tables over a direct Postgres connection. The website reads
-- assets through fund_holdings.
--
-- Safe to re-run, like the init migration.
-- =============================================================================

-- ---------------------------------------------------------------- assets

create table if not exists public.assets (
  id                bigint generated always as identity primary key,
  symbol            text not null unique,   -- Yahoo symbol when there is one ('AAPL', 'TTE.PA', 'AAPL261218C00200000'), else e.g. the ISIN
  name              text,
  asset_class       text not null default 'equity' check (asset_class in (
                      'equity', 'preferred', 'etf', 'fund', 'index', 'fx', 'crypto',
                      'future', 'option', 'bond', 'cash', 'other')),
  currency          text check (currency ~ '^[A-Z]{3}$'),
  exchange          text,
  region            text,                   -- 'North America', 'Europe', 'Asia-Pacific', ...
  country           text,
  sector            text,
  isin              text unique check (isin ~ '^[A-Z]{2}[A-Z0-9]{9}[0-9]$'),
  -- options
  underlying_id     bigint references public.assets (id) on delete cascade,
  option_type       text check (option_type in ('call', 'put')),
  strike            numeric(18, 6) check (strike > 0),
  -- bonds
  coupon_rate       numeric(8, 6) check (coupon_rate >= 0),        -- annual, as a fraction: 0.0425
  coupon_frequency  smallint check (coupon_frequency in (0, 1, 2, 4, 12)),
  face_value        numeric(18, 2) check (face_value > 0),
  -- options, bonds and futures
  maturity_date     date,                   -- expiry for options and futures
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),

  constraint assets_option_terms check (
    case when asset_class = 'option'
         then underlying_id is not null and option_type is not null and strike is not null and maturity_date is not null
         else underlying_id is null and option_type is null and strike is null
    end),
  constraint assets_bond_terms check (
    case when asset_class = 'bond'
         then maturity_date is not null
         else coupon_rate is null and coupon_frequency is null and face_value is null
    end),
  constraint assets_maturity check (maturity_date is null or asset_class in ('option', 'bond', 'future')),
  constraint assets_cash check (asset_class <> 'cash' or symbol = currency)   -- cash is named by its currency: 'EUR'
);
comment on table public.assets is
  'Every instrument the fund, its clients or the data pipeline refer to. Options reference their underlying; '
  'cash is an asset per currency (symbol = currency, worth 1 unit of it).';
comment on column public.assets.currency is
  'Currency of its prices and amounts. GBX/ZAC/ILA are pence/cents/agorot (1/100 of GBP/ZAR/ILS), as Yahoo quotes them.';

create index if not exists assets_underlying_idx
  on public.assets (underlying_id) where underlying_id is not null;

-- The fund itself is an asset, so client transactions can reference it. Cash too: a
-- portfolio holds euros or dollars the way it holds shares (other currencies: insert
-- ('GBP', 'Pound sterling', 'cash', 'GBP') the same way).
insert into public.assets (symbol, name, asset_class, currency, region) values
  ('INICIO', 'Inicio Financial', 'fund', 'EUR', 'Europe'),
  ('EUR',    'Euro',             'cash', 'EUR', null),
  ('USD',    'US dollar',        'cash', 'USD', null)
on conflict (symbol) do nothing;

create or replace function public.fund_asset_id()
returns bigint
language sql stable
set search_path = ''
as $$
  select id from public.assets where symbol = 'INICIO'
$$;

-- ---------------------------------------------------------------- market data

create table if not exists public.asset_prices (
  asset_id   bigint not null references public.assets (id) on delete cascade,
  date       date   not null,
  open       numeric(18, 6),
  high       numeric(18, 6),
  low        numeric(18, 6),
  close      numeric(18, 6) not null,         -- as traded, in the asset's currency
  adj_close  numeric(18, 6),                  -- adjusted for dividends and splits
  volume     bigint check (volume >= 0),
  primary key (asset_id, date)
);
comment on table public.asset_prices is 'Daily bars per asset, from Yahoo Finance via AlgoTrading/DataFetching.';

create table if not exists public.option_quotes (
  asset_id          bigint not null references public.assets (id) on delete cascade,  -- the option contract
  quote_date        date   not null,
  underlying_price  numeric(18, 6),
  last_price        numeric(18, 6),
  bid               numeric(18, 6),
  ask               numeric(18, 6),
  volume            bigint check (volume >= 0),
  open_interest     bigint check (open_interest >= 0),
  implied_vol       numeric(12, 6) check (implied_vol >= 0),
  primary key (asset_id, quote_date)
);
comment on table public.option_quotes is 'Option-chain snapshots, one row per contract and day.';

-- ---------------------------------------------------------------- client trades

-- on delete restrict: deleting a client account must not silently erase a trade history
-- (the Guest demo client's is the AlgoTrading track record). Move or delete the trades first.
create table if not exists public.portfolio_trades (
  id          bigint generated always as identity primary key,
  user_id     uuid   not null references auth.users (id) on delete restrict,
  asset_id    bigint not null references public.assets (id),
  trade_date  date   not null,
  quantity    numeric(18, 6),                 -- units (for cash: the amount); negative = sell
  amount      numeric(14, 2),                 -- cash paid, in `currency`; negative = sale
  currency    text check (currency ~ '^[A-Z]{3}$'),   -- of amount and fee; empty = the asset's currency
  fee         numeric(10, 2) not null default 0 check (fee >= 0),
  note        text,
  created_at  timestamptz not null default now(),
  constraint portfolio_trades_size check (quantity is not null or amount is not null)
);
comment on table public.portfolio_trades is
  'Trades in a client''s portfolio (one per client). When quantity is empty, amount is converted into units at that day''s price.';

create index if not exists portfolio_trades_user_date_idx on public.portfolio_trades (user_id, trade_date);
create index if not exists portfolio_trades_asset_idx on public.portfolio_trades (asset_id);

-- Record a client's trade (SQL editor):
--   select public.record_trade('guest@example.com', 'ACA.PA', '2025-03-25', p_quantity => 7);
--   select public.record_trade('guest@example.com', 'AIR.PA', '2025-06-16', p_amount => 40);
--   select public.record_trade('guest@example.com', 'AAPL', '2025-06-16', p_amount => 100, p_currency => 'EUR');
--   select public.record_trade('guest@example.com', 'EUR', '2025-06-01', p_quantity => 500);   -- cash deposit
-- A buy paid from the portfolio's cash is two trades: the asset (+) and the cash (-).
create or replace function public.record_trade(
  p_email text, p_symbol text, p_date date,
  p_quantity numeric default null, p_amount numeric default null, p_fee numeric default 0,
  p_currency text default null
)
returns public.portfolio_trades
language plpgsql
set search_path = ''
as $$
declare
  v_user  uuid;
  v_asset bigint;
  v_row   public.portfolio_trades;
begin
  select id into v_user from auth.users where lower(email) = lower(p_email);
  if v_user is null then raise exception 'No user with email %', p_email; end if;
  select id into v_asset from public.assets where symbol = p_symbol;
  if v_asset is null then
    raise exception 'Unknown asset %. Add it first: sync_market_data.py --add %', p_symbol, p_symbol;
  end if;
  insert into public.portfolio_trades (user_id, asset_id, trade_date, quantity, amount, currency, fee)
  values (v_user, v_asset, p_date, p_quantity, p_amount, upper(p_currency), coalesce(p_fee, 0))
  returning * into v_row;
  return v_row;
end
$$;

revoke execute on function public.record_trade(text, text, date, numeric, numeric, numeric, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------- fund_holdings: ticker -> asset_id

-- Existing rows become assets (keeping their name, region and class), then the
-- holding points at the asset. Skipped once the table has been converted.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'fund_holdings' and column_name = 'ticker') then

    insert into public.assets (symbol, name, region, asset_class)
    select h.ticker, h.name, h.region,
           case when lower(h.asset_class) in ('equity', 'preferred', 'etf', 'fund', 'index', 'fx', 'crypto', 'future')
                then lower(h.asset_class) else 'other' end   -- 'bond'/'cash' need fields a ticker doesn't give
    from public.fund_holdings h
    on conflict (symbol) do nothing;

    alter table public.fund_holdings add column asset_id bigint;
    update public.fund_holdings h set asset_id = a.id from public.assets a where a.symbol = h.ticker;

    alter table public.fund_holdings drop constraint fund_holdings_pkey;
    alter table public.fund_holdings
      drop column ticker,
      drop column name,
      drop column region,
      drop column asset_class,
      alter column asset_id set not null,
      add constraint fund_holdings_pkey primary key (asset_id),
      add constraint fund_holdings_asset_id_fkey foreign key (asset_id) references public.assets (id);
  end if;
end
$$;
comment on table public.fund_holdings is
  'The fund''s positions at the latest close (fractions that sum to 1), one row per asset. Name, region and class live in assets.';

-- ---------------------------------------------------------------- client_transactions: + asset_id

-- Every existing transaction is in the fund; new ones default to it too, so
-- record_transaction() and the sign-up trigger need no change.
alter table public.client_transactions
  add column if not exists asset_id bigint references public.assets (id) default public.fund_asset_id();
update public.client_transactions set asset_id = public.fund_asset_id() where asset_id is null;
alter table public.client_transactions alter column asset_id set not null;
comment on column public.client_transactions.asset_id is 'What was bought or sold: the Inicio fund unless stated otherwise.';

create index if not exists client_transactions_asset_idx on public.client_transactions (asset_id);

-- ---------------------------------------------------------------- privileges and row level security

-- Same model as the init migration: signed-in clients read market data and their
-- own trades; nobody writes through the public API.
revoke all on public.assets, public.asset_prices, public.option_quotes, public.portfolio_trades
  from anon, authenticated;
grant select on public.assets, public.asset_prices, public.option_quotes, public.portfolio_trades
  to authenticated;

alter table public.assets           enable row level security;
alter table public.asset_prices     enable row level security;
alter table public.option_quotes    enable row level security;
alter table public.portfolio_trades enable row level security;

drop policy if exists "Clients read assets" on public.assets;
create policy "Clients read assets"
  on public.assets for select to authenticated
  using (true);

drop policy if exists "Clients read asset prices" on public.asset_prices;
create policy "Clients read asset prices"
  on public.asset_prices for select to authenticated
  using (true);

drop policy if exists "Clients read option quotes" on public.option_quotes;
create policy "Clients read option quotes"
  on public.option_quotes for select to authenticated
  using (true);

drop policy if exists "Clients read their own trades" on public.portfolio_trades;
create policy "Clients read their own trades"
  on public.portfolio_trades for select to authenticated
  using ((select auth.uid()) = user_id);

-- The dashboard embeds assets in fund_holdings; make PostgREST see the new relationship now.
notify pgrst, 'reload schema';
