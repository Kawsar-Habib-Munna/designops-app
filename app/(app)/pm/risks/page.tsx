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
type Flag = '' | 'late' | 'occurred';

const ICONS = {
  layers: '<path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
  arrow: '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
};
function Icon({ name, size = 16 }: { name: keyof typeof ICONS; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}

// one headline number: the same card as the stat cards on the Projects page and the Control Center
function Stat({ id, tone, icon, value, label, share, foot, active, onClick }: { id: string; tone: string; icon: keyof typeof ICONS; value: number | undefined; label: string; share: number; foot: string; active: boolean; onClick: () => void }) {
  const pct = Math.max(0, Math.min(1, share));
  return (
    <button type="button" className={`pj-stat tone-${tone}${active ? ' is-selected' : ''}`} onClick={onClick} aria-pressed={active} aria-label={`Show ${label}`}>
      <span className="pj-stat-top">
        <span className="pj-stat-icon"><Icon name={icon} size={17} /></span>
        <span className="pj-stat-go" aria-hidden="true"><Icon name="arrow" size={13} /></span>
      </span>
      <span className="pj-stat-main">
        <span className="pj-stat-text">
          <b className="tabular">{value === undefined ? '—' : value}</b>
          <span>{label}</span>
        </span>
        <span className="pj-stat-ring" aria-hidden="true">
          <svg viewBox="0 0 48 48">
            <defs>
              <linearGradient id={`rk-grad-${id}`} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" style={{ stopColor: 'var(--tone)' }} />
                <stop offset="100%" style={{ stopColor: 'color-mix(in srgb, var(--tone) 55%, #ffffff)' }} />
              </linearGradient>
            </defs>
            <circle cx={24} cy={24} r={20} fill="none" stroke="color-mix(in srgb, var(--tone) 12%, var(--surface))" strokeWidth={3.5} />
            {pct > 0 && <circle cx={24} cy={24} r={20} fill="none" stroke={`url(#rk-grad-${id})`} strokeWidth={3.5} strokeLinecap="round" strokeDasharray={125.66} strokeDashoffset={125.66 - pct * 125.66} transform="rotate(-90 24 24)" />}
          </svg>
          <span className="pj-stat-ring-pct tabular">{Math.round(pct * 100)}%</span>
        </span>
      </span>
      <span className="pj-stat-foot"><i />{foot}</span>
    </button>
  );
}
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
  const [flag, setFlag] = useState<Flag>('');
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
        (flag === '' || (flag === 'late' ? isLate(r, today) : r.status === 'occurred')) &&
        (!needle || `${r.title} ${r.project ?? ''} ${r.owner ?? ''}`.toLowerCase().includes(needle)),
    );
  }, [risks, view, project, level, flag, q, today]);

  const pick = (v: View, l: 'all' | RiskLevel, f: Flag) => {
    setView(v);
    setLevel(l);
    setFlag(f);
  };
  const ofLive = (n: number) => (sum.live > 0 ? n / sum.live : 0);
  const none = (n: number | undefined, text: string) => (n ? text : 'None right now');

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
            <h1 className="page-title">Risk register</h1>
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
          <Stat id="live" tone="accent" icon="layers" value={loading ? undefined : sum.live} label="Live risks" share={risks.length > 0 ? sum.live / risks.length : 0} foot={`${sum.live} of ${risks.length} logged`} active={view === 'live' && level === 'all' && flag === ''} onClick={() => pick('live', 'all', '')} />
          <Stat id="critical" tone="red" icon="alert" value={loading ? undefined : sum.critical} label="Critical" share={ofLive(sum.critical)} foot={none(sum.critical, `${Math.round(ofLive(sum.critical) * 100)}% of live risks`)} active={level === 'critical'} onClick={() => pick('live', 'critical', '')} />
          <Stat id="high" tone="amber" icon="alert" value={loading ? undefined : sum.high} label="High" share={ofLive(sum.high)} foot={none(sum.high, `${Math.round(ofLive(sum.high) * 100)}% of live risks`)} active={level === 'high'} onClick={() => pick('live', 'high', '')} />
          <Stat id="late" tone="blue" icon="clock" value={loading ? undefined : sum.late} label="Handling is late" share={ofLive(sum.late)} foot={none(sum.late, 'Handle-by date has passed')} active={flag === 'late'} onClick={() => pick('live', 'all', 'late')} />
          <Stat id="happened" tone="grey" icon="bolt" value={loading ? undefined : sum.occurred} label="Happened" share={risks.length > 0 ? sum.occurred / risks.length : 0} foot={none(sum.occurred, 'Risks that came true')} active={flag === 'occurred'} onClick={() => pick('all', 'all', 'occurred')} />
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
