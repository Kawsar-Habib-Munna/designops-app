'use client';

// Shifts: the team's week or day at a glance. Week: one row per person, one column per day; each cell shows the shift (start - end) and
// the titles of the tasks planned for that person on that day. Day: one day in detail. Shifts come from the team_shifts table
// (sql/team_shifts.sql, set by an admin on the Schedule page under Management); tasks come from the real tasks (their "assigned
// date"). Everyone on the team can read it.

import { useEffect, useMemo, useState } from 'react';
import '../projects/projects.css';
import '../pm/pm.css';
import './shifts.css';
import { useSession } from '@/lib/useSession';
import { TopbarActions } from '@/app/components/appShellContext';
import SignInScreen from '@/app/components/SignInScreen';
import ShiftGrid, { DayView, ShiftBar, ShiftIcon } from '@/app/components/ShiftGrid';
import ShiftPreview from '@/app/components/ShiftPreview';
import { useShiftNav } from '@/lib/useShiftNav';
import { buildShiftGrid } from '@/lib/shifts';
import { fetchShifts, type ShiftsData } from '@/lib/shiftsData';
import { TEAM_SHIFTS_SQL } from '@/lib/shiftsSql';

export default function ShiftsPage() {
  const { user, loading: sessionLoading } = useSession();
  const nav = useShiftNav();
  const { weekStart, days, today } = nav;

  const [data, setData] = useState<(ShiftsData & { from: string }) | null>(null);
  const [who, setWho] = useState('all');
  const [copied, setCopied] = useState(false);
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const d = await fetchShifts(weekStart, days[6]);
      if (!cancelled) setData({ ...d, from: weekStart });
    })();
    return () => {
      cancelled = true;
    };
    // days[6] follows weekStart
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, weekStart]);

  const loading = !data || data.from !== weekStart;
  const grid = useMemo(() => buildShiftGrid(data?.people ?? [], data?.shifts ?? [], data?.tasks ?? [], days), [data, days]);
  const rows = useMemo(() => grid.rows.filter((r) => who === 'all' || r.person.id === who), [grid, who]);

  if (sessionLoading) return null;
  if (!user) return <SignInScreen />;

  return (
    <>
      <TopbarActions>{null}</TopbarActions>
      <main className="content">
        <div className="pj-head">
          <div>
            <h1 className="page-title">Shifts</h1>
            <p className="page-sub">Who works when, and what each person has planned for the day.</p>
          </div>
        </div>

        {data?.error && <div className="pm-error">{data.error}</div>}
        {data && !data.shiftsReady && (
          <div className="gt-setup">
            <div><b>One-time setup needed for shifts.</b> Until it runs, the grid shows only the tasks. Run it once in the Supabase SQL Editor, then reload this page.</div>
            <button type="button" className="btn btn-ghost" onClick={() => { void navigator.clipboard.writeText(TEAM_SHIFTS_SQL); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? 'Copied' : 'Copy SQL'}</button>
          </div>
        )}

        <section className="pm-panel sh-panel">
          <ShiftBar people={data?.people ?? []} who={who} onWho={setWho} nav={nav}>
            <button type="button" className="btn btn-ghost" onClick={() => setPreview(true)} disabled={rows.length === 0}><ShiftIcon name="eye" size={15} /> Preview</button>
          </ShiftBar>
          {nav.view === 'week' ? <ShiftGrid rows={rows} days={days} today={today} loading={loading} /> : <DayView rows={rows} date={nav.day} today={today} loading={loading} />}
        </section>
        {preview && <ShiftPreview rows={rows} days={days} today={today} onClose={() => setPreview(false)} />}
      </main>
    </>
  );
}
