'use client';

// Project hierarchy (beta, admins only): every project as a tree, Project > Phase > Milestone > Task > Subtask, with progress,
// dates and counts on each row. Phases are optional and are added here; they only group milestones and change nothing else.
// The tree is built in lib/pm/hierarchy.ts from the real projects, milestones, tasks and checklist items.

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import '../../projects/projects.css';
import '../pm.css';
import './hierarchy.css';
import { useSession } from '@/lib/useSession';
import { TopbarActions, useAppShell } from '@/app/components/appShellContext';
import SignInScreen from '@/app/components/SignInScreen';
import { formatDate, todayISO } from '@/lib/format';
import { daysBetween } from '@/lib/pm/portfolio';
import { PM_PHASE_SQL } from '@/lib/pm/phaseSql';
import { branchIds, buildTree, filterTree, visibleRows, type Kind, type TreeNode } from '@/lib/pm/hierarchy';
import { addPhase, deletePhase, fetchHierarchy, renamePhase, setMilestonePhase, type HierarchyData } from '@/lib/pm/hierarchyData';

type Scope = 'running' | 'hold' | 'done' | 'all';
const SCOPES: { key: Scope; label: string }[] = [
  { key: 'running', label: 'Running' },
  { key: 'hold', label: 'On hold' },
  { key: 'done', label: 'Completed' },
  { key: 'all', label: 'All' },
];
const ICONS: Record<Kind | 'chev' | 'arrow', string> = {
  project: '<path d="M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7z"/>',
  phase: '<path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>',
  milestone: '<path d="M5 21V4"/><path d="M5 4h12l-2 4 2 4H5"/>',
  task: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m9 12 2 2 4-4"/>',
  subtask: '<circle cx="12" cy="12" r="8"/><path d="m9 12 2 2 4-4"/>',
  chev: '<path d="m9 6 6 6-6 6"/>',
  arrow: '<path d="M5 5v6a3 3 0 0 0 3 3h11"/><path d="m15 10 4 4-4 4"/>',
};
// small line icons for the row tools (add / rename / delete)
const TOOL_ICONS = {
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>',
} as const;
function ToolIcon({ name }: { name: keyof typeof TOOL_ICONS }) {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: TOOL_ICONS[name] }} />;
}

