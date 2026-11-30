-- =============================================================================
-- Inicio Financial — demo data
-- Run after schema.sql, in the Supabase SQL editor. Re-running replaces the data.
--
-- fund_nav       Illustrative NAV and benchmark: a deterministic random walk on
--                business days from 2 Jan 2024 to today (base 100), identical to
--                the website's demo. Replace it with your own track record
--                whenever you are ready.
-- fund_holdings  The model portfolio produced by
--                scripts/PortfolioOptimisation (7% cap per line).
-- =============================================================================

-- ---------------------------------------------------------------- NAV history

truncate public.fund_nav;

insert into public.fund_nav (date, nav, benchmark)
with days as (
  select d::date as date, row_number() over (order by d) as i
  from generate_series(date '2024-01-02', current_date, interval '1 day') as g(d)
  where extract(isodow from d) < 6
),
uniforms as (
  -- Portable pseudo-random uniforms in (0, 1): the same formula runs in the
  -- website's demo (assets/js/sample-data.js), so both show the same fund.
  select date, i, k,
         least(1 - 1e-9, greatest(1e-9, (s - floor(s)))) as u
  from days
  cross join generate_series(0, 3) as j
  cross join lateral (select 4 * i + j as k) as kk
  cross join lateral (select sin(k * 12.9898 + 90) * 43758.5453 as s) as ss
),
shocks as (
  -- Box–Muller: two independent standard normals per day.
  select date, i,
         sqrt(-2 * ln(max(u) filter (where k = 4 * i)))     * cos(2 * pi() * max(u) filter (where k = 4 * i + 1)) as zb,
         sqrt(-2 * ln(max(u) filter (where k = 4 * i + 2))) * cos(2 * pi() * max(u) filter (where k = 4 * i + 3)) as ze
  from uniforms
  group by date, i
),
returns as (
  select date, i,
         case when i = 1 then 0 else 0.00045 + 0.0082 * (0.75 * zb + 0.66 * ze) end as r_fund,
         case when i = 1 then 0 else 0.00030 + 0.0095 * zb end as r_bench
  from shocks
)
select date,
       round((100 * exp(sum(r_fund)  over (order by i)))::numeric, 4),
       round((100 * exp(sum(r_bench) over (order by i)))::numeric, 4)
from returns;

-- ---------------------------------------------------------------- holdings

truncate public.fund_holdings;

insert into public.fund_holdings (ticker, name, region, asset_class, weight) values
  ('TSLA',        'Tesla',                    'North America', 'Equity',    0.07),
  ('BRK-B',       'Berkshire Hathaway',       'North America', 'Equity',    0.07),
  ('AAPL',        'Apple',                    'North America', 'Equity',    0.07),
  ('JPM',         'JPMorgan Chase',           'North America', 'Equity',    0.07),
  ('E',           'Eni',                      'Europe',        'Equity',    0.07),
  ('IMBBF',       'Imperial Brands',          'Europe',        'Equity',    0.07),
  ('DAU0.F',      null,                       'Europe',        'Equity',    0.07),
  ('1199.HK',     'COSCO Shipping Ports',     'Asia-Pacific',  'Equity',    0.07),
  ('BATS.L',      'British American Tobacco', 'Europe',        'Equity',    0.07),
  ('ING',         'ING Groep',                'Europe',        'Equity',    0.07),
  ('PST.MI',      'Poste Italiane',           'Europe',        'Equity',    0.07),
  ('MO.BA',       'Altria',                   'North America', 'Equity',    0.07),
  ('CSF.F',       null,                       'Europe',        'Equity',    0.07),
  ('MAERSK-B.CO', 'A.P. Møller-Maersk',       'Europe',        'Equity',    0.07),
  ('NLY-PI',      'Annaly Capital (pref. I)', 'North America', 'Preferred', 0.02);

-- ---------------------------------------------------------------- existing users

-- Accounts created before the NAV existed got no opening position.
-- Give each of them a €10,000 subscription at inception:
insert into public.client_transactions (user_id, trade_date, type, amount, units)
select u.id, f.first_date, 'subscription', 10000, round(10000 / public.nav_on(f.first_date), 6)
from auth.users u
cross join (select min(date) as first_date from public.fund_nav) f
where not exists (select 1 from public.client_transactions t where t.user_id = u.id);

insert into public.profiles (id)
select id from auth.users
on conflict (id) do nothing;
