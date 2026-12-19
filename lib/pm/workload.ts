// Workload and time: how loaded each person is for a week, worked out from their real open tasks and logged time. Plain
// functions of the data (no database, no screen) so the rules can be tested on their own (tests/pm/workload.test.mjs).
//
// Planned load for a week = the estimated hours of the person's open tasks that are due in that week, plus any open task that
// is already overdue (it still has to be done). Tasks with no estimate count as 0 hours and are reported, so nobody looks free
// only because estimates are missing. Load % = planned / weekly capacity.

export const RULES = {
  weekHours: 40, // a full week's capacity
  busyAt: 0.8, // from 80% of capacity: busy
  overAt: 1.0001, // above 100%: overloaded
};

export type WPerson = { id: string; full_name: string; role: string | null; avatar_color: string | null; avatar_url: string | null };
export type WTask = {
  id: string;
  title: string;
  project_id: string | null;
  project: string | null;
  assignee_id: string | null;
  status: string;
  priority: string | null;
  due_date: string | null;
  is_blocked: boolean | null;
  estimated_hours: number | null;
};
export type WEntry = { id: string; task_id: string; user_id: string; work_date: string; minutes: number; note: string | null };

export type Level = 'free' | 'ok' | 'busy' | 'over';
export type WorkRow = {
  person: WPerson | null; // null = tasks nobody is assigned to
  open: number;
  overdue: number;
  dueWeek: number;
  blocked: number;
  plannedHours: number; // see the top of this file
  noEstimate: number; // open tasks of the week (or overdue) that have no estimate
  loggedMinutes: number; // time logged in the week
  byDay: number[]; // minutes logged on each of the 7 days
  load: number; // plannedHours / weekHours
  level: Level;
};

const DAY = 86400000;
export const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * DAY).toISOString().slice(0, 10);
// the Monday of the week that contains `iso`
export function weekStartOf(iso: string): string {
  const dow = new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(iso, -((dow + 6) % 7));
}
export const weekDays = (start: string) => Array.from({ length: 7 }, (_, i) => addDays(start, i));

export function levelFor(load: number, plannedHours: number): Level {
  if (load >= RULES.overAt) return 'over';
  if (load >= RULES.busyAt) return 'busy';
  return plannedHours > 0 ? 'ok' : 'free';
}

export function buildWorkload(people: WPerson[], tasks: WTask[], entries: WEntry[], weekStart: string, today: string): WorkRow[] {
  const days = weekDays(weekStart);
  const weekEnd = days[6];
  const groups: (WPerson | null)[] = [...people, null];
  const rows = groups.map((person): WorkRow => {
    const mine = tasks.filter((t) => (person ? t.assignee_id === person.id : !t.assignee_id) && t.status !== 'done');
    const overdueT = mine.filter((t) => t.due_date && t.due_date < today);
    const weekT = mine.filter((t) => t.due_date && t.due_date >= weekStart && t.due_date <= weekEnd);
    // an overdue task is counted once, even when the viewed week is the one it fell due in
    const planned = [...new Map([...overdueT, ...weekT].map((t) => [t.id, t])).values()];
    const plannedHours = planned.reduce((s, t) => s + (t.estimated_hours ?? 0), 0);
    const byDay = days.map(() => 0);
    if (person) for (const e of entries) {
      if (e.user_id !== person.id) continue;
      const i = days.indexOf(e.work_date);
      if (i >= 0) byDay[i] += e.minutes;
    }
    const load = plannedHours / RULES.weekHours;
    return {
      person,
      open: mine.length,
      overdue: overdueT.length,
      dueWeek: weekT.length,
      blocked: mine.filter((t) => t.is_blocked).length,
      plannedHours,
      noEstimate: planned.filter((t) => !t.estimated_hours).length,
      loggedMinutes: byDay.reduce((s, m) => s + m, 0),
      byDay,
      load,
      level: levelFor(load, plannedHours),
    };
  });
  // people first, most loaded on top; the "unassigned" row stays last and only appears when it has work
  const people_ = rows.filter((r) => r.person).sort((a, b) => b.load - a.load || b.open - a.open || (a.person?.full_name ?? '').localeCompare(b.person?.full_name ?? ''));
  const nobody = rows.find((r) => !r.person);
  return nobody && nobody.open > 0 ? [...people_, nobody] : people_;
}

export const hoursText = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h ${m}m`;
};
