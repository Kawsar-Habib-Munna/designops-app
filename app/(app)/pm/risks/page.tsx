'use client';

// Risk register (beta, admins only): what could go wrong on each project, how likely and how bad, and who is handling it.
// Score = probability x impact (1 to 25); the bands are in lib/pm/risk.ts. Nothing here changes existing project data.

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import '../../projects/projects.css';
import '../pm.css';
import './risks.css';
import { useSession } from '@/lib/useSession';
import { TopbarActions, useAppShell } from '@/app/components/appShellContext';
import SignInScreen from '@/app/components/SignInScreen';
import { formatDate, todayISO } from '@/lib/format';
import { PM_RISK_SQL } from '@/lib/pm/riskSql';
import { RULES, heatmap, isLate, levelOf, scoreOf, sortRisks, summarize, type Risk, type RiskLevel, type RiskStatus } from '@/lib/pm/risk';
import { addRisk, deleteRisk, fetchRisks, setRiskStatus, updateRisk, type RiskData, type RiskInput } from '@/lib/pm/riskData';

const LEVEL: Record<RiskLevel, { cls: string; label: string }> = {
  low: { cls: 's-done', label: 'Low' },
  medium: { cls: 's-review', label: 'Medium' },
  high: { cls: 's-review rk-high', label: 'High' },
  critical: { cls: 's-danger', label: 'Critical' },
};
const STATUS: { key: RiskStatus; label: string }[] = [
  { key: 'open', label: 'Open' },
  { key: 'mitigating', label: 'Being handled' },
  { key: 'occurred', label: 'Happened' },
  { key: 'closed', label: 'Closed' },
];
const PROB = ['Rare', 'Unlikely', 'Possible', 'Likely', 'Almost certain'];
const IMPACT = ['Minor', 'Moderate', 'Serious', 'Major', 'Severe'];
type View = 'live' | 'all' | 'closed';
const EMPTY: RiskInput = { project_id: '', title: '', description: '', probability: 3, impact: 3, status: 'open', owner_id: '', mitigation: '', due_date: '' };

