'use client';

// Workload and time (beta, admins only): how loaded each person is for a chosen week, and a timesheet where the team logs
// the time they spend on tasks. Everything comes from the real tasks and time entries; the rules are in lib/pm/workload.ts.

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import '../../projects/projects.css';
import '../pm.css';
import './workload.css';
import { useSession } from '@/lib/useSession';
import { TopbarActions, useAppShell } from '@/app/components/appShellContext';
import SignInScreen from '@/app/components/SignInScreen';
import Avatar from '@/app/components/Avatar';
import { formatDate, todayISO } from '@/lib/format';
import { PM_TIME_SQL } from '@/lib/pm/timeSql';
import { RULES, addDays, buildWorkload, hoursText, weekDays, weekStartOf, type Level } from '@/lib/pm/workload';
import { deleteTime, fetchWorkload, logTime, taskTitles, type WorkloadData } from '@/lib/pm/workloadData';

type Tab = 'workload' | 'time';
type Focus = 'all' | 'over' | 'busy' | 'overdue' | 'logged';

const ICONS = {
  users: '<path d="M18 21a8 8 0 0 0-16 0"/><circle cx="10" cy="8" r="5"/><path d="M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
  checklist: '<path d="M9 6h11"/><path d="M9 12h11"/><path d="M9 18h11"/><path d="M4 6l1 1 2-2"/><path d="M4 12l1 1 2-2"/><path d="M4 18l1 1 2-2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  arrow: '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
};
function Icon({ name, size = 16 }: { name: keyof typeof ICONS; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}

// one headline number: the same card as the stat cards on the Projects page and the Control Center
function Stat({ id, tone, icon, value, label, share, foot, active, onClick }: { id: string; tone: string; icon: keyof typeof ICONS; value: string | number | undefined; label: string; share: number; foot: string; active: boolean; onClick: () => void }) {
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
              <linearGradient id={`wl-grad-${id}`} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" style={{ stopColor: 'var(--tone)' }} />
                <stop offset="100%" style={{ stopColor: 'color-mix(in srgb, var(--tone) 55%, #ffffff)' }} />
              </linearGradient>
            </defs>
            <circle cx={24} cy={24} r={20} fill="none" stroke="color-mix(in srgb, var(--tone) 12%, var(--surface))" strokeWidth={3.5} />
            {pct > 0 && <circle cx={24} cy={24} r={20} fill="none" stroke={`url(#wl-grad-${id})`} strokeWidth={3.5} strokeLinecap="round" strokeDasharray={125.66} strokeDashoffset={125.66 - pct * 125.66} transform="rotate(-90 24 24)" />}
          </svg>
          <span className="pj-stat-ring-pct tabular">{Math.round(pct * 100)}%</span>
        </span>
      </span>
      <span className="pj-stat-foot"><i />{foot}</span>
    </button>
  );
}
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const LEVEL: Record<Level, { cls: string; label: string }> = {
  free: { cls: 's-todo', label: 'Free' },
  ok: { cls: 's-done', label: 'Fine' },
  busy: { cls: 's-review', label: 'Busy' },
  over: { cls: 's-danger', label: 'Overloaded' },
};
const shortDate = (iso: string) => formatDate(iso).replace(/,? \d{4}$/, '');

