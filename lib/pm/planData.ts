// Project planning: reads a project's tasks, milestones and dependencies, and saves changes to them. Each read falls back to
// fewer columns (or none of the new pm_ tables) when the optional setup has not been run, so the page works on whatever the
// database has today and says what is missing. Writes touch only: a task's due date, a milestone's dates, and the pm_ tables.
import { supabase } from '../supabaseClient';
import type { Dep, PlanMilestone, PlanTask } from './plan';

export type PlanProject = {
  id: string;
  name: string;
  status: string;
  progress: number | null;
  start_date: string | null;
  due_date: string | null;
  budget: number | null;
  currency: string | null;
  client: string | null;
  manager: { id: string; full_name: string; avatar_color: string | null; avatar_url: string | null } | null;
};

export type PlanData = {
  error: string | null;
  project: PlanProject | null;
  milestones: PlanMilestone[];
  tasks: PlanTask[];
  deps: Dep[];
  planReady: boolean; // the pm_ tables (planned start dates and dependencies) exist
  milestoneDates: boolean; // milestones have a start date
  milestoneLinks: boolean; // tasks can sit under a milestone
};

type RawTask = { id: string; title: string; status: string; due_date: string | null; milestone_id?: string | null; is_blocked: boolean | null; progress: number | null; assignee?: { full_name: string } | { full_name: string }[] | null };
const first = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

type Loose = { data: unknown[] | null; error: { message: string } | null };

export async function fetchPlan(projectId: string): Promise<PlanData> {
  const base = 'id, name, status, progress, start_date, due_date';
  const rich = `${base}, budget, currency, clients(company_name), manager:profiles!project_manager_id(id, full_name, avatar_color, avatar_url)`;
  let pr = await supabase.from('projects').select(rich).eq('id', projectId).maybeSingle();
  if (pr.error) pr = await supabase.from('projects').select(`${base}, clients(company_name)`).eq('id', projectId).maybeSingle();

  const msCols = 'id, title, due_date, completed_at, progress';
  let ms: Loose = await supabase.from('milestones').select(`${msCols}, start_date`).eq('project_id', projectId).order('due_date');
  const milestoneDates = !ms.error;
  if (ms.error) ms = await supabase.from('milestones').select(msCols).eq('project_id', projectId).order('due_date');

  const tCols = 'id, title, status, due_date, is_blocked, progress, assignee:profiles!assignee_id(full_name)';
  let tk: Loose = await supabase.from('tasks').select(`${tCols}, milestone_id`).eq('project_id', projectId);
  const milestoneLinks = !tk.error;
  if (tk.error) tk = await supabase.from('tasks').select(tCols).eq('project_id', projectId);

  const rawTasks = (tk.data as unknown as RawTask[]) ?? [];
  const ids = rawTasks.map((t) => t.id);
  const [plan, deps] = await Promise.all([
    ids.length > 0 ? supabase.from('pm_task_plan').select('task_id, start_date').in('task_id', ids) : Promise.resolve({ data: [], error: null }),
    supabase.from('pm_task_dependencies').select('id, task_id, depends_on_task_id, lag_days').eq('project_id', projectId),
  ]);
  const planReady = !plan.error && !deps.error;
  const starts = new Map(((plan.data as { task_id: string; start_date: string }[]) ?? []).map((p) => [p.task_id, p.start_date]));

  const p = pr.data as unknown as (Omit<PlanProject, 'client' | 'manager'> & { clients?: { company_name: string } | { company_name: string }[] | null; manager?: PlanProject['manager'] | PlanProject['manager'][] }) | null;
  return {
    error: pr.error?.message ?? tk.error?.message ?? null,
    project: p ? { id: p.id, name: p.name, status: p.status, progress: p.progress, start_date: p.start_date, due_date: p.due_date, budget: p.budget ?? null, currency: p.currency ?? null, client: first(p.clients)?.company_name ?? null, manager: first(p.manager) } : null,
    milestones: ((ms.data as unknown as Omit<PlanMilestone, 'start_date'>[]) ?? []).map((m) => ({ ...m, start_date: (m as PlanMilestone).start_date ?? null })),
    tasks: rawTasks.map((t): PlanTask => ({ id: t.id, title: t.title, status: t.status, due_date: t.due_date, start_date: starts.get(t.id) ?? null, milestone_id: t.milestone_id ?? null, is_blocked: t.is_blocked, progress: t.progress, assignee: first(t.assignee)?.full_name ?? null })),
    deps: planReady ? ((deps.data as Dep[]) ?? []).map((d) => ({ ...d, lag_days: d.lag_days ?? 0 })) : [],
    planReady,
    milestoneDates,
    milestoneLinks,
  };
}

type Result = { error: string | null };
const msg = (e: { message: string } | null | undefined): Result => ({ error: e?.message ?? null });

// a task ends on its due date; its planned start is kept only when it is earlier (a longer bar)
export async function saveTaskDates(id: string, start: string, end: string, planReady: boolean, userId: string | null): Promise<Result> {
  const upd = await supabase.from('tasks').update({ due_date: end }).eq('id', id);
  if (upd.error) return msg(upd.error);
  if (!planReady) return { error: null };
  if (start < end) return msg((await supabase.from('pm_task_plan').upsert({ task_id: id, start_date: start, updated_by: userId, updated_at: new Date().toISOString() })).error);
  return msg((await supabase.from('pm_task_plan').delete().eq('task_id', id)).error);
}

export async function saveMilestoneDates(id: string, start: string, end: string, hasStart: boolean): Promise<Result> {
  return msg((await supabase.from('milestones').update(hasStart ? { start_date: start, due_date: end } : { due_date: end }).eq('id', id)).error);
}

export async function addDependency(projectId: string, taskId: string, dependsOn: string, lag: number, userId: string | null): Promise<Result> {
  return msg((await supabase.from('pm_task_dependencies').insert({ project_id: projectId, task_id: taskId, depends_on_task_id: dependsOn, lag_days: lag, created_by: userId })).error);
}
export async function removeDependency(id: string): Promise<Result> {
  return msg((await supabase.from('pm_task_dependencies').delete().eq('id', id)).error);
}
export async function setDependencyLag(id: string, lag: number): Promise<Result> {
  return msg((await supabase.from('pm_task_dependencies').update({ lag_days: lag }).eq('id', id)).error);
}

// only the milestones, read again (their progress changes when a task moves)
export async function fetchMilestonesOnly(projectId: string, withStart: boolean): Promise<PlanMilestone[]> {
  const cols = 'id, title, due_date, completed_at, progress';
  const r = await supabase.from('milestones').select(withStart ? `${cols}, start_date` : cols).eq('project_id', projectId).order('due_date');
  return ((r.data as unknown as PlanMilestone[]) ?? []).map((m) => ({ ...m, start_date: m.start_date ?? null }));
}