export default function RisksPage() {
  const { user, loading: sessionLoading } = useSession();
  const { profile } = useAppShell();
  const isAdmin = !!profile?.is_admin;
  const today = todayISO();

  const [data, setData] = useState<RiskData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [view, setView] = useState<View>('live');
  const [project, setProject] = useState('all');
  const [level, setLevel] = useState<'all' | RiskLevel>('all');
  const [q, setQ] = useState('');
  const [form, setForm] = useState<{ id: string | null; v: RiskInput } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setData(await fetchRisks());
    setLoading(false);
  }, []);
  useEffect(() => {
    if (!user || !isAdmin) return;
    let cancelled = false;
    (async () => {
      const d = await fetchRisks();
      if (cancelled) return;
      setData(d);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user, isAdmin]);

  const risks = useMemo(() => data?.risks ?? [], [data]);
  const sum = useMemo(() => summarize(risks, today), [risks, today]);
  const grid = useMemo(() => heatmap(project === 'all' ? risks : risks.filter((r) => r.project_id === project)), [risks, project]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return sortRisks(risks).filter(
      (r) =>
        (view === 'all' || (view === 'closed' ? r.status === 'closed' : r.status !== 'closed')) &&
        (project === 'all' || r.project_id === project) &&
        (level === 'all' || levelOf(scoreOf(r.probability, r.impact)) === level) &&
        (!needle || `${r.title} ${r.project ?? ''} ${r.owner ?? ''}`.toLowerCase().includes(needle)),
    );
  }, [risks, view, project, level, q]);

  const run = async (fn: () => Promise<{ error: string | null }>, after?: () => void) => {
    setBusy(true);
    setError(null);
    const r = await fn();
    if (r.error) setError(r.error);
    else {
      after?.();
      await load();
    }
    setBusy(false);
  };
  const save = () => {
    if (!form) return;
    if (!form.v.project_id) return setError('Choose the project this risk belongs to.');
    if (!form.v.title.trim()) return setError('Give the risk a short title.');
    void run(() => (form.id ? updateRisk(form.id, form.v) : addRisk(form.v, user?.id ?? null)), () => setForm(null));
  };
  const edit = (r: Risk) => setForm({ id: r.id, v: { project_id: r.project_id, title: r.title, description: r.description ?? '', probability: r.probability, impact: r.impact, status: r.status, owner_id: r.owner_id ?? '', mitigation: r.mitigation ?? '', due_date: r.due_date ?? '' } });
  const set = <K extends keyof RiskInput>(k: K, val: RiskInput[K]) => setForm((f) => (f ? { ...f, v: { ...f.v, [k]: val } } : f));

  if (sessionLoading) return null;
  if (!user) return <SignInScreen />;
  if (profile && !isAdmin) {
    return (
      <main className="content">
        <section className="pm-panel pm-lock">
          <h1 className="page-title">Risks</h1>
          <p className="page-sub">This page is being tested by admins only. Ask an admin if you need access.</p>
        </section>
      </main>
    );
  }

  const cellLevel = (impact: number, prob: number) => levelOf(scoreOf(prob, impact));

  return (
    <>
      <TopbarActions>{null}</TopbarActions>
      <main className="content">
        <div className="pj-head">
          <div>
            <h1 className="page-title">Risk register <span className="pm-beta">Beta · admins only</span></h1>
            <p className="page-sub">What could go wrong on each project, how likely and how bad, and who is handling it.</p>
          </div>
          <div className="rk-actions">
            <Link href="/pm" className="btn btn-ghost">← Control Center</Link>
            {data?.ready && <button type="button" className="btn btn-primary" onClick={() => setForm({ id: null, v: { ...EMPTY, project_id: project === 'all' ? '' : project } })}>Add a risk</button>}
          </div>
        </div>

        {(error || data?.error) && <div className="pm-error">{error ?? data?.error}</div>}

        {data && !data.ready && (
          <div className="gt-setup">
            <div><b>One-time setup needed.</b> Run it once in the Supabase SQL Editor, then reload this page.</div>
            <button type="button" className="btn btn-ghost" onClick={() => { void navigator.clipboard.writeText(PM_RISK_SQL); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? 'Copied' : 'Copy SQL'}</button>
          </div>
        )}

        <div className="pj-stats rk-stats">
          <div className="pj-stat"><div className="pj-stat-label">Live risks</div><div className="pj-stat-value">{sum.live}</div></div>
          <div className="pj-stat tone-red"><div className="pj-stat-label">Critical</div><div className="pj-stat-value">{sum.critical}</div></div>
          <div className="pj-stat tone-amber"><div className="pj-stat-label">High</div><div className="pj-stat-value">{sum.high}</div></div>
          <div className="pj-stat tone-red"><div className="pj-stat-label">Handling is late</div><div className="pj-stat-value">{sum.late}</div></div>
          <div className="pj-stat"><div className="pj-stat-label">Happened</div><div className="pj-stat-value">{sum.occurred}</div></div>
        </div>

        {form && (
          <section className="pm-panel rk-form">
            <h3>{form.id ? 'Edit risk' : 'Add a risk'}</h3>
            <div className="rk-grid">
              <label className="rk-wide">Project
                <select className="filter-select" value={form.v.project_id} onChange={(e) => set('project_id', e.target.value)}>
                  <option value="">Choose a project…</option>
                  {(data?.projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              <label className="rk-wide">Risk<input type="text" value={form.v.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Client feedback arrives late" /></label>
              <label className="rk-full">What could happen<textarea rows={2} value={form.v.description} onChange={(e) => set('description', e.target.value)} /></label>
              <label>How likely
                <select className="filter-select" value={form.v.probability} onChange={(e) => set('probability', Number(e.target.value))}>
                  {PROB.map((t, i) => <option key={t} value={i + 1}>{i + 1} · {t}</option>)}
                </select>
              </label>
              <label>How bad
                <select className="filter-select" value={form.v.impact} onChange={(e) => set('impact', Number(e.target.value))}>
                  {IMPACT.map((t, i) => <option key={t} value={i + 1}>{i + 1} · {t}</option>)}
                </select>
              </label>
              <div className="rk-score">Score <b>{scoreOf(form.v.probability, form.v.impact)}</b> <span className={`status-pill ${LEVEL[levelOf(scoreOf(form.v.probability, form.v.impact))].cls}`}>{LEVEL[levelOf(scoreOf(form.v.probability, form.v.impact))].label}</span></div>
              <label>Status
                <select className="filter-select" value={form.v.status} onChange={(e) => set('status', e.target.value as RiskStatus)}>
                  {STATUS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
              </label>
              <label>Owner
                <select className="filter-select" value={form.v.owner_id} onChange={(e) => set('owner_id', e.target.value)}>
                  <option value="">Nobody yet</option>
                  {(data?.people ?? []).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                </select>
              </label>
              <label>Handle by<input type="date" value={form.v.due_date} onChange={(e) => set('due_date', e.target.value)} /></label>
              <label className="rk-full">What we will do about it<textarea rows={2} value={form.v.mitigation} onChange={(e) => set('mitigation', e.target.value)} /></label>
            </div>
            <div className="rk-form-actions">
              <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>{form.id ? 'Save changes' : 'Add risk'}</button>
              <button type="button" className="btn btn-ghost" onClick={() => setForm(null)} disabled={busy}>Cancel</button>
            </div>
          </section>
        )}

        <div className="rk-top">
          <section className="pm-panel rk-matrix">
            <h3>Where the risks sit</h3>
            <div className="rk-heat" role="img" aria-label="Risk heat map, probability across and impact up">
              {[5, 4, 3, 2, 1].map((imp) => (
                <div key={imp} className="rk-heat-row">
                  <span className="rk-axis">{imp}</span>
                  {[1, 2, 3, 4, 5].map((p) => <span key={p} className={`rk-cell ${cellLevel(imp, p)}`} title={`Impact ${imp}, likelihood ${p}`}>{grid[imp - 1][p - 1] || ''}</span>)}
                </div>
              ))}
              <div className="rk-heat-row"><span className="rk-axis" />{[1, 2, 3, 4, 5].map((p) => <span key={p} className="rk-axis">{p}</span>)}</div>
              <div className="rk-heat-label">Likelihood →  ·  Impact ↑</div>
            </div>
          </section>

          <section className="pm-panel rk-list">
            <div className="rk-toolbar">
              <div className="pj-tabs" role="group" aria-label="Which risks">
                <button type="button" className={view === 'live' ? 'active' : ''} onClick={() => setView('live')}>Live<em className="tabular">{sum.live}</em></button>
                <button type="button" className={view === 'closed' ? 'active' : ''} onClick={() => setView('closed')}>Closed<em className="tabular">{sum.closed}</em></button>
                <button type="button" className={view === 'all' ? 'active' : ''} onClick={() => setView('all')}>All</button>
              </div>
              <select className="filter-select" value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
                <option value="all">All projects</option>
                {(data?.projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <select className="filter-select" value={level} onChange={(e) => setLevel(e.target.value as 'all' | RiskLevel)} aria-label="Level">
                <option value="all">Any level</option>
                {(Object.keys(LEVEL) as RiskLevel[]).map((l) => <option key={l} value={l}>{LEVEL[l].label}</option>)}
              </select>
              <input className="rk-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search risks…" />
            </div>

            {loading && !data ? (
              <div className="rk-empty">Loading…</div>
            ) : shown.length === 0 ? (
              <div className="rk-empty">{risks.length === 0 ? 'No risks logged yet. Add the first one.' : 'No risks match these filters.'}</div>
            ) : (
              <div className="rk-items">
                {shown.map((r) => {
                  const s = scoreOf(r.probability, r.impact);
                  const lv = levelOf(s);
                  const late = isLate(r, today);
                  return (
                    <article key={r.id} className={`rk-item${r.status === 'closed' ? ' closed' : ''}`}>
                      <div className={`rk-badge ${lv}`} title={`${r.probability} likelihood x ${r.impact} impact`}>{s}</div>
                      <div className="rk-main">
                        <div className="rk-title">{r.title} <span className={`status-pill ${LEVEL[lv].cls}`}>{LEVEL[lv].label}</span> {r.status === 'occurred' && <span className="status-pill s-danger">Happened</span>}</div>
                        <div className="pm-meta">{[r.project, r.owner ? `Owner: ${r.owner}` : 'No owner', r.due_date ? `Handle by ${formatDate(r.due_date)}` : null].filter(Boolean).join(' · ')}{late && <b className="bad"> · late</b>}</div>
                        {r.mitigation && <p className="rk-note">{r.mitigation}</p>}
                      </div>
                      <div className="rk-row-actions">
                        <select className="filter-select" value={r.status} disabled={busy} onChange={(e) => void run(() => setRiskStatus(r.id, e.target.value as RiskStatus))} aria-label="Status">
                          {STATUS.map((st) => <option key={st.key} value={st.key}>{st.label}</option>)}
                        </select>
                        <button type="button" className="btn btn-ghost" onClick={() => edit(r)} disabled={busy}>Edit</button>
                        <button type="button" className="btn btn-ghost" onClick={() => { if (window.confirm('Delete this risk?')) void run(() => deleteRisk(r.id)); }} disabled={busy}>Delete</button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            <div className="pm-foot">
              <span><b>Score</b> = likelihood x impact (1–5 each). <b>Low</b> under {RULES.medium}, <b>Medium</b> {RULES.medium}–{RULES.high - 1}, <b>High</b> {RULES.high}–{RULES.critical - 1}, <b>Critical</b> {RULES.critical}+. Closed risks no longer count.</span>
            </div>
          </section>
        </div>
      </main>
    </>
  );
}
