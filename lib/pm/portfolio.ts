// Projects Control Center: the rules behind it, as plain functions of the data (no database, no screen). Everything is
// read from what the dashboard already has: projects, milestones, tasks and paid invoices. Nothing here writes anything.
// Dates are 'YYYY-MM-DD' strings. The tests are in tests/pm/portfolio.test.mjs.

export type HealthLevel = 'green' | 'amber' | 'red';
export type Reason = { level: 'red' | 'amber' | 'info'; text: string };
export type Health = { level: HealthLevel; label: string; reasons: Reason[]; behind: number | null };

export type PmProject = {
  id: string;
  name: string;
  status: string;
  progress: number | null;
  budget: number | null;
  currency: string | null;
  start_date: string | null;
  due_date: string | null;
  client: string | null;
  manager: { id: string; full_name: string; avatar_color: string | null; avatar_url: string | null } | null;
};
export type PmMilestone = { project_id: string; id: string; title: string; start_date?: string | null; due_date: string | null; completed_at: string | null; progress: number | null };
export type PmTask = { project_id: string | null; status: string; due_date: string | null; is_blocked: boolean | null };
export type PmInvoice = { project_id: string; amount: number; currency: string; status: string };
export type PmRate = { currency: string; rate_to_base: number };

// a project counts as "running" in these stages; a draft is not shown at all
export const RUNNING = ['planning', 'active', 'review'];

// The thresholds behind the health. One place, so they are easy to read and to change.
export const RULES = {
  dueSoonDays: 7, // due within this many days...
  dueSoonProgress: 80, // ...and less than this done = at risk
  behindAmber: 10, // percentage points behind the clock
  behindRed: 30,
  milestoneRedDays: 7, // a milestone this many days late = critical
  overdueTasksRed: 5, // this many overdue tasks = critical
  overdueShareRed: 0.25, // or this share of the open tasks (with at least overdueShareMin of them)
  overdueShareMin: 3,
};

export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const LABEL: Record<HealthLevel, string> = { green: 'On track', amber: 'At risk', red: 'Critical' };

export function computeHealth(project: Pick<PmProject, 'progress' | 'start_date' | 'due_date'>, milestones: PmMilestone[], tasks: PmTask[], today: string): Health {
  const reasons: Reason[] = [];
  const progress = project.progress ?? 0;
  let behind: number | null = null;

  // the due date
  let overdue = false;
  if (project.due_date) {
    const left = daysBetween(today, project.due_date);
    if (left < 0) {
      overdue = true;
      reasons.push({ level: 'red', text: `Past its due date by ${plural(-left, 'day', 'days')}` });
    } else if (left <= RULES.dueSoonDays && progress < RULES.dueSoonProgress) {
      reasons.push({ level: 'amber', text: `Due ${left === 0 ? 'today' : `in ${plural(left, 'day', 'days')}`} with only ${progress}% done` });
    }
  } else {
    reasons.push({ level: 'info', text: 'No due date is set' });
  }

  // the clock against the progress (the same idea as the "behind schedule" label on the project page)
  if (project.start_date && project.due_date && !overdue) {
    const span = daysBetween(project.start_date, project.due_date);
    if (span > 0) {
      const elapsed = Math.min(Math.max(daysBetween(project.start_date, today), 0), span);
      const expected = Math.round((elapsed / span) * 100);
      behind = expected - progress;
      if (behind > RULES.behindRed) reasons.push({ level: 'red', text: `Far behind schedule: ${progress}% done, ${expected}% expected by now` });
      else if (behind > RULES.behindAmber) reasons.push({ level: 'amber', text: `Behind schedule: ${progress}% done, ${expected}% expected by now` });
    }
  }

  // milestones
  const late = milestones
    .filter((m) => !m.completed_at && m.due_date && m.due_date < today)
    .map((m) => ({ title: m.title, days: daysBetween(m.due_date as string, today) }))
    .sort((a, b) => b.days - a.days);
  if (late.length > 0) {
    const worst = late[0];
    const more = late.length > 1 ? ` (+${late.length - 1} more)` : '';
    reasons.push({ level: worst.days > RULES.milestoneRedDays ? 'red' : 'amber', text: `Milestone "${worst.title}" is ${plural(worst.days, 'day', 'days')} late${more}` });
  }

  // tasks
  const open = tasks.filter((t) => t.status !== 'done');
  const overdueTasks = open.filter((t) => t.due_date && t.due_date < today).length;
  if (overdueTasks > 0) {
    const share = open.length > 0 ? overdueTasks / open.length : 0;
    const red = overdueTasks >= RULES.overdueTasksRed || (overdueTasks >= RULES.overdueShareMin && share >= RULES.overdueShareRed);
    reasons.push({ level: red ? 'red' : 'amber', text: `${plural(overdueTasks, 'task is', 'tasks are')} overdue (${Math.round(share * 100)}% of the open tasks)` });
  }
  const blocked = open.filter((t) => t.is_blocked).length;
  if (blocked > 0) reasons.push({ level: 'amber', text: `${plural(blocked, 'task is', 'tasks are')} blocked` });

  const order = { red: 0, amber: 1, info: 2 } as const;
  reasons.sort((a, b) => order[a.level] - order[b.level]);
  const level: HealthLevel = reasons.some((r) => r.level === 'red') ? 'red' : reasons.some((r) => r.level === 'amber') ? 'amber' : 'green';
  return { level, label: LABEL[level], reasons, behind };
}

