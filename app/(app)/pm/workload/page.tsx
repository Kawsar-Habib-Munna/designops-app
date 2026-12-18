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
            <h1 className="page-title">Workload &amp; time <span className="pm-beta">Beta · admins only</span></h1>
            <p className="page-sub">Who has too much on, who has room, and the time the team has logged, from your real tasks.</p>
          </div>
          <div className="wl-actions">
            <Link href="/pm" className="btn btn-ghost">← Control Center</Link>
            <button type="button" className="btn btn-ghost" onClick={() => void load()} disabled={loading || busy}>{loading ? 'Loading…' : 'Reload'}</button>
          </div>
        </div>

        {(error || data?.error) && <div className="pm-error">{error ?? data?.error}</div>}

        <div className="pj-stats wl-stats">
          <div className="pj-stat"><div className="pj-stat-label">People</div><div className="pj-stat-value">{totals.people}</div></div>
          <div className="pj-stat tone-red"><div className="pj-stat-label">Overloaded</div><div className="pj-stat-value">{totals.over}</div></div>
          <div className="pj-stat tone-amber"><div className="pj-stat-label">Busy</div><div className="pj-stat-value">{totals.busy}</div></div>
          <div className="pj-stat tone-red"><div className="pj-stat-label">Overdue tasks</div><div className="pj-stat-value">{totals.overdue}</div></div>
          <div className="pj-stat"><div className="pj-stat-label">Logged this week</div><div className="pj-stat-value">{hoursText(totals.logged)}</div></div>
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
                  ) : rows.length === 0 ? (
                    <tr><td colSpan={14} className="wl-empty">No team members or open tasks yet.</td></tr>
                  ) : (
                    rows.map((r) => {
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
