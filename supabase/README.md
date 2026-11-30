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
2. The `on_auth_user_created` trigger creates their profile and an opening position
   (€10,000 at inception + €5,000 a year before the latest NAV), so the dashboard is never empty.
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
| `profiles` | the client themself | name, company |
| `client_transactions` | the client themself | subscriptions and redemptions (amount, units) |
| `fund_nav` | any signed-in client | daily NAV per unit (base 100) and benchmark |
| `fund_holdings` | any signed-in client | current model-portfolio weights |

Row Level Security is on for every table and there are no write policies, so the public
API is read-only. Changes go through the SQL editor, the Table Editor, or a server-side
script using the `service_role` key.

## Replacing the demo data with your own

`seed.sql` generates an illustrative NAV identical to the website's demo mode. To publish
your real track record, load your own series into `fund_nav` (Table Editor → Import CSV with
columns `date,nav,benchmark`, or upsert from Python with the `service_role` key — for example
from `scripts/Database/results/`), and your optimiser's latest weights into `fund_holdings`.
Recompute clients' `units` if you change past NAVs.

## Good to know

- **Free-plan projects pause after about a week without activity.** Signed-in dashboards then
  fail to load until you restore the project from the Supabase dashboard; the demo
  (`dashboard.html?preview=1`) keeps working because it doesn't touch Supabase.
- The old `postgres/init-sql/setup.sql` contains a password in a comment and is in this repo's
  history. Don't reuse it for Supabase.
