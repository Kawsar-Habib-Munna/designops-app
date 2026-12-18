'use client';

// Project plan (beta, admins only): the project's milestones and tasks on a timeline (Gantt chart) with dependencies.
// Drag a bar to move it, drag its ends to resize it; a task stays inside its milestone. A dependency means "this task can
// start once that one has finished". Every date comes from the project's real tasks and milestones; the scheduling rules are
// in lib/pm/plan.ts (tested), saving is in lib/pm/planData.ts.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import '../../../projects/projects.css';
import '../../pm.css';
import './gantt.css';
import { useSession } from '@/lib/useSession';
import { TopbarActions, useAppShell } from '@/app/components/appShellContext';
import SignInScreen from '@/app/components/SignInScreen';
import { formatDate, todayISO } from '@/lib/format';
import { PM_PLAN_SQL } from '@/lib/pm/planSql';
import {
  addDays, cascade, chartRange, daysBetween, downstream, dragged, findConflicts, milestoneBar, outsideMilestone, taskBar, wouldCycle,
  type Bar, type Dep, type Drag, type Move, type PlanMilestone, type PlanTask,
} from '@/lib/pm/plan';
import { addDependency, fetchPlan, removeDependency, saveMilestoneDates, saveTaskDates, setDependencyLag, type PlanData } from '@/lib/pm/planData';

const LABEL_W = 400;
const ROW_H = 64;
type Zoom = 'day' | 'week' | 'month';
const DAY_W: Record<Zoom, number> = { day: 44, week: 30, month: 9 };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const STATUS_LABEL: Record<string, string> = { todo: 'To do', in_progress: 'In progress', review: 'In review', done: 'Done' };

