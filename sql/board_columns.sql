-- Board columns: the columns of the Kanban board (/board) become editable: rename, recolour, reorder, add, delete.
-- Safe to run again. A task keeps its stage in tasks.workflow_stage (plain text), so nothing about tasks changes: a column is just
-- a stage key plus the label, colour and place it is shown with. The board falls back to the built-in nine columns until this runs.
-- Read: any team member. Add, change, delete: admins only. "backlog" (the start) and "completed" (the end, marks tasks done)
-- are kept by the app: they can be renamed and recoloured but not deleted.

create table if not exists board_columns (
  key text primary key check (length(btrim(key)) > 0),
  label text not null check (length(btrim(label)) > 0),
  color text not null default '#8F86FF',
  position int not null default 0
);

alter table board_columns enable row level security;
drop policy if exists "team reads board_columns" on board_columns;
create policy "team reads board_columns" on board_columns for select using (public.is_team_member());
drop policy if exists "admins insert board_columns" on board_columns;
create policy "admins insert board_columns" on board_columns for insert with check (coalesce((select is_admin from profiles where id = auth.uid()), false));
drop policy if exists "admins update board_columns" on board_columns;
create policy "admins update board_columns" on board_columns for update
  using (coalesce((select is_admin from profiles where id = auth.uid()), false))
  with check (coalesce((select is_admin from profiles where id = auth.uid()), false));
drop policy if exists "admins delete board_columns" on board_columns;
create policy "admins delete board_columns" on board_columns for delete using (coalesce((select is_admin from profiles where id = auth.uid()), false));

-- the nine columns the board has today (left alone if you already changed them)
insert into board_columns (key, label, color, position) values
  ('backlog', 'Backlog', '#A3A3AE', 1),
  ('ready', 'Ready', '#4FC3F7', 2),
  ('wireframing', 'Wireframing', '#5B4FE8', 3),
  ('ui_design', 'UI Design', '#8F86FF', 4),
  ('ux_review', 'UX Review', '#F5A524', 5),
  ('client_review', 'Client Review', '#E5484D', 6),
  ('revision', 'Revision', '#FF8A65', 7),
  ('handoff', 'Ready for Handoff', '#3CCB7F', 8),
  ('completed', 'Completed', '#17A34A', 9)
on conflict (key) do nothing;
