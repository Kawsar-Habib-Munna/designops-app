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

const ICONS = {
  folder: '<path d="M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7z"/>',
  layers: '<path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h12l-2 4 2 4H5"/>',
  gauge: '<path d="M12 14l4-4"/><path d="M3.3 17a10 10 0 1 1 17.4 0"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  up: '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',
  down: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v6h-6"/>',
  tree: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="12" r="2"/><path d="M6 7v10"/><path d="M6 12h10"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4"/><path d="M8 3v4"/><path d="M3 10h18"/>',
  check: '<path d="M9 12l2 2 4-4"/><circle cx="12" cy="12" r="9"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
};
// a progress ring: the arc is the percentage, the number sits inside; green when finished, red when late
function Ring({ pct, size = 44, late = false, stroke = 4 }: { pct: number; size?: number; late?: boolean; stroke?: number }) {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, pct));
  const tone = v >= 100 ? 'full' : late ? 'late' : '';
  return (
    <span className={`fl-ring ${tone}`} style={{ width: size, height: size }} role="img" aria-label={`${v}% done`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} className="fl-ring-bg" strokeWidth={stroke} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} className="fl-ring-fg" strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${(v / 100) * circ} ${circ}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <b style={{ fontSize: size > 60 ? 18 : size > 44 ? 12 : 11.5 }}>{Math.round(v)}%</b>
    </span>
  );
}

