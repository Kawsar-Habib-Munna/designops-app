// Reads what the Shifts page shows: the team, the shifts of the weeks asked for, and the tasks planned on those days.
// The shifts table (sql/team_shifts.sql) is optional: without it the grid still shows the tasks, and the page says what is missing.
import { supabase } from './supabaseClient';
import type { Shift, ShiftInput, ShiftPerson, ShiftTask } from './shifts';

export type ShiftsData = {
  error: string | null;
  people: ShiftPerson[];
  shifts: Shift[];
  tasks: ShiftTask[];
  shiftsReady: boolean; // the shifts table exists
};

export async function fetchShifts(from: string, to: string): Promise<ShiftsData> {
  const cols = 'id, full_name, role, avatar_color, avatar_url';
  let pr = await supabase.from('profiles').select(cols).eq('account_type', 'team').order('full_name');
  if (pr.error) pr = await supabase.from('profiles').select(cols).order('full_name');

  const tk = await supabase
    .from('tasks')
    .select('id, title, status, assignee_id, assigned_date')
    .gte('assigned_date', from)
    .lte('assigned_date', to)
    .limit(3000);
  // hired people (admins only can read them) join the team: their tasks are the ones due that day
  const hp = await supabase.from('hired_people').select('id, full_name').order('full_name');
  const ht = hp.error ? null : await supabase.from('hired_tasks').select('id, title, status, person_id, due_date').gte('due_date', from).lte('due_date', to).limit(3000);
  const hired: ShiftPerson[] = ((hp.data as { id: string; full_name: string }[] | null) ?? []).map((p) => ({ ...p, role: 'Hired', hired: true }));
  const hiredTasks: ShiftTask[] = ((ht?.data as { id: string; title: string; status: string; person_id: string; due_date: string | null }[] | null) ?? []).map((t) => ({ id: t.id, title: t.title, status: t.status, assignee_id: t.person_id, assigned_date: t.due_date }));
  const sh = await supabase.from('team_shifts').select('id, user_id, shift_date, kind, start_time, end_time').gte('shift_date', from).lte('shift_date', to);

  return {
    error: pr.error?.message ?? tk.error?.message ?? null,
    people: [...((pr.data as unknown as ShiftPerson[]) ?? []), ...hired],
    shifts: sh.error ? [] : ((sh.data as unknown as Shift[]) ?? []),
    tasks: [...((tk.data as unknown as ShiftTask[]) ?? []), ...hiredTasks],
    shiftsReady: !sh.error,
  };
}

type Result = { error: string | null };

// set the shifts of some days: whatever those days had is replaced by these rows (a day can hold several shifts)
export async function saveShifts(rows: ShiftInput[]): Promise<Result> {
  if (rows.length === 0) return { error: null };
  const datesOf = new Map<string, Set<string>>();
  for (const r of rows) {
    const set = datesOf.get(r.user_id) ?? new Set<string>();
    set.add(r.shift_date);
    datesOf.set(r.user_id, set);
  }
  for (const [userId, dates] of datesOf) {
    const cleared = await clearShifts(userId, [...dates]);
    if (cleared.error) return cleared;
  }
  const { error } = await supabase.from('team_shifts').insert(rows);
  return { error: error?.message ?? null };
}

// take the shifts off some days for one person
export async function clearShifts(userId: string, dates: string[]): Promise<Result> {
  if (dates.length === 0) return { error: null };
  const { error } = await supabase.from('team_shifts').delete().eq('user_id', userId).in('shift_date', dates);
  return { error: error?.message ?? null };
}
