-- Time tracking (Control Center, phase 3): who worked how long on which task, day by day. Safe to run again.
-- Everything here is new; the tasks table and its existing "logged hours" box are not changed.
-- Read: any team member. Add: a team member, for themselves. Change or delete: the person who logged it, or an admin.

create table if not exists pm_time_entries (
  id uuid default gen_random_uuid() primary key,
  task_id uuid not null references tasks(id) on delete cascade,
  project_id uuid references projects(id) on delete cascade,
  user_id uuid not null default auth.uid() references profiles(id) on delete cascade,
  work_date date not null default current_date,
  minutes int not null check (minutes >= 1 and minutes <= 1440),
  note text,
  created_at timestamptz default now()
);
create index if not exists idx_pm_time_user_date on pm_time_entries(user_id, work_date);
create index if not exists idx_pm_time_task on pm_time_entries(task_id);
create index if not exists idx_pm_time_project on pm_time_entries(project_id);

-- the project always comes from the task, so an entry can never point at the wrong project
create or replace function public.pm_time_set_project() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.project_id := (select project_id from tasks where id = new.task_id);
  return new;
end $$;
drop trigger if exists pm_time_set_project_trg on pm_time_entries;
create trigger pm_time_set_project_trg before insert or update of task_id, project_id on pm_time_entries for each row execute procedure public.pm_time_set_project();

alter table pm_time_entries enable row level security;
drop policy if exists "team reads pm_time_entries" on pm_time_entries;
create policy "team reads pm_time_entries" on pm_time_entries for select using (public.is_team_member());
drop policy if exists "members log own time" on pm_time_entries;
create policy "members log own time" on pm_time_entries for insert with check (public.is_team_member() and user_id = auth.uid());
drop policy if exists "owner or admin updates time" on pm_time_entries;
create policy "owner or admin updates time" on pm_time_entries for update
  using (user_id = auth.uid() or coalesce((select is_admin from profiles where id = auth.uid()), false))
  with check (user_id = auth.uid() or coalesce((select is_admin from profiles where id = auth.uid()), false));
drop policy if exists "owner or admin deletes time" on pm_time_entries;
create policy "owner or admin deletes time" on pm_time_entries for delete
  using (user_id = auth.uid() or coalesce((select is_admin from profiles where id = auth.uid()), false));
