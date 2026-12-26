// Hired tasks: people hired for a project who never log in. Only a name is kept, and their tasks are separate from the
// team's, so they never count in any progress (sql/hired_tasks.sql). Admin only.
import { supabase } from './supabaseClient';

export type HiredPerson = { id: string; full_name: string; note: string | null; avatar_url?: string | null };
export type HiredCheck = { label: string; done: boolean };
export type HiredPriority = 'low' | 'normal' | 'high' | 'urgent';
export type HiredTask = {
  id: string;
  person_id: string;
  project_id: string | null;
  title: string;
  description: string | null;
  priority: HiredPriority;
  status: 'todo' | 'in_progress' | 'review' | 'done';
  due_date: string | null;
  estimated_hours: number | null;
  checklist: HiredCheck[];
  completed_at: string | null;
  created_at: string;
};

export const PRIORITY_LABEL: Record<HiredPriority, string> = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };

const TASK_COLS = 'id, person_id, project_id, title, description, priority, status, due_date, estimated_hours, checklist, completed_at, created_at';

export async function fetchHired(): Promise<{ ready: boolean; people: HiredPerson[]; tasks: HiredTask[] }> {
  // avatar_url exists after sql/workspace.sql part 7; before that, load the people without it
  const withPhoto = await supabase.from('hired_people').select('id, full_name, note, avatar_url').order('full_name');
  const [p, t] = await Promise.all([
    withPhoto.error ? supabase.from('hired_people').select('id, full_name, note').order('full_name') : Promise.resolve(withPhoto),
    supabase.from('hired_tasks').select(TASK_COLS).order('created_at', { ascending: false }),
  ]);
  if (p.error || t.error) return { ready: false, people: [], tasks: [] };
  return { ready: true, people: (p.data as HiredPerson[]) ?? [], tasks: ((t.data as HiredTask[]) ?? []).map((x) => ({ ...x, checklist: Array.isArray(x.checklist) ? x.checklist : [] })) };
}

export const shortDate = (iso: string | null) => (iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

// the message that goes out on WhatsApp: one person's tasks, or everybody's
export function shareText(people: HiredPerson[], tasks: HiredTask[], projectName: (id: string | null) => string | null, includeDone = false): string {
  const lines: string[] = [];
  for (const p of people) {
    const mine = tasks.filter((t) => t.person_id === p.id && (includeDone || t.status !== 'done'));
    if (mine.length === 0) continue;
    lines.push(`*${p.full_name}*`);
    mine.forEach((t, i) => {
      const extra = [projectName(t.project_id), t.due_date ? `due ${shortDate(t.due_date)}` : '', t.priority === 'normal' ? '' : PRIORITY_LABEL[t.priority]].filter(Boolean).join(' · ');
      lines.push(`${i + 1}. ${t.title}${extra ? ` (${extra})` : ''}`);
      if (t.description) lines.push(`   ${t.description}`);
      t.checklist.forEach((c) => lines.push(`   ${c.done ? '✓' : '-'} ${c.label}`));
    });
    lines.push('');
  }
  return lines.join('\n').trim();
}
