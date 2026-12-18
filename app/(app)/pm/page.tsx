'use client';

// Projects Control Center (beta, admins only): every running project in one table, with its health worked out from the
// project's real dates, milestones and tasks. It only reads what the dashboard already has; nothing here changes any data.
// The rules are in lib/pm/portfolio.ts, so the numbers can be tested without this screen.
//
// Look: this page wears the Projects page's own styles (header, stat cards, toolbar, tabs, pills, buttons) so it matches the
// rest of the dashboard in light and dark; pm.css only adds what the table needs.

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import '../projects/projects.css';
import './pm.css';
import { useSession } from '@/lib/useSession';
import { TopbarActions, useAppShell } from '@/app/components/appShellContext';
import SignInScreen from '@/app/components/SignInScreen';
import Avatar from '@/app/components/Avatar';
import { formatDate, todayISO } from '@/lib/format';
import { formatMoney } from '@/lib/currency';
import { fetchPortfolio } from '@/lib/pm/fetchPortfolio';
import { RULES, bySeverity, buildPortfolio, type HealthLevel, type PmRow } from '@/lib/pm/portfolio';

const ICONS = {
  refresh: '<path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  folder: '<path d="M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7z"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="M9 12l2 2 4-4"/><circle cx="12" cy="12" r="9"/>',
  checklist: '<path d="M9 6h11"/><path d="M9 12h11"/><path d="M9 18h11"/><path d="M4 6l1 1 2-2"/><path d="M4 12l1 1 2-2"/><path d="M4 18l1 1 2-2"/>',
  layers: '<path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  arrow: '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
  sort: '<path d="m21 16-4 4-4-4"/><path d="M17 20V4"/><path d="m3 8 4-4 4 4"/><path d="M7 4v16"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
};
function Icon({ name, size = 16 }: { name: keyof typeof ICONS; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}

type View = 'running' | 'hold' | 'done' | 'all';
type Flag = '' | 'dueSoon' | 'overdue';
type Sort = 'severity' | 'due' | 'progress' | 'name';
const VIEWS: { key: View; label: string }[] = [
  { key: 'running', label: 'Running' },
  { key: 'hold', label: 'On hold' },
  { key: 'done', label: 'Completed' },
  { key: 'all', label: 'All' },
];
const STATUS_LABEL: Record<string, string> = { planning: 'Planning', active: 'Active', review: 'In review', on_hold: 'On hold', completed: 'Completed' };
const PILL: Record<HealthLevel, { cls: string; label: string }> = {
  green: { cls: 's-done', label: 'On track' },
  amber: { cls: 's-review', label: 'At risk' },
  red: { cls: 's-danger', label: 'Critical' },
};

function scheduleText(r: PmRow): { text: string; tone: '' | 'bad' | 'warn' } {
  if (r.group === 'done') return { text: 'Completed', tone: '' };
  if (r.daysLeft === null) return { text: 'No due date', tone: '' };
  if (r.daysLeft < 0) return { text: `${-r.daysLeft} day${r.daysLeft === -1 ? '' : 's'} overdue`, tone: 'bad' };
  if (r.daysLeft === 0) return { text: 'Due today', tone: 'warn' };
  return { text: `${r.daysLeft} day${r.daysLeft === 1 ? '' : 's'} left`, tone: r.daysLeft <= RULES.dueSoonDays ? 'warn' : '' };
}

// one headline number: the same card as the stat cards on the Projects page (icon, arrow, number, ring, caption)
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
              <linearGradient id={`pm-grad-${id}`} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" style={{ stopColor: 'var(--tone)' }} />
                <stop offset="100%" style={{ stopColor: 'color-mix(in srgb, var(--tone) 55%, #ffffff)' }} />
              </linearGradient>
            </defs>
            <circle cx={24} cy={24} r={20} fill="none" stroke="color-mix(in srgb, var(--tone) 12%, var(--surface))" strokeWidth={3.5} />
            {pct > 0 && <circle cx={24} cy={24} r={20} fill="none" stroke={`url(#pm-grad-${id})`} strokeWidth={3.5} strokeLinecap="round" strokeDasharray={125.66} strokeDashoffset={125.66 - pct * 125.66} transform="rotate(-90 24 24)" />}
          </svg>
          <span className="pj-stat-ring-pct tabular">{Math.round(pct * 100)}%</span>
        </span>
      </span>
      <span className="pj-stat-foot"><i />{foot}</span>
    </button>
  );
}