function Icon({ name, size = 16 }: { name: keyof typeof ICONS; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}
const span = (n: TreeNode) => (n.start && n.end && n.start !== n.end ? `${formatDate(n.start)} – ${formatDate(n.end)}` : n.end ? formatDate(n.end) : n.start ? formatDate(n.start) : '');
// "3 days late", "today", "in 5 days": only for what is not finished
function dueHint(n: TreeNode, today: string): { text: string; tone: '' | 'bad' | 'warn' | 'ok' } {
  if (n.kind === 'subtask' || n.kind === 'project' && n.group === 'done') return { text: '', tone: '' };
  if (n.progress >= 100 || n.status === 'done') return { text: 'Done', tone: 'ok' };
  if (!n.end) return { text: '', tone: '' };
  const d = daysBetween(today, n.end);
  if (d < 0) return { text: `${-d} ${-d === 1 ? 'day' : 'days'} late`, tone: 'bad' };
  if (d === 0) return { text: 'Due today', tone: 'warn' };
  if (d <= 7) return { text: `in ${d} ${d === 1 ? 'day' : 'days'}`, tone: 'warn' };
  return { text: '', tone: '' };
}
const UNIT: Record<Kind, string> = { project: 'tasks', phase: 'milestones', milestone: 'tasks', task: 'subtasks', subtask: '' };

type Edit = { mode: 'add' | 'rename'; id: string; text: string } | null;

export default function HierarchyPage() {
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
  const [open, setOpen] = useState<Set<string> | null>(null); // null = the default: every project open
  const [edit, setEdit] = useState<Edit>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setRaw(await fetchHierarchy());
    setLoading(false);
  }, []);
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
  const scoped = useMemo(() => tree.filter((p) => scope === 'all' || p.group === scope), [tree, scope]);
  const shown = useMemo(() => filterTree(scoped, q), [scoped, q]);
  const openSet = useMemo(() => (q.trim() ? new Set(branchIds(shown)) : open ?? new Set(tree.map((p) => p.id))), [q, shown, open, tree]);
  const rows = useMemo(() => visibleRows(shown, openSet), [shown, openSet]);
  const phasesOf = useMemo(() => {
    const m = new Map<string, { id: string; title: string }[]>();
    for (const ph of raw?.phases ?? []) m.set(ph.project_id, [...(m.get(ph.project_id) ?? []), { id: ph.id, title: ph.title }]);
    return m;
  }, [raw]);

  const toggle = (id: string) => {
    const next = new Set(openSet);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpen(next);
  };
  const run = async (fn: () => Promise<{ error: string | null }>) => {
    setBusy(true);
    setError(null);
    const r = await fn();
    if (r.error) setError(r.error);
    else {
      setEdit(null);
      await load();
    }
    setBusy(false);
  };
  const submitEdit = () => {
    if (!edit || !edit.text.trim()) return setError('Give the phase a name.');
    if (edit.mode === 'add') void run(() => addPhase(edit.id, edit.text, (phasesOf.get(edit.id)?.length ?? 0) + 1, user?.id ?? null));
    else void run(() => renamePhase(edit.id, edit.text));
  };

  if (sessionLoading) return null;
  if (!user) return <SignInScreen />;
  if (profile && !isAdmin) {
    return (
      <main className="content">
        <section className="pm-panel pm-lock">
          <h1 className="page-title">Hierarchy</h1>
          <p className="page-sub">This page is being tested by admins only. Ask an admin if you need access.</p>
        </section>
      </main>
    );
  }

  const editInput = (placeholder: string) => (
    <span className="hy-edit">
      <input autoFocus value={edit?.text ?? ''} placeholder={placeholder} maxLength={80} onChange={(e) => setEdit((v) => (v ? { ...v, text: e.target.value } : v))} onKeyDown={(e) => { if (e.key === 'Enter') submitEdit(); if (e.key === 'Escape') setEdit(null); }} onClick={(e) => e.stopPropagation()} />
      <button type="button" className="btn btn-primary" onClick={(e) => { e.stopPropagation(); submitEdit(); }} disabled={busy}>Save</button>
      <button type="button" className="btn btn-ghost" onClick={(e) => { e.stopPropagation(); setEdit(null); }}>Cancel</button>
    </span>
  );

  return (
    <>
      <TopbarActions>{null}</TopbarActions>
      <main className="content">
        <div className="pj-head">
          <div>
            <h1 className="page-title">Project hierarchy</h1>
            <p className="page-sub">Project, phase, milestone, task and subtask in one tree. Split a big project into small pieces and see where each one stands.</p>
          </div>
          <div className="hy-actions">
            <Link href="/pm" className="btn btn-ghost">← Control Center</Link>
            <button type="button" className="btn btn-ghost" onClick={() => void load()} disabled={loading || busy}>{loading ? 'Loading…' : 'Reload'}</button>
          </div>
        </div>

        {(error || raw?.error) && <div className="pm-error">{error ?? raw?.error}</div>}
        {raw && !raw.phasesReady && (
          <div className="gt-setup">
            <div><b>One-time setup needed for phases.</b> Until it is run the tree goes Project, Milestone, Task, Subtask. Run it once in the Supabase SQL Editor, then reload.</div>
            <button type="button" className="btn btn-ghost" onClick={() => { void navigator.clipboard.writeText(PM_PHASE_SQL); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? 'Copied' : 'Copy SQL'}</button>
          </div>
        )}

        <section className="pm-panel">
          <div className="hy-toolbar">
            <div className="pj-tabs" role="group" aria-label="Which projects">
              {SCOPES.map((s) => <button type="button" key={s.key} className={scope === s.key ? 'active' : ''} onClick={() => setScope(s.key)}>{s.label}</button>)}
            </div>
            <input className="hy-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects, milestones, tasks…" />
            <button type="button" className="btn btn-ghost" onClick={() => setOpen(new Set(branchIds(tree)))}>Expand all</button>
            <button type="button" className="btn btn-ghost" onClick={() => setOpen(new Set())}>Collapse all</button>
          </div>

          {loading && !raw ? (
            <div className="hy-empty">Loading…</div>
          ) : rows.length === 0 ? (
            <div className="hy-empty">{q ? 'Nothing matches your search.' : 'No projects here.'}</div>
          ) : (
            <div className="hy-tree" role="tree">
              <div className="hy-head" aria-hidden="true">
                <span className="hy-h-name">Name</span>
                <span className="hy-h-meta">
                  <span className="c-count">Done</span>
                  <span className="c-prog">Progress</span>
                  <span className="c-date">Dates</span>
                  <span className="c-who">Owner</span>
                </span>
              </div>
              {rows.map(({ node: n, depth }) => {
                const branch = n.children.length > 0;
                const isOpen = openSet.has(n.id);
                const pctText = `${n.progress}%`;
                const hint = dueHint(n, today);
                const phases = phasesOf.get(n.projectId) ?? [];
                const realPhase = n.kind === 'phase' && !n.virtual;
                return (
                  <div key={n.id}>
                    <div className={`hy-row k-${n.kind}${n.virtual ? ' virtual' : ''}${branch ? ' branch' : ''}`} role="treeitem" aria-selected={false} aria-expanded={branch ? isOpen : undefined} onClick={() => branch && toggle(n.id)}>
                      <div className="hy-name">
                        {Array.from({ length: depth }, (_, i) => <i key={i} className="hy-guide" />)}
                        <span className={`hy-chev${branch ? '' : ' none'}${isOpen ? ' on' : ''}`}><Icon name="chev" size={13} /></span>
                        {depth === 1 && <span className="hy-arrow"><Icon name="arrow" size={13} /></span>}
                        <span className={`hy-ico ${n.kind}`}><Icon name={n.kind} size={n.kind === 'subtask' ? 14 : 17} /></span>
                        {edit?.mode === 'rename' && edit.id === n.id ? editInput('Phase name') : (
                          <span className="hy-stack">
                            <span className={`hy-title${n.status === 'done' && n.kind === 'task' ? ' done' : ''}`}>{n.title}</span>                          </span>
                        )}
                        {n.blocked && <span className="hy-tag bad">Blocked</span>}
                        {n.late && n.kind !== 'project' && <span className="hy-tag bad">Late</span>}
                      </div>
                      <div className="hy-tools">
                        {n.kind === 'project' && raw?.phasesReady && <button type="button" className="hy-link hy-ico" title="Add a phase" aria-label="Add a phase" onClick={(e) => { e.stopPropagation(); setEdit({ mode: 'add', id: n.id, text: '' }); if (!isOpen) toggle(n.id); }}><ToolIcon name="plus" /></button>}
                        {realPhase && <button type="button" className="hy-link hy-ico" title="Rename the phase" aria-label={`Rename ${n.title}`} onClick={(e) => { e.stopPropagation(); setEdit({ mode: 'rename', id: n.id, text: n.title }); }}><ToolIcon name="edit" /></button>}
                        {realPhase && <button type="button" className="hy-link hy-ico bad" title="Delete the phase" aria-label={`Delete ${n.title}`} disabled={busy} onClick={(e) => { e.stopPropagation(); if (window.confirm(`Delete the phase “${n.title}”? Its milestones stay in the project, outside any phase.`)) void run(() => deletePhase(n.id)); }}><ToolIcon name="trash" /></button>}
                        {n.kind === 'milestone' && !n.virtual && phases.length > 0 && (
                          <select className="hy-select" value={n.phaseId ?? ''} disabled={busy} onClick={(e) => e.stopPropagation()} onChange={(e) => void run(() => setMilestonePhase(n.id, e.target.value || null))} aria-label="Phase">
                            <option value="">No phase</option>
                            {phases.map((ph) => <option key={ph.id} value={ph.id}>{ph.title}</option>)}
                          </select>
                        )}
                      </div>
                      <div className="hy-meta">
                        <span className="c-count">{n.total > 0 && UNIT[n.kind] ? <span className="hy-num tabular" title={`${n.done} of ${n.total} ${UNIT[n.kind]} finished`}>{n.done}/{n.total}</span> : null}</span>
                        <span className="c-prog">
                          {n.kind !== 'subtask' && (
                            <span className="hy-prog"><span className="hy-track"><span className={n.late ? 'late' : n.progress >= 100 ? 'full' : n.progress === 0 ? 'zero' : ''} style={{ width: pctText }} /></span><b className="tabular">{pctText}</b></span>
                          )}
                        </span>
                        <span className="c-date">
                          {span(n) && <span className="hy-date">{span(n)}</span>}
                          {hint.tone === 'bad' && <span className="hy-hint bad">{hint.text}</span>}
                        </span>
                        <span className="c-who">{n.kind === 'task' && n.assignee ? <span className="hy-who">{n.assignee}</span> : null}</span>
                      </div>
                    </div>
                    {edit?.mode === 'add' && edit.id === n.id && n.kind === 'project' && (
                      <div className="hy-row addrow"><div className="hy-name">{Array.from({ length: 1 }, (_, i) => <i key={i} className="hy-guide" />)}<span className="hy-chev none" />{editInput('New phase name, e.g. UX Research')}</div></div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <div className="pm-foot">
            <span><b>Reading it</b> · numbers show finished / total of the level below. A milestone&apos;s % is the one worked out from its tasks; a phase is the average of its milestones; a task follows its subtasks (checklist) when it has them.</span>
          </div>
        </section>
      </main>
    </>
  );
}
