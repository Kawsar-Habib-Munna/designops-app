// Project planning (Gantt): the scheduling rules as plain functions of the data, no database and no screen, so they can be
// tested on their own (tests/pm/plan.test.mjs). Dates are 'YYYY-MM-DD' strings and every calculation is in whole days.
//
// How a task becomes a bar: it ends on its due date (the day it counts on for its milestone) and starts on its planned
// start date; with no planned start it is a one-day bar. A task with no due date cannot be drawn: it is "unscheduled".
// Dependencies are finish-to-start: a task may start the day after the task it depends on ends (plus an optional lag).

export type PlanTask = {
  id: string;
  title: string;
  status: string;
  due_date: string | null;
  start_date: string | null; // the planned start (from pm_task_plan), when there is one
  milestone_id: string | null;
  is_blocked: boolean | null;
  progress: number | null;
  assignee: string | null;
};
export type PlanMilestone = { id: string; title: string; start_date: string | null; due_date: string | null; completed_at: string | null; progress: number | null };
export type Dep = { id: string; task_id: string; depends_on_task_id: string; lag_days: number };

export type Bar = {
  id: string;
  kind: 'milestone' | 'task';
  title: string;
  start: string;
  end: string;
  milestoneId: string | null; // for a task: the milestone it sits under
  done: boolean;
  progress: number;
  blocked: boolean;
  assignee: string | null;
};

const DAY = 86400000;
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
export function addDays(iso: string, n: number): string {
  const d = new Date(Date.parse(iso) + n * DAY);
  return d.toISOString().slice(0, 10);
}
export const maxDay = (a: string, b: string) => (a > b ? a : b);
export const minDay = (a: string, b: string) => (a < b ? a : b);

export function taskBar(t: PlanTask): Bar | null {
  if (!t.due_date) return null;
  const start = t.start_date && t.start_date <= t.due_date ? t.start_date : t.due_date;
  return { id: t.id, kind: 'task', title: t.title, start, end: t.due_date, milestoneId: t.milestone_id, done: t.status === 'done', progress: t.status === 'done' ? 100 : t.progress ?? 0, blocked: !!t.is_blocked && t.status !== 'done', assignee: t.assignee };
}

export function milestoneBar(m: PlanMilestone): Bar | null {
  if (!m.due_date) return null;
  const start = m.start_date && m.start_date <= m.due_date ? m.start_date : m.due_date;
  return { id: m.id, kind: 'milestone', title: m.title, start, end: m.due_date, milestoneId: null, done: !!m.completed_at, progress: m.completed_at ? 100 : m.progress ?? 0, blocked: false, assignee: null };
}

// ---------------------------------------------------------------- the timeline
export type Range = { start: string; end: string; days: number };
// the dates the chart covers: every bar, today, and a week of room on each side
export function chartRange(bars: Bar[], today: string, extra: (string | null)[] = []): Range {
  const all = [today, ...extra.filter((x): x is string => !!x), ...bars.flatMap((b) => [b.start, b.end])];
  const lo = all.reduce(minDay);
  const hi = all.reduce(maxDay);
  const start = addDays(lo, -7);
  const end = addDays(hi, 14);
  return { start, end, days: daysBetween(start, end) + 1 };
}

// ---------------------------------------------------------------- dependencies
export type Conflict = { dep: Dep; days: number };
// A dependency is broken when the task starts before the one it waits for has finished (plus the lag).
// `days` is how many days too early it starts.
export function findConflicts(bars: Map<string, Bar>, deps: Dep[]): Conflict[] {
  const out: Conflict[] = [];
  for (const d of deps) {
    const pred = bars.get(d.depends_on_task_id);
    const succ = bars.get(d.task_id);
    if (!pred || !succ) continue;
    const earliest = addDays(pred.end, 1 + (d.lag_days || 0));
    if (succ.start < earliest) out.push({ dep: d, days: daysBetween(succ.start, earliest) });
  }
  return out;
}

// would "task waits for dependsOn" create a loop (dependsOn already waits, directly or not, for task)?
export function wouldCycle(deps: Dep[], taskId: string, dependsOn: string): boolean {
  if (taskId === dependsOn) return true;
  const seen = new Set<string>();
  const stack = [dependsOn];
  while (stack.length > 0) {
    const cur = stack.pop() as string;
    if (cur === taskId) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const d of deps) if (d.task_id === cur) stack.push(d.depends_on_task_id);
  }
  return false;
}

export type Move = { id: string; start: string; end: string };
// Pushes later whatever has to move so that every dependency holds again after `movedId` changed: each task that waits for
// a moved task starts after it ends, keeping its own length, and so on down the chain. Tasks are only ever pushed later.
export function cascade(bars: Map<string, Bar>, deps: Dep[], movedId: string): Move[] {
  const now = new Map(bars);
  const moved: Move[] = [];
  const queue = [movedId];
  let guard = 0;
  while (queue.length > 0 && guard++ < 5000) {
    const id = queue.shift() as string;
    const pred = now.get(id);
    if (!pred) continue;
    for (const d of deps) {
      if (d.depends_on_task_id !== id) continue;
      const succ = now.get(d.task_id);
      if (!succ) continue;
      const earliest = addDays(pred.end, 1 + (d.lag_days || 0));
      if (succ.start < earliest) {
        const shift = daysBetween(succ.start, earliest);
        const next = { ...succ, start: addDays(succ.start, shift), end: addDays(succ.end, shift) };
        now.set(succ.id, next);
        const at = moved.findIndex((m) => m.id === succ.id);
        if (at >= 0) moved[at] = { id: succ.id, start: next.start, end: next.end };
        else moved.push({ id: succ.id, start: next.start, end: next.end });
        queue.push(succ.id);
      }
    }
  }
  return moved;
}

// every task that depends on `id`, directly or not
export function downstream(deps: Dep[], id: string): string[] {
  const seen = new Set<string>();
  const stack = [id];
  while (stack.length > 0) {
    const cur = stack.pop() as string;
    for (const d of deps) if (d.depends_on_task_id === cur && !seen.has(d.task_id)) {
      seen.add(d.task_id);
      stack.push(d.task_id);
    }
  }
  return [...seen];
}

// ---------------------------------------------------------------- moving and resizing a bar
export type Drag = 'move' | 'start' | 'end';
// The new dates of a bar after dragging by `delta` days. A bar always lasts at least one day; the start and the end never
// cross. `within` keeps a task inside its milestone (a move slides to the edge, a resize stops at it).
export function dragged(bar: Pick<Bar, 'start' | 'end'>, mode: Drag, delta: number, within?: { start: string | null; end: string | null }): { start: string; end: string } {
  let { start, end } = bar;
  if (mode === 'move') {
    let d = delta;
    if (within?.start && addDays(start, d) < within.start) d = daysBetween(start, within.start);
    if (within?.end && addDays(end, d) > within.end) d = daysBetween(end, within.end);
    start = addDays(start, d);
    end = addDays(end, d);
  } else if (mode === 'start') {
    start = minDay(addDays(start, delta), end);
    if (within?.start) start = maxDay(start, within.start);
  } else {
    end = maxDay(addDays(end, delta), start);
    if (within?.end) end = minDay(end, within.end);
  }
  return { start, end };
}

// tasks under a milestone but outside its dates: they count on the milestone's nearest day instead, so say so
export function outsideMilestone(bar: Bar, ms: Bar | undefined): boolean {
  return !!ms && (bar.end > ms.end || bar.end < ms.start);
}
