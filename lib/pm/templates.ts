// Project templates: a template is milestones and tasks with their dates counted in days from a start day (day 0). Applying it
// to a project turns those counts into real dates; saving a project as a template does the reverse. Plain functions, tested in
// tests/pm/templates.test.mjs.

export type TplMilestone = { key: string; title: string; startOffset: number; endOffset: number };
export type TplTask = { title: string; milestone: string | null; startOffset: number | null; dueOffset: number; priority: string; estimatedHours: number | null };
export type Structure = { milestones: TplMilestone[]; tasks: TplTask[] };

const DAY = 86400000;
export const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * DAY).toISOString().slice(0, 10);
const diff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

export const emptyStructure = (): Structure => ({ milestones: [], tasks: [] });

// turns whatever came out of the database into a safe structure (bad or missing parts are dropped, never thrown on)
export function cleanStructure(raw: unknown): Structure {
  const o = (raw && typeof raw === 'object' ? raw : {}) as { milestones?: unknown; tasks?: unknown };
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : d);
  const used = new Set<string>();
  const milestones: TplMilestone[] = (Array.isArray(o.milestones) ? o.milestones : [])
    .filter((m): m is Record<string, unknown> => !!m && typeof m === 'object' && typeof (m as { title?: unknown }).title === 'string' && (m as { title: string }).title.trim() !== '')
    .map((m, i) => {
      const start = Math.max(0, num(m.startOffset, 0));
      let key = typeof m.key === 'string' && m.key ? m.key : `m${i + 1}`;
      for (let n = i + 1; used.has(key); n++) key = `m${n}x`; // two milestones never share a key
      used.add(key);
      return { key, title: String(m.title).trim(), startOffset: start, endOffset: Math.max(start, num(m.endOffset, start)) };
    });
  const keys = new Set(milestones.map((m) => m.key));
  const tasks: TplTask[] = (Array.isArray(o.tasks) ? o.tasks : [])
    .filter((t): t is Record<string, unknown> => !!t && typeof t === 'object' && typeof (t as { title?: unknown }).title === 'string' && (t as { title: string }).title.trim() !== '')
    .map((t) => {
      const due = Math.max(0, num(t.dueOffset, 0));
      const start = typeof t.startOffset === 'number' && Number.isFinite(t.startOffset) ? Math.min(due, Math.max(0, Math.round(t.startOffset))) : null;
      return {
        title: String(t.title).trim(),
        milestone: typeof t.milestone === 'string' && keys.has(t.milestone) ? t.milestone : null,
        startOffset: start,
        dueOffset: due,
        priority: ['low', 'normal', 'high', 'urgent'].includes(String(t.priority)) ? String(t.priority) : 'normal',
        estimatedHours: typeof t.estimatedHours === 'number' && t.estimatedHours > 0 ? t.estimatedHours : null,
      };
    });
  return { milestones, tasks };
}

export type DatedMilestone = { key: string; title: string; start: string; end: string; position: number };
export type DatedTask = { title: string; milestone: string | null; start: string | null; due: string; priority: string; estimatedHours: number | null };
// the real dates a template gives when it starts on `startDate`
export function instantiate(s: Structure, startDate: string): { milestones: DatedMilestone[]; tasks: DatedTask[] } {
  return {
    milestones: s.milestones.map((m, i) => ({ key: m.key, title: m.title, start: addDays(startDate, m.startOffset), end: addDays(startDate, m.endOffset), position: i })),
    tasks: s.tasks.map((t) => ({ title: t.title, milestone: t.milestone, start: t.startOffset === null || t.startOffset >= t.dueOffset ? null : addDays(startDate, t.startOffset), due: addDays(startDate, t.dueOffset), priority: t.priority, estimatedHours: t.estimatedHours })),
  };
}

export type SrcMilestone = { id: string; title: string; start_date: string | null; due_date: string | null };
export type SrcTask = { title: string; milestone_id: string | null; start_date: string | null; due_date: string | null; priority: string | null; estimated_hours: number | null };
// a project's own structure as a template; dates are counted from the earliest date it has (so it can be reused anywhere)
export function fromProject(milestones: SrcMilestone[], tasks: SrcTask[]): Structure {
  const dates = [...milestones.flatMap((m) => [m.start_date, m.due_date]), ...tasks.flatMap((t) => [t.start_date, t.due_date])].filter((d): d is string => !!d);
  if (dates.length === 0) return { milestones: milestones.map((m, i) => ({ key: `m${i + 1}`, title: m.title, startOffset: 0, endOffset: 0 })), tasks: tasks.map((t) => ({ title: t.title, milestone: null, startOffset: null, dueOffset: 0, priority: t.priority ?? 'normal', estimatedHours: t.estimated_hours })) };
  const origin = dates.reduce((a, b) => (a < b ? a : b));
  const keyOf = new Map(milestones.map((m, i) => [m.id, `m${i + 1}`] as const));
  return cleanStructure({
    milestones: milestones.map((m, i) => {
      const end = m.due_date ?? m.start_date ?? origin;
      const start = m.start_date ?? end;
      return { key: `m${i + 1}`, title: m.title, startOffset: diff(origin, start), endOffset: diff(origin, end) };
    }),
    tasks: tasks.map((t) => ({
      title: t.title,
      milestone: t.milestone_id ? keyOf.get(t.milestone_id) ?? null : null,
      startOffset: t.start_date ? diff(origin, t.start_date) : null,
      dueOffset: t.due_date ? diff(origin, t.due_date) : t.start_date ? diff(origin, t.start_date) : 0,
      priority: t.priority ?? 'normal',
      estimatedHours: t.estimated_hours,
    })),
  });
}

// how long the template runs, in days (the last date it reaches)
export function spanDays(s: Structure): number {
  const ends = [...s.milestones.map((m) => m.endOffset), ...s.tasks.map((t) => t.dueOffset)];
  return ends.length === 0 ? 0 : Math.max(...ends) + 1;
}