export default function ControlCenterPage() {
  const { user, loading: sessionLoading } = useSession();
  const { profile } = useAppShell();
  const isAdmin = !!profile?.is_admin;

  const [raw, setRaw] = useState<Awaited<ReturnType<typeof fetchPortfolio>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<View>('running');
  const [health, setHealth] = useState<'all' | HealthLevel>('all');
  const [flag, setFlag] = useState<Flag>('');
  const [manager, setManager] = useState('all');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('severity');

  const reload = useCallback(async () => {
    setLoading(true);
    setRaw(await fetchPortfolio());
    setLoading(false);
  }, []);
  useEffect(() => {
    if (!user || !isAdmin) return;
    let cancelled = false;
    (async () => {
      const r = await fetchPortfolio();
      if (cancelled) return;
      setRaw(r);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user, isAdmin]);

  const today = todayISO();
  const portfolio = useMemo(() => (raw ? buildPortfolio(raw, today) : null), [raw, today]);
  const managers = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of portfolio?.rows ?? []) if (r.manager) m.set(r.manager.id, r.manager.full_name);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [portfolio]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = (portfolio?.rows ?? []).filter(
      (r) =>
        (view === 'all' || r.group === view) &&
        (health === 'all' || r.health?.level === health) &&
        (flag === '' || (flag === 'dueSoon' ? r.group === 'running' && r.daysLeft !== null && r.daysLeft >= 0 && r.daysLeft <= RULES.dueSoonDays : r.group === 'running' && r.tasksOverdue > 0)) &&
        (manager === 'all' || (manager === 'none' ? !r.manager : r.manager?.id === manager)) &&
        (!needle || `${r.name} ${r.client ?? ''} ${r.manager?.full_name ?? ''}`.toLowerCase().includes(needle)),
    );
    const cmp: Record<Sort, (a: PmRow, b: PmRow) => number> = {
      severity: bySeverity,
      due: (a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.name.localeCompare(b.name),
      progress: (a, b) => a.progress - b.progress || a.name.localeCompare(b.name),
      name: (a, b) => a.name.localeCompare(b.name),
    };
    return [...list].sort(cmp[sort]);
  }, [portfolio, view, health, flag, manager, q, sort]);

  const filtering = health !== 'all' || flag !== '' || manager !== 'all' || q.trim() !== '' || view !== 'running';
  const clear = () => {
    setView('running');
    setHealth('all');
    setFlag('');
    setManager('all');
    setQ('');
  };
  // a stat card is also a shortcut to the projects behind it
  const pick = (v: View, h: 'all' | HealthLevel, f: Flag) => {
    setView(v);
    setHealth(h);
    setFlag(f);
  };

  if (sessionLoading) return null;
  if (!user) return <SignInScreen />;

  if (profile && !isAdmin) {
    return (
      <main className="content">
        <section className="pm-panel pm-lock">
          <span className="pm-lock-ico"><Icon name="lock" size={22} /></span>
          <h1 className="page-title">Control Center</h1>
          <p className="page-sub">This page is being tested by admins only. Ask an admin if you need access.</p>
        </section>
      </main>
    );
  }

  const k = portfolio?.kpis;
  const total = portfolio?.rows.length ?? 0;
  const run = k?.running ?? 0;
  const ofRunning = (n: number) => (run > 0 ? n / run : 0);
  const withLate = (portfolio?.rows ?? []).filter((r) => r.group === 'running' && r.tasksOverdue > 0).length;
  const none = (n: number | undefined, text: string) => (!n ? 'None right now' : text);

  return (
    <>
      <TopbarActions>{null}</TopbarActions>
      <main className="content">
        <div className="pj-head">
          <div>
            <h1 className="page-title">Projects Control Center <span className="pm-beta">Beta · admins only</span></h1>
            <p className="page-sub">Every project, its health and what needs attention, worked out from your real dates, milestones and tasks.</p>
          </div>
          <button type="button" className="btn btn-ghost" onClick={() => void reload()} disabled={loading}>
            <Icon name="refresh" size={14} /> {loading ? 'Loading…' : 'Reload'}
          </button>
        </div>

        {raw?.error && <div className="pm-error">{raw.error}</div>}

        <div className="pj-stats pm-stats">
          <Stat id="running" tone="accent" icon="layers" value={loading ? undefined : k?.running} label="Running projects" share={total > 0 ? run / total : 0} foot={`${run} of ${total} projects`} active={view === 'running' && health === 'all' && flag === ''} onClick={() => pick('running', 'all', '')} />
          <Stat id="green" tone="green" icon="check" value={loading ? undefined : k?.green} label="On track" share={ofRunning(k?.green ?? 0)} foot={none(k?.green, `${Math.round(ofRunning(k?.green ?? 0) * 100)}% of running projects`)} active={health === 'green'} onClick={() => pick('running', 'green', '')} />
          <Stat id="amber" tone="amber" icon="alert" value={loading ? undefined : k?.amber} label="At risk" share={ofRunning(k?.amber ?? 0)} foot={none(k?.amber, `${Math.round(ofRunning(k?.amber ?? 0) * 100)}% of running projects`)} active={health === 'amber'} onClick={() => pick('running', 'amber', '')} />
          <Stat id="red" tone="red" icon="alert" value={loading ? undefined : k?.red} label="Critical" share={ofRunning(k?.red ?? 0)} foot={none(k?.red, `${Math.round(ofRunning(k?.red ?? 0) * 100)}% of running projects`)} active={health === 'red'} onClick={() => pick('running', 'red', '')} />
          <Stat id="due" tone="blue" icon="clock" value={loading ? undefined : k?.dueSoon} label="Due in 7 days" share={ofRunning(k?.dueSoon ?? 0)} foot={none(k?.dueSoon, 'Running projects ending this week')} active={flag === 'dueSoon'} onClick={() => pick('running', 'all', 'dueSoon')} />
          <Stat id="late" tone="red" icon="checklist" value={loading ? undefined : k?.overdueTasks} label="Overdue tasks" share={ofRunning(withLate)} foot={none(k?.overdueTasks, `In ${withLate} running project${withLate === 1 ? '' : 's'}`)} active={flag === 'overdue'} onClick={() => pick('running', 'all', 'overdue')} />
        </div>

        <div className="pj-toolbar">
          <label className="toolbar-search">
            <Icon name="search" size={15} />
            <input placeholder="Search projects, clients or managers…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
            {q && (
              <button type="button" className="pj-search-clear" aria-label="Clear search" onClick={() => setQ('')}>
                <Icon name="close" size={12} />
              </button>
            )}
          </label>
          <div className="pj-tabs" role="group" aria-label="Which projects">
            {VIEWS.map((v) => (
              <button type="button" key={v.key} className={view === v.key ? 'active' : ''} onClick={() => setView(v.key)}>
                {v.label}
                {portfolio && <em className="tabular">{v.key === 'running' ? portfolio.kpis.running : v.key === 'hold' ? portfolio.kpis.onHold : v.key === 'done' ? portfolio.kpis.done : portfolio.rows.length}</em>}
              </button>
            ))}
          </div>
          <select className="filter-select" value={health} onChange={(e) => setHealth(e.target.value as 'all' | HealthLevel)} aria-label="Health">
            <option value="all">Any health</option>
            <option value="green">On track</option>
            <option value="amber">At risk</option>
            <option value="red">Critical</option>
          </select>
          <select className="filter-select" value={manager} onChange={(e) => setManager(e.target.value)} aria-label="Project manager">
            <option value="all">Any manager</option>
            <option value="none">No manager</option>
            {managers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          {filtering && <button type="button" className="btn btn-ghost btn-sm" onClick={clear}>Clear filters</button>}
          <label className="pj-sort">
            <Icon name="sort" size={15} />
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort projects">
              <option value="severity">Most urgent</option>
              <option value="due">Deadline</option>
              <option value="progress">Least progress</option>
              <option value="name">Name</option>
            </select>
            <svg className="pj-sort-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </label>
        </div>

        <section className="pm-panel">
          <div className="pm-scroll">
            <table className="pm-table">
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Health</th>
                  <th>Status</th>
                  <th>Progress</th>
                  <th>Milestones</th>
                  <th>Start</th>
                  <th>Due</th>
                  <th>Time left</th>
                  <th>Next milestone</th>
                  <th>Milestone date</th>
                  <th className="pm-num">Open tasks</th>
                  <th className="pm-num">Overdue</th>
                  <th className="pm-num">Blocked</th>
                  <th>Manager</th>
                  <th className="pm-num">Budget</th>
                  <th className="pm-num">Paid</th>
                  <th className="pm-num">Paid %</th>
                  <th>Health notes</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const sch = scheduleText(r);
                  const reasons = r.health?.reasons ?? [];
                  const ms = r.nextMilestone;
                  return (
                    <tr key={r.id}>
                      <td>
                        <Link href={`/pm/projects/${r.id}`} className="pm-name">{r.name}</Link>
                        <div className="pm-meta">{r.client ?? 'No client'}</div>
                      </td>
                      <td>
                        {r.health ? <span className={`status-pill ${PILL[r.health.level].cls}`}>{PILL[r.health.level].label}</span> : <span className="status-pill s-todo">{r.group === 'hold' ? 'On hold' : 'Completed'}</span>}
                      </td>
                      <td>{STATUS_LABEL[r.status] ?? r.status}</td>
                      <td>
                        <div className="pm-prog">
                          <div className="progress-track"><div className={`progress-fill ${r.health?.level ?? 'none'}`} style={{ width: `${r.progress}%` }} /></div>
                          <b className="tabular">{r.progress}%</b>
                        </div>
                      </td>
                      <td className="tabular">{r.milestonesTotal > 0 ? `${r.milestonesDone} / ${r.milestonesTotal}` : <span className="pm-muted">—</span>}</td>
                      <td className="tabular">{r.start ? formatDate(r.start) : <span className="pm-muted">—</span>}</td>
                      <td className="tabular">{r.due ? formatDate(r.due) : <span className="pm-muted">—</span>}</td>
                      <td><span className={`pm-sch ${sch.tone}`}>{sch.text}</span></td>
                      <td>{ms ? <span className="pm-ms">{ms.title}</span> : <span className="pm-muted">{r.milestonesTotal > 0 ? 'All done' : '—'}</span>}</td>
                      <td className="tabular">{ms?.due ? <span className={ms.late ? 'bad' : ''}>{formatDate(ms.due)}</span> : <span className="pm-muted">—</span>}</td>
                      <td className="pm-num tabular">{r.tasksOpen}</td>
                      <td className={`pm-num tabular${r.tasksOverdue > 0 ? ' bad' : ''}`}>{r.tasksOverdue > 0 ? r.tasksOverdue : <span className="pm-muted">0</span>}</td>
                      <td className={`pm-num tabular${r.tasksBlocked > 0 ? ' warn' : ''}`}>{r.tasksBlocked > 0 ? r.tasksBlocked : <span className="pm-muted">0</span>}</td>
                      <td>
                        {r.manager ? (
                          <div className="pm-person"><Avatar person={r.manager} size={24} /><span>{r.manager.full_name}</span></div>
                        ) : (
                          <span className="pm-muted">Not set</span>
                        )}
                      </td>
                      <td className="pm-num tabular">{r.budget ? formatMoney(r.budget, r.currency) : <span className="pm-muted">—</span>}</td>
                      <td className="pm-num tabular">{r.paid !== null && (r.paid > 0 || r.budget) ? formatMoney(r.paid, r.currency) : <span className="pm-muted">—</span>}</td>
                      <td className="pm-num tabular">{r.paidPct !== null ? `${r.paidPct}%` : <span className="pm-muted">—</span>}</td>
                      <td title={reasons.map((x) => x.text).join('\n')}>
                        {reasons.length > 0 ? (
                          <span className="pm-note">
                            <span className={`pm-dot ${reasons[0].level}`} />
                            <span className="pm-note-text">{reasons[0].text}</span>
                            {reasons.length > 1 && <em>+{reasons.length - 1}</em>}
                          </span>
                        ) : (
                          <span className="pm-muted">{r.health ? 'Nothing to flag' : '—'}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!loading && rows.length === 0 && (
                  <tr className="pm-empty-row">
                    <td colSpan={18}>
                      <div className="pm-empty">
                        <span className="pm-empty-ico"><Icon name={total > 0 ? 'search' : 'folder'} size={20} /></span>
                        <b>{total > 0 ? 'No projects match these filters' : 'No projects yet'}</b>
                        {filtering && <button type="button" className="btn btn-ghost btn-sm" onClick={clear}>Clear filters</button>}
                      </div>
                    </td>
                  </tr>
                )}
                {loading && rows.length === 0 && <tr className="pm-empty-row"><td colSpan={18}><div className="pm-empty"><span>Loading…</span></div></td></tr>}
              </tbody>
            </table>
          </div>
          <div className="pm-foot" title={`Health: Critical: past its due date, far behind schedule, a milestone ${RULES.milestoneRedDays}+ days late, or ${RULES.overdueTasksRed}+ overdue tasks.  At risk: smaller slips or blocked tasks.`}>
            <Icon name="clock" size={14} />
            <span><b>Health</b> · <b>Critical:</b> past its due date, far behind schedule, a milestone {RULES.milestoneRedDays}+ days late, or {RULES.overdueTasksRed}+ overdue tasks. <b>At risk:</b> smaller slips or blocked tasks.</span>
          </div>
        </section>
      </main>
    </>
  );
}
