-- Phases (Control Center): a layer between a project and its milestones, so a big project reads
-- Project > Phase > Milestone > Task > Subtask. Safe to run again. Everything here is new; the milestones table is not changed:
-- which phase a milestone belongs to is kept in its own small table. A milestone with no phase simply sits outside any phase.
-- Read: any team member. Add, change, delete: an admin or the project's own manager.

-- same helper as sql/pm_planning.sql (repeated so this file runs on its own)
create or replace function public.pm_can_edit_project(pid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false)
      or exists (select 1 from projects p where p.id = pid and p.project_manager_id = auth.uid())
$$;

create table if not exists pm_phases (
  id uuid default gen_random_uuid() primary key,
  project_id uuid not null references projects(id) on delete cascade,
  title text not null check (length(btrim(title)) > 0),
  position int not null default 0,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz default now()
);
create index if not exists idx_pm_phases_project on pm_phases(project_id, position);

-- a milestone belongs to at most one phase, and only a phase of its own project
create table if not exists pm_milestone_phase (
  milestone_id uuid primary key references milestones(id) on delete cascade,
  phase_id uuid not null references pm_phases(id) on delete cascade
);
create index if not exists idx_pm_milestone_phase_phase on pm_milestone_phase(phase_id);

create or replace function public.pm_milestone_phase_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select project_id from milestones where id = new.milestone_id) is distinct from (select project_id from pm_phases where id = new.phase_id) then
    raise exception 'The milestone and the phase must belong to the same project';
  end if;
  return new;
end $$;
drop trigger if exists pm_milestone_phase_guard_trg on pm_milestone_phase;
create trigger pm_milestone_phase_guard_trg before insert or update on pm_milestone_phase for each row execute procedure public.pm_milestone_phase_guard();

alter table pm_phases enable row level security;
alter table pm_milestone_phase enable row level security;
drop policy if exists "team reads pm_phases" on pm_phases;
create policy "team reads pm_phases" on pm_phases for select using (public.is_team_member());
drop policy if exists "editors insert pm_phases" on pm_phases;
create policy "editors insert pm_phases" on pm_phases for insert with check (public.pm_can_edit_project(project_id));
drop policy if exists "editors update pm_phases" on pm_phases;
create policy "editors update pm_phases" on pm_phases for update using (public.pm_can_edit_project(project_id)) with check (public.pm_can_edit_project(project_id));
drop policy if exists "editors delete pm_phases" on pm_phases;
create policy "editors delete pm_phases" on pm_phases for delete using (public.pm_can_edit_project(project_id));

drop policy if exists "team reads pm_milestone_phase" on pm_milestone_phase;
create policy "team reads pm_milestone_phase" on pm_milestone_phase for select using (public.is_team_member());
drop policy if exists "editors insert pm_milestone_phase" on pm_milestone_phase;
create policy "editors insert pm_milestone_phase" on pm_milestone_phase for insert
  with check (exists (select 1 from pm_phases p where p.id = phase_id and public.pm_can_edit_project(p.project_id)));
drop policy if exists "editors update pm_milestone_phase" on pm_milestone_phase;
create policy "editors update pm_milestone_phase" on pm_milestone_phase for update
  using (exists (select 1 from pm_phases p where p.id = phase_id and public.pm_can_edit_project(p.project_id)))
  with check (exists (select 1 from pm_phases p where p.id = phase_id and public.pm_can_edit_project(p.project_id)));
drop policy if exists "editors delete pm_milestone_phase" on pm_milestone_phase;
create policy "editors delete pm_milestone_phase" on pm_milestone_phase for delete
  using (exists (select 1 from pm_phases p where p.id = phase_id and public.pm_can_edit_project(p.project_id)));
