// Milestone progress, shared by the screens. The database keeps the real numbers (sql/milestone_progress.sql); the
// day-by-day breakdown here uses the same rules so people can see where a milestone's percentage comes from.
import { supabase } from './supabaseClient';

export type Milestone = {
  id: string;
  title: string;
  start_date: string | null;
  due_date: string | null; // the end date
  completed_at: string | null;
  progress: number | null;
  auto_progress?: boolean; // true: calculated from the tasks and to-dos under it
};

export type WorkItem = {
  id: string;
  kind: 'task' | 'todo';
  title: string;
  milestone_id: string | null;
  due_date: string | null;
  pct: number; // 0..100
  done: boolean;
  doneOn: string | null; // the date it was finished
  assignee: string | null;
};

export type DayRow = { day: string; items: WorkItem[]; pct: number; share: number; earned: number };

export const MILESTONE_COLS = 'id, title, start_date, due_date, completed_at, progress, auto_progress';

export async function fetchMilestones(projectId: string): Promise<{ ready: boolean; milestones: Milestone[] }> {
  const full = await supabase.from('milestones').select(MILESTONE_COLS).eq('project_id', projectId).order('position').order('due_date');
  if (!full.error) return { ready: true, milestones: (full.data as Milestone[]) ?? [] };
  // the setup SQL has not been run yet: show what exists
  const basic = await supabase.from('milestones').select('id, title, due_date, completed_at, progress').eq('project_id', projectId).order('position').order('due_date');
  return { ready: false, milestones: ((basic.data as Omit<Milestone, 'start_date'>[]) ?? []).map((m) => ({ ...m, start_date: null })) };
}

type TaskRow = { id: string; title: string; milestone_id: string | null; due_date: string | null; status: string; progress: number | null; completed_at: string | null; profiles: { full_name: string } | { full_name: string }[] | null };
type TodoRow = { id: string; title: string; milestone_id: string | null; due_date: string | null; status: string; completed_at: string | null; profiles: { full_name: string } | { full_name: string }[] | null };
const nameOf = (p: TaskRow['profiles']) => (Array.isArray(p) ? p[0]?.full_name : p?.full_name) ?? null;

// every task and to-do of the project, whether it is under a milestone yet or not
export async function fetchWork(projectId: string): Promise<WorkItem[]> {
  const [t, d] = await Promise.all([
    supabase.from('tasks').select('id, title, milestone_id, due_date, status, progress, completed_at, profiles!assignee_id(full_name)').eq('project_id', projectId),
    supabase.from('todos').select('id, title, milestone_id, due_date, status, completed_at, profiles!assignee_id(full_name)').eq('project_id', projectId),
  ]);
  const tasks = (t.data as unknown as TaskRow[]) ?? [];
  const ids = tasks.map((x) => x.id);
  const checks = new Map<string, { done: number; all: number }>();
  if (ids.length > 0) {
    const c = await supabase.from('checklist_items').select('task_id, is_done').in('task_id', ids);
    for (const row of (c.data as { task_id: string; is_done: boolean }[]) ?? []) {
      const v = checks.get(row.task_id) ?? { done: 0, all: 0 };
      v.all += 1;
      if (row.is_done) v.done += 1;
      checks.set(row.task_id, v);
    }
  }
  return [
    ...tasks.map((x): WorkItem => ({ id: x.id, kind: 'task', title: x.title, milestone_id: x.milestone_id, due_date: x.due_date, pct: taskPct(x.status, x.progress, checks.get(x.id)), done: x.status === 'done', doneOn: x.completed_at?.slice(0, 10) ?? null, assignee: nameOf(x.profiles) })),
    ...(((d.data as unknown as TodoRow[]) ?? []).map((x): WorkItem => ({ id: x.id, kind: 'todo', title: x.title, milestone_id: x.milestone_id, due_date: x.due_date, pct: x.status === 'completed' ? 100 : 0, done: x.status === 'completed', doneOn: x.completed_at?.slice(0, 10) ?? null, assignee: nameOf(x.profiles) }))),
  ];
}

export function taskPct(status: string, progress: number | null, checklist?: { done: number; all: number }): number {
  if (status === 'done') return 100;
  if (checklist && checklist.all > 0) return (100 * checklist.done) / checklist.all;
  return progress ?? 0;
}

export function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// number of days in the milestone, both ends included
export function dayCount(start: string | null, end: string | null): number {
  if (!start || !end) return 1;
  return Math.max(Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1, 1);
}

// keeps a date inside the milestone
export function clampDay(day: string | null, m: { start_date: string | null; due_date: string | null }, fallback: string): string {
  let d = day || m.due_date || fallback;
  if (m.due_date && d > m.due_date) d = m.due_date;
  if (m.start_date && d < m.start_date) d = m.start_date;
  return d;
}

// the days that have work; each gets an equal share of the 100%
export function dayBreakdown(m: Milestone, work: WorkItem[]): DayRow[] {
  const byDay = new Map<string, WorkItem[]>();
  for (const w of work) {
    if (w.milestone_id !== m.id) continue;
    const day = clampDay(w.due_date, m, new Date().toISOString().slice(0, 10));
    byDay.set(day, [...(byDay.get(day) ?? []), w]);
  }
  const share = byDay.size > 0 ? 100 / byDay.size : 0;
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, items]) => {
      const pct = items.reduce((n, i) => n + i.pct, 0) / items.length;
      return { day, items, pct, share, earned: (share * pct) / 100 };
    });
}

export const milestonePct = (m: Milestone) => (m.completed_at ? 100 : Math.min(100, m.progress ?? 0));

// the project's progress: its milestones, weighted by their number of days
export function projectPct(list: Milestone[]): number | null {
  if (list.length === 0) return null;
  const w = list.reduce((n, m) => n + dayCount(m.start_date, m.due_date), 0);
  return Math.floor(list.reduce((n, m) => n + milestonePct(m) * dayCount(m.start_date, m.due_date), 0) / w + 0.000001);
}

export const shortDay = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export function rangeText(start: string | null, end: string | null): string {
  if (!end) return 'No dates set';
  if (!start) return `Ends ${shortDay(end)}`;
  const n = dayCount(start, end);
  return `${shortDay(start)} – ${shortDay(end)} · ${n} day${n === 1 ? '' : 's'}`;
}
