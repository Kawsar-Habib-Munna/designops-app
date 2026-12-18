-- Risk register (Control Center, phase 4): the things that could go wrong on a project, how likely and how bad, and who handles them.
-- Safe to run again. Everything here is new. Read: any team member. Add, change, delete: an admin or the project's own manager.

-- same helper as sql/pm_planning.sql (repeated so this file runs on its own)
create or replace function public.pm_can_edit_project(pid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false)
      or exists (select 1 from projects p where p.id = pid and p.project_manager_id = auth.uid())
$$;

create table if not exists pm_risks (
  id uuid default gen_random_uuid() primary key,
  project_id uuid not null references projects(id) on delete cascade,
  title text not null check (length(btrim(title)) > 0),
  description text,
  probability smallint not null default 3 check (probability between 1 and 5), -- 1 rare ... 5 almost certain
  impact smallint not null default 3 check (impact between 1 and 5),           -- 1 minor ... 5 severe
  score smallint generated always as (probability * impact) stored,
  status text not null default 'open' check (status in ('open', 'mitigating', 'occurred', 'closed')),
  owner_id uuid references profiles(id) on delete set null,
  mitigation text,
  due_date date,                                                                -- when the mitigation should be done
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index if not exists idx_pm_risks_project on pm_risks(project_id);
create index if not exists idx_pm_risks_status on pm_risks(status);

create or replace function public.pm_risks_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists pm_risks_touch_trg on pm_risks;
create trigger pm_risks_touch_trg before update on pm_risks for each row execute procedure public.pm_risks_touch();

alter table pm_risks enable row level security;
drop policy if exists "team reads pm_risks" on pm_risks;
create policy "team reads pm_risks" on pm_risks for select using (public.is_team_member());
drop policy if exists "editors insert pm_risks" on pm_risks;
create policy "editors insert pm_risks" on pm_risks for insert with check (public.pm_can_edit_project(project_id));
drop policy if exists "editors update pm_risks" on pm_risks;
create policy "editors update pm_risks" on pm_risks for update using (public.pm_can_edit_project(project_id)) with check (public.pm_can_edit_project(project_id));
drop policy if exists "editors delete pm_risks" on pm_risks;
create policy "editors delete pm_risks" on pm_risks for delete using (public.pm_can_edit_project(project_id));
