// The Shifts week grid: one row per person, one cell per day. A cell holds the person's shift (start - end) and the titles of the
// tasks planned for that day. Pure functions, so the rules can be tested without a database.

export type ShiftKind = 'work' | 'off';
export type Shift = { id: string; user_id: string; shift_date: string; kind: ShiftKind; start_time: string | null; end_time: string | null };
export type ShiftTask = { id: string; title: string; status: string; assignee_id: string | null; assigned_date: string | null };
export type ShiftPerson = { id: string; full_name: string; role?: string | null; avatar_color?: string | null; avatar_url?: string | null; hired?: boolean };

export type Slot = { start: string; end: string }; // HH:MM, one shift; a day can have several
export type Cell = {
  date: string;
  kind: ShiftKind | 'none'; // 'none' = no shift set for the day
  weekend: boolean;
  slots: Slot[]; // the day's shifts, earliest first (only for kind 'work')
  minutes: number; // all the shifts of the day together
  tasks: ShiftTask[];
};
export type Row = { person: ShiftPerson; cells: Cell[]; minutes: number; shifts: number };
export type Grid = { rows: Row[]; dayMinutes: number[]; dayShifts: number[]; totalMinutes: number };

// "21:30" -> "9:30 PM" (the day's end, 00:00, reads 12:00 AM)
export const clock12 = (t: string | null | undefined): string => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m || 0).padStart(2, '0')} ${h % 24 < 12 ? 'AM' : 'PM'}`;
};
export const range12 = (a: string, b: string): string => `${clock12(a)} – ${clock12(b)}`;
export const hhmm = (t: string | null | undefined): string => (t ? t.slice(0, 5) : '');

const toMinutes = (t: string): number => {
  const [h, m] = t.split(':');
  return Number(h) * 60 + Number(m || 0);
};

// minutes between a start and an end time; an end that is not after the start means the shift ends the next day
export function shiftMinutes(start: string | null | undefined, end: string | null | undefined): number {
  if (!start || !end) return 0;
  const s = toMinutes(start);
  const e = toMinutes(end);
  if (Number.isNaN(s) || Number.isNaN(e)) return 0;
  return e > s ? e - s : e + 24 * 60 - s;
}

// "25h", "6h 30m", "45m"; a dash when there is nothing
export function hoursLabel(minutes: number): string {
  if (!(minutes > 0)) return '—';
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function buildShiftGrid(people: ShiftPerson[], shifts: Shift[], tasks: ShiftTask[], days: string[]): Grid {
  const shiftsOf = new Map<string, Shift[]>();
  for (const s of shifts) {
    const key = `${s.user_id}|${s.shift_date}`;
    const list = shiftsOf.get(key);
    if (list) list.push(s);
    else shiftsOf.set(key, [s]);
  }
  const tasksOf = new Map<string, ShiftTask[]>();
  for (const t of tasks) {
    if (!t.assignee_id || !t.assigned_date) continue;
    const key = `${t.assignee_id}|${t.assigned_date}`;
    const list = tasksOf.get(key);
    if (list) list.push(t);
    else tasksOf.set(key, [t]);
  }
  const dayMinutes = days.map(() => 0);
  const dayShifts = days.map(() => 0);
  const rows: Row[] = people.map((person) => {
    let minutes = 0;
    let count = 0;
    const cells = days.map((date, i): Cell => {
      const mine = shiftsOf.get(`${person.id}|${date}`) ?? [];
      const work = mine.filter((x) => x.kind === 'work').sort((a, b) => (a.start_time ?? '').localeCompare(b.start_time ?? ''));
      // open tasks first, finished ones last, then by title
      const list = [...(tasksOf.get(`${person.id}|${date}`) ?? [])].sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || a.title.localeCompare(b.title));
      const weekend = i >= 5;
      if (work.length > 0) {
        const m = work.reduce((sum, x) => sum + shiftMinutes(x.start_time, x.end_time), 0);
        minutes += m;
        count += work.length;
        dayMinutes[i] += m;
        dayShifts[i] += work.length;
        return { date, kind: 'work', weekend, slots: work.map((x) => ({ start: hhmm(x.start_time), end: hhmm(x.end_time) })), minutes: m, tasks: list };
      }
      if (mine.length > 0) return { date, kind: 'off', weekend, slots: [], minutes: 0, tasks: list };
      return { date, kind: 'none', weekend, slots: [], minutes: 0, tasks: list };
    });
    return { person, cells, minutes, shifts: count };
  });
  return { rows, dayMinutes, dayShifts, totalMinutes: rows.reduce((sum, r) => sum + r.minutes, 0) };
}

const shiftIso = (iso: string, days: number): string => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export type ShiftInput = { user_id: string; shift_date: string; kind: ShiftKind; start_time: string | null; end_time: string | null };

// the shifts of one week, moved to another week (the same people, the same weekdays, the same times)
export function copyWeek(prev: Shift[], fromStart: string, toStart: string): ShiftInput[] {
  const diff = Math.round((new Date(`${toStart}T00:00:00Z`).getTime() - new Date(`${fromStart}T00:00:00Z`).getTime()) / 86400000);
  return prev.map((s) => ({ user_id: s.user_id, shift_date: shiftIso(s.shift_date, diff), kind: s.kind, start_time: s.start_time, end_time: s.end_time }));
}

// the rows to save when one setting is applied to several days for one person: every shift of the form, on every chosen day
export function applyShift(userId: string, dates: string[], kind: ShiftKind, slots: Slot[]): ShiftInput[] {
  if (kind === 'off') return dates.map((shift_date) => ({ user_id: userId, shift_date, kind, start_time: null, end_time: null }));
  return dates.flatMap((shift_date) => slots.map((s) => ({ user_id: userId, shift_date, kind, start_time: s.start, end_time: s.end })));
}

// two shifts of the same day that share some time (a shift that ends after midnight is counted up to 24 hours past its start)
export function hasOverlap(slots: Slot[]): boolean {
  const spans = slots
    .map((s) => {
      const a = toMinutes(s.start);
      const b = toMinutes(s.end);
      return { a, b: b > a ? b : b + 24 * 60 };
    })
    .sort((x, y) => x.a - y.a);
  for (let i = 1; i < spans.length; i++) if (spans[i].a < spans[i - 1].b) return true;
  return false;
}

// minutes from 00:00 as HH:MM; the end of the day (1440) is written 00:00, which a shift end reads as "midnight"
export const minutesToTime = (min: number): string => {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

export type Segment = { from: number; to: number; label: string; toNext: boolean; fromPrev: boolean; slot: number }; // slot: index in the day's own shifts, -1 for the tail of the day before
// // minutes from 00:00 of the day shown

const minutesOf = (t: string): number => {
  const [h, m] = t.split(':');
  return Number(h) * 60 + Number(m || 0);
};

// the bars of one day on a 24 hour line: its own shifts, plus the end of a shift that began the evening before and runs past midnight
export function timelineSegments(cell: Pick<Cell, 'slots'>, prev?: Pick<Cell, 'slots'> | null): Segment[] {
  const out: Segment[] = [];
  for (const s of prev?.slots ?? []) {
    const a = minutesOf(s.start);
    const b = minutesOf(s.end);
    if (b <= a && b > 0) out.push({ from: 0, to: b, label: range12(s.start, s.end), toNext: false, fromPrev: true, slot: -1 });
  }
  for (const [k, s] of cell.slots.entries()) {
    const a = minutesOf(s.start);
    const b = minutesOf(s.end);
    if (b > a) out.push({ from: a, to: b, label: range12(s.start, s.end), toNext: false, fromPrev: false, slot: k });
    // an end of 00:00 is the end of this day; any other end before the start runs on into the next day
    else out.push({ from: a, to: 24 * 60, label: range12(s.start, s.end), toNext: b !== 0, fromPrev: false, slot: k });
  }
  return out.sort((x, y) => x.from - y.from);
}
