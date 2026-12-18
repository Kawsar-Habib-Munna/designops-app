// Risk register: how risks are scored and summarised, as plain functions (tests/pm/risk.test.mjs). Score = probability x
// impact, each 1 to 5, so 1 to 25. The levels are the usual register bands and are written out in RULES for the screen.

export const RULES = {
  medium: 6, // 6 to 11
  high: 12, // 12 to 19
  critical: 20, // 20 and above
};

export type RiskStatus = 'open' | 'mitigating' | 'occurred' | 'closed';
export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';
export type Risk = {
  id: string;
  project_id: string;
  project: string | null;
  title: string;
  description: string | null;
  probability: number;
  impact: number;
  status: RiskStatus;
  owner_id: string | null;
  owner: string | null;
  mitigation: string | null;
  due_date: string | null;
};

export const scoreOf = (probability: number, impact: number) => probability * impact;
export function levelOf(score: number): RiskLevel {
  if (score >= RULES.critical) return 'critical';
  if (score >= RULES.high) return 'high';
  if (score >= RULES.medium) return 'medium';
  return 'low';
}
// a closed risk no longer counts; everything else is still live
export const isLive = (r: Pick<Risk, 'status'>) => r.status !== 'closed';
// the mitigation was due and the risk is still live
export const isLate = (r: Pick<Risk, 'status' | 'due_date'>, today: string) => isLive(r) && !!r.due_date && r.due_date < today;

const ORDER: Record<RiskStatus, number> = { occurred: 0, open: 1, mitigating: 2, closed: 3 };
// live risks first (a risk that has happened on top), then by score, then the soonest due date
export function sortRisks(list: Risk[]): Risk[] {
  return [...list].sort(
    (a, b) =>
      ORDER[a.status] - ORDER[b.status] ||
      scoreOf(b.probability, b.impact) - scoreOf(a.probability, a.impact) ||
      (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') ||
      a.title.localeCompare(b.title),
  );
}

export type Summary = { live: number; high: number; critical: number; late: number; occurred: number; closed: number };
export function summarize(list: Risk[], today: string): Summary {
  const live = list.filter(isLive);
  return {
    live: live.length,
    high: live.filter((r) => levelOf(scoreOf(r.probability, r.impact)) === 'high').length,
    critical: live.filter((r) => levelOf(scoreOf(r.probability, r.impact)) === 'critical').length,
    late: list.filter((r) => isLate(r, today)).length,
    occurred: list.filter((r) => r.status === 'occurred').length,
    closed: list.filter((r) => r.status === 'closed').length,
  };
}

// the 5 x 5 grid: counts[impact - 1][probability - 1], live risks only
export function heatmap(list: Risk[]): number[][] {
  const grid = Array.from({ length: 5 }, () => Array.from({ length: 5 }, () => 0));
  for (const r of list) if (isLive(r) && r.impact >= 1 && r.impact <= 5 && r.probability >= 1 && r.probability <= 5) grid[r.impact - 1][r.probability - 1]++;
  return grid;
}
