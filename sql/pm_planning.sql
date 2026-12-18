-- Project Planning (Control Center, phase 2): task start dates and task dependencies for the Gantt chart. Safe to run again.
-- Everything here is new (pm_ tables); the tasks table itself is not changed. A task's end is still its due date.
-- Read: any team member. Change: an admin, or the project's own manager.

create or replace function public.pm_can_edit_project(pid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false)
      or exists (select 1 from projects p where p.id = pid and p.project_manager_id = auth.uid())
$$;

create or replace function public.pm_can_edit_task(tid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from tasks t where t.id = tid and public.pm_can_edit_project(t.project_id))
$$;

-- the day a task is planned to start (without a row it is a one-day task on its due date)
create table if not exists pm_task_plan (
  task_id uuid primary key references tasks(id) on delete cascade,
  start_date date not null,
  updated_by uuid references profiles(id) on delete set null,
  updated_at timestamptz default now()
);

-- "task_id waits for depends_on_task_id": it may start the day after that one ends, plus lag_days
create table if not exists pm_task_dependencies (
  id uuid default gen_random_uuid() primary key,
  project_id uuid not null references projects(id) on delete cascade,
  task_id uuid not null references tasks(id) on delete cascade,
  depends_on_task_id uuid not null references tasks(id) on delete cascade,
  lag_days int not null default 0 check (lag_days >= 0 and lag_days <= 365),
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz default now(),
  constraint pm_dep_not_self check (task_id <> depends_on_task_id),
  constraint pm_dep_unique unique (task_id, depends_on_task_id)
);
create index if not exists idx_pm_dep_project on pm_task_dependencies(project_id);
create index if not exists idx_pm_dep_pred on pm_task_dependencies(depends_on_task_id);

-- both tasks must belong to the project, and a task may never end up waiting for itself, however indirectly
create or replace function public.pm_dep_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from tasks where id in (new.task_id, new.depends_on_task_id) and project_id = new.project_id) <> 2 then
    raise exception 'Both tasks must belong to this project';
  end if;
  if exists (
    with recursive up(id) as (
      select new.depends_on_task_id
      union
      select d.depends_on_task_id from pm_task_dependencies d join up on d.task_id = up.id
    )
    select 1 from up where id = new.task_id
  ) then
    raise exception 'This would make the tasks wait for each other in a loop';
  end if;
  return new;
end $$;
drop trigger if exists pm_dep_guard_trg on pm_task_dependencies;
create trigger pm_dep_guard_trg before insert or update of task_id, depends_on_task_id, project_id on pm_task_dependencies for each row execute procedure public.pm_dep_guard();

alter table pm_task_plan enable row level security;
alter table pm_task_dependencies enable row level security;
drop policy if exists "team reads pm_task_plan" on pm_task_plan;
create policy "team reads pm_task_plan" on pm_task_plan for select using (public.is_team_member());
drop policy if exists "editors insert pm_task_plan" on pm_task_plan;
create policy "editors insert pm_task_plan" on pm_task_plan for insert with check (public.pm_can_edit_task(task_id));
drop policy if exists "editors update pm_task_plan" on pm_task_plan;
create policy "editors update pm_task_plan" on pm_task_plan for update using (public.pm_can_edit_task(task_id)) with check (public.pm_can_edit_task(task_id));
drop policy if exists "editors delete pm_task_plan" on pm_task_plan;
create policy "editors delete pm_task_plan" on pm_task_plan for delete using (public.pm_can_edit_task(task_id));

drop policy if exists "team reads pm_task_dependencies" on pm_task_dependencies;
create policy "team reads pm_task_dependencies" on pm_task_dependencies for select using (public.is_team_member());
drop policy if exists "editors insert pm_task_dependencies" on pm_task_dependencies;
create policy "editors insert pm_task_dependencies" on pm_task_dependencies for insert with check (public.pm_can_edit_project(project_id));
drop policy if exists "editors update pm_task_dependencies" on pm_task_dependencies;
create policy "editors update pm_task_dependencies" on pm_task_dependencies for update using (public.pm_can_edit_project(project_id)) with check (public.pm_can_edit_project(project_id));
drop policy if exists "editors delete pm_task_dependencies" on pm_task_dependencies;
create policy "editors delete pm_task_dependencies" on pm_task_dependencies for delete using (public.pm_can_edit_project(project_id));