export type PmRow = {
  id: string;
  name: string;
  client: string | null;
  status: string;
  group: 'running' | 'hold' | 'done';
  manager: PmProject['manager'];
  progress: number;
  health: Health | null; // only for running projects
  start: string | null;
  due: string | null;
  daysLeft: number | null;
  nextMilestone: { title: string; due: string | null; late: boolean } | null;
  milestonesDone: number;
  milestonesTotal: number;
  tasksOpen: number;
  tasksOverdue: number;
  tasksBlocked: number;
  budget: number | null;
  currency: string | null;
  paid: number | null; // in the project's currency; null when it cannot be worked out (a missing exchange rate)
  paidPct: number | null;
};

export type PmKpis = { running: number; green: number; amber: number; red: number; dueSoon: number; overdueTasks: number; onHold: number; done: number };

export function buildPortfolio(input: { projects: PmProject[]; milestones: PmMilestone[]; tasks: PmTask[]; invoices: PmInvoice[]; rates: PmRate[]; base?: string }, today: string): { rows: PmRow[]; kpis: PmKpis } {
  const base = input.base ?? 'BDT';
  const rateOf = new Map(input.rates.map((r) => [r.currency, Number(r.rate_to_base)]));
  const toBase = (amount: number, cur: string | null): number | null => {
    const c = cur || base;
    if (c === base) return amount;
    const r = rateOf.get(c);
    return r ? amount * r : null;
  };

  const rows: PmRow[] = input.projects
    .filter((p) => p.status !== 'draft')
    .map((p) => {
      const group: PmRow['group'] = p.status === 'completed' ? 'done' : p.status === 'on_hold' ? 'hold' : 'running';
      const ms = input.milestones.filter((m) => m.project_id === p.id);
      const tasks = input.tasks.filter((t) => t.project_id === p.id);
      const open = tasks.filter((t) => t.status !== 'done');
      const next = ms
        .filter((m) => !m.completed_at)
        .sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'))[0];

      // paid: confirmed money for the project, worked out in the project's own currency
      let paid: number | null = null;
      let paidPct: number | null = null;
      const projCur = p.currency || base;
      const invoices = input.invoices.filter((i) => i.project_id === p.id && i.status === 'paid');
      const paidBase = invoices.reduce<number | null>((n, i) => {
        const v = toBase(Number(i.amount), i.currency);
        return n === null || v === null ? null : n + v;
      }, 0);
      if (paidBase !== null) {
        const rate = projCur === base ? 1 : rateOf.get(projCur);
        if (rate) {
          paid = Math.round(paidBase / rate);
          if (p.budget && Number(p.budget) > 0) paidPct = Math.round((paid / Number(p.budget)) * 100);
        }
      }

      return {
        id: p.id,
        name: p.name,
        client: p.client,
        status: p.status,
        group,
        manager: p.manager,
        progress: group === 'done' ? 100 : Math.min(100, p.progress ?? 0),
        health: group === 'running' ? computeHealth(p, ms, tasks, today) : null,
        start: p.start_date,
        due: p.due_date,
        daysLeft: p.due_date ? daysBetween(today, p.due_date) : null,
        nextMilestone: next ? { title: next.title, due: next.due_date, late: !!next.due_date && next.due_date < today } : null,
        milestonesDone: ms.filter((m) => !!m.completed_at).length,
        milestonesTotal: ms.length,
        tasksOpen: open.length,
        tasksOverdue: open.filter((t) => t.due_date && t.due_date < today).length,
        tasksBlocked: open.filter((t) => t.is_blocked).length,
        budget: p.budget != null ? Number(p.budget) : null,
        currency: p.currency,
        paid,
        paidPct,
      };
    });

  const running = rows.filter((r) => r.group === 'running');
  const kpis: PmKpis = {
    running: running.length,
    green: running.filter((r) => r.health?.level === 'green').length,
    amber: running.filter((r) => r.health?.level === 'amber').length,
    red: running.filter((r) => r.health?.level === 'red').length,
    dueSoon: running.filter((r) => r.daysLeft !== null && r.daysLeft >= 0 && r.daysLeft <= RULES.dueSoonDays).length,
    overdueTasks: running.reduce((n, r) => n + r.tasksOverdue, 0),
    onHold: rows.filter((r) => r.group === 'hold').length,
    done: rows.filter((r) => r.group === 'done').length,
  };
  return { rows, kpis };
}

const SEVERITY = { red: 0, amber: 1, green: 2 } as const;
// the most urgent first: critical, at risk, on track; then the nearest due date
export function bySeverity(a: PmRow, b: PmRow): number {
  const sa = a.health ? SEVERITY[a.health.level] : 3;
  const sb = b.health ? SEVERITY[b.health.level] : 3;
  return sa - sb || (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.name.localeCompare(b.name);
}
