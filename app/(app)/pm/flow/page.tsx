'use client';

// Project flow (beta, admins only): set up and run the Project > Phase > Milestone flow of each project on its own, with every
// running project listed on the left. Phases and milestones are real records; a phase's progress, dates and state come from its
// milestones (lib/pm/flow.ts). Nothing here changes how milestones or tasks work elsewhere.

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import '../../projects/projects.css';
import '../pm.css';
import './flow.css';
import { useSession } from '@/lib/useSession';
import { TopbarActions, useAppShell } from '@/app/components/appShellContext';
import SignInScreen from '@/app/components/SignInScreen';
import { formatDate, todayISO } from '@/lib/format';
import { PM_PHASE_SQL } from '@/lib/pm/phaseSql';
import { buildTree, type TreeNode } from '@/lib/pm/hierarchy';
import { addPhase, deletePhase, fetchHierarchy, renamePhase, setMilestonePhase, type HierarchyData } from '@/lib/pm/hierarchyData';
import { STANDARD_PHASES, flowOf, moveId, phaseState, type PhaseState } from '@/lib/pm/flow';
import { addMilestone, addPhases, editMilestone, removeMilestone, savePhaseOrder, toggleMilestone } from '@/lib/pm/flowData';

type Scope = 'running' | 'hold' | 'done' | 'all';
const SCOPES: { key: Scope; label: string }[] = [
  { key: 'running', label: 'Running' },
  { key: 'hold', label: 'On hold' },
  { key: 'done', label: 'Completed' },
  { key: 'all', label: 'All' },
];
const STATE: Record<PhaseState, { label: string; cls: string }> = {
  planned: { label: 'Planned', cls: 's-todo' },
  active: { label: 'In progress', cls: 's-review' },
  late: { label: 'Late', cls: 's-danger' },
  done: { label: 'Done', cls: 's-done' },
};
const range = (n: TreeNode) => (n.start && n.end && n.start !== n.end ? `${formatDate(n.start)} – ${formatDate(n.end)}` : n.end ? formatDate(n.end) : n.start ? formatDate(n.start) : 'No dates yet');

type Draft = { title: string; start: string; due: string };
const EMPTY: Draft = { title: '', start: '', due: '' };

