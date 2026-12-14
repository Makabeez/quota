-- Quota: per-user day log and user-level settings.
-- Everything lives in `public` so the Data API can serve it.

-- days: one row per (user, date). Kind is one of office/home/mission/off.
-- country is set only for mission days ('FR' or 'OTHER'); null otherwise.
-- fraction is 1 for a full day or 0.5 for a half day.
create table public.days (
  user_id    text         not null default auth.uid() references auth."user"(id) on delete cascade,
  date       date         not null,
  kind       text         not null,
  country    text,
  fraction   numeric(2,1) not null,
  updated_at timestamptz  not null default now(),
  primary key (user_id, date),
  constraint days_kind_check     check (kind in ('office', 'home', 'mission', 'off')),
  constraint days_country_check  check (
    (kind = 'mission' and country in ('FR', 'OTHER'))
    or (kind <> 'mission' and country is null)
  ),
  constraint days_fraction_check check (fraction in (1, 0.5))
);

-- settings: one row per user, holding the year they picked and their work rate.
create table public.settings (
  user_id    text         not null primary key default auth.uid() references auth."user"(id) on delete cascade,
  year       integer      not null,
  work_rate  numeric(3,2) not null,
  updated_at timestamptz  not null default now(),
  constraint settings_work_rate_check check (work_rate >= 0.5 and work_rate <= 1)
);

-- updated_at trigger: the column default only fires on INSERT, so without a
-- trigger an UPDATE (or an UPSERT that turns into one) keeps a stale timestamp.
create or replace function public.set_updated_at() returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger days_set_updated_at
  before update on public.days
  for each row execute function public.set_updated_at();

create trigger settings_set_updated_at
  before update on public.settings
  for each row execute function public.set_updated_at();

-- RLS is enabled automatically on every new public table; state it anyway.
alter table public.days     enable row level security;
alter table public.settings enable row level security;

-- Policies for `days`. Each matches rows where user_id = the caller's auth.uid().
-- `auth.uid()` is wrapped in (select ...) so Postgres evaluates it once per statement.
-- SELECT: a signed-in caller sees only their own days.
create policy "days_select_own" on public.days for select
  to authenticated using ((select auth.uid()) = user_id);

-- INSERT: a signed-in caller may insert only a row whose user_id is themselves.
-- The column's `default auth.uid()` fills this in automatically when the client omits it.
create policy "days_insert_own" on public.days for insert
  to authenticated with check ((select auth.uid()) = user_id);

-- UPDATE: a signed-in caller may update only their own rows (USING), and may not
-- change user_id to someone else's id (WITH CHECK). Both halves are required:
-- without WITH CHECK, Postgres falls back to USING for the new row, which would
-- let a user reassign their row to another user.
create policy "days_update_own" on public.days for update
  to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- DELETE: a signed-in caller may delete only their own rows.
create policy "days_delete_own" on public.days for delete
  to authenticated using ((select auth.uid()) = user_id);

-- Policies for `settings`, same shape as `days`.
create policy "settings_select_own" on public.settings for select
  to authenticated using ((select auth.uid()) = user_id);

create policy "settings_insert_own" on public.settings for insert
  to authenticated with check ((select auth.uid()) = user_id);

create policy "settings_update_own" on public.settings for update
  to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "settings_delete_own" on public.settings for delete
  to authenticated using ((select auth.uid()) = user_id);

-- The Data API reaches a table only after a GRANT; RLS then filters the rows.
-- No grants to `anon`: guest mode is served entirely by the browser's LocalStore,
-- so signed-out callers must not reach the backend tables.
grant select, insert, update, delete on public.days     to authenticated;
grant select, insert, update, delete on public.settings to authenticated;