function Icon({ name, size = 15 }: { name: keyof typeof ICONS; size?: number }) {
  return <svg className="fl-ico" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}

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
            <button type="button" className="fl-ms-title" onClick={() => setEdit({ id: m.id, kind: 'milestone', text: m.title })} title="Rename"><Icon name="flag" size={13} />{m.title}</button>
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
        <button type="button" className="fl-x" title="Delete the milestone" aria-label={`Delete ${m.title}`} disabled={busy} onClick={() => { if (window.confirm(`Delete the milestone "${m.title}"? Its tasks are kept, no longer under a milestone.`)) void run(() => removeMilestone(m.id)); }}><Icon name="trash" size={15} /></button>
      </div>
    );
  };

  const addRow = (key: string, phaseId: string | null) => {
    const d = draftOf(key);
    return (
      <div className="fl-add">
        <span className="fl-add-ico"><Icon name="plus" size={15} /></span>
        <input className="fl-add-title" value={d.title} placeholder="Add a milestone" maxLength={120} onChange={(e) => setDraft(key, { ...d, title: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') submitMilestone(key, phaseId); }} />
        <label className="fl-add-date"><span>Start</span><input type="date" value={d.start} aria-label="Start date" onChange={(e) => setDraft(key, { ...d, start: e.target.value })} /></label>
        <label className="fl-add-date"><span>End</span><input type="date" value={d.due} min={d.start || undefined} aria-label="End date" onChange={(e) => setDraft(key, { ...d, due: e.target.value })} /></label>
        <button type="button" className="fl-add-btn" disabled={busy || !d.title.trim()} onClick={() => submitMilestone(key, phaseId)}>Add</button>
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
            <Link href="/pm/hierarchy" className="btn btn-ghost"><Icon name="tree" /> See the full tree</Link>
            <button type="button" className="btn btn-ghost" onClick={() => void load()} disabled={busy}><Icon name="refresh" /> Reload</button>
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
              <div className="fl-searchbox"><Icon name="search" /><input className="fl-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects…" /></div>
            </div>
            {loading && !raw ? <div className="fl-empty">Loading…</div> : listed.length === 0 ? <div className="fl-empty">No projects here.</div> : (
              <ul className="fl-list">
                {listed.map((p) => {
                  const f = flowOf(p);
                  return (
                    <li key={p.id}>
                      <button type="button" className={`fl-proj${p.id === pid ? ' on' : ''}`} onClick={() => { setPick(p.id); setEdit(null); setNewPhase(null); }}>
                        <span className="fl-proj-row">
                          <span className="fl-proj-badge">{p.title.trim().charAt(0).toUpperCase()}</span>
                          <span className="fl-proj-text">
                            <span className="fl-proj-name"><span className="fl-proj-title">{p.title}</span>{p.late && <i className="fl-dot" title="Something is late" />}</span>
                            <span className="fl-proj-sub">{p.assignee ?? 'No client'}</span>
                            <span className="fl-proj-meta"><Icon name="layers" size={12} /> {f.phases.length} · <Icon name="flag" size={12} /> {f.milestones}</span>
                          </span>
                          <Ring pct={p.progress} size={42} late={p.late} stroke={4} />
                        </span>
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
                    <div className="fl-head">
                      <Ring pct={current.progress} size={48} late={flow.late > 0} stroke={4} />
                      <div className="fl-head-text">
                        <h2 className="fl-title">{current.title}</h2>
                        <p className="fl-sub">{current.assignee ?? 'No client'} · {range(current)}</p>
                      </div>
                    </div>
                  </div>
                  <div className="fl-stats">
                    <div><b>{phaseCount}</b><span><Icon name="layers" size={13} /> Phases</span></div>
                    <div><b>{flow.milestones}</b><span><Icon name="flag" size={13} /> Milestones</span></div>
                    <div><b className={flow.late > 0 ? 'bad' : ''}>{flow.late}</b><span><Icon name="alert" size={13} /> Late</span></div>
                  </div>
                  {flow.hasPhases && (
                    <ol className="fl-steps" aria-label="The flow">
                      {flow.phases.map((p) => <li key={p.id} className={`st-${phaseState(p)}`}>{phaseState(p) === 'done' ? <Icon name="check" size={14} /> : phaseState(p) === 'late' ? <Icon name="alert" size={14} /> : <Icon name="layers" size={14} />}<span>{p.title}</span><i>{p.progress}%</i></li>)}
                    </ol>
                  )}
                </div>

                {phasesReady && !flow.hasPhases && (
                  <div className="pm-panel fl-start">
                    <h3><Icon name="spark" size={17} /> Start the flow</h3>
                    <p>Split this project into phases, then put its milestones inside them. You can rename, reorder or remove any of it later.</p>
                    <div className="fl-start-row">
                      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run(() => addPhases(pid, STANDARD_PHASES, 1, user.id))}><Icon name="layers" /> Use the standard phases</button>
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
                        <span className={`fl-num st-${phaseState(p)}`}>{phaseState(p) === 'done' ? <Icon name="check" size={15} /> : i + 1}</span>
                        <div className="fl-phase-name">
                          {renaming ? (
                            <span className="fl-edit">
                              <input autoFocus value={edit.text} maxLength={80} onChange={(e) => setEdit({ ...edit, text: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') saveEdit(); if (e.key === 'Escape') setEdit(null); }} />
                              <button type="button" className="btn btn-primary" onClick={saveEdit} disabled={busy}>Save</button>
                              <button type="button" className="btn btn-ghost" onClick={() => setEdit(null)}>Cancel</button>
                            </span>
                          ) : <span className="fl-name-row"><h3>{p.title}</h3><span className={`status-pill ${st.cls}`}>{st.label}</span></span>}
                          <span className="fl-sub fl-sub-ico"><Icon name="calendar" size={13} /> {range(p)} · {p.done} of {p.total} milestones done</span>
                        </div>
                        <Ring pct={p.progress} size={46} late={p.late} />
                        <div className="fl-tools">
                          <button type="button" title="Move up" aria-label={`Move ${p.title} up`} disabled={busy || i === 0} onClick={() => void run(() => savePhaseOrder(moveId(ids, p.id, -1)))}><Icon name="up" size={14} /></button>
                          <button type="button" title="Move down" aria-label={`Move ${p.title} down`} disabled={busy || i === ids.length - 1} onClick={() => void run(() => savePhaseOrder(moveId(ids, p.id, 1)))}><Icon name="down" size={14} /></button>
                          <button type="button" title="Rename the phase" aria-label={`Rename ${p.title}`} onClick={() => setEdit({ id: p.id, kind: 'phase', text: p.title })}><Icon name="edit" size={14} /></button>
                          <button type="button" className="bad" title="Delete the phase" aria-label={`Delete ${p.title}`} disabled={busy} onClick={() => { if (window.confirm(`Delete the phase "${p.title}"? Its milestones are kept, moved out of any phase.`)) void run(() => deletePhase(p.id)); }}><Icon name="trash" size={14} /></button>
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
                      <button type="button" className="btn btn-ghost" onClick={() => setNewPhase('')}><Icon name="plus" /> Add a phase</button>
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
                        <div className="fl-tools"><button type="button" onClick={() => setNewPhase('')}><Icon name="plus" size={13} /> Add a phase</button></div>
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
