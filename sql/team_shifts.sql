-- Team shifts: who works when, day by day (the Shifts page shows them as a week grid, with each person's tasks for that day).
-- Safe to run again. Everything here is new; nothing existing is changed.
-- Read: any team member. Add, change, delete: admins only (the Schedule page under Management uses this same table).
-- A row is one shift of one person on one day: kind 'work' with a start and an end time (an end before the start means the shift runs
-- past midnight), or kind 'off' for a day off. A day can have several 'work' rows (a split shift). A day with no row has no shift set.

create table if not exists team_shifts (
  id uuid default gen_random_uuid() primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  shift_date date not null,
  kind text not null default 'work' check (kind in ('work', 'off')),
  start_time time,
  end_time time,
  created_by uuid default auth.uid() references profiles(id) on delete set null,
  created_at timestamptz default now(),
  check (kind = 'off' or (start_time is not null and end_time is not null))
);
create index if not exists idx_team_shifts_date on team_shifts(shift_date);

-- one shift per day was the first version: allow several shifts in a day (but not the same start twice, and one day off a day)
alter table team_shifts drop constraint if exists team_shifts_user_id_shift_date_key;
create unique index if not exists idx_team_shifts_slot on team_shifts(user_id, shift_date, start_time) where kind = 'work';
create unique index if not exists idx_team_shifts_off on team_shifts(user_id, shift_date) where kind = 'off';

-- hired people (sql/hired_tasks.sql) get shifts too: user_id then holds a hired_people id, so it can no longer point only at profiles
alter table team_shifts drop constraint if exists team_shifts_user_id_fkey;

alter table team_shifts enable row level security;
drop policy if exists "team reads team_shifts" on team_shifts;
create policy "team reads team_shifts" on team_shifts for select using (public.is_team_member());
drop policy if exists "admins insert team_shifts" on team_shifts;
create policy "admins insert team_shifts" on team_shifts for insert with check (coalesce((select is_admin from profiles where id = auth.uid()), false));
drop policy if exists "admins update team_shifts" on team_shifts;
create policy "admins update team_shifts" on team_shifts for update
  using (coalesce((select is_admin from profiles where id = auth.uid()), false))
  with check (coalesce((select is_admin from profiles where id = auth.uid()), false));
drop policy if exists "admins delete team_shifts" on team_shifts;
create policy "admins delete team_shifts" on team_shifts for delete using (coalesce((select is_admin from profiles where id = auth.uid()), false));
