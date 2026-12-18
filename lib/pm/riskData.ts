// Risk register: reads and saves risks. The table (sql/pm_risks.sql) is optional: without it the page says what to run.
import { supabase } from '../supabaseClient';
import type { Risk, RiskStatus } from './risk';

export type RiskProject = { id: string; name: string; status: string };
export type RiskPerson = { id: string; full_name: string };
export type RiskData = { error: string | null; ready: boolean; risks: Risk[]; projects: RiskProject[]; people: RiskPerson[] };

type Raw = Omit<Risk, 'project' | 'owner'> & { projects?: { name: string } | { name: string }[] | null; owner?: { full_name: string } | { full_name: string }[] | null };
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

export async function fetchRisks(): Promise<RiskData> {
  const [pr, pe, rk] = await Promise.all([
    supabase.from('projects').select('id, name, status').order('name'),
    supabase.from('profiles').select('id, full_name').order('full_name'),
    supabase
      .from('pm_risks')
      .select('id, project_id, title, description, probability, impact, status, owner_id, mitigation, due_date, projects(name), owner:profiles!owner_id(full_name)'),
  ]);
  return {
    error: pr.error?.message ?? pe.error?.message ?? null,
    ready: !rk.error,
    risks: rk.error ? [] : ((rk.data as unknown as Raw[]) ?? []).map(({ projects, owner, ...r }): Risk => ({ ...r, project: one(projects)?.name ?? null, owner: one(owner)?.full_name ?? null })),
    projects: ((pr.data as unknown as RiskProject[]) ?? []).filter((p) => p.status !== 'draft'),
    people: (pe.data as unknown as RiskPerson[]) ?? [],
  };
}

export type RiskInput = {
  project_id: string;
  title: string;
  description: string;
  probability: number;
  impact: number;
  status: RiskStatus;
  owner_id: string;
  mitigation: string;
  due_date: string;
};
const clean = (r: RiskInput) => ({
  project_id: r.project_id,
  title: r.title.trim(),
  description: r.description.trim() || null,
  probability: r.probability,
  impact: r.impact,
  status: r.status,
  owner_id: r.owner_id || null,
  mitigation: r.mitigation.trim() || null,
  due_date: r.due_date || null,
});
type Result = { error: string | null };
export async function addRisk(r: RiskInput, userId: string | null): Promise<Result> {
  return { error: (await supabase.from('pm_risks').insert({ ...clean(r), created_by: userId })).error?.message ?? null };
}
export async function updateRisk(id: string, r: RiskInput): Promise<Result> {
  return { error: (await supabase.from('pm_risks').update(clean(r)).eq('id', id)).error?.message ?? null };
}
export async function setRiskStatus(id: string, status: RiskStatus): Promise<Result> {
  return { error: (await supabase.from('pm_risks').update({ status }).eq('id', id)).error?.message ?? null };
}
export async function deleteRisk(id: string): Promise<Result> {
  return { error: (await supabase.from('pm_risks').delete().eq('id', id)).error?.message ?? null };
}
