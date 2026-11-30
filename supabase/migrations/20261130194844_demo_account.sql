-- =============================================================================
-- The Demo account, and empty new accounts
--
--   profiles.is_demo    marks the Demo account: the client whose portfolio is the
--                       AlgoTrading track record, shown on the public preview as
--                       "Guest". AlgoTrading's publish_track_record.py sets it.
--   handle_new_user()   new accounts start empty: the sign-up trigger only creates
--                       the profile (it used to give every new client an
--                       illustrative EUR 10,000 + 5,000 opening position).
--
-- Accounts created before this migration keep the transactions they have.
-- Safe to re-run, like the earlier migrations.
-- =============================================================================

alter table public.profiles add column if not exists is_demo boolean not null default false;

-- At most one Demo account.
create unique index if not exists profiles_single_demo_idx on public.profiles (is_demo) where is_demo;

comment on column public.profiles.is_demo is
  'The Demo account, shown on the public preview; set by AlgoTrading publish_track_record.py.';

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, company)
  values (new.id, new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'company')
  on conflict (id) do nothing;
  return new;
end
$$;

-- Trigger-only function: must not be callable via /rest/v1/rpc (Supabase security advisor).
revoke execute on function public.handle_new_user() from public, anon, authenticated;
