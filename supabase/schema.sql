-- Crypto Academy Telugu · paid access schema (run once in Supabase → SQL Editor)
-- Who can read what is decided here, by row-level security, not by the website.
--   subscriptions : one row per paying user; a user can read only their own row; nobody can write from the site
--   live_state    : the current live setups and open trades, written only by the scanner (service-role key);
--                   readable only by signed-in users whose subscription is active and not expired

create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  plan text not null default 'monthly',
  status text not null default 'active' check (status in ('active', 'cancelled', 'halted')),
  current_period_end timestamptz not null,
  note text,
  updated_at timestamptz not null default now()
);
alter table public.subscriptions enable row level security;
drop policy if exists "read own subscription" on public.subscriptions;
create policy "read own subscription" on public.subscriptions
  for select to authenticated using (auth.uid() = user_id);
-- no insert / update / delete policies: only the service role (server) and the SQL editor can change subscriptions

create table if not exists public.live_state (
  id int primary key default 1 check (id = 1),
  t timestamptz not null,
  data jsonb not null
);
alter table public.live_state enable row level security;
drop policy if exists "subscribers read live state" on public.live_state;
create policy "subscribers read live state" on public.live_state
  for select to authenticated using (
    exists (select 1 from public.subscriptions s
            where s.user_id = auth.uid() and s.status = 'active' and s.current_period_end > now())
  );
-- no write policies: the scanner writes with the service-role key, which bypasses RLS

-- Admin helper: give (or extend) access by e-mail. Run in the SQL editor, for example:
--   select public.grant_subscription('subscriber@example.com', 30);
-- The person must have signed in once on the Account page first, so their user exists.
create or replace function public.grant_subscription(p_email text, p_days int, p_plan text default 'monthly')
returns timestamptz
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid; new_end timestamptz;
begin
  select id into uid from auth.users where lower(email) = lower(p_email);
  if uid is null then raise exception 'No user with e-mail %: ask them to sign in on the Account page first', p_email; end if;
  insert into public.subscriptions (user_id, plan, status, current_period_end, updated_at)
  values (uid, p_plan, 'active', now() + make_interval(days => p_days), now())
  on conflict (user_id) do update
    set plan = excluded.plan, status = 'active', updated_at = now(),
        current_period_end = greatest(public.subscriptions.current_period_end, now()) + make_interval(days => p_days)
  returning current_period_end into new_end;
  return new_end;
end $$;
-- only the database owner (SQL editor) may call it, never the website
revoke all on function public.grant_subscription(text, int, text) from public, anon, authenticated;

create or replace function public.cancel_subscription(p_email text)
returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  update public.subscriptions set status = 'cancelled', updated_at = now()
  where user_id = (select id from auth.users where lower(email) = lower(p_email));
end $$;
revoke all on function public.cancel_subscription(text) from public, anon, authenticated;

-- Who is subscribed (SQL editor only):
--   select u.email, s.plan, s.status, s.current_period_end from public.subscriptions s join auth.users u on u.id = s.user_id order by s.current_period_end;
