-- Hired tasks: people we hire for a project who never log in. Only a name is kept. Their tasks live in their own table, so
-- they can never count in a project, milestone or team progress, and only an admin can read or change them.
-- Safe to run again.

create or replace function public.hired_is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false)
$$;

create table if not exists hired_people (
  id uuid default gen_random_uuid() primary key,
  full_name text not null,
  note text,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz default now()
);
create unique index if not exists hired_people_name_key on hired_people (lower(full_name));

create table if not exists hired_tasks (
  id uuid default gen_random_uuid() primary key,
  person_id uuid not null references hired_people(id) on delete cascade,
  project_id uuid references projects(id) on delete set null,
  title text not null,
  description text,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'todo' check (status in ('todo', 'done')),
  due_date date,
  estimated_hours numeric,
  checklist jsonb not null default '[]'::jsonb, -- [{ "label": "...", "done": false }]
  completed_at timestamptz,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz default now()
);
create index if not exists idx_hired_tasks_person on hired_tasks(person_id);

alter table hired_people enable row level security;
alter table hired_tasks enable row level security;
drop policy if exists "admin manages hired_people" on hired_people;
create policy "admin manages hired_people" on hired_people for all using (public.hired_is_admin()) with check (public.hired_is_admin());
drop policy if exists "admin manages hired_tasks" on hired_tasks;
create policy "admin manages hired_tasks" on hired_tasks for all using (public.hired_is_admin()) with check (public.hired_is_admin());
