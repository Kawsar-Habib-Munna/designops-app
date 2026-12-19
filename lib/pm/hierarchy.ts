// Project hierarchy: Project > Phase > Milestone > Task > Subtask, built from what the dashboard already stores (plus the
// optional phases, sql/pm_phases.sql). Plain functions, tested in tests/pm/hierarchy.test.mjs. A milestone that is in no phase
// sits under a "No phase" group (only shown when the project has phases); tasks with no milestone sit under "No milestone".

export type HProject = { id: string; name: string; status: string; progress: number | null; client: string | null };
export type HPhase = { id: string; project_id: string; title: string; position: number };
export type HMilestone = { id: string; project_id: string; title: string; start_date: string | null; due_date: string | null; completed_at: string | null; progress: number | null };
export type HTask = { id: string; project_id: string | null; milestone_id: string | null; title: string; status: string; due_date: string | null; assignee: string | null; progress: number | null; is_blocked: boolean | null };
export type HSub = { task_id: string; label: string; is_done: boolean | null; position?: number | null };

export type Kind = 'project' | 'phase' | 'milestone' | 'task' | 'subtask';
export type TreeNode = {
  id: string;
  kind: Kind;
  title: string;
  children: TreeNode[];
  progress: number; // 0-100
  done: number; // finished children of the next level down (tasks in a milestone, milestones in a phase, ...)
  total: number;
  start: string | null;
  end: string | null;
  status: string | null; // tasks: their status
  assignee: string | null;
  late: boolean;
  blocked: boolean;
  virtual: boolean; // a grouping that is not a real record ("No phase", "No milestone")
  projectId: string;
  phaseId: string | null; // for a milestone: the phase it is in
  group: 'running' | 'hold' | 'done'; // for a project
};

const pct = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const mean = (xs: number[]) => (xs.length === 0 ? 0 : xs.reduce((s, x) => s + x, 0) / xs.length);
const minDate = (xs: (string | null)[]) => xs.filter((x): x is string => !!x).sort()[0] ?? null;
const maxDate = (xs: (string | null)[]) => xs.filter((x): x is string => !!x).sort().slice(-1)[0] ?? null;
const base = (o: Partial<TreeNode> & Pick<TreeNode, 'id' | 'kind' | 'title' | 'projectId'>): TreeNode => ({ children: [], progress: 0, done: 0, total: 0, start: null, end: null, status: null, assignee: null, late: false, blocked: false, virtual: false, phaseId: null, group: 'running', ...o });

