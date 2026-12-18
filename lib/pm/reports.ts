// Portfolio reports: money, delivery and effort across all projects, as plain functions of data the dashboard already has
// (tests/pm/reports.test.mjs). Money is shown in the base currency; a project whose currency has no exchange rate is left out
// of the money totals and counted in `skipped`, never guessed. Imports are type-only so the tests can load this file directly.
import type { PmMilestone, PmRate, PmRow } from './portfolio';

export const BASE = 'BDT';

// ---------------------------------------------------------------- money
export type FinRow = {
  id: string;
  name: string;
  client: string | null;
  group: PmRow['group'];
  currency: string;
  budget: number | null; // in the base currency
  paid: number | null;
  outstanding: number | null; // budget - paid, never below 0
  paidPct: number | null;
};
export type FinTotals = { budget: number; paid: number; outstanding: number; collectedPct: number | null; projects: number; skipped: number };

export function financials(rows: PmRow[], rates: PmRate[], base = BASE): { rows: FinRow[]; totals: FinTotals } {
  const rateOf = new Map(rates.map((r) => [r.currency, Number(r.rate_to_base)]));
  const factor = (cur: string) => (cur === base ? 1 : rateOf.get(cur) || null);
  const out: FinRow[] = rows.map((r) => {
    const currency = r.currency || base;
    const f = factor(currency);
    const budget = r.budget !== null && f !== null ? Math.round(r.budget * f) : null;
    const paid = r.paid !== null && f !== null ? Math.round(r.paid * f) : null;
    const known = budget !== null && paid !== null;
    return {
      id: r.id,
      name: r.name,
      client: r.client,
      group: r.group,
      currency,
      budget,
      paid,
      outstanding: known ? Math.max(0, (budget as number) - (paid as number)) : null,
      paidPct: known && (budget as number) > 0 ? Math.round(((paid as number) / (budget as number)) * 100) : null,
    };
  });
  // totals only use projects where both the budget and the money received are known, so the percentage means something
  const usable = out.filter((r) => r.budget !== null && r.paid !== null);
  const budget = usable.reduce((s, r) => s + (r.budget as number), 0);
  const paid = usable.reduce((s, r) => s + (r.paid as number), 0);
  return {
    rows: out,
    totals: { budget, paid, outstanding: usable.reduce((s, r) => s + (r.outstanding as number), 0), collectedPct: budget > 0 ? Math.round((paid / budget) * 100) : null, projects: usable.length, skipped: out.length - usable.length },
  };
}

// ---------------------------------------------------------------- delivery
export type MonthRow = { month: string; label: string; done: number; onTime: number };
export type Delivery = { months: MonthRow[]; completed: number; onTimePct: number | null; lateOpen: number };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// the last `count` months (ending with today's), how many milestones were completed in each and how many of those on time
export function delivery(milestones: Pick<PmMilestone, 'due_date' | 'completed_at'>[], today: string, count = 6): Delivery {
  const y = Number(today.slice(0, 4));
  const m0 = Number(today.slice(5, 7)) - 1;
  const months: MonthRow[] = Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(y, m0 - (count - 1 - i), 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    return { month: key, label: `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`, done: 0, onTime: 0 };
  });
  const finished = milestones.filter((m) => !!m.completed_at);
  for (const m of finished) {
    const row = months.find((r) => r.month === (m.completed_at as string).slice(0, 7));
    if (!row) continue;
    row.done++;
    if (!m.due_date || (m.completed_at as string) <= m.due_date) row.onTime++;
  }
  const judged = finished.filter((m) => !!m.due_date);
  return {
    months,
    completed: finished.length,
    onTimePct: judged.length > 0 ? Math.round((judged.filter((m) => (m.completed_at as string) <= (m.due_date as string)).length / judged.length) * 100) : null,
    lateOpen: milestones.filter((m) => !m.completed_at && !!m.due_date && (m.due_date as string) < today).length,
  };
}

// ---------------------------------------------------------------- effort
export type EffortRow = { id: string; name: string; estimated: number; logged: number; pct: number | null };
// estimated hours (from the tasks) against the hours the team logged, per project
export function effort(rows: Pick<PmRow, 'id' | 'name'>[], estimates: { project_id: string | null; estimated_hours: number | null }[], entries: { project_id: string | null; minutes: number }[]): { rows: EffortRow[]; estimated: number; logged: number } {
  const est = new Map<string, number>();
  for (const t of estimates) if (t.project_id && t.estimated_hours) est.set(t.project_id, (est.get(t.project_id) ?? 0) + Number(t.estimated_hours));
  const log = new Map<string, number>();
  for (const e of entries) if (e.project_id) log.set(e.project_id, (log.get(e.project_id) ?? 0) + e.minutes / 60);
  const out = rows
    .map((r): EffortRow => {
      const estimated = Math.round((est.get(r.id) ?? 0) * 10) / 10;
      const logged = Math.round((log.get(r.id) ?? 0) * 10) / 10;
      return { id: r.id, name: r.name, estimated, logged, pct: estimated > 0 ? Math.round((logged / estimated) * 100) : null };
    })
    .filter((r) => r.estimated > 0 || r.logged > 0)
    .sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1) || b.logged - a.logged);
  return { rows: out, estimated: Math.round(out.reduce((s, r) => s + r.estimated, 0) * 10) / 10, logged: Math.round(out.reduce((s, r) => s + r.logged, 0) * 10) / 10 };
}

// ---------------------------------------------------------------- export
// one CSV cell: quoted when it holds a comma, quote or line break; and a leading = + - @ is defused so a spreadsheet never runs it
export function csvCell(v: string | number | null | undefined): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (table: (string | number | null | undefined)[][]) => table.map((row) => row.map(csvCell).join(',')).join('\r\n');
