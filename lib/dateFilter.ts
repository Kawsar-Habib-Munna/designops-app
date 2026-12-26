// A date filter for task lists: look at the due date or the assigned date, and pick a ready-made range or your own days.
export type DateBy = 'due' | 'assigned';
export type DateKey = 'any' | 'today' | 'tomorrow' | 'week' | 'next7' | 'month' | 'none' | 'custom';
export type DateFilter = { by: DateBy; key: DateKey; from: string; to: string };

export const NO_DATE_FILTER: DateFilter = { by: 'due', key: 'any', from: '', to: '' };
export const DATE_PRESETS: { value: DateKey; label: string }[] = [
  { value: 'any', label: 'Any date' }, { value: 'today', label: 'Today' }, { value: 'tomorrow', label: 'Tomorrow' }, { value: 'week', label: 'This week' },
  { value: 'next7', label: 'Next 7 days' }, { value: 'month', label: 'This month' }, { value: 'none', label: 'No date' },
];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function shift(day: string, days: number) {
  const d = new Date(day + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return iso(d);
}
function short(day: string) {
  return new Date(day + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function range(f: DateFilter, today: string): [string, string] | null {
  if (f.key === 'today') return [today, today];
  if (f.key === 'tomorrow') return [shift(today, 1), shift(today, 1)];
  if (f.key === 'next7') return [today, shift(today, 6)];
  if (f.key === 'week') {
    const dow = (new Date(today + 'T00:00:00').getDay() + 6) % 7; // Monday = 0
    return [shift(today, -dow), shift(today, 6 - dow)];
  }
  if (f.key === 'month') {
    const d = new Date(today + 'T00:00:00');
    return [iso(new Date(d.getFullYear(), d.getMonth(), 1)), iso(new Date(d.getFullYear(), d.getMonth() + 1, 0))];
  }
  if (f.key === 'custom') return [f.from, f.to];
  return null;
}

// does a task with this due date and this assigned date pass the filter?
export function dateMatches(due: string | null, assigned: string | null, f: DateFilter, today: string): boolean {
  if (f.key === 'any') return true;
  const d = f.by === 'due' ? due : assigned;
  if (f.key === 'none') return !d;
  const r = range(f, today);
  if (!r) return true;
  if (!d) return false;
  return (!r[0] || d >= r[0]) && (!r[1] || d <= r[1]);
}

export function dateLabel(f: DateFilter): string {
  if (f.key === 'any') return 'Date';
  const base = f.key === 'custom' ? [f.from && short(f.from), f.to && short(f.to)].filter(Boolean).join(' – ') || 'Custom' : DATE_PRESETS.find((p) => p.value === f.key)?.label ?? 'Date';
  return f.by === 'assigned' ? `Assigned: ${base}` : base;
}
