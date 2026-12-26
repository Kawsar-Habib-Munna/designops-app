-- Workspace: the simple "my tasks" dashboard at /workspace for team members and hired people.
-- Run this once in the Supabase SQL editor. Safe to run again.
--
-- Team members keep their normal account and see only their own tasks there.
-- Hired people get a real login (email + password) that is NOT a team account:
--   * no row in profiles, so is_team_member() is false and every team table (clients, projects, budgets, tasks...) stays closed to them
--   * they can only call the three functions below, which touch their own hired tasks and nothing else

-- 1. a hired person can be linked to a login
alter table hired_people add column if not exists user_id uuid references auth.users(id) on delete set null;
create unique index if not exists hired_people_user_key on hired_people (user_id) where user_id is not null;

-- 2. new logins marked account_type = 'hired' (like 'client') get no profile row
create or replace function public.handle_new_user()
returns trigger as $$
begin
  if coalesce(new.raw_user_meta_data->>'account_type', 'team') in ('client', 'hired') then
    return new;
  end if;
  insert into public.profiles (id, full_name, account_type)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.email), 'team');
  return new;
end;
$$ language plpgsql security definer;

-- 3. a hired person reads their own tasks (with the project name only, nothing else about the project)
create or replace function public.workspace_hired_tasks()
returns table (
  id uuid, title text, description text, priority text, status text, due_date date,
  checklist jsonb, project_id uuid, project_name text, completed_at timestamptz, created_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select t.id, t.title, t.description, t.priority, t.status, t.due_date,
         t.checklist, t.project_id, p.name, t.completed_at, t.created_at
  from hired_tasks t
  join hired_people hp on hp.id = t.person_id
  left join projects p on p.id = t.project_id
  where hp.user_id = auth.uid()
  order by t.created_at desc
$$;

-- 4. mark one of their own tasks done / not done
create or replace function public.workspace_hired_set_done(p_task uuid, p_done boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  update hired_tasks t
     set status = case when p_done then 'done' else 'todo' end,
         completed_at = case when p_done then now() else null end
   where t.id = p_task
     and exists (select 1 from hired_people hp where hp.id = t.person_id and hp.user_id = auth.uid());
end;
$$;

-- 5. tick / untick one checklist step of one of their own tasks
create or replace function public.workspace_hired_set_check(p_task uuid, p_index int, p_done boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  update hired_tasks t
     set checklist = jsonb_set(t.checklist, array[p_index::text, 'done'], to_jsonb(p_done))
   where t.id = p_task
     and p_index >= 0 and p_index < jsonb_array_length(t.checklist)
     and exists (select 1 from hired_people hp where hp.id = t.person_id and hp.user_id = auth.uid());
end;
$$;

revoke all on function public.workspace_hired_tasks() from public;
revoke all on function public.workspace_hired_set_done(uuid, boolean) from public;
revoke all on function public.workspace_hired_set_check(uuid, int, boolean) from public;
grant execute on function public.workspace_hired_tasks() to authenticated;
grant execute on function public.workspace_hired_set_done(uuid, boolean) to authenticated;
grant execute on function public.workspace_hired_set_check(uuid, int, boolean) to authenticated;

-- 6. hired tasks can also be "in_progress" and "review" (before: only "todo" and "done")
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'public.hired_tasks'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%status%' loop
    execute format('alter table public.hired_tasks drop constraint %I', c.conname);
  end loop;
end $$;
alter table hired_tasks add constraint hired_tasks_status_check check (status in ('todo', 'in_progress', 'review', 'done'));

-- a hired person moves one of their own tasks to any status (done also ticks every step)
create or replace function public.workspace_hired_set_status(p_task uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_status not in ('todo', 'in_progress', 'review', 'done') then
    raise exception 'Unknown status %', p_status;
  end if;
  update hired_tasks t
     set status = p_status,
         completed_at = case when p_status = 'done' then coalesce(t.completed_at, now()) else null end,
         checklist = case when p_status = 'done'
           then coalesce((select jsonb_agg(jsonb_set(e, '{done}', 'true'::jsonb)) from jsonb_array_elements(t.checklist) e), '[]'::jsonb)
           else t.checklist end
   where t.id = p_task
     and exists (select 1 from hired_people hp where hp.id = t.person_id and hp.user_id = auth.uid());
end;
$$;
revoke all on function public.workspace_hired_set_status(uuid, text) from public;
grant execute on function public.workspace_hired_set_status(uuid, text) to authenticated;

-- 7. a profile photo for hired people (set from Tasks > Hired tasks > "Add photo")
alter table hired_people add column if not exists avatar_url text;
