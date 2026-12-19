// Projects Control Center: reads what the dashboard already stores (nothing is written). Each query falls back to fewer
// columns when an optional column is not there yet, so the page works on whatever the database has today.
import { supabase } from '../supabaseClient';
import type { PmInvoice, PmMilestone, PmProject, PmRate, PmTask } from './portfolio';

type Raw = {
  id: string;
  name: string;
  status: string;
  progress: number | null;
  start_date: string | null;
  due_date: string | null;
  budget?: number | null;
  currency?: string | null;
  clients?: { company_name: string } | { company_name: string }[] | null;
  manager?: PmProject['manager'] | PmProject['manager'][];
};
const first = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

export async function fetchPortfolio(): Promise<{ error: string | null; projects: PmProject[]; milestones: PmMilestone[]; tasks: PmTask[]; invoices: PmInvoice[]; rates: PmRate[] }> {
  const cols = 'id, name, status, progress, start_date, due_date';
  const [full, tasks, invoices, rates] = await Promise.all([
    supabase.from('projects').select(`${cols}, budget, currency, clients(company_name), manager:profiles!project_manager_id(id, full_name, avatar_color, avatar_url)`).order('due_date', { ascending: true, nullsFirst: false }),
    supabase.from('tasks').select('project_id, status, due_date, is_blocked'),
    supabase.from('invoices').select('project_id, amount, currency, status').eq('status', 'paid'),
    supabase.from('fx_rates').select('currency, rate_to_base'),
  ]);
  const prj = full.error ? await supabase.from('projects').select(`${cols}, clients(company_name)`) : full;
  const ms = await supabase.from('milestones').select('project_id, id, title, start_date, due_date, completed_at, progress');
  const msBasic = ms.error ? await supabase.from('milestones').select('project_id, id, title, due_date, completed_at, progress') : ms;

  const projects = ((prj.data as unknown as Raw[]) ?? []).map(
    (p): PmProject => ({
      id: p.id,
      name: p.name,
      status: p.status,
      progress: p.progress,
      start_date: p.start_date,
      due_date: p.due_date,
      budget: p.budget ?? null,
      currency: p.currency ?? null,
      client: first(p.clients)?.company_name ?? null,
      manager: first(p.manager),
    }),
  );
  return {
    error: prj.error?.message ?? tasks.error?.message ?? null,
    projects,
    milestones: (msBasic.data as unknown as PmMilestone[]) ?? [],
    tasks: (tasks.data as PmTask[]) ?? [],
    invoices: (invoices.data as PmInvoice[]) ?? [],
    rates: (rates.data as PmRate[]) ?? [],
  };
}
