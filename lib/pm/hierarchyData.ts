// Project hierarchy: reads the projects, phases, milestones, tasks and checklist items, and saves phases. The phase tables
// (sql/pm_phases.sql) are optional: without them the tree has no Phase level and says what to run.
import { supabase } from '../supabaseClient';
import type { HMilestone, HPhase, HProject, HSub, HTask } from './hierarchy';

export type HierarchyData = {
  error: string | null;
  phasesReady: boolean;
  projects: HProject[];
  phases: HPhase[];
  milestonePhase: Map<string, string>;
  milestones: HMilestone[];
  tasks: HTask[];
  subtasks: HSub[];
};

type Loose = { data: unknown[] | null; error: { message: string } | null };
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

export async function fetchHierarchy(): Promise<HierarchyData> {
  const pr = await supabase.from('projects').select('id, name, status, progress, clients(company_name)').order('name');
  const mCols = 'id, project_id, title, due_date, completed_at, progress';
  let ms: Loose = await supabase.from('milestones').select(`${mCols}, start_date`);
  if (ms.error) ms = await supabase.from('milestones').select(mCols);
  const tCols = 'id, project_id, title, status, due_date, progress, is_blocked, assignee:profiles!assignee_id(full_name)';
  let tk: Loose = await supabase.from('tasks').select(`${tCols}, milestone_id`);
  if (tk.error) tk = await supabase.from('tasks').select(tCols);
  const [sub, ph, link] = await Promise.all([
    supabase.from('checklist_items').select('task_id, label, is_done, position'),
    supabase.from('pm_phases').select('id, project_id, title, position'),
    supabase.from('pm_milestone_phase').select('milestone_id, phase_id'),
  ]);
  type RawP = Omit<HProject, 'client'> & { clients?: { company_name: string } | { company_name: string }[] | null };
  type RawT = Omit<HTask, 'assignee'> & { assignee?: { full_name: string } | { full_name: string }[] | null };
  const phasesReady = !ph.error && !link.error;
  return {
    error: pr.error?.message ?? ms.error?.message ?? tk.error?.message ?? null,
    phasesReady,
    projects: ((pr.data as unknown as RawP[]) ?? []).filter((p) => p.status !== 'draft').map(({ clients, ...p }) => ({ ...p, client: one(clients)?.company_name ?? null })),
    phases: phasesReady ? ((ph.data as unknown as HPhase[]) ?? []) : [],
    milestonePhase: new Map(phasesReady ? ((link.data as { milestone_id: string; phase_id: string }[]) ?? []).map((l) => [l.milestone_id, l.phase_id] as const) : []),
    milestones: ((ms.data as unknown as HMilestone[]) ?? []).map((m) => ({ ...m, start_date: m.start_date ?? null })),
    tasks: ((tk.data as unknown as RawT[]) ?? []).map(({ assignee, ...t }): HTask => ({ ...t, milestone_id: t.milestone_id ?? null, assignee: one(assignee)?.full_name ?? null })),
    subtasks: sub.error ? [] : ((sub.data as unknown as HSub[]) ?? []),
  };
}

type Result = { error: string | null };
export async function addPhase(projectId: string, title: string, position: number, userId: string | null): Promise<Result> {
  return { error: (await supabase.from('pm_phases').insert({ project_id: projectId, title: title.trim(), position, created_by: userId })).error?.message ?? null };
}
export async function renamePhase(id: string, title: string): Promise<Result> {
  return { error: (await supabase.from('pm_phases').update({ title: title.trim() }).eq('id', id)).error?.message ?? null };
}
export async function deletePhase(id: string): Promise<Result> {
  return { error: (await supabase.from('pm_phases').delete().eq('id', id)).error?.message ?? null };
}
// put a milestone in a phase (or take it out of any phase)
export async function setMilestonePhase(milestoneId: string, phaseId: string | null): Promise<Result> {
  if (!phaseId) return { error: (await supabase.from('pm_milestone_phase').delete().eq('milestone_id', milestoneId)).error?.message ?? null };
  return { error: (await supabase.from('pm_milestone_phase').upsert({ milestone_id: milestoneId, phase_id: phaseId })).error?.message ?? null };
}
