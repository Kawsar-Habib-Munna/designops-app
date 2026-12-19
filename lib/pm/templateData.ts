// Templates: reads and saves templates, reads a project's structure, and applies a template to a project (adds its milestones
// and tasks). The templates table (sql/pm_templates.sql) is optional. Applying only ADDS rows to milestones and tasks, the same
// way the dashboard does when you add them by hand; nothing existing is changed or removed.
import { supabase } from '../supabaseClient';
import { cleanStructure, fromProject, instantiate, type SrcMilestone, type SrcTask, type Structure } from './templates';

export type Template = { id: string; name: string; description: string | null; structure: Structure; created_at: string };
export type TplProject = { id: string; name: string; status: string; start_date: string | null; client: string | null };
export type TemplateData = { error: string | null; ready: boolean; templates: Template[]; projects: TplProject[] };

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

export async function fetchTemplates(): Promise<TemplateData> {
  const [pr, tp] = await Promise.all([
    supabase.from('projects').select('id, name, status, start_date, clients(company_name)').order('name'),
    supabase.from('pm_templates').select('id, name, description, structure, created_at').order('created_at', { ascending: false }),
  ]);
  type RawP = Omit<TplProject, 'client'> & { clients?: { company_name: string } | { company_name: string }[] | null };
  return {
    error: pr.error?.message ?? null,
    ready: !tp.error,
    templates: tp.error ? [] : ((tp.data as unknown as (Omit<Template, 'structure'> & { structure: unknown })[]) ?? []).map((t) => ({ ...t, structure: cleanStructure(t.structure) })),
    projects: ((pr.data as unknown as RawP[]) ?? []).filter((p) => p.status !== 'draft').map(({ clients, ...p }) => ({ ...p, client: one(clients)?.company_name ?? null })),
  };
}

type Result = { error: string | null };
export async function saveTemplate(name: string, description: string, structure: Structure, userId: string | null): Promise<Result> {
  return { error: (await supabase.from('pm_templates').insert({ name: name.trim(), description: description.trim() || null, structure, created_by: userId })).error?.message ?? null };
}
export async function deleteTemplate(id: string): Promise<Result> {
  return { error: (await supabase.from('pm_templates').delete().eq('id', id)).error?.message ?? null };
}

// the milestones and tasks a project has now, as a template structure
export async function structureOfProject(projectId: string): Promise<{ error: string | null; structure: Structure }> {
  const mCols = 'id, title, due_date';
  let ms: { data: unknown[] | null; error: { message: string } | null } = await supabase.from('milestones').select(`${mCols}, start_date`).eq('project_id', projectId).order('position').order('due_date');
  if (ms.error) ms = await supabase.from('milestones').select(mCols).eq('project_id', projectId).order('due_date');
  const tCols = 'id, title, due_date, priority, estimated_hours';
  let tk: { data: unknown[] | null; error: { message: string } | null } = await supabase.from('tasks').select(`${tCols}, milestone_id`).eq('project_id', projectId).order('due_date');
  if (tk.error) tk = await supabase.from('tasks').select(tCols).eq('project_id', projectId).order('due_date');
  const tasks = (tk.data as unknown as (SrcTask & { id: string })[]) ?? [];
  const plan = tasks.length ? await supabase.from('pm_task_plan').select('task_id, start_date').in('task_id', tasks.map((t) => t.id)) : { data: [], error: null };
  const starts = new Map(((plan.error ? [] : plan.data) as { task_id: string; start_date: string }[]).map((p) => [p.task_id, p.start_date]));
  return {
    error: ms.error?.message ?? tk.error?.message ?? null,
    structure: fromProject(
      ((ms.data as unknown as SrcMilestone[]) ?? []).map((m) => ({ ...m, start_date: m.start_date ?? null })),
      tasks.map((t) => ({ ...t, milestone_id: t.milestone_id ?? null, start_date: starts.get(t.id) ?? null })),
    ),
  };
}

export async function projectCounts(projectId: string): Promise<{ milestones: number; tasks: number }> {
  const [m, t] = await Promise.all([
    supabase.from('milestones').select('id', { count: 'exact', head: true }).eq('project_id', projectId),
    supabase.from('tasks').select('id', { count: 'exact', head: true }).eq('project_id', projectId),
  ]);
  return { milestones: m.count ?? 0, tasks: t.count ?? 0 };
}

export async function applyTemplate(projectId: string, s: Structure, startDate: string, userId: string | null): Promise<{ error: string | null; milestones: number; tasks: number }> {
  const plan = instantiate(s, startDate);
  const keyToId = new Map<string, string>();
  if (plan.milestones.length > 0) {
    const base = await supabase.from('milestones').select('position').eq('project_id', projectId).order('position', { ascending: false }).limit(1);
    const next = ((base.data as { position: number }[] | null)?.[0]?.position ?? -1) + 1;
    const rows = plan.milestones.map((m) => ({ project_id: projectId, title: m.title, due_date: m.end, progress: 0, position: next + m.position }));
    let ins = await supabase.from('milestones').insert(rows.map((r, i) => ({ ...r, start_date: plan.milestones[i].start }))).select('id');
    if (ins.error) ins = await supabase.from('milestones').insert(rows).select('id'); // the start-date setup is not run yet
    if (ins.error) return { error: ins.error.message, milestones: 0, tasks: 0 };
    ((ins.data as { id: string }[]) ?? []).forEach((r, i) => keyToId.set(plan.milestones[i].key, r.id));
  }
  let made = 0;
  if (plan.tasks.length > 0) {
    const rows = plan.tasks.map((t) => ({ project_id: projectId, title: t.title, due_date: t.due, assigned_date: t.start ?? t.due, priority: t.priority, estimated_hours: t.estimatedHours, status: 'todo', created_by: userId }));
    let ins = await supabase.from('tasks').insert(rows.map((r, i) => ({ ...r, milestone_id: plan.tasks[i].milestone ? keyToId.get(plan.tasks[i].milestone as string) ?? null : null }))).select('id');
    if (ins.error) ins = await supabase.from('tasks').insert(rows).select('id'); // tasks cannot sit under a milestone yet
    if (ins.error) return { error: `The milestones were added, but the tasks were not: ${ins.error.message}`, milestones: plan.milestones.length, tasks: 0 };
    const ids = (ins.data as { id: string }[]) ?? [];
    made = ids.length;
    const starts = ids.map((r, i) => (plan.tasks[i].start ? { task_id: r.id, start_date: plan.tasks[i].start, updated_by: userId } : null)).filter((x): x is { task_id: string; start_date: string; updated_by: string | null } => !!x);
    if (starts.length > 0) await supabase.from('pm_task_plan').insert(starts); // planned starts; skipped quietly when that table is not set up
  }
  return { error: null, milestones: plan.milestones.length, tasks: made };
}
