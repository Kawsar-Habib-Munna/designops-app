-- Milestone progress. Safe to run again.
-- A milestone has a start date and an end date (due_date). Tasks and to-dos can be put under it. Its 100% is split
-- equally across the days that have work (a task belongs to the day of its due date), and each day earns its share
-- according to how far that day's work has got. The project's progress is the average of its milestones, weighted by
-- their number of days. All of it is kept up to date here, by triggers, however a task is changed.

alter table milestones add column if not exists start_date date;
alter table milestones add column if not exists auto_progress boolean not null default false; -- true: calculated from tasks
alter table tasks add column if not exists milestone_id uuid references milestones(id) on delete set null;
alter table tasks add column if not exists completed_at timestamptz;
alter table todos add column if not exists milestone_id uuid references milestones(id) on delete set null;
create index if not exists idx_tasks_milestone on tasks(milestone_id);
create index if not exists idx_todos_milestone on todos(milestone_id);

-- when a task was finished (used to mark late work)
create or replace function public.stamp_task_completed() returns trigger language plpgsql as $$
begin
  if new.status = 'done' then
    if new.completed_at is null then new.completed_at := now(); end if;
  else
    new.completed_at := null;
  end if;
  return new;
end $$;
drop trigger if exists tasks_stamp_completed on tasks;
create trigger tasks_stamp_completed before insert or update on tasks for each row execute procedure public.stamp_task_completed();

-- work can only sit under a milestone of its own project (moving it to another project takes it out)
create or replace function public.keep_milestone_in_project() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.milestone_id is not null and not exists (select 1 from milestones m where m.id = new.milestone_id and m.project_id is not distinct from new.project_id) then
    new.milestone_id := null;
  end if;
  return new;
end $$;
drop trigger if exists tasks_keep_milestone on tasks;
create trigger tasks_keep_milestone before insert or update on tasks for each row execute procedure public.keep_milestone_in_project();
drop trigger if exists todos_keep_milestone on todos;
create trigger todos_keep_milestone before insert or update on todos for each row execute procedure public.keep_milestone_in_project();

create or replace function public.recalc_milestone(mid uuid) returns void language plpgsql security definer set search_path = public as $$
declare
  m milestones%rowtype;
  n int;
  pct int;
begin
  if mid is null then return; end if;
  select * into m from milestones where id = mid;
  if not found then return; end if;

  with items as (
    -- a task: done = 100, otherwise its checklist, otherwise its saved number
    select t.due_date,
      case when t.status = 'done' then 100::numeric
           else coalesce(
             (select 100.0 * count(*) filter (where c.is_done) / nullif(count(*), 0) from checklist_items c where c.task_id = t.id),
             t.progress, 0)::numeric
      end as p
    from tasks t where t.milestone_id = mid
    union all
    select d.due_date, case when d.status = 'completed' then 100::numeric else 0::numeric end
    from todos d where d.milestone_id = mid
  ),
  placed as (
    -- the day the work counts on, kept inside the milestone's dates
    select greatest(coalesce(m.start_date, '-infinity'::date), least(coalesce(due_date, m.due_date, current_date), coalesce(m.due_date, 'infinity'::date))) as day, p
    from items
  ),
  per_day as (select day, avg(p) as p from placed group by day)
  select count(*), floor(avg(p) + 0.000001)::int into n, pct from per_day;

  if n > 0 then
    update milestones
       set progress = pct, auto_progress = true, completed_at = case when pct >= 100 then coalesce(completed_at, current_date) else null end
     where id = mid
       and (progress is distinct from pct or auto_progress is not true or (completed_at is not null) is distinct from (pct >= 100));
  elsif m.auto_progress then
    -- the last piece of work was removed
    update milestones set progress = 0, auto_progress = false, completed_at = null where id = mid;
  end if;
end $$;

create or replace function public.recalc_project_progress(pid uuid) returns void language plpgsql security definer set search_path = public as $$
declare
  n int;
  pct int;
begin
  if pid is null then return; end if;
  select count(*), floor(sum((case when completed_at is not null then 100 else coalesce(progress, 0) end) * w)::numeric / nullif(sum(w), 0) + 0.000001)::int
    into n, pct
    from (select completed_at, progress, greatest(coalesce(due_date - start_date + 1, 1), 1) as w from milestones where project_id = pid) x;
  if n > 0 then
    update projects set progress = pct where id = pid and status is distinct from 'completed' and progress is distinct from pct;
  end if;
end $$;

create or replace function public.sync_milestone_from_work() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'INSERT' then perform public.recalc_milestone(old.milestone_id); end if;
  if tg_op <> 'DELETE' then perform public.recalc_milestone(new.milestone_id); end if;
  return null;
end $$;
drop trigger if exists tasks_sync_milestone on tasks;
create trigger tasks_sync_milestone after insert or update or delete on tasks for each row execute procedure public.sync_milestone_from_work();
drop trigger if exists todos_sync_milestone on todos;
create trigger todos_sync_milestone after insert or update or delete on todos for each row execute procedure public.sync_milestone_from_work();

create or replace function public.sync_milestone_from_checklist() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'INSERT' then perform public.recalc_milestone((select milestone_id from tasks where id = old.task_id)); end if;
  if tg_op <> 'DELETE' then perform public.recalc_milestone((select milestone_id from tasks where id = new.task_id)); end if;
  return null;
end $$;
drop trigger if exists checklist_sync_milestone on checklist_items;
create trigger checklist_sync_milestone after insert or update or delete on checklist_items for each row execute procedure public.sync_milestone_from_checklist();

create or replace function public.sync_after_milestone_dates() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.recalc_milestone(new.id);
  return null;
end $$;
drop trigger if exists milestones_dates_changed on milestones;
create trigger milestones_dates_changed after update of start_date, due_date on milestones for each row execute procedure public.sync_after_milestone_dates();

create or replace function public.sync_project_from_milestone() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'INSERT' then perform public.recalc_project_progress(old.project_id); end if;
  if tg_op <> 'DELETE' then perform public.recalc_project_progress(new.project_id); end if;
  return null;
end $$;
drop trigger if exists milestones_sync_project on milestones;
create trigger milestones_sync_project after insert or delete or update of progress, completed_at, start_date, due_date, project_id on milestones for each row execute procedure public.sync_project_from_milestone();

-- existing data: finished tasks get a finish time, old milestones get a start date (the day after the one before it,
-- or the project's start), and every project's progress is worked out once
update tasks set completed_at = coalesce(updated_at, now()) where status = 'done' and completed_at is null;
with ordered as (
  select m.id, m.due_date, lag(m.due_date) over (partition by m.project_id order by m.due_date, m.position, m.created_at) as prev_end, p.start_date as project_start
  from milestones m join projects p on p.id = m.project_id
  where m.due_date is not null
)
update milestones m set start_date = least(coalesce(o.prev_end + 1, o.project_start, o.due_date), o.due_date)
from ordered o where m.id = o.id and m.start_date is null;
select public.recalc_project_progress(id) from projects where exists (select 1 from milestones where milestones.project_id = projects.id);
