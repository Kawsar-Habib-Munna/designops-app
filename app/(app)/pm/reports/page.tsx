'use client';

// Portfolio reports (beta, admins only): money, delivery and effort across all projects, from real data. Read-only; the numbers
// are worked out in lib/pm/reports.ts. Money is in the base currency; a project with no exchange rate is left out and counted.

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import '../../projects/projects.css';
import '../pm.css';
import './reports.css';
import { useSession } from '@/lib/useSession';
import { TopbarActions, useAppShell } from '@/app/components/appShellContext';
import SignInScreen from '@/app/components/SignInScreen';
import { todayISO } from '@/lib/format';
import { formatMoney } from '@/lib/currency';
import { buildPortfolio } from '@/lib/pm/portfolio';
import { BASE, delivery, effort, financials, toCsv } from '@/lib/pm/reports';
import { fetchReportData, type ReportData } from '@/lib/pm/reportData';

type Scope = 'running' | 'all';
const money = (n: number | null) => (n === null ? '–' : formatMoney(n, BASE));
const hrs = (n: number) => `${n}h`;

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ReportsPage() {
  const { user, loading: sessionLoading } = useSession();
  const { profile } = useAppShell();
  const isAdmin = !!profile?.is_admin;
  const today = todayISO();

  const [raw, setRaw] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [scope, setScope] = useState<Scope>('running');

  const reload = useCallback(async () => {
    setLoading(true);
    setRaw(await fetchReportData());
    setLoading(false);
  }, []);
  useEffect(() => {
    if (!user || !isAdmin) return;
    let cancelled = false;
    (async () => {
      const d = await fetchReportData();
      if (cancelled) return;
      setRaw(d);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user, isAdmin]);

  const portfolio = useMemo(() => (raw ? buildPortfolio(raw, today) : null), [raw, today]);
  const rows = useMemo(() => (portfolio?.rows ?? []).filter((r) => scope === 'all' || r.group === 'running'), [portfolio, scope]);
  const fin = useMemo(() => financials(rows, raw?.rates ?? []), [rows, raw]);
  const del = useMemo(() => delivery(raw?.milestones ?? [], today), [raw, today]);
  const eff = useMemo(() => effort(rows, raw?.estimates ?? [], raw?.entries ?? []), [rows, raw]);
  const maxDone = Math.max(1, ...del.months.map((m) => m.done));

  if (sessionLoading) return null;
  if (!user) return <SignInScreen />;
  if (profile && !isAdmin) {
    return (
      <main className="content">
        <section className="pm-panel pm-lock">
          <h1 className="page-title">Reports</h1>
          <p className="page-sub">This page is being tested by admins only. Ask an admin if you need access.</p>
        </section>
      </main>
    );
  }

  const exportMoney = () =>
    download(`projects-money-${today}.csv`, toCsv([['Project', 'Client', 'Status', `Budget (${BASE})`, `Received (${BASE})`, `Outstanding (${BASE})`, 'Received %'], ...fin.rows.map((r) => [r.name, r.client, r.group, r.budget, r.paid, r.outstanding, r.paidPct])]));
  const exportEffort = () =>
    download(`projects-effort-${today}.csv`, toCsv([['Project', 'Estimated hours', 'Logged hours', 'Logged vs estimate %'], ...eff.rows.map((r) => [r.name, r.estimated, r.logged, r.pct])]));

  return (
    <>
      <TopbarActions>{null}</TopbarActions>
      <main className="content">
        <div className="pj-head">
          <div>
            <h1 className="page-title">Portfolio reports <span className="pm-beta">Beta · admins only</span></h1>
            <p className="page-sub">Money, delivery and effort across your projects, from real invoices, milestones, tasks and logged time.</p>
          </div>
          <div className="rp-actions">
            <Link href="/pm" className="btn btn-ghost">← Control Center</Link>
            <button type="button" className="btn btn-ghost" onClick={() => void reload()} disabled={loading}>{loading ? 'Loading…' : 'Reload'}</button>
          </div>
        </div>

        {raw?.error && <div className="pm-error">{raw.error}</div>}

        <div className="rp-bar">
          <div className="pj-tabs" role="group" aria-label="Which projects">
            <button type="button" className={scope === 'running' ? 'active' : ''} onClick={() => setScope('running')}>Running projects</button>
            <button type="button" className={scope === 'all' ? 'active' : ''} onClick={() => setScope('all')}>All projects</button>
          </div>
        </div>

        <div className="pj-stats rp-stats">
          <div className="pj-stat"><div className="pj-stat-label">Total budget</div><div className="pj-stat-value">{money(fin.totals.budget)}</div></div>
          <div className="pj-stat"><div className="pj-stat-label">Money received</div><div className="pj-stat-value">{money(fin.totals.paid)}</div></div>
          <div className="pj-stat tone-amber"><div className="pj-stat-label">Still to receive</div><div className="pj-stat-value">{money(fin.totals.outstanding)}</div></div>
          <div className="pj-stat"><div className="pj-stat-label">Milestones on time</div><div className="pj-stat-value">{del.onTimePct === null ? '–' : `${del.onTimePct}%`}</div></div>
          <div className="pj-stat tone-red"><div className="pj-stat-label">Milestones late now</div><div className="pj-stat-value">{del.lateOpen}</div></div>
        </div>

        <section className="pm-panel rp-sec">
          <div className="rp-head">
            <div>
              <h3>Money by project</h3>
              <p className="pm-muted">In {BASE}. Received = confirmed payments. {fin.totals.skipped > 0 && <b>{fin.totals.skipped} {fin.totals.skipped === 1 ? 'project is' : 'projects are'} left out of the totals (no budget, or no exchange rate for its currency).</b>}</p>
            </div>
            <button type="button" className="btn btn-ghost" onClick={exportMoney} disabled={fin.rows.length === 0}>Download CSV</button>
          </div>
          <div className="pm-scroll">
            <table className="pm-table rp-table">
              <thead><tr><th>Project</th><th className="pm-num">Budget</th><th className="pm-num">Received</th><th className="pm-num">Still to receive</th><th>Received</th></tr></thead>
              <tbody>
                {loading && !raw ? <tr><td colSpan={5} className="rp-empty">Loading…</td></tr> : fin.rows.length === 0 ? <tr><td colSpan={5} className="rp-empty">No projects.</td></tr> : fin.rows.map((r) => (
                  <tr key={r.id}>
                    <td><Link href={`/pm/projects/${r.id}`} className="pm-name">{r.name}</Link><div className="pm-meta">{r.client ?? 'No client'}</div></td>
                    <td className="pm-num tabular">{money(r.budget)}</td>
                    <td className="pm-num tabular">{money(r.paid)}</td>
                    <td className="pm-num tabular">{money(r.outstanding)}</td>
                    <td>{r.paidPct === null ? <span className="pm-muted">–</span> : <div className="rp-pct"><div className="progress-track"><span style={{ width: `${Math.min(100, r.paidPct)}%` }} /></div><b className="tabular">{r.paidPct}%</b></div>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="pm-panel rp-sec">
          <div className="rp-head">
            <div>
              <h3>Milestones finished</h3>
              <p className="pm-muted">The last six months, all projects. Dark = finished on or before the due date.</p>
            </div>
            <div className="rp-total"><b>{del.completed}</b> finished in all</div>
          </div>
          <div className="rp-chart" role="img" aria-label="Milestones finished per month">
            {del.months.map((m) => (
              <div key={m.month} className="rp-col">
                <span className="rp-num tabular">{m.done || ''}</span>
                <div className="rp-stack" style={{ height: `calc((100% - 44px) * ${m.done / maxDone})` }}>
                  <span className="rp-late" style={{ flex: m.done - m.onTime }} />
                  <span className="rp-ok" style={{ flex: m.onTime }} />
                </div>
                <span className="rp-lbl">{m.label}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="pm-panel rp-sec">
          <div className="rp-head">
            <div>
              <h3>Effort: estimated against logged hours</h3>
              <p className="pm-muted">Estimated = the hours on the tasks. Logged = time the team recorded.{raw && !raw.timeReady && <b> Time logging is not set up yet, so nothing is logged.</b>}</p>
            </div>
            <button type="button" className="btn btn-ghost" onClick={exportEffort} disabled={eff.rows.length === 0}>Download CSV</button>
          </div>
          <div className="pm-scroll">
            <table className="pm-table rp-table">
              <thead><tr><th>Project</th><th className="pm-num">Estimated</th><th className="pm-num">Logged</th><th>Logged vs estimate</th></tr></thead>
              <tbody>
                {eff.rows.length === 0 ? <tr><td colSpan={4} className="rp-empty">No estimates or logged time yet.</td></tr> : eff.rows.map((r) => (
                  <tr key={r.id}>
                    <td><span className="pm-name">{r.name}</span></td>
                    <td className="pm-num tabular">{hrs(r.estimated)}</td>
                    <td className="pm-num tabular">{hrs(r.logged)}</td>
                    <td>{r.pct === null ? <span className="pm-muted">No estimate</span> : <div className="rp-pct"><div className="progress-track"><span className={r.pct > 100 ? 'over' : ''} style={{ width: `${Math.min(100, r.pct)}%` }} /></div><b className={`tabular${r.pct > 100 ? ' bad' : ''}`}>{r.pct}%</b></div>}</td>
                  </tr>
                ))}
              </tbody>
              {eff.rows.length > 0 && <tfoot><tr><td>Total</td><td className="pm-num tabular">{hrs(eff.estimated)}</td><td className="pm-num tabular">{hrs(eff.logged)}</td><td /></tr></tfoot>}
            </table>
          </div>
        </section>
      </main>
    </>
  );
}