export default function ProjectFlowPage() {
  const { user, loading: sessionLoading } = useSession();
  const { profile } = useAppShell();
  const isAdmin = !!profile?.is_admin;
  const today = todayISO();

  const [raw, setRaw] = useState<HierarchyData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [scope, setScope] = useState<Scope>('running');
  const [q, setQ] = useState('');
  // /pm/flow?project=ID opens straight on that project (the link from the project page)
  const [pick, setPick] = useState<string | null>(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('project')));
  const [drafts, setDrafts] = useState<Record<string, Draft>>({}); // new milestone, by phase id or "loose"
  const [newPhase, setNewPhase] = useState<string | null>(null); // the text of the phase being added
  const [edit, setEdit] = useState<{ id: string; kind: 'phase' | 'milestone'; text: string } | null>(null);

  const load = useCallback(async () => setRaw(await fetchHierarchy()), []);
  useEffect(() => {
    if (!user || !isAdmin) return;
    let cancelled = false;
    (async () => {
      const d = await fetchHierarchy();
      if (cancelled) return;
      setRaw(d);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user, isAdmin]);

  const tree = useMemo(() => (raw ? buildTree(raw, today) : []), [raw, today]);
  const listed = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return tree.filter((p) => (scope === 'all' || p.group === scope) && (!needle || p.title.toLowerCase().includes(needle) || (p.assignee ?? '').toLowerCase().includes(needle)));
  }, [tree, scope, q]);
  const current = useMemo(() => tree.find((p) => p.id === pick) ?? listed[0] ?? null, [tree, pick, listed]);
  const flow = useMemo(() => flowOf(current ?? undefined), [current]);
  const phasesReady = !!raw?.phasesReady;

  const run = async (fn: () => Promise<{ error: string | null }>, after?: () => void) => {
    setBusy(true);
    setError(null);
    const r = await fn();
    if (r.error) setError(r.error);
    else {
      setEdit(null);
      after?.();
      await load();
    }
    setBusy(false);
  };

  if (sessionLoading) return null;
  if (!user) return <SignInScreen />;
  if (profile && !isAdmin) {
    return (
      <main className="content">
        <section className="pm-panel pm-lock">
          <h1 className="page-title">Project flow</h1>
          <p className="page-sub">This page is being tested by admins only. Ask an admin if you need access.</p>
        </section>
      </main>
    );
  }

  const pid = current?.id ?? '';
  const draftOf = (k: string) => drafts[k] ?? EMPTY;
  const setDraft = (k: string, d: Draft) => setDrafts((v) => ({ ...v, [k]: d }));
  const phaseCount = flow.phases.length;
  const submitMilestone = (key: string, phaseId: string | null) => {
    const d = draftOf(key);
    if (!d.title.trim()) return setError('Give the milestone a name.');
    if (d.start && d.due && d.due < d.start) return setError('The end date cannot be before the start date.');
    void run(() => addMilestone(pid, d.title, d.start || null, d.due, phaseId, flow.milestones + 1), () => setDraft(key, EMPTY));
  };
  const submitPhase = () => {
    if (!newPhase?.trim()) return setError('Give the phase a name.');
    void run(() => addPhase(pid, newPhase, phaseCount + 1, user.id), () => setNewPhase(null));
  };
  const saveEdit = () => {
    if (!edit || !edit.text.trim()) return setError('The name cannot be empty.');
    void run(() => (edit.kind === 'phase' ? renamePhase(edit.id, edit.text) : editMilestone(edit.id, { title: edit.text.trim() })));
  };
  const phaseOptions = flow.phases.map((p) => ({ id: p.id, title: p.title }));

  const milestoneRow = (m: TreeNode) => {
    const done = m.status === 'done';
    const hasTasks = m.total > 0;
    const editing = edit?.kind === 'milestone' && edit.id === m.id;
    return (
      <div key={m.id} className={`fl-ms${done ? ' is-done' : ''}`}>
        <input type="checkbox" checked={done} disabled={busy || hasTasks} title={hasTasks ? 'Its progress follows its tasks' : done ? 'Mark as not done' : 'Mark as done'} aria-label={`${m.title} done`} onChange={() => void run(() => toggleMilestone(m.id, !done, today))} />
        <div className="fl-ms-main">
          {editing ? (
            <span className="fl-edit">
              <input autoFocus value={edit.text} maxLength={120} onChange={(e) => setEdit({ ...edit, text: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') saveEdit(); if (e.key === 'Escape') setEdit(null); }} />
              <button type="button" className="btn btn-primary" onClick={saveEdit} disabled={busy}>Save</button>
              <button type="button" className="btn btn-ghost" onClick={() => setEdit(null)}>Cancel</button>
            </span>
          ) : (
            <button type="button" className="fl-ms-title" onClick={() => setEdit({ id: m.id, kind: 'milestone', text: m.title })} title="Rename">{m.title}</button>
          )}
          <span className="fl-ms-sub">{hasTasks ? `${m.done} of ${m.total} tasks done` : 'No tasks yet'}{m.late && <b className="bad"> · Late</b>}</span>
        </div>
        <div className="fl-ms-prog"><span className="fl-track"><span className={m.progress >= 100 ? 'full' : m.late ? 'late' : ''} style={{ width: `${m.progress}%` }} /></span><b>{m.progress}%</b></div>
        <input type="date" className="fl-date" value={m.end ?? ''} disabled={busy} aria-label={`${m.title} due date`} onChange={(e) => void run(() => editMilestone(m.id, { due_date: e.target.value || null }))} />
        {phasesReady && (
          <select className="fl-select" value={m.phaseId ?? ''} disabled={busy} aria-label={`${m.title} phase`} onChange={(e) => void run(() => setMilestonePhase(m.id, e.target.value || null))}>
            <option value="">No phase</option>
            {phaseOptions.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
        )}
        <button type="button" className="fl-x" title="Delete the milestone" aria-label={`Delete ${m.title}`} disabled={busy} onClick={() => { if (window.confirm(`Delete the milestone "${m.title}"? Its tasks are kept, no longer under a milestone.`)) void run(() => removeMilestone(m.id)); }}>×</button>
      </div>
    );
  };

  const addRow = (key: string, phaseId: string | null) => {
    const d = draftOf(key);
    return (
      <div className="fl-add">
        <input value={d.title} placeholder="+ Add a milestone" maxLength={120} onChange={(e) => setDraft(key, { ...d, title: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') submitMilestone(key, phaseId); }} />
        <input type="date" value={d.start} aria-label="Start date" title="Start date" onChange={(e) => setDraft(key, { ...d, start: e.target.value })} />
        <input type="date" value={d.due} min={d.start || undefined} aria-label="End date" title="End date" onChange={(e) => setDraft(key, { ...d, due: e.target.value })} />
        <button type="button" className="btn btn-ghost" disabled={busy || !d.title.trim()} onClick={() => submitMilestone(key, phaseId)}>Add</button>
      </div>
    );
  };

  return (
    <>
      <TopbarActions>{null}</TopbarActions>
      <main className="content">
        <div className="pj-head">
          <div>
            <h1 className="page-title">Project flow</h1>
            <p className="page-sub">Set up each project as Phase → Milestone and manage them one by one. Every running project stays in the list, so you can switch between them.</p>
          </div>
          <div className="fl-actions">
            <Link href="/pm/hierarchy" className="btn btn-ghost">See the full tree</Link>
            <button type="button" className="btn btn-ghost" onClick={() => void load()} disabled={busy}>Reload</button>
          </div>
        </div>

        {(error || raw?.error) && <div className="pm-error">{error ?? raw?.error}</div>}
        {raw && !raw.phasesReady && (
          <div className="gt-setup">
            <div><b>One-time setup needed for phases.</b> Milestones work already; phases need this once. Run it in the Supabase SQL Editor, then reload.</div>
            <button type="button" className="btn btn-ghost" onClick={() => { void navigator.clipboard.writeText(PM_PHASE_SQL); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? 'Copied' : 'Copy SQL'}</button>
          </div>
        )}

        <div className="fl-wrap">
          <aside className="pm-panel fl-rail" aria-label="Projects">
            <div className="fl-rail-top">
              <div className="pj-tabs" role="group" aria-label="Which projects">
                {SCOPES.map((s) => <button type="button" key={s.key} className={scope === s.key ? 'active' : ''} onClick={() => setScope(s.key)}>{s.label}</button>)}
              </div>
              <input className="fl-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects…" />
            </div>
            {loading && !raw ? <div className="fl-empty">Loading…</div> : listed.length === 0 ? <div className="fl-empty">No projects here.</div> : (
              <ul className="fl-list">
                {listed.map((p) => {
                  const f = flowOf(p);
                  return (
                    <li key={p.id}>
                      <button type="button" className={`fl-proj${p.id === pid ? ' on' : ''}`} onClick={() => { setPick(p.id); setEdit(null); setNewPhase(null); }}>
                        <span className="fl-proj-name">{p.title}{p.late && <i className="fl-dot" title="Something is late" />}</span>
                        <span className="fl-proj-sub">{p.assignee ?? 'No client'}</span>
                        <span className="fl-track"><span className={p.progress >= 100 ? 'full' : ''} style={{ width: `${p.progress}%` }} /></span>
                        <span className="fl-proj-meta">{f.phases.length} {f.phases.length === 1 ? 'phase' : 'phases'} · {f.milestones} {f.milestones === 1 ? 'milestone' : 'milestones'} · {p.progress}%</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>

          <section className="fl-main">
            {!current ? (
              <div className="pm-panel fl-empty">Pick a project on the left.</div>
            ) : (
              <>
                <div className="pm-panel fl-top">
                  <div>
                    <h2 className="fl-title">{current.title}</h2>
                    <p className="fl-sub">{current.assignee ?? 'No client'} · {range(current)}</p>
                  </div>
                  <div className="fl-stats">
                    <div><b>{phaseCount}</b><span>Phases</span></div>
                    <div><b>{flow.milestones}</b><span>Milestones</span></div>
                    <div><b>{current.progress}%</b><span>Progress</span></div>
                    <div><b className={flow.late > 0 ? 'bad' : ''}>{flow.late}</b><span>Late</span></div>
                  </div>
                  {flow.hasPhases && (
                    <ol className="fl-steps" aria-label="The flow">
                      {flow.phases.map((p) => <li key={p.id} className={`st-${phaseState(p)}`}><span>{p.title}</span><i>{p.progress}%</i></li>)}
                    </ol>
                  )}
                </div>

                {phasesReady && !flow.hasPhases && (
                  <div className="pm-panel fl-start">
                    <h3>Start the flow</h3>
                    <p>Split this project into phases, then put its milestones inside them. You can rename, reorder or remove any of it later.</p>
                    <div className="fl-start-row">
                      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run(() => addPhases(pid, STANDARD_PHASES, 1, user.id))}>Use the standard phases</button>
                      <span>{STANDARD_PHASES.join(' → ')}</span>
                    </div>
                  </div>
                )}

                {flow.phases.map((p, i) => {
                  const st = STATE[phaseState(p)];
                  const renaming = edit?.kind === 'phase' && edit.id === p.id;
                  const ids = flow.phases.map((x) => x.id);
                  return (
                    <div key={p.id} className="pm-panel fl-phase">
                      <div className="fl-phase-head">
                        <span className="fl-num">{i + 1}</span>
                        <div className="fl-phase-name">
                          {renaming ? (
                            <span className="fl-edit">
                              <input autoFocus value={edit.text} maxLength={80} onChange={(e) => setEdit({ ...edit, text: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') saveEdit(); if (e.key === 'Escape') setEdit(null); }} />
                              <button type="button" className="btn btn-primary" onClick={saveEdit} disabled={busy}>Save</button>
                              <button type="button" className="btn btn-ghost" onClick={() => setEdit(null)}>Cancel</button>
                            </span>
                          ) : <h3>{p.title}</h3>}
                          <span className="fl-sub">{range(p)} · {p.done} of {p.total} milestones done</span>
                        </div>
                        <span className={`status-pill ${st.cls}`}>{st.label}</span>
                        <div className="fl-ms-prog wide"><span className="fl-track"><span className={p.progress >= 100 ? 'full' : p.late ? 'late' : ''} style={{ width: `${p.progress}%` }} /></span><b>{p.progress}%</b></div>
                        <div className="fl-tools">
                          <button type="button" title="Move up" aria-label={`Move ${p.title} up`} disabled={busy || i === 0} onClick={() => void run(() => savePhaseOrder(moveId(ids, p.id, -1)))}>↑</button>
                          <button type="button" title="Move down" aria-label={`Move ${p.title} down`} disabled={busy || i === ids.length - 1} onClick={() => void run(() => savePhaseOrder(moveId(ids, p.id, 1)))}>↓</button>
                          <button type="button" onClick={() => setEdit({ id: p.id, kind: 'phase', text: p.title })}>Rename</button>
                          <button type="button" className="bad" disabled={busy} onClick={() => { if (window.confirm(`Delete the phase "${p.title}"? Its milestones are kept, moved out of any phase.`)) void run(() => deletePhase(p.id)); }}>Delete</button>
                        </div>
                      </div>
                      <div className="fl-body">
                        {p.children.length === 0 ? <div className="fl-none">No milestones in this phase yet.</div> : p.children.map(milestoneRow)}
                        {addRow(p.id, p.id)}
                      </div>
                    </div>
                  );
                })}

                {phasesReady && flow.hasPhases && (
                  <div className="fl-newphase">
                    {newPhase === null ? (
                      <button type="button" className="btn btn-ghost" onClick={() => setNewPhase('')}>+ Add a phase</button>
                    ) : (
                      <span className="fl-edit">
                        <input autoFocus value={newPhase} placeholder="Phase name" maxLength={80} onChange={(e) => setNewPhase(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') submitPhase(); if (e.key === 'Escape') setNewPhase(null); }} />
                        <button type="button" className="btn btn-primary" onClick={submitPhase} disabled={busy}>Add phase</button>
                        <button type="button" className="btn btn-ghost" onClick={() => setNewPhase(null)}>Cancel</button>
                      </span>
                    )}
                  </div>
                )}

                {(flow.loose.length > 0 || !flow.hasPhases) && (
                  <div className="pm-panel fl-phase loose">
                    <div className="fl-phase-head">
                      <div className="fl-phase-name">
                        <h3>{flow.hasPhases ? 'Not in a phase' : 'Milestones'}</h3>
                        <span className="fl-sub">{flow.hasPhases ? 'Put each one in a phase with the dropdown on its row.' : 'Add the first milestones here, or start the flow with phases above.'}</span>
                      </div>
                      {phasesReady && !flow.hasPhases && (
                        <div className="fl-tools"><button type="button" onClick={() => setNewPhase('')}>+ Add a phase</button></div>
                      )}
                    </div>
                    <div className="fl-body">
                      {newPhase !== null && !flow.hasPhases && (
                        <span className="fl-edit pad">
                          <input autoFocus value={newPhase} placeholder="Phase name" maxLength={80} onChange={(e) => setNewPhase(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') submitPhase(); if (e.key === 'Escape') setNewPhase(null); }} />
                          <button type="button" className="btn btn-primary" onClick={submitPhase} disabled={busy}>Add phase</button>
                          <button type="button" className="btn btn-ghost" onClick={() => setNewPhase(null)}>Cancel</button>
                        </span>
                      )}
                      {flow.loose.length === 0 ? <div className="fl-none">No milestones yet.</div> : flow.loose.map(milestoneRow)}
                      {addRow('loose', null)}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      </main>
    </>
  );
}
