# Inicio Financial — Supabase backend

Replaces the old PHP + Docker Postgres stack (`php/`, `postgres/`, `docker-compose.yml`).
The website stays 100% static on GitHub Pages; sign-in and data come from Supabase.

## One-time setup (≈10 minutes)

1. **Create a project** at supabase.com (any region close to your clients, e.g. Frankfurt).
2. **Create the schema**: from the repo root run `supabase link --project-ref <ref>` then
   `supabase db push --remote`, which applies every file in [`migrations/`](migrations/).
   (CLI 3.x commands target the local Docker stack unless you pass `--remote`.)
   (Or paste each migration into **SQL Editor → New query**, oldest first.)
   For demo data, also run [`seed.sql`](seed.sql) in the SQL editor.
3. **Project Settings → API**: copy the *Project URL* and the *anon public* key into
   `assets/js/config.js`.
   Never use the `service_role` key in the website.
4. **Authentication → Sign In / Providers → Email**: turn **off** "Allow new users to sign up".
   Accounts are by invitation only.
5. **Authentication → URL Configuration**: set *Site URL* to `https://guillaume-amann.github.io`.

## Changing the schema

Never edit a migration that has already been applied: `db push` skips files it has seen.
Add a new one instead:

```sh
supabase migration new add_fee_column     # creates supabase/migrations/<timestamp>_add_fee_column.sql
# write the SQL, then push to main
```

[`.github/workflows/supabase.yml`](../.github/workflows/supabase.yml) runs `supabase db push --remote`
whenever a push to `main` touches `supabase/migrations/`. It needs two repository secrets,
`SUPABASE_DB_PASSWORD` and `SUPABASE_PROJECT_ID`, and connects through the IPv4 session pooler
(GitHub runners have no IPv6). `seed.sql` is never pushed automatically.

If a migration was applied by hand in the SQL editor, record it so CI doesn't run it again:
`supabase migration repair --remote --status applied <timestamp>`.

## Giving someone access

1. **Authentication → Users → Add user → Create new user**: enter their email and a password,
   tick *Auto Confirm User*.
2. The `on_auth_user_created` trigger creates their profile. The account starts empty: no
   opening position, so the dashboard shows "No subscriptions yet" until you add one.
3. Personalise them in the SQL editor:

   ```sql
   update public.profiles set full_name = 'Jane Doe', company = 'Acme'
   where id = (select id from auth.users where email = 'jane@acme.com');

   -- add a subscription or redemption, priced at that day's NAV
   select public.record_transaction('jane@acme.com', '2026-03-02', 'subscription', 2500);
   ```

   Or edit `profiles` / `client_transactions` in the Table Editor.
4. Send them the link `https://guillaume-amann.github.io/fund.html` and their credentials.

## Data model

| Table | Who can read | Contents |
|---|---|---|
| `profiles` | the client themself | name, company, `is_demo` (the Demo account the public preview shows) |
| `client_transactions` | the client themself | subscriptions and redemptions (amount in EUR, units) and the asset traded (`asset_id`, the fund by default) |
| `fund_nav` | any signed-in client | daily NAV per unit (base 100) and the MSCI World benchmark: the Demo account's real track record |
| `fund_holdings` | any signed-in client | the fund's positions at the latest close, one row per `asset_id` |
| `assets` | any signed-in client | every instrument and its currency: equities, ETFs, the fund itself (`INICIO`), cash (`EUR`, `USD`), exchange rates (`EURUSD=X`), options (underlying, call/put, strike, expiry), bonds (coupon, maturity) |
| `asset_prices` | any signed-in client | daily bars in the asset's currency: open/high/low/close, adjusted close, volume |
| `option_quotes` | any signed-in client | option-chain snapshots: last, bid/ask, volume, open interest, implied volatility |
| `portfolio_trades` | the client themself | the client's trades (one portfolio per client), with the currency of their amount; the Demo account owns the AlgoTrading history |

Row Level Security is on for every table and there are no write policies, so the public
API is read-only. Changes go through the SQL editor, the Table Editor, or a server-side
script: the AlgoTrading data pipeline connects to the database directly with the database
password (GitHub secrets of the AlgoTrading repository, or its git-ignored `.env`; never in
this repository).

A client account that owns `portfolio_trades` can't be deleted (`on delete restrict`), so a
demo account reset never silently erases the track record: move or delete its trades first.

Check constraints keep `assets` consistent: an option must have an underlying, a type, a
strike and an expiry (`maturity_date`); a bond must have a maturity; coupon fields belong to
bonds only; a cash asset is named by its currency.

## Where the fund's numbers come from

`seed.sql` generates an illustrative NAV identical to the website's fallback demo, for a
local or fresh project. In production, AlgoTrading writes them every weekday (its *Market
data* workflow, see its README):

- `sync_market_data.py` keeps `assets`, `asset_prices` and the exchange rates current;
- `publish_track_record.py` turns all of the Demo account's trades, valued in EUR at each
  day's rate, into the fund: `fund_nav` (time-weighted, base 100 on the first trade, with the
  benchmark), `fund_holdings` (today's positions), and the Demo account's
  `client_transactions` (the money its trades put in, plus €10,000 at inception and €5,000 a
  year ago, so its dashboard shows its value). It flags that account `profiles.is_demo`.
  Every other client's units are recomputed at that NAV, and subscriptions dated before it
  starts move to its first day.

So don't edit `fund_nav` or `fund_holdings` by hand: the next run replaces them. Record
trades instead, and the next run reflects them:

```sql
select public.record_trade('guest@example.com', 'AIR.PA', '2026-12-01', p_amount => 40);        -- or p_quantity => 3
select public.record_trade('guest@example.com', 'AAPL', '2026-12-01', p_amount => 100, p_currency => 'EUR');
select public.record_trade('guest@example.com', 'EUR', '2026-12-01', p_quantity => 500);         -- cash deposit
```

A purchase paid from the portfolio's cash is two trades: the asset (+) and the cash (−); only
deposits and withdrawals then count as money in or out.

## Good to know

- **Free-plan projects pause after about a week without activity.** Signed-in dashboards and
  the daily AlgoTrading and demo-data workflows then fail until you restore the project from
  the Supabase dashboard; the demo
  (`dashboard.html?preview=1`) keeps working because it reads a committed snapshot.
- The old `postgres/init-sql/setup.sql` contains a password in a comment and is in this repo's
  history. Don't reuse it for Supabase.