export default function WorkloadPage() {
  const { user, loading: sessionLoading } = useSession();
  const { profile } = useAppShell();
  const isAdmin = !!profile?.is_admin;
  const today = todayISO();

  const [tab, setTab] = useState<Tab>('workload');
  const [weekStart, setWeekStart] = useState(() => weekStartOf(todayISO()));
  const [data, setData] = useState<WorkloadData | null>(null);
  const [titles, setTitles] = useState<Map<string, { title: string; project: string | null }>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  // the log-time form
  const [taskId, setTaskId] = useState('');
  const [date, setDate] = useState(todayISO());
  const [hours, setHours] = useState('1');
  const [mins, setMins] = useState('0');
  const [note, setNote] = useState('');
  const [who, setWho] = useState('all');
  const [focus, setFocus] = useState<Focus>('all');

  const end = addDays(weekStart, 6);
  const load = useCallback(async () => {
    setLoading(true);
    const d = await fetchWorkload(weekStart, end);
    setData(d);
    setTitles(await taskTitles([...new Set(d.entries.map((e) => e.task_id))]));
    setLoading(false);
  }, [weekStart, end]);
  useEffect(() => {
    if (!user || !isAdmin) return;
    let cancelled = false;
    (async () => {
      const d = await fetchWorkload(weekStart, end);
      if (cancelled) return;
      const t = await taskTitles([...new Set(d.entries.map((e) => e.task_id))]);
      if (cancelled) return;
      setData(d);
      setTitles(t);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user, isAdmin, weekStart, end]);

  const rows = useMemo(() => (data ? buildWorkload(data.people, data.tasks, data.entries, weekStart, today) : []), [data, weekStart, today]);
  const days = weekDays(weekStart);
  const totals = useMemo(
    () => ({
      people: rows.filter((r) => r.person).length,
      over: rows.filter((r) => r.level === 'over').length,
      busy: rows.filter((r) => r.level === 'busy').length,
      overdue: rows.reduce((s, r) => s + r.overdue, 0),
      logged: rows.reduce((s, r) => s + r.loggedMinutes, 0),
    }),
    [rows],
  );

  const shownRows = useMemo(
    () => rows.filter((r) => focus === 'all' || (focus === 'over' ? r.level === 'over' : focus === 'busy' ? r.level === 'busy' : focus === 'overdue' ? r.overdue > 0 : r.loggedMinutes > 0)),
    [rows, focus],
  );
  const people = Math.max(1, totals.people);
  const share = (n: number) => Math.min(1, n / people);
  const none = (n: number, text: string) => (n > 0 ? text : 'None right now');

  const myTasks = useMemo(() => {
    const all = data?.tasks ?? [];
    return [...all].sort((a, b) => Number(b.assignee_id === user?.id) - Number(a.assignee_id === user?.id) || a.title.localeCompare(b.title));
  }, [data, user]);
  const personName = useMemo(() => new Map((data?.people ?? []).map((p) => [p.id, p.full_name])), [data]);
  const entries = useMemo(() => (data?.entries ?? []).filter((e) => who === 'all' || e.user_id === who).sort((a, b) => b.work_date.localeCompare(a.work_date)), [data, who]);

  const submit = async () => {
    const minutes = Math.round(Number(hours || 0) * 60 + Number(mins || 0));
    if (!taskId) return setError('Choose the task you worked on.');
    if (!(minutes >= 1 && minutes <= 1440)) return setError('Enter between 1 minute and 24 hours.');
    setBusy(true);
    setError(null);
    const r = await logTime(taskId, date, minutes, note);
    if (r.error) setError(r.error);
    else {
      setNote('');
      await load();
    }
    setBusy(false);
  };
  const remove = async (id: string) => {
    setBusy(true);
    const r = await deleteTime(id);
    if (r.error) setError(r.error);
    else await load();
    setBusy(false);
  };

  if (sessionLoading) return null;
  if (!user) return <SignInScreen />;
  if (profile && !isAdmin) {
    return (
      <main className="content">
        <section className="pm-panel pm-lock">
          <h1 className="page-title">Workload</h1>
          <p className="page-sub">This page is being tested by admins only. Ask an admin if you need access.</p>
        </section>
      </main>
    );
  }

  const isThisWeek = weekStart === weekStartOf(today);

  return (
    <>
      <TopbarActions>{null}</TopbarActions>
      <main className="content">
        <div className="pj-head">
          <div>
            <h1 className="page-title">Workload &amp; time</h1>
            <p className="page-sub">Who has too much on, who has room, and the time the team has logged, from your real tasks.</p>
          </div>
          <div className="wl-actions">
            <Link href="/pm" className="btn btn-ghost">← Control Center</Link>
            <button type="button" className="btn btn-ghost" onClick={() => void load()} disabled={loading || busy}>{loading ? 'Loading…' : 'Reload'}</button>
          </div>
        </div>

        {(error || data?.error) && <div className="pm-error">{error ?? data?.error}</div>}

        <div className="pj-stats wl-stats">
          <Stat id="people" tone="accent" icon="users" value={loading && !data ? undefined : totals.people} label="People" share={totals.people > 0 ? 1 : 0} foot={`${rows.length - totals.people > 0 ? 'Plus unassigned tasks' : 'In the team'}`} active={focus === 'all'} onClick={() => setFocus('all')} />
          <Stat id="over" tone="red" icon="alert" value={loading && !data ? undefined : totals.over} label="Overloaded" share={share(totals.over)} foot={none(totals.over, `Over ${Math.round(RULES.overAt * 100)}% of the week`)} active={focus === 'over'} onClick={() => setFocus('over')} />
          <Stat id="busy" tone="amber" icon="bolt" value={loading && !data ? undefined : totals.busy} label="Busy" share={share(totals.busy)} foot={none(totals.busy, `${Math.round(RULES.busyAt * 100)}% of the week or more`)} active={focus === 'busy'} onClick={() => setFocus('busy')} />
          <Stat id="overdue" tone="blue" icon="checklist" value={loading && !data ? undefined : totals.overdue} label="Overdue tasks" share={share(rows.filter((r) => r.overdue > 0).length)} foot={none(totals.overdue, `With ${rows.filter((r) => r.overdue > 0).length} ${rows.filter((r) => r.overdue > 0).length === 1 ? 'person' : 'people'}`)} active={focus === 'overdue'} onClick={() => setFocus('overdue')} />
          <Stat id="logged" tone="grey" icon="clock" value={loading && !data ? undefined : hoursText(totals.logged)} label="Logged this week" share={Math.min(1, totals.logged / (people * RULES.weekHours * 60))} foot={none(totals.logged, 'Of the team\'s weekly capacity')} active={focus === 'logged'} onClick={() => setFocus('logged')} />
        </div>

        <div className="wl-bar">
          <div className="pj-tabs" role="group" aria-label="View">
            <button type="button" className={tab === 'workload' ? 'active' : ''} onClick={() => setTab('workload')}>Workload</button>
            <button type="button" className={tab === 'time' ? 'active' : ''} onClick={() => setTab('time')}>Time</button>
          </div>
          <div className="wl-week">
            <button type="button" className="btn btn-ghost" onClick={() => setWeekStart(addDays(weekStart, -7))} aria-label="Previous week">‹</button>
            <span>{shortDate(weekStart)} – {formatDate(end)}</span>
            <button type="button" className="btn btn-ghost" onClick={() => setWeekStart(addDays(weekStart, 7))} aria-label="Next week">›</button>
            {!isThisWeek && <button type="button" className="btn btn-ghost" onClick={() => setWeekStart(weekStartOf(today))}>This week</button>}
          </div>
        </div>

        {tab === 'workload' && (
          <section className="pm-panel">
            <div className="pm-scroll">
              <table className="pm-table wl-table">
                <thead>
                  <tr>
                    <th>Person</th>
                    <th>Load for the week</th>
                    <th className="pm-num">Planned</th>
                    <th className="pm-num">Open</th>
                    <th className="pm-num">Due this week</th>
                    <th className="pm-num">Overdue</th>
                    <th className="pm-num">Blocked</th>
                    {days.map((d, i) => <th key={d} className={`pm-num wl-day${d === today ? ' today' : ''}`}>{DAY_NAMES[i]}<em>{Number(d.slice(8))}</em></th>)}
                    <th className="pm-num">Logged</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && !data ? (
                    <tr><td colSpan={14} className="wl-empty">Loading…</td></tr>
                  ) : shownRows.length === 0 ? (
                    <tr><td colSpan={14} className="wl-empty">{rows.length === 0 ? 'No team members or open tasks yet.' : 'Nobody matches this card.'}</td></tr>
                  ) : (
                    shownRows.map((r) => {
                      const pct = Math.round(r.load * 100);
                      return (
                        <tr key={r.person?.id ?? 'nobody'}>
                          <td>
                            {r.person ? (
                              <div className="pm-person"><Avatar person={r.person} size={30} /><div><span className="pm-name">{r.person.full_name}</span><div className="pm-meta">{r.person.role ?? 'Team'}</div></div></div>
                            ) : (
                              <div><span className="pm-name">Not assigned</span><div className="pm-meta">Tasks nobody owns yet</div></div>
                            )}
                          </td>
                          <td>
                            <div className="wl-load">
                              <div className="progress-track"><span className={`wl-fill ${r.level}`} style={{ width: `${Math.min(100, pct)}%` }} /></div>
                              <b className="tabular">{pct}%</b>
                              <span className={`status-pill ${LEVEL[r.level].cls}`}>{LEVEL[r.level].label}</span>
                            </div>
                          </td>
                          <td className="pm-num tabular">{r.plannedHours}h{r.noEstimate > 0 && <div className="pm-meta" title="Tasks with no estimated hours count as 0h">{r.noEstimate} without estimate</div>}</td>
                          <td className="pm-num tabular">{r.open}</td>
                          <td className="pm-num tabular">{r.dueWeek}</td>
                          <td className={`pm-num tabular${r.overdue > 0 ? ' bad' : ''}`}>{r.overdue > 0 ? r.overdue : <span className="pm-muted">0</span>}</td>
                          <td className={`pm-num tabular${r.blocked > 0 ? ' warn' : ''}`}>{r.blocked > 0 ? r.blocked : <span className="pm-muted">0</span>}</td>
                          {r.byDay.map((m, i) => <td key={days[i]} className={`pm-num tabular wl-day${days[i] === today ? ' today' : ''}`}>{m > 0 ? hoursText(m) : <span className="pm-muted">–</span>}</td>)}
                          <td className="pm-num tabular"><b>{r.loggedMinutes > 0 ? hoursText(r.loggedMinutes) : <span className="pm-muted">–</span>}</b></td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <div className="pm-foot">
              <span><b>Load</b> · open tasks due this week plus anything overdue, using each task&apos;s estimated hours, against a {RULES.weekHours}-hour week. <b>Busy</b> from {Math.round(RULES.busyAt * 100)}%, <b>Overloaded</b> above 100%. Tasks without an estimate count as 0 hours.</span>
            </div>
          </section>
        )}

        {tab === 'time' && (
          <>
            {data && !data.timeReady ? (
              <div className="gt-setup wl-setup">
                <div><b>One-time setup needed to log time.</b> Run it once in the Supabase SQL Editor, then reload this page.</div>
                <button type="button" className="btn btn-ghost" onClick={() => { void navigator.clipboard.writeText(PM_TIME_SQL); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? 'Copied' : 'Copy SQL'}</button>
              </div>
            ) : (
              <section className="pm-panel wl-form">
                <h3>Log time</h3>
                <div className="wl-fields">
                  <label className="wl-wide">Task
                    <select className="filter-select" value={taskId} onChange={(e) => setTaskId(e.target.value)}>
                      <option value="">Choose a task…</option>
                      {myTasks.map((t) => <option key={t.id} value={t.id}>{t.title}{t.project ? ` · ${t.project}` : ''}{t.assignee_id === user.id ? ' (yours)' : ''}</option>)}
                    </select>
                  </label>
                  <label>Date<input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></label>
                  <label>Hours<input type="number" min={0} max={24} value={hours} onChange={(e) => setHours(e.target.value)} /></label>
                  <label>Minutes<input type="number" min={0} max={59} step={5} value={mins} onChange={(e) => setMins(e.target.value)} /></label>
                  <label className="wl-wide">Note (optional)<input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you do?" /></label>
                  <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={busy}>Add time</button>
                </div>
              </section>
            )}

            <section className="pm-panel">
              <div className="wl-list-head">
                <h3>Time logged this week</h3>
                <select className="filter-select" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Person">
                  <option value="all">Everyone</option>
                  {(data?.people ?? []).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                </select>
              </div>
              {entries.length === 0 ? (
                <div className="wl-empty">Nothing logged this week.</div>
              ) : (
                <div className="wl-entries">
                  {entries.map((e) => {
                    const t = titles.get(e.task_id);
                    return (
                      <div key={e.id} className="wl-entry">
                        <span className="wl-date">{shortDate(e.work_date)}</span>
                        <div className="wl-what"><b>{t?.title ?? 'Task'}</b><span className="pm-meta">{[personName.get(e.user_id), t?.project, e.note].filter(Boolean).join(' · ')}</span></div>
                        <span className="wl-time tabular">{hoursText(e.minutes)}</span>
                        {(e.user_id === user.id || isAdmin) && <button type="button" className="btn btn-ghost" onClick={() => void remove(e.id)} disabled={busy}>Delete</button>}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </>
  );
}
