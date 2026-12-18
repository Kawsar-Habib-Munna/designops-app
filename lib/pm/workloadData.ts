// Workload and time: reads the team, their open tasks and the time they logged, and saves time entries. The time table
// (sql/pm_time.sql) is optional: without it the workload still works and the Time tab says what is missing.
import { supabase } from '../supabaseClient';
import type { WEntry, WPerson, WTask } from './workload';

export type WorkloadData = {
  error: string | null;
  people: WPerson[];
  tasks: WTask[];
  entries: WEntry[]; // time logged in the weeks asked for
  timeReady: boolean; // the time table exists
};

type RawTask = Omit<WTask, 'project'> & { projects?: { name: string } | { name: string }[] | null };
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

export async function fetchWorkload(from: string, to: string): Promise<WorkloadData> {
  const cols = 'id, full_name, role, avatar_color, avatar_url';
  let pr = await supabase.from('profiles').select(cols).eq('account_type', 'team').order('full_name');
  if (pr.error) pr = await supabase.from('profiles').select(cols).order('full_name');

  const tk = await supabase
    .from('tasks')
    .select('id, title, project_id, assignee_id, status, priority, due_date, is_blocked, estimated_hours, projects(name)')
    .neq('status', 'done');
  const te = await supabase.from('pm_time_entries').select('id, task_id, user_id, work_date, minutes, note').gte('work_date', from).lte('work_date', to).order('work_date');

  return {
    error: pr.error?.message ?? tk.error?.message ?? null,
    people: (pr.data as unknown as WPerson[]) ?? [],
    tasks: ((tk.data as unknown as RawTask[]) ?? []).map(({ projects, ...t }): WTask => ({ ...t, project: one(projects)?.name ?? null, estimated_hours: t.estimated_hours === null ? null : Number(t.estimated_hours) })),
    entries: te.error ? [] : ((te.data as unknown as WEntry[]) ?? []),
    timeReady: !te.error,
  };
}

type Result = { error: string | null };
export async function logTime(taskId: string, workDate: string, minutes: number, note: string): Promise<Result> {
  const { error } = await supabase.from('pm_time_entries').insert({ task_id: taskId, work_date: workDate, minutes, note: note.trim() || null });
  return { error: error?.message ?? null };
}
export async function deleteTime(id: string): Promise<Result> {
  const { error } = await supabase.from('pm_time_entries').delete().eq('id', id);
  return { error: error?.message ?? null };
}

// titles for the tasks an entry points at (a finished task is not in the open list)
export async function taskTitles(ids: string[]): Promise<Map<string, { title: string; project: string | null }>> {
  if (ids.length === 0) return new Map();
  const { data } = await supabase.from('tasks').select('id, title, projects(name)').in('id', ids);
  return new Map(((data as unknown as { id: string; title: string; projects?: { name: string } | { name: string }[] | null }[]) ?? []).map((t) => [t.id, { title: t.title, project: one(t.projects)?.name ?? null }]));
}
