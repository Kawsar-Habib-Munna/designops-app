// Data for the /workspace dashboard (simple "my tasks" view). Team members read their own tasks from `tasks`; hired people
// (who have a login but no profile, see sql/workspace.sql) read theirs through three small database functions. Both are
// turned into the same WsTask shape so the page does not care which kind of person is signed in.
import { supabase } from './supabaseClient';

export type WsStatus = 'todo' | 'in_progress' | 'review' | 'done';
export type WsPriority = 'low' | 'normal' | 'high' | 'urgent';
export type WsCheck = { key: string; label: string; done: boolean };
export type WsTask = {
  id: string;
  kind: 'team' | 'hired';
  title: string;
  description: string | null;
  status: WsStatus;
  priority: WsPriority;
  dueDate: string | null;
  assignedDate: string | null;
  projectId: string | null;
  projectName: string | null;
  checks: WsCheck[];
};
export type WsPerson = { id: string; name: string; color: string | null; avatarUrl: string | null; kind: 'team' | 'hired'; role: string };
export type WsData = { person: WsPerson | null; tasks: WsTask[]; problem: null | 'setup' | 'no-access' | 'error'; message?: string };

export const STATUS_LABEL: Record<WsStatus, string> = { todo: 'Not started', in_progress: 'Working on it', review: 'In review', done: 'Done' };
export const PRIORITY_LABEL: Record<WsPriority, string> = { low: 'Low', normal: 'Medium', high: 'High', urgent: 'Critical' };

type TeamTaskRow = {
  id: string; title: string; description: string | null; status: WsStatus; priority: WsPriority;
  due_date: string | null; assigned_date: string | null; project_id: string | null;
  projects: { name: string } | { name: string }[] | null;
};
type HiredTaskRow = {
  id: string; title: string; description: string | null; priority: WsPriority; status: WsStatus; due_date: string | null;
  checklist: { label: string; done: boolean }[] | null; project_id: string | null; project_name: string | null; created_at: string;
};

