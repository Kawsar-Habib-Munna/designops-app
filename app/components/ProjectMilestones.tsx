'use client';

// Project page > Milestones. Each milestone has a start and an end date, and holds tasks and to-dos. Its progress is
// calculated from that work (see lib/milestones.ts and sql/milestone_progress.sql); a milestone with nothing under it
// can still be ticked by hand.

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { todayISO } from '@/lib/format';
import Link from 'next/link';
import { MILESTONE_SQL } from '@/lib/milestoneSql';
import { setMilestonePhase } from '@/lib/pm/hierarchyData';
import { addDays, clampDay, dayBreakdown, dayCount, fetchMilestones, fetchWork, milestonePct, rangeText, shortDay, type Milestone, type WorkItem } from '@/lib/milestones';
import './project-milestones.css';

type Props = {
  projectId: string;
  version: string; // changes when the page's tasks change, so the numbers are read again
  onData: (milestones: Milestone[], ready: boolean) => void;
  onAddTask: (milestone: Milestone) => void;
  onChanged: () => void; // a task or to-do was changed here
};

const MS_PAGE_SIZE = 2;
type Form = { id: string | null; title: string; start: string; end: string; phase: string };
type Phase = { id: string; title: string; position: number };

export default function ProjectMilestones({ projectId, version, onData, onAddTask, onChanged }: Props) {
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [work, setWork] = useState<WorkItem[]>([]);
  const [ready, setReady] = useState(true);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // phases (set up under Management > Flow): optional, nothing shows when the phase tables are not there
  const [phases, setPhases] = useState<Phase[]>([]);
  const [page, setPage] = useState(0);
  const [phaseOf, setPhaseOf] = useState<Map<string, string>>(new Map());
  const [isAdmin, setIsAdmin] = useState(false); // only an admin can finish a whole milestone at once
  const onDataRef = useRef(onData);
  useEffect(() => {
    onDataRef.current = onData;
  });

  const apply = useCallback((m: { ready: boolean; milestones: Milestone[] }, w: WorkItem[]) => {
    setReady(m.ready);
    setMilestones(m.milestones);
    setWork(w);
    setLoading(false);
    onDataRef.current(m.milestones, m.ready);
  }, []);

  const reload = useCallback(async () => {
    const m = await fetchMilestones(projectId);
    apply(m, m.ready ? await fetchWork(projectId) : []);
  }, [projectId, apply]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const m = await fetchMilestones(projectId);
      const w = m.ready ? await fetchWork(projectId) : [];
      if (!cancelled) apply(m, w);
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, version, apply]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const ph = await supabase.from('pm_phases').select('id, title, position').eq('project_id', projectId).order('position');
      if (cancelled) return;
      if (ph.error) {
        setPhases([]);
        setPhaseOf(new Map());
        return;
      }
      const ids = milestones.map((m) => m.id);
      const lk = ids.length > 0 ? await supabase.from('pm_milestone_phase').select('milestone_id, phase_id').in('milestone_id', ids) : { data: [], error: null };
      if (cancelled) return;
      setPhases((ph.data as Phase[]) ?? []);
      setPhaseOf(new Map(lk.error ? [] : ((lk.data as { milestone_id: string; phase_id: string }[]) ?? []).map((l) => [l.milestone_id, l.phase_id] as const)));
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, milestones]);

  const today = todayISO();
  const run = async (job: () => PromiseLike<{ error: { message: string } | null }>) => {
    setError(null);
    const { error: e } = await job();
    if (e) setError(e.message);
    await reload();
    onChanged();
  };

  function openAdd() {
    setError(null);
    const last = milestones.reduce<string | null>((n, m) => (m.due_date && (!n || m.due_date > n) ? m.due_date : n), null);
    const start = last && last >= today ? addDays(last, 1) : today;
    setForm({ id: null, title: '', start, end: addDays(start, 4), phase: '' });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form || !form.title.trim()) return;
    if (!form.start || !form.end) return setError('Choose the start date and the end date.');
    if (form.end < form.start) return setError('The end date cannot be before the start date.');
    setBusy(true);
    setError(null);
    const fields = { title: form.title.trim(), start_date: form.start, due_date: form.end };
    const position = milestones.length;
    let id = form.id;
    let err: { message: string } | null;
    if (form.id) {
      err = (await supabase.from('milestones').update(fields).eq('id', form.id)).error;
    } else {
      const ins = await supabase.from('milestones').insert({ ...fields, project_id: projectId, progress: 0, position }).select('id').single();
      err = ins.error;
      id = (ins.data as { id: string } | null)?.id ?? null;
    }
    // the phase, when this project has phases and the person can set them
    if (!err && id && isAdmin && phases.length > 0 && (form.phase || phaseOf.has(id))) err = (await setMilestonePhase(id, form.phase || null)).error ? { message: 'The milestone was saved, but its phase was not.' } : null;
    setBusy(false);
    if (err) return setError(err.message);
    setForm(null);
    await reload();
  }

  async function remove(m: Milestone) {
    if (!window.confirm(`Delete the milestone "${m.title}"? Its tasks and to-dos are kept, no longer under a milestone.`)) return;
    await run(() => supabase.from('milestones').delete().eq('id', m.id));
  }

  // only for a milestone with no work under it
  const toggle = (m: Milestone) => run(() => supabase.from('milestones').update(m.completed_at ? { completed_at: null, progress: 0 } : { completed_at: today, progress: 100 }).eq('id', m.id));

  async function link(m: Milestone, key: string) {
    const item = work.find((w) => `${w.kind}:${w.id}` === key);
    if (!item) return;
    const due = clampDay(item.due_date ?? today, m, today);
    if (item.due_date && item.due_date !== due && !window.confirm(`"${item.title}" is due ${shortDay(item.due_date)}, outside this milestone. Move its due date to ${shortDay(due)}?`)) return;
    await run(() => supabase.from(item.kind === 'task' ? 'tasks' : 'todos').update({ milestone_id: m.id, due_date: due }).eq('id', item.id));
  }
  const unlink = (w: WorkItem) => run(() => supabase.from(w.kind === 'task' ? 'tasks' : 'todos').update({ milestone_id: null }).eq('id', w.id));
  const setDone = (w: WorkItem) =>
    run(() =>
      w.kind === 'task'
        ? supabase.from('tasks').update(w.done ? { status: 'todo', workflow_stage: 'backlog' } : { status: 'done', workflow_stage: 'completed' }).eq('id', w.id)
        : supabase.from('todos').update(w.done ? { status: 'pending', completed_at: null } : { status: 'completed', completed_at: new Date().toISOString() }).eq('id', w.id),
    );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;
      const p = await supabase.from('profiles').select('is_admin').eq('id', u.user.id).maybeSingle();
      if (!cancelled) setIsAdmin(!!(p.data as { is_admin?: boolean } | null)?.is_admin);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // admin: every task and to-do under the milestone is marked done (a task's checklist is ticked too). The milestone then
  // completes itself; with nothing under it, it is ticked directly.
  async function completeMilestone(m: Milestone) {
    const open = work.filter((w) => w.milestone_id === m.id && !w.done);
    const count = work.filter((w) => w.milestone_id === m.id).length;
    const what = open.length > 0 ? `Mark "${m.title}" complete? Its ${open.length} unfinished task${open.length === 1 ? '' : 's'} and to-do${open.length === 1 ? '' : 's'} will be marked done.` : `Mark "${m.title}" as complete?`;
    if (!window.confirm(what)) return;
    await run(async () => {
      const taskIds = open.filter((w) => w.kind === 'task').map((w) => w.id);
      const todoIds = open.filter((w) => w.kind === 'todo').map((w) => w.id);
      if (taskIds.length > 0) {
        const c = await supabase.from('checklist_items').update({ is_done: true }).in('task_id', taskIds);
        if (c.error) return c;
        const tk = await supabase.from('tasks').update({ status: 'done', workflow_stage: 'completed', progress: 100 }).in('id', taskIds);
        if (tk.error) return tk;
      }
      if (todoIds.length > 0) {
        const td = await supabase.from('todos').update({ status: 'completed', completed_at: new Date().toISOString() }).in('id', todoIds);
        if (td.error) return td;
      }
      if (count === 0) return supabase.from('milestones').update({ completed_at: today, progress: 100 }).eq('id', m.id);
      return { error: null };
    });
  }

  // with phases the list is grouped by phase (in the order set under Management > Flow); without, it is one list
  const groups: { key: string; title: string | null; list: Milestone[] }[] =
    phases.length > 0
      ? [
          ...phases.map((p) => ({ key: p.id, title: p.title, list: milestones.filter((m) => phaseOf.get(m.id) === p.id) })),
          { key: 'none', title: 'Not in a phase', list: milestones.filter((m) => !phases.some((p) => p.id === phaseOf.get(m.id))) },
        ].filter((g) => g.key !== 'none' || g.list.length > 0)
      : [{ key: 'all', title: null, list: milestones }];
  const flat = groups.flatMap((g) => g.list);
  const order = new Map(flat.map((m, i) => [m.id, i] as const));
  // 2 milestones a page; the numbering and the phase order stay the same across pages
  const pages = Math.max(Math.ceil(flat.length / MS_PAGE_SIZE), 1);
  const curPage = Math.min(page, pages - 1);
  const onPage = new Set(flat.slice(curPage * MS_PAGE_SIZE, (curPage + 1) * MS_PAGE_SIZE).map((m) => m.id));
  const pageGroups = groups
    .map((g) => ({ ...g, total: g.list.length, list: g.list.filter((m) => onPage.has(m.id)) }))
    .filter((g) => g.list.length > 0 || (g.total === 0 && curPage === 0));
  const doneCount = milestones.filter((m) => !!m.completed_at).length;
  const free = work.filter((w) => !w.milestone_id);

  return (
    <section className="pdm" id="milestones">
      <div className="pdm-head">
        <div className="pdm-head-text">
          <div className="pdm-title">Milestones <span className="pdm-count tabular">{milestones.length}</span></div>
          <div className="pdm-sub">{milestones.length === 0 ? 'Break the project into dated stages' : `${doneCount} of ${milestones.length} done · progress follows the tasks and to-dos under each one`}</div>
        </div>
        <div className="pdm-head-actions">
          {isAdmin && <Link href={`/pm/flow?project=${projectId}`} className="btn btn-ghost btn-sm">Phases &amp; flow</Link>}
          {ready && <button type="button" className="btn btn-ghost btn-sm" onClick={openAdd}>+ Add milestone</button>}
        </div>
      </div>

      {!ready && !loading && (
        <div className="pms-setup">
          <p>One-time setup is needed for milestone dates and automatic progress: copy this SQL, run it in the Supabase SQL editor, then reload. It is safe to run again.</p>
          <button type="button" className="btn btn-accent btn-sm" onClick={() => { void navigator.clipboard?.writeText(MILESTONE_SQL); setCopied(true); window.setTimeout(() => setCopied(false), 2000); }}>{copied ? 'Copied' : 'Copy SQL'}</button>
        </div>
      )}
      {error && !form && <p className="pms-error">{error}</p>}

      {loading ? (
        <div className="pdm-empty"><span>Loading…</span></div>
      ) : milestones.length === 0 ? (
        <div className="pdm-empty">
          <strong>No milestones yet</strong>
          <span>Add one with a start and end date, then put tasks and to-dos under it.</span>
        </div>
      ) : (
        <div className="pms-groups">
        {pageGroups.map((g) => (
        <div className="pms-group" key={g.key}>
        {g.title && <div className="pms-phase"><b>{g.title}</b><span className="tabular">{g.total} {g.total === 1 ? 'milestone' : 'milestones'}</span></div>}
        {g.total === 0 ? <p className="pms-phase-empty">No milestones in this phase yet.</p> : (
        <ol className="pms-list">
          {g.list.map((m) => {
            const i = order.get(m.id) ?? 0;
            const items = work.filter((w) => w.milestone_id === m.id);
            const days = dayBreakdown(m, work);
            const pct = milestonePct(m);
            const isDone = !!m.completed_at;
            const late = !isDone && !!m.due_date && m.due_date < today;
            const left = !isDone && m.due_date ? dayCount(today, m.due_date) - 1 : null;
            const auto = items.length > 0;
            const isOpen = open === m.id;
            return (
              <li className={`pms-item${isDone ? ' done' : ''}${late ? ' late' : ''}`} key={m.id}>
                <div className="pms-row">
                  <button type="button" className="pms-node" disabled={!ready || auto} onClick={() => void toggle(m)} title={auto ? 'Calculated from its tasks and to-dos' : isDone ? 'Mark as not done' : 'Mark as done'} aria-label={isDone ? 'Done' : 'Not done'}>{isDone ? '✓' : i + 1}</button>
                  <div className="pms-info">
                    <div className="pms-name">{m.title}</div>
                    <div className="pms-meta">
                      <span>{rangeText(m.start_date, m.due_date)}</span>
                      <span>{auto ? `${items.filter((w) => w.done).length} of ${items.length} done` : 'No tasks yet'}</span>
                      {late && <span className="pms-chip danger">Overdue</span>}
                      {!late && left !== null && <span className="pms-chip">{left <= 0 ? 'Ends today' : `${left} day${left === 1 ? '' : 's'} left`}</span>}
                    </div>
                  </div>
                  <div className="pms-foot">
                    <div className="pms-ring" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${m.title} progress`}>
                      <svg viewBox="0 0 44 44" aria-hidden="true">
                        <circle className="pms-ring-track" cx="22" cy="22" r="18" />
                        {pct > 0 && <circle className="pms-ring-fill" cx="22" cy="22" r="18" strokeDasharray="113.1" strokeDashoffset={113.1 - (113.1 * pct) / 100} transform="rotate(-90 22 22)" />}
                      </svg>
                      <span className="tabular">{pct}%</span>
                    </div>
                    {ready && <button type="button" className="btn btn-ghost btn-sm" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : m.id)}>{isOpen ? 'Close' : 'Open'}</button>}
                  </div>
                </div>

                {isOpen && ready && (
                  <div className="pms-body">
                    {days.length === 0 ? (
                      <p className="pms-none">Nothing is under this milestone yet. Add a task, or bring in one that already exists.</p>
                    ) : (
                      <div className="pms-days">
                        {days.map((d) => (
                          <div className="pms-day" key={d.day}>
                            <div className="pms-day-head">
                              <b>{shortDay(d.day)}</b>
                              <span className="tabular">{Math.round(d.pct)}% done · {Math.round(d.earned * 10) / 10}% of {Math.round(d.share * 10) / 10}%</span>
                            </div>
                            <ul>
                              {d.items.map((w) => (
                                <li key={`${w.kind}:${w.id}`}>
                                  <input type="checkbox" checked={w.done} onChange={() => void setDone(w)} aria-label={`Done: ${w.title}`} />
                                  <span className={`pms-work${w.done ? ' done' : ''}`}>{w.title}<small>{w.kind === 'todo' ? 'To-do' : 'Task'}{w.assignee ? ` · ${w.assignee}` : ''}</small></span>
                                  {w.done && w.doneOn && w.doneOn > d.day && <span className="pms-chip warn">Done late</span>}
                                  {!w.done && d.day < today && <span className="pms-chip danger">Late</span>}
                                  <span className="pms-work-pct tabular">{Math.round(w.pct)}%</span>
                                  <button type="button" className="pms-x" title="Take out of this milestone" aria-label={`Take ${w.title} out of this milestone`} onClick={() => void unlink(w)}>×</button>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="pms-actions">
                      <button type="button" className="btn btn-accent btn-sm" onClick={() => onAddTask(m)}>+ New task</button>
                      <select className="pms-link" value="" onChange={(e) => void link(m, e.target.value)} aria-label="Add an existing task or to-do">
                        <option value="">Add an existing task or to-do…</option>
                        {free.map((w) => <option key={`${w.kind}:${w.id}`} value={`${w.kind}:${w.id}`}>{w.kind === 'todo' ? 'To-do: ' : ''}{w.title}{w.due_date ? ` (${shortDay(w.due_date)})` : ''}</option>)}
                      </select>
                      {isAdmin && !isDone && <button type="button" className="btn btn-sm pms-complete" onClick={() => void completeMilestone(m)}>✓ Mark milestone complete</button>}
                      <span className="pms-spacer" />
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setError(null); setForm({ id: m.id, title: m.title, start: m.start_date ?? m.due_date ?? today, end: m.due_date ?? today, phase: phaseOf.get(m.id) ?? '' }); }}>Edit</button>
                      <button type="button" className="btn btn-ghost btn-sm pms-danger" onClick={() => void remove(m)}>Delete</button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        )}
        </div>
        ))}
        </div>
      )}
      {!loading && flat.length > MS_PAGE_SIZE && (
        <div className="pdm-pager">
          <span className="pdm-pager-info tabular">{curPage * MS_PAGE_SIZE + 1}–{Math.min((curPage + 1) * MS_PAGE_SIZE, flat.length)} of {flat.length}</span>
          <div className="pdm-pager-ctrl">
            <button type="button" className="pdm-pager-btn" onClick={() => setPage(curPage - 1)} disabled={curPage === 0} aria-label="Previous milestones">‹</button>
            {Array.from({ length: pages }, (_, i) => (
              <button type="button" key={i} className={`pdm-pager-btn${i === curPage ? ' active' : ''}`} onClick={() => setPage(i)} aria-label={`Page ${i + 1}`} aria-current={i === curPage ? 'page' : undefined}>{i + 1}</button>
            ))}
            <button type="button" className="pdm-pager-btn" onClick={() => setPage(curPage + 1)} disabled={curPage >= pages - 1} aria-label="Next milestones">›</button>
          </div>
        </div>
      )}

      {form && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setForm(null); }}>
          <div className="modal-box">
            <div className="modal-title">{form.id ? 'Edit milestone' : 'New milestone'}</div>
            <form onSubmit={save}>
              <label className="field-label">Title</label>
              <input className="field-input" type="text" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Wireframes" autoFocus required />
              {isAdmin && phases.length > 0 && (
                <>
                  <label className="field-label">Phase</label>
                  <select className="field-input" value={form.phase} onChange={(e) => setForm({ ...form, phase: e.target.value })}>
                    <option value="">No phase</option>
                    {phases.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                  </select>
                </>
              )}
              <label className="field-label">Start date</label>
              <input className="field-input" type="date" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} required />
              <label className="field-label">End date</label>
              <input className="field-input" type="date" value={form.end} min={form.start} onChange={(e) => setForm({ ...form, end: e.target.value })} required />
              {form.start && form.end && form.end >= form.start && <p className="pms-hint">{rangeText(form.start, form.end)}. The 100% is shared equally between the days that have tasks.</p>}
              {error && <p className="pms-error" style={{ margin: '0 0 10px' }}>{error}</p>}
              <div className="modal-foot">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm(null)}>Cancel</button>
                <button type="submit" className="btn btn-accent btn-sm" disabled={busy || !form.title.trim()}>{busy ? 'Saving…' : form.id ? 'Save changes' : 'Create milestone'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
