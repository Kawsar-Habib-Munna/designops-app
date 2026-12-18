-- Project templates (Control Center, phase 5): a saved set of milestones and tasks with dates counted in days from a start day.
-- Safe to run again. Everything here is new. Read: any team member. Add, change, delete: admins only.
-- Applying a template to a project is done by the page, using the milestones and tasks tables as they are.

create table if not exists pm_templates (
  id uuid default gen_random_uuid() primary key,
  name text not null check (length(btrim(name)) > 0),
  description text,
  structure jsonb not null default '{"milestones":[],"tasks":[]}'::jsonb
    check (jsonb_typeof(structure) = 'object' and jsonb_typeof(structure->'milestones') = 'array' and jsonb_typeof(structure->'tasks') = 'array'),
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create or replace function public.pm_templates_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists pm_templates_touch_trg on pm_templates;
create trigger pm_templates_touch_trg before update on pm_templates for each row execute procedure public.pm_templates_touch();

alter table pm_templates enable row level security;
drop policy if exists "team reads pm_templates" on pm_templates;
create policy "team reads pm_templates" on pm_templates for select using (public.is_team_member());
drop policy if exists "admins insert pm_templates" on pm_templates;
create policy "admins insert pm_templates" on pm_templates for insert with check (coalesce((select is_admin from profiles where id = auth.uid()), false));
drop policy if exists "admins update pm_templates" on pm_templates;
create policy "admins update pm_templates" on pm_templates for update
  using (coalesce((select is_admin from profiles where id = auth.uid()), false))
  with check (coalesce((select is_admin from profiles where id = auth.uid()), false));
drop policy if exists "admins delete pm_templates" on pm_templates;
create policy "admins delete pm_templates" on pm_templates for delete using (coalesce((select is_admin from profiles where id = auth.uid()), false));
