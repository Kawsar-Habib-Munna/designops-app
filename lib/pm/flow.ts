// Project flow: the Project > Phase > Milestone setup of one project, read from the hierarchy tree. Plain functions, tested in
// tests/pm/flow.test.mjs. A phase's state is worked out from its milestones, it is not stored.
import type { TreeNode } from './hierarchy';

export const STANDARD_PHASES = ['Discovery', 'Design', 'Development', 'Review', 'Launch'];

export type PhaseState = 'planned' | 'active' | 'done' | 'late';

export type Flow = {
  phases: TreeNode[]; // real phases, in order
  loose: TreeNode[]; // milestones that are in no phase (all of them when the project has no phases)
  hasPhases: boolean;
  milestones: number;
  late: number;
};

export function flowOf(project: TreeNode | undefined): Flow {
  const kids = (project?.children ?? []).filter((c) => !(c.kind === 'milestone' && c.virtual)); // "No milestone" is tasks, not a milestone
  const phases = kids.filter((c) => c.kind === 'phase' && !c.virtual);
  const noPhase = kids.find((c) => c.kind === 'phase' && c.virtual);
  const loose = noPhase ? noPhase.children : kids.filter((c) => c.kind === 'milestone');
  const all = [...phases.flatMap((p) => p.children), ...loose];
  return { phases, loose, hasPhases: phases.length > 0, milestones: all.length, late: all.filter((m) => m.late).length };
}

export function phaseState(p: TreeNode): PhaseState {
  if (p.total > 0 && p.done === p.total) return 'done';
  if (p.late) return 'late';
  if (p.progress > 0 || p.done > 0) return 'active';
  return 'planned';
}

// the new order of phase ids when one is moved up (-1) or down (+1); unchanged at the ends
export function moveId(ids: string[], id: string, dir: -1 | 1): string[] {
  const i = ids.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return ids;
  const out = ids.slice();
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

// where the next phase / milestone goes: after the highest position in use
export const nextPosition = (positions: (number | null | undefined)[]): number => positions.reduce<number>((m, p) => Math.max(m, p ?? 0), 0) + 1;
