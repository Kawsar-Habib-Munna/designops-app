// Project flow: the saves behind the page. Milestones are written the same way ProjectMilestones.tsx writes them, so the rest of
// the dashboard sees exactly the same rows. Phases use the tables of sql/pm_phases.sql.
import { supabase } from '../supabaseClient';
import { setMilestonePhase } from './hierarchyData';

type Result = { error: string | null };
const msg = (e: { message: string } | null | undefined): Result => ({ error: e?.message ?? null });

export async function addMilestone(projectId: string, title: string, start: string | null, due: string | null, phaseId: string | null, position: number): Promise<Result> {
  const base = { project_id: projectId, title: title.trim(), due_date: due || null, progress: 0, position };
  // the project page shows a start and an end date; fall back to the end date only when the start-date setup is not run yet
  let ins = await supabase.from('milestones').insert({ ...base, start_date: start || due || null }).select('id').single();
  if (ins.error) ins = await supabase.from('milestones').insert(base).select('id').single();
  if (ins.error || !ins.data) return msg(ins.error ?? { message: 'The milestone was not saved.' });
  return phaseId ? setMilestonePhase((ins.data as { id: string }).id, phaseId) : { error: null };
}

export async function editMilestone(id: string, patch: { title?: string; due_date?: string | null }): Promise<Result> {
  return msg((await supabase.from('milestones').update(patch).eq('id', id)).error);
}

// only for a milestone with no task under it (otherwise its progress comes from the tasks)
export async function toggleMilestone(id: string, done: boolean, today: string): Promise<Result> {
  return msg((await supabase.from('milestones').update(done ? { completed_at: today, progress: 100 } : { completed_at: null, progress: 0 }).eq('id', id)).error);
}

export async function removeMilestone(id: string): Promise<Result> {
  return msg((await supabase.from('milestones').delete().eq('id', id)).error);
}

// write the order of a project's phases: position 1, 2, 3 ... in the given order
export async function savePhaseOrder(ids: string[]): Promise<Result> {
  for (let i = 0; i < ids.length; i++) {
    const r = await supabase.from('pm_phases').update({ position: i + 1 }).eq('id', ids[i]);
    if (r.error) return msg(r.error);
  }
  return { error: null };
}

export async function addPhases(projectId: string, titles: string[], startAt: number, userId: string | null): Promise<Result> {
  const rows = titles.map((t, i) => ({ project_id: projectId, title: t.trim(), position: startAt + i, created_by: userId }));
  return msg((await supabase.from('pm_phases').insert(rows)).error);
}
