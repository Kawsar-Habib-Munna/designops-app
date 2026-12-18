// Portfolio reports: everything the reports need, read-only. It reuses the Control Center's data and adds the estimated hours
// and the logged time. The time table is optional (sql/pm_time.sql); without it the effort report just has no logged hours.
import { supabase } from '../supabaseClient';
import { fetchPortfolio } from './fetchPortfolio';

export type ReportData = Awaited<ReturnType<typeof fetchPortfolio>> & {
  estimates: { project_id: string | null; estimated_hours: number | null }[];
  entries: { project_id: string | null; minutes: number }[];
  timeReady: boolean;
};

export async function fetchReportData(): Promise<ReportData> {
  const [base, est, time] = await Promise.all([
    fetchPortfolio(),
    supabase.from('tasks').select('project_id, estimated_hours').not('estimated_hours', 'is', null),
    supabase.from('pm_time_entries').select('project_id, minutes'),
  ]);
  return {
    ...base,
    error: base.error ?? est.error?.message ?? null,
    estimates: (est.data as ReportData['estimates']) ?? [],
    entries: time.error ? [] : ((time.data as ReportData['entries']) ?? []),
    timeReady: !time.error,
  };
}