// a timestamp as the person's own calendar day (YYYY-MM-DD)
function localDay(ts: string): string | null {
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? null : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export async function fetchWorkspace(userId: string, metaName: string): Promise<WsData> {
  const { data: profile } = await supabase.from('profiles').select('id, full_name, avatar_color, avatar_url, role').eq('id', userId).maybeSingle();

  if (profile) {
    const p = profile as { id: string; full_name: string; avatar_color: string | null; avatar_url: string | null; role: string | null };
    const person: WsPerson = { id: p.id, name: p.full_name, color: p.avatar_color, avatarUrl: p.avatar_url, kind: 'team', role: p.role || 'Designer' };
    const { data, error } = await supabase
      .from('tasks')
      .select('id, title, description, status, priority, due_date, assigned_date, project_id, projects(name)')
      .eq('assignee_id', userId)
      .order('due_date', { ascending: true, nullsFirst: false });
    if (error) return { person, tasks: [], problem: 'error', message: error.message };
    const rows = (data as unknown as TeamTaskRow[]) ?? [];
    const ids = rows.map((r) => r.id);
    const checks = new Map<string, WsCheck[]>();
    if (ids.length > 0) {
      const { data: items } = await supabase.from('checklist_items').select('id, task_id, label, is_done, position').in('task_id', ids).order('position');
      for (const c of (items as { id: string; task_id: string; label: string; is_done: boolean }[]) ?? []) {
        const list = checks.get(c.task_id) ?? [];
        list.push({ key: c.id, label: c.label, done: c.is_done });
        checks.set(c.task_id, list);
      }
    }
    const tasks: WsTask[] = rows.map((r) => ({
      id: r.id, kind: 'team', title: r.title, description: r.description, status: r.status, priority: r.priority,
      dueDate: r.due_date, assignedDate: r.assigned_date, projectId: r.project_id,
      projectName: (Array.isArray(r.projects) ? r.projects[0]?.name : r.projects?.name) ?? null,
      checks: checks.get(r.id) ?? [],
    }));
    return { person, tasks, problem: null };
  }

  // not a team account: a hired person, reading only their own tasks through the database function
  const { data, error } = await supabase.rpc('workspace_hired_tasks');
  if (error) {
    const missing = /workspace_hired_tasks|does not exist|schema cache/i.test(error.message);
    return { person: null, tasks: [], problem: missing ? 'setup' : 'error', message: error.message };
  }
  const rows = (data as HiredTaskRow[]) ?? [];
  const person: WsPerson = { id: userId, name: metaName || 'Welcome', color: null, avatarUrl: null, kind: 'hired', role: 'Designer' };
  const tasks: WsTask[] = rows.map((r) => ({
    id: r.id, kind: 'hired', title: r.title, description: r.description, status: r.status, priority: r.priority,
    dueDate: r.due_date, assignedDate: localDay(r.created_at), projectId: r.project_id, projectName: r.project_name,
    checks: (Array.isArray(r.checklist) ? r.checklist : []).map((c, i) => ({ key: String(i), label: c.label, done: !!c.done })),
  }));
  return { person, tasks, problem: null };
}

// 0-100 from the ticked steps of a task, or null when it has no steps
export function checksProgress(checks: WsCheck[]): number | null {
  return checks.length === 0 ? null : Math.round((checks.filter((c) => c.done).length / checks.length) * 100);
}

// Mark a task done (all its steps are ticked too) or open it again. Returns an error message, or null when it worked.
export async function setTaskDone(task: WsTask, done: boolean): Promise<string | null> {
  if (task.kind === 'hired') {
    const { error } = await supabase.rpc('workspace_hired_set_done', { p_task: task.id, p_done: done });
    return error?.message ?? null;
  }
  if (done && task.checks.length > 0) {
    const r = await supabase.from('checklist_items').update({ is_done: true }).eq('task_id', task.id);
    if (r.error) return r.error.message;
  }
  const patch = done
    ? { status: 'done', workflow_stage: 'completed', progress: 100 }
    : { status: 'todo', workflow_stage: 'backlog', progress: checksProgress(task.checks) ?? 0 };
  const { error } = await supabase.from('tasks').update(patch).eq('id', task.id);
  return error?.message ?? null;
}

export async function setCheckDone(task: WsTask, check: WsCheck, done: boolean): Promise<string | null> {
  if (task.kind === 'hired') {
    const { error } = await supabase.rpc('workspace_hired_set_check', { p_task: task.id, p_index: Number(check.key), p_done: done });
    return error?.message ?? null;
  }
  const r = await supabase.from('checklist_items').update({ is_done: done }).eq('id', check.key);
  if (r.error) return r.error.message;
  const next = task.checks.map((c) => (c.key === check.key ? { ...c, done } : c));
  const progress = checksProgress(next);
  if (progress !== null) await supabase.from('tasks').update({ progress }).eq('id', task.id);
  return null;
}

// Move a task to any status (a Kanban lane). Hired tasks use their own database function (sql/workspace.sql, part 6).
export async function setTaskStatus(task: WsTask, status: WsStatus): Promise<string | null> {
  if (task.kind === 'hired') {
    if (status === 'done') return setTaskDone(task, true);
    const { error } = await supabase.rpc('workspace_hired_set_status', { p_task: task.id, p_status: status });
    return error?.message ?? null;
  }
  if (status === 'done') return setTaskDone(task, true);
  const patch: Record<string, unknown> = { status };
  // taking a finished task up again puts it back at the start of the flow, like the full app does when it reopens one
  if (task.status === 'done') {
    patch.workflow_stage = 'backlog';
    patch.progress = checksProgress(task.checks) ?? 0;
  }
  const { error } = await supabase.from('tasks').update(patch).eq('id', task.id);
  return error?.message ?? null;
}