export function buildTree(input: { projects: HProject[]; phases: HPhase[]; milestonePhase: Map<string, string>; milestones: HMilestone[]; tasks: HTask[]; subtasks: HSub[] }, today: string): TreeNode[] {
  const subsOf = new Map<string, HSub[]>();
  for (const s of input.subtasks) subsOf.set(s.task_id, [...(subsOf.get(s.task_id) ?? []), s]);

  const taskNode = (t: HTask): TreeNode => {
    const subs = (subsOf.get(t.id) ?? []).slice().sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    const done = t.status === 'done';
    const subsDone = subs.filter((s) => !!s.is_done).length;
    return base({
      id: t.id,
      kind: 'task',
      title: t.title,
      projectId: t.project_id ?? '',
      children: subs.map((s, i) => base({ id: `${t.id}:s${i}`, kind: 'subtask', title: s.label, projectId: t.project_id ?? '', progress: s.is_done || done ? 100 : 0, status: s.is_done || done ? 'done' : 'todo' })),
      progress: done ? 100 : subs.length > 0 ? pct((subsDone / subs.length) * 100) : pct(t.progress ?? 0),
      done: subsDone,
      total: subs.length,
      end: t.due_date,
      status: t.status,
      assignee: t.assignee,
      late: !done && !!t.due_date && t.due_date < today,
      blocked: !!t.is_blocked && !done,
    });
  };

  return input.projects.map((p) => {
    const group: TreeNode['group'] = p.status === 'completed' ? 'done' : p.status === 'on_hold' ? 'hold' : 'running';
    const tasks = input.tasks.filter((t) => t.project_id === p.id);
    const byMs = new Map<string, HTask[]>();
    const loose: HTask[] = [];
    const msIds = new Set(input.milestones.filter((m) => m.project_id === p.id).map((m) => m.id));
    for (const t of tasks) {
      if (t.milestone_id && msIds.has(t.milestone_id)) byMs.set(t.milestone_id, [...(byMs.get(t.milestone_id) ?? []), t]);
      else loose.push(t);
    }
    const byDue = (a: HTask, b: HTask) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || a.title.localeCompare(b.title);

    const milestoneNode = (m: HMilestone, phaseId: string | null): TreeNode => {
      const ts = (byMs.get(m.id) ?? []).slice().sort(byDue);
      const kids = ts.map(taskNode);
      const done = m.completed_at ? true : false;
      return base({
        id: m.id,
        kind: 'milestone',
        title: m.title,
        projectId: p.id,
        phaseId,
        children: kids,
        progress: done ? 100 : m.progress != null ? pct(m.progress) : pct(mean(kids.map((k) => k.progress))),
        done: ts.filter((t) => t.status === 'done').length,
        total: ts.length,
        start: m.start_date,
        end: m.due_date,
        status: done ? 'done' : null,
        late: !done && !!m.due_date && m.due_date < today,
      });
    };
    const projectMilestones = input.milestones.filter((m) => m.project_id === p.id).slice().sort((a, b) => (a.start_date ?? a.due_date ?? '9999').localeCompare(b.start_date ?? b.due_date ?? '9999') || a.title.localeCompare(b.title));
    const phases = input.phases.filter((ph) => ph.project_id === p.id).slice().sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));
    const phaseIds = new Set(phases.map((ph) => ph.id));
    const phaseOf = (m: HMilestone) => {
      const id = input.milestonePhase.get(m.id);
      return id && phaseIds.has(id) ? id : null;
    };

    const phaseNode = (id: string, title: string, ms: HMilestone[], virtual: boolean): TreeNode => {
      const kids = ms.map((m) => milestoneNode(m, virtual ? null : id));
      return base({
        id,
        kind: 'phase',
        title,
        projectId: p.id,
        virtual,
        children: kids,
        progress: pct(mean(kids.map((k) => k.progress))),
        done: kids.filter((k) => k.status === 'done').length,
        total: kids.length,
        start: minDate(kids.map((k) => k.start ?? k.end)),
        end: maxDate(kids.map((k) => k.end)),
        late: kids.some((k) => k.late),
      });
    };

    const children: TreeNode[] = [];
    if (phases.length > 0) {
      for (const ph of phases) children.push(phaseNode(ph.id, ph.title, projectMilestones.filter((m) => phaseOf(m) === ph.id), false));
      const outside = projectMilestones.filter((m) => phaseOf(m) === null);
      if (outside.length > 0) children.push(phaseNode(`nophase:${p.id}`, 'No phase', outside, true));
    } else {
      for (const m of projectMilestones) children.push(milestoneNode(m, null));
    }
    if (loose.length > 0) {
      const kids = loose.slice().sort(byDue).map(taskNode);
      children.push(base({ id: `nomilestone:${p.id}`, kind: 'milestone', title: 'No milestone', projectId: p.id, virtual: true, children: kids, progress: pct(mean(kids.map((k) => k.progress))), done: loose.filter((t) => t.status === 'done').length, total: loose.length }));
    }

    const progress = group === 'done' ? 100 : pct(p.progress ?? 0);
    return base({
      id: p.id,
      kind: 'project',
      title: p.name,
      projectId: p.id,
      group,
      children,
      progress,
      done: tasks.filter((t) => t.status === 'done').length,
      total: tasks.length,
      start: minDate(projectMilestones.map((m) => m.start_date ?? m.due_date)),
      end: maxDate(projectMilestones.map((m) => m.due_date)),
      status: p.status,
      assignee: p.client,
      late: children.some((c) => c.late),
    });
  });
}

// every id that has something under it (for "expand all")
export function branchIds(nodes: TreeNode[]): string[] {
  return nodes.flatMap((n) => (n.children.length > 0 ? [n.id, ...branchIds(n.children)] : []));
}

// the rows to draw: a node's children are listed only while it is open, each with how deep it is
export function visibleRows(nodes: TreeNode[], open: Set<string>, depth = 0): { node: TreeNode; depth: number }[] {
  return nodes.flatMap((n) => [{ node: n, depth }, ...(open.has(n.id) ? visibleRows(n.children, open, depth + 1) : [])]);
}

// keep only branches that match: a node stays when it matches itself or something under it does (its whole subtree then shows)
export function filterTree(nodes: TreeNode[], q: string): TreeNode[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return nodes;
  const walk = (n: TreeNode): TreeNode | null => {
    if (n.title.toLowerCase().includes(needle)) return n;
    const kids = n.children.map(walk).filter((k): k is TreeNode => !!k);
    return kids.length > 0 ? { ...n, children: kids } : null;
  };
  return nodes.map(walk).filter((n): n is TreeNode => !!n);
}