const PALETTE = ['#6c5ce7', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#14b8a6', '#f97316', '#8b5cf6'];
type Row = { key: string; bar: Bar | null; kind: 'milestone' | 'task' | 'group'; label: string; c: number };

export default function ProjectPlanPage() {
  const { id } = useParams<{ id: string }>();
  const { user, loading: sessionLoading } = useSession();
  const { profile } = useAppShell();
  const isAdmin = !!profile?.is_admin;

  const [data, setData] = useState<PlanData | null>(null);
  const [loading, setLoading] = useState(true);
  const [zoom, setZoom] = useState<Zoom>('week');
  const [pushDependents, setPushDependents] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; mode: Drag; delta: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [newDep, setNewDep] = useState('');
  const dragRef = useRef<{ id: string; mode: Drag; x0: number; delta: number } | null>(null);

  const [tasks, setTasks] = useState<PlanTask[]>([]);
  const [milestones, setMilestones] = useState<PlanMilestone[]>([]);
  const [deps, setDeps] = useState<Dep[]>([]);

  const apply = useCallback((d: PlanData) => {
    setData(d);
    setTasks(d.tasks);
    setMilestones(d.milestones);
    setDeps(d.deps);
  }, []);
  const reload = useCallback(async () => {
    setLoading(true);
    apply(await fetchPlan(id));
    setLoading(false);
  }, [id, apply]);
  useEffect(() => {
    if (!user || !isAdmin) return;
    let cancelled = false;
    (async () => {
      const d = await fetchPlan(id);
      if (cancelled) return;
      apply(d);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user, isAdmin, id, apply]);

  const today = todayISO();
  const planReady = !!data?.planReady;
  const canEdit = isAdmin || (!!data?.project?.manager && data.project.manager.id === user?.id);
  const dw = DAY_W[zoom];

  // ----- the bars, grouped under their milestone
  const msBars = useMemo(() => new Map(milestones.map((m) => [m.id, milestoneBar(m)] as const)), [milestones]);
  const taskBars = useMemo(() => {
    const m = new Map<string, Bar>();
    for (const t of tasks) {
      const b = taskBar(t);
      if (b) m.set(t.id, b);
    }
    return m;
  }, [tasks]);
  const allBars = useMemo(() => new Map<string, Bar>([...taskBars, ...[...msBars].filter((e): e is [string, Bar] => !!e[1])]), [taskBars, msBars]);

  const range = useMemo(() => chartRange([...allBars.values()], today, [data?.project?.start_date ?? null, data?.project?.due_date ?? null]), [allBars, today, data]);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const byMs = new Map<string, PlanTask[]>();
    const loose: PlanTask[] = [];
    for (const t of tasks) {
      if (!taskBars.has(t.id)) continue;
      if (t.milestone_id && msBars.has(t.milestone_id)) byMs.set(t.milestone_id, [...(byMs.get(t.milestone_id) ?? []), t]);
      else loose.push(t);
    }
    const sorted = [...milestones].sort((a, b) => (a.start_date ?? a.due_date ?? '').localeCompare(b.start_date ?? b.due_date ?? ''));
    for (const [ci, m] of sorted.entries()) {
      const mb = msBars.get(m.id);
      if (mb) out.push({ key: m.id, bar: mb, kind: 'milestone', label: m.title, c: ci });
      for (const t of (byMs.get(m.id) ?? []).sort((a, b) => (taskBars.get(a.id)?.start ?? '').localeCompare(taskBars.get(b.id)?.start ?? ''))) out.push({ key: t.id, bar: taskBars.get(t.id) ?? null, kind: 'task', label: t.title, c: ci });
    }
    if (loose.length > 0) {
      out.push({ key: '__loose', bar: null, kind: 'group', label: 'No milestone', c: sorted.length });
      for (const t of loose) out.push({ key: t.id, bar: taskBars.get(t.id) ?? null, kind: 'task', label: t.title, c: sorted.length });
    }
    return out;
  }, [tasks, milestones, taskBars, msBars]);
  const unscheduled = useMemo(() => tasks.filter((t) => !t.due_date && t.status !== 'done'), [tasks]);
  const rowIndex = useMemo(() => new Map(rows.map((r, i) => [r.key, i] as const)), [rows]);

  // while dragging, the dragged bar is shown at its new dates
  const shown = useCallback(
    (b: Bar): Bar => {
      if (!drag || drag.id !== b.id) return b;
      const ms = b.kind === 'task' && b.milestoneId ? msBars.get(b.milestoneId) : null;
      const n = dragged(b, drag.mode, drag.delta, ms ? { start: ms.start, end: ms.end } : undefined);
      return { ...b, ...n };
    },
    [drag, msBars],
  );

  const conflicts = useMemo(() => findConflicts(taskBars, deps), [taskBars, deps]);
  const conflictIds = useMemo(() => new Set(conflicts.map((c) => c.dep.id)), [conflicts]);

  // ----- saving
  const fail = useCallback(
    async (message: string) => {
      setError(message);
      await reload();
    },
    [reload],
  );
  const writeTasks = useCallback(
    async (moves: Move[]) => {
      setTasks((prev) => prev.map((t) => { const m = moves.find((x) => x.id === t.id); return m ? { ...t, start_date: m.start < m.end ? m.start : null, due_date: m.end } : t; }));
      for (const m of moves) {
        const r = await saveTaskDates(m.id, m.start, m.end, planReady, user?.id ?? null);
        if (r.error) return fail(r.error);
      }
      // a moved task changes its milestone's progress, so read the milestones back
      const fresh = await fetchPlan(id);
      setMilestones(fresh.milestones);
    },
    [planReady, user, fail, id],
  );

  const commitTask = useCallback(
    async (b: Bar, next: { start: string; end: string }) => {
      if (next.start === b.start && next.end === b.end) return;
      setBusy(true);
      setError(null);
      let moves: Move[] = [{ id: b.id, ...next }];
      if (pushDependents) {
        const map = new Map(taskBars);
        map.set(b.id, { ...b, ...next });
        moves = [...moves, ...cascade(map, deps, b.id)];
      }
      await writeTasks(moves);
      setBusy(false);
    },
    [pushDependents, taskBars, deps, writeTasks],
  );

  const commitMilestone = useCallback(
    async (b: Bar, next: { start: string; end: string }, mode: Drag) => {
      if (next.start === b.start && next.end === b.end) return;
      setBusy(true);
      setError(null);
      const r = await saveMilestoneDates(b.id, next.start, next.end, !!data?.milestoneDates);
      if (r.error) {
        await fail(r.error);
        setBusy(false);
        return;
      }
      setMilestones((prev) => prev.map((m) => (m.id === b.id ? { ...m, start_date: next.start, due_date: next.end } : m)));
      if (mode === 'move') {
        // the milestone's own tasks travel with it
        const shift = daysBetween(b.start, next.start);
        const moves = tasks
          .filter((t) => t.milestone_id === b.id && t.due_date)
          .map((t) => { const tb = taskBars.get(t.id) as Bar; return { id: t.id, start: addDays(tb.start, shift), end: addDays(tb.end, shift) }; });
        await writeTasks(moves);
      }
      setBusy(false);
    },
    [data, tasks, taskBars, writeTasks, fail],
  );

  // ----- dragging with the pointer
  const onPointerDown = (e: React.PointerEvent, b: Bar, mode: Drag) => {
    if (!canEdit || busy) return;
    if (b.kind === 'milestone' && !data?.milestoneDates && mode === 'start') return;
    if (b.kind === 'task' && !planReady && mode === 'start') return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { id: b.id, mode, x0: e.clientX, delta: 0 };
    setDrag({ id: b.id, mode, delta: 0 });
    setSelected(b.id);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const delta = Math.round((e.clientX - d.x0) / dw);
    if (delta !== d.delta) {
      d.delta = delta;
      setDrag({ id: d.id, mode: d.mode, delta });
    }
  };
  const onPointerUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!d || d.delta === 0) return;
    const b = allBars.get(d.id);
    if (!b) return;
    const ms = b.kind === 'task' && b.milestoneId ? msBars.get(b.milestoneId) : null;
    const next = dragged(b, d.mode, d.delta, ms ? { start: ms.start, end: ms.end } : undefined);
    void (b.kind === 'task' ? commitTask(b, next) : commitMilestone(b, next, d.mode));
  };

  const fixAll = async () => {
    setBusy(true);
    setError(null);
    const map = new Map(taskBars);
    const all = new Map<string, Move>();
    for (const pred of new Set(deps.map((d) => d.depends_on_task_id))) {
      for (const m of cascade(map, deps, pred)) {
        all.set(m.id, m);
        const b = map.get(m.id);
        if (b) map.set(m.id, { ...b, start: m.start, end: m.end });
      }
    }
    await writeTasks([...all.values()]);
    setBusy(false);
  };

  const setDates = async (b: Bar, start: string, end: string) => {
    if (!start || !end || start > end) return;
    const ms = b.kind === 'task' && b.milestoneId ? msBars.get(b.milestoneId) : null;
    const next = ms ? dragged({ start, end }, 'move', 0, { start: ms.start, end: ms.end }) : { start, end };
    await (b.kind === 'task' ? commitTask(b, next) : commitMilestone(b, next, 'end'));
  };

  const addDep = async (taskId: string) => {
    if (!newDep) return;
    if (wouldCycle(deps, taskId, newDep)) return setError('That would make the tasks wait for each other in a loop.');
    setBusy(true);
    setError(null);
    const r = await addDependency(id, taskId, newDep, 0, user?.id ?? null);
    if (r.error) await fail(r.error);
    else {
      setNewDep('');
      const d = await fetchPlan(id);
      setDeps(d.deps);
    }
    setBusy(false);
  };
  const dropDep = async (depId: string) => {
    setBusy(true);
    const r = await removeDependency(depId);
    if (r.error) await fail(r.error);
    else setDeps((p) => p.filter((d) => d.id !== depId));
    setBusy(false);
  };
  const changeLag = async (depId: string, lag: number) => {
    if (!Number.isFinite(lag) || lag < 0 || lag > 365) return;
    setDeps((p) => p.map((d) => (d.id === depId ? { ...d, lag_days: lag } : d)));
    const r = await setDependencyLag(depId, lag);
    if (r.error) await fail(r.error);
  };
  const schedule = async (t: PlanTask) => {
    setBusy(true);
    const r = await saveTaskDates(t.id, today, today, planReady, user?.id ?? null);
    if (r.error) await fail(r.error);
    else setTasks((p) => p.map((x) => (x.id === t.id ? { ...x, due_date: today, start_date: null } : x)));
    setBusy(false);
  };

  if (sessionLoading) return null;
  if (!user) return <SignInScreen />;
  if (profile && !isAdmin) {
    return (
      <main className="content">
        <section className="pm-panel pm-lock">
          <h1 className="page-title">Project plan</h1>
          <p className="page-sub">This page is being tested by admins only. Ask an admin if you need access.</p>
        </section>
      </main>
    );
  }

  const project = data?.project ?? null;
  const x = (iso: string) => daysBetween(range.start, iso) * dw;
  const width = range.days * dw;
  const sel = selected ? allBars.get(selected) ?? null : null;
  const selTask = sel?.kind === 'task' ? tasks.find((t) => t.id === sel.id) ?? null : null;
  const selDeps = selTask ? deps.filter((d) => d.task_id === selTask.id) : [];
  const blockedFrom = selTask ? new Set([selTask.id, ...downstream(deps, selTask.id)]) : new Set<string>();
  const depOptions = selTask ? tasks.filter((t) => !blockedFrom.has(t.id) && !selDeps.some((d) => d.depends_on_task_id === t.id)) : [];

  // header cells
  const monthCells: { label: string; left: number; w: number }[] = [];
  const dayCells: { label: string; dom: number; wd: string; left: number; weekend: boolean; today: boolean }[] = [];
  for (let i = 0; i < range.days; i++) {
    const iso = addDays(range.start, i);
    const dt = new Date(`${iso}T00:00:00Z`);
    const dow = dt.getUTCDay();
    const dom = dt.getUTCDate();
    if (dom === 1 || i === 0) {
      const last = monthCells[monthCells.length - 1];
      if (last) last.w = i * dw - last.left;
      monthCells.push({ label: `${MONTHS[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`, left: i * dw, w: 0 });
    }
    const showLabel = zoom === 'day' || (zoom === 'week' && dow === 1) || (zoom === 'month' && dom === 1);
    dayCells.push({ dom, wd: WEEKDAYS[dow], label: showLabel ? (zoom === 'day' ? String(dom) : `${dom} ${MONTHS[dt.getUTCMonth()]}`) : '', left: i * dw, weekend: dow === 0 || dow === 6, today: iso === today });
  }
  if (monthCells.length > 0) monthCells[monthCells.length - 1].w = width - monthCells[monthCells.length - 1].left;

  // dependency arrows
  const arrows = deps.flatMap((d) => {
    const p = taskBars.get(d.depends_on_task_id);
    const s = taskBars.get(d.task_id);
    const pi = rowIndex.get(d.depends_on_task_id);
    const si = rowIndex.get(d.task_id);
    if (!p || !s || pi === undefined || si === undefined) return [];
    const pb = shown(p);
    const sb = shown(s);
    const x1 = x(pb.end) + dw;
    const y1 = pi * ROW_H + ROW_H / 2;
    const x2 = x(sb.start);
    const y2 = si * ROW_H + ROW_H / 2;
    const ym = y2 > y1 ? y1 + ROW_H / 2 : y1 - ROW_H / 2;
    const path = x2 >= x1 + 12 ? `M${x1},${y1} H${x1 + 8} V${y2} H${x2}` : `M${x1},${y1} H${x1 + 8} V${ym} H${x2 - 8} V${y2} H${x2}`;
    return [{ id: d.id, path, bad: conflictIds.has(d.id) }];
  });

  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  return (
    <>
      <TopbarActions>{null}</TopbarActions>
      <main className="content">
        <div className="pj-head">
          <div>
            <h1 className="page-title">{project?.name ?? 'Project plan'} <span className="pm-beta">Plan · beta</span></h1>
            <p className="page-sub">
              {project ? `${project.client ?? 'No client'} · ${project.start_date ? formatDate(project.start_date) : 'No start date'} → ${project.due_date ? formatDate(project.due_date) : 'No due date'}` : loading ? 'Loading…' : 'Project not found.'}
            </p>
          </div>
          <div className="gt-actions">
            <Link href="/pm" className="btn btn-ghost">← Control Center</Link>
            <Link href={`/projects/${id}`} className="btn btn-ghost">Open project</Link>
            <button type="button" className="btn btn-ghost" onClick={() => void reload()} disabled={loading || busy}>{loading ? 'Loading…' : 'Reload'}</button>
          </div>
        </div>

        {(error || data?.error) && <div className="pm-error">{error ?? data?.error}</div>}

        {data && !planReady && (
          <div className="gt-setup">
            <div>
              <b>One-time setup needed to save start dates and dependencies.</b> Until it is run, you can still move a task&apos;s due date, but bars are one day long and dependencies cannot be added.
            </div>
            <button type="button" className="btn btn-ghost" onClick={() => { void navigator.clipboard.writeText(PM_PLAN_SQL); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? 'Copied' : 'Copy SQL'}</button>
          </div>
        )}

        <section className="pm-panel">
          <div className="gt-toolbar">
            <div className="pj-tabs" role="group" aria-label="Zoom">
              {(['day', 'week', 'month'] as Zoom[]).map((z) => (
                <button key={z} type="button" className={zoom === z ? 'active' : ''} onClick={() => setZoom(z)}>{z === 'day' ? 'Days' : z === 'week' ? 'Weeks' : 'Months'}</button>
              ))}
            </div>
            <label className="gt-check">
              <input type="checkbox" checked={pushDependents} onChange={(e) => setPushDependents(e.target.checked)} /> Move dependent tasks too
            </label>
            <div className="gt-spacer" />
            {conflicts.length > 0 && (
              <>
                <span className="gt-warn">{count(conflicts.length, 'dependency is', 'dependencies are')} broken</span>
                {canEdit && <button type="button" className="btn btn-ghost" onClick={() => void fixAll()} disabled={busy}>Fix all</button>}
              </>
            )}
            {!canEdit && <span className="pm-muted">View only: admins and the project manager can edit.</span>}
          </div>

          {loading && !data ? (
            <div className="gt-empty">Loading the plan…</div>
          ) : rows.length === 0 ? (
            <div className="gt-empty">Nothing to draw yet. Give the milestones and tasks of this project a due date and they appear here.</div>
          ) : (
            <div className="gt-scroll" onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
              <div className="gt-inner" style={{ width: LABEL_W + width }}>
                <div className="gt-head">
                  <div className="gt-corner" style={{ width: LABEL_W }}><span>Milestones &amp; tasks</span><span>Duration &amp; dates</span></div>
                  <div className="gt-scale" style={{ width }}>
                    <div className="gt-months">{monthCells.map((m) => <span key={m.left} style={{ left: m.left, width: m.w }}>{m.label}</span>)}</div>
                    <div className={`gt-days${zoom === 'month' ? '' : ' wk'}`}>
                      {dayCells.map((d) => (
                        <span key={d.left} className={`${d.weekend ? 'we' : ''}${d.today ? ' today' : ''}`} style={{ left: d.left, width: dw }}>
                          {zoom === 'month' ? d.label : <><b>{d.dom}</b><em>{d.wd}</em></>}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="gt-body" style={{ height: rows.length * ROW_H }}>
                  <div className="gt-grid" style={{ left: LABEL_W, width }}>
                    {dayCells.filter((d) => d.weekend).map((d) => <i key={d.left} className="gt-we" style={{ left: d.left, width: dw }} />)}
                    <i className="gt-today" style={{ left: x(today) + dw / 2 }} />
                  </div>
                  {rows.map((r, i) => {
                    const base = r.bar;
                    const b = base ? shown(base) : null;
                    const ms = base?.kind === 'task' && base.milestoneId ? msBars.get(base.milestoneId) : undefined;
                    const out = base && b ? outsideMilestone(b, ms ?? undefined) : false;
                    return (
                      <div key={r.key} className={`gt-row ${r.kind}${selected === r.key ? ' sel' : ''}`} style={{ top: i * ROW_H, height: ROW_H }} onClick={() => r.kind !== 'group' && setSelected(r.key)}>
                        <div className="gt-label" style={{ width: LABEL_W }} title={r.label}>
                          <span className="gt-name">
                            <span className="gt-title">{r.label}</span>
                            {base && r.kind === 'task' && <span className="gt-sub">{base.assignee ?? 'Unassigned'}</span>}
                            {base && r.kind === 'milestone' && <span className="gt-sub">{Math.round(base.progress)}%</span>}
                          </span>
                          {base && b && (
                            <span className="gt-dur">
                              <b>{daysBetween(b.start, b.end) + 1} {daysBetween(b.start, b.end) === 0 ? 'day' : 'days'}</b>
                              <span>{b.start === b.end ? formatDate(b.start) : `${formatDate(b.start)} – ${formatDate(b.end)}`}</span>
                            </span>
                          )}
                        </div>
                        {b && base && (
                          <div
                            className={`gt-bar ${base.kind}${base.done ? ' done' : ''}${base.blocked ? ' blocked' : ''}${out ? ' out' : ''}${canEdit ? ' can' : ''}${drag?.id === base.id ? ' dragging' : ''}`}
                            style={{ '--c': PALETTE[r.c % PALETTE.length], left: LABEL_W + x(b.start), width: (daysBetween(b.start, b.end) + 1) * dw - 2 } as React.CSSProperties}
                            onPointerDown={(e) => onPointerDown(e, base, 'move')}
                            title={`${base.title}\n${formatDate(b.start)} → ${formatDate(b.end)}${out ? '\nOutside its milestone dates' : ''}`}
                          >
                            <span className="gt-fill" style={{ width: `${Math.min(100, Math.max(0, base.progress))}%` }} />
                            <span className="gt-text">{(daysBetween(b.start, b.end) + 1) * dw > 90 ? base.title : ''}</span>
                            <b className="gt-h l" onPointerDown={(e) => onPointerDown(e, base, 'start')} />
                            <b className="gt-h r" onPointerDown={(e) => onPointerDown(e, base, 'end')} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                  <svg className="gt-links" style={{ left: LABEL_W, width, height: rows.length * ROW_H }} aria-hidden="true">
                    <defs>
                      <marker id="gt-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="currentColor" /></marker>
                    </defs>
                    {arrows.map((a) => <path key={a.id} d={a.path} className={a.bad ? 'bad' : ''} markerEnd="url(#gt-arrow)" />)}
                  </svg>
                </div>
              </div>
            </div>
          )}
        </section>

        {sel && (
          <section className="pm-panel gt-detail">
            <div className="gt-detail-head">
              <div>
                <div className="gt-kind">{sel.kind === 'milestone' ? 'Milestone' : 'Task'}</div>
                <h2>{sel.title}</h2>
              </div>
              <button type="button" className="btn btn-ghost" onClick={() => setSelected(null)}>Close</button>
            </div>
            <div className="gt-fields">
              <label>Start<input type="date" value={sel.start} disabled={!canEdit || busy || (sel.kind === 'task' ? !planReady : !data?.milestoneDates)} onChange={(e) => void setDates(sel, e.target.value, sel.end)} /></label>
              <label>{sel.kind === 'task' ? 'Due' : 'End'}<input type="date" value={sel.end} disabled={!canEdit || busy} onChange={(e) => void setDates(sel, sel.start, e.target.value)} /></label>
              <div className="gt-fact"><span>Progress</span><b>{Math.round(sel.progress)}%</b></div>
              {selTask && <div className="gt-fact"><span>Status</span><b>{STATUS_LABEL[selTask.status] ?? selTask.status}</b></div>}
              {selTask && <div className="gt-fact"><span>Assigned to</span><b>{selTask.assignee ?? 'Nobody'}</b></div>}
            </div>
            {selTask && planReady && (
              <div className="gt-deps">
                <h3>Can only start after</h3>
                {selDeps.length === 0 && <p className="pm-muted">No dependencies.</p>}
                {selDeps.map((d) => {
                  const pred = tasks.find((t) => t.id === d.depends_on_task_id);
                  const bad = conflictIds.has(d.id);
                  return (
                    <div key={d.id} className={`gt-dep${bad ? ' bad' : ''}`}>
                      <span className="gt-dep-name">{pred?.title ?? 'Task'}{bad && <em> · starts too early</em>}</span>
                      <label className="gt-lag">wait <input type="number" min={0} max={365} value={d.lag_days} disabled={!canEdit} onChange={(e) => void changeLag(d.id, Number(e.target.value))} /> days</label>
                      {canEdit && <button type="button" className="btn btn-ghost" onClick={() => void dropDep(d.id)} disabled={busy}>Remove</button>}
                    </div>
                  );
                })}
                {canEdit && (
                  <div className="gt-dep add">
                    <select className="filter-select" value={newDep} onChange={(e) => setNewDep(e.target.value)}>
                      <option value="">Add a task it waits for…</option>
                      {depOptions.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                    </select>
                    <button type="button" className="btn btn-primary" onClick={() => void addDep(selTask.id)} disabled={!newDep || busy}>Add</button>
                  </div>
                )}
              </div>
            )}
            {sel.kind === 'task' && sel.milestoneId && outsideMilestone(sel, msBars.get(sel.milestoneId) ?? undefined) && (
              <p className="gt-note">This task is outside its milestone&apos;s dates, so its progress counts on the milestone&apos;s nearest day.</p>
            )}
          </section>
        )}

        {unscheduled.length > 0 && (
          <section className="pm-panel gt-tray">
            <h3>Not scheduled <span className="pm-muted">· {count(unscheduled.length, 'task has', 'tasks have')} no due date</span></h3>
            <div className="gt-chips">
              {unscheduled.map((t) => (
                <span key={t.id} className="gt-chip">
                  {t.title}
                  {canEdit && <button type="button" onClick={() => void schedule(t)} disabled={busy}>Schedule for today</button>}
                </span>
              ))}
            </div>
          </section>
        )}
      </main>
    </>
  );
}
