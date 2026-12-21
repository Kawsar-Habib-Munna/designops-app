'use client';

// Schedule (admins only): set who works when. The same week grid as the Shifts page, but a click on a cell opens a small form to set
// the shift (start and end time) or a day off for that person, on that day or on several days at once. Everything is saved to team_shifts (sql/team_shifts.sql) straight away, so the Shifts page shows it at once.

import { useEffect, useMemo, useState } from 'react';
import '../../projects/projects.css';
import '../pm.css';
import '../../shifts/shifts.css';
import { useSession } from '@/lib/useSession';
import { TopbarActions, useAppShell } from '@/app/components/appShellContext';
import SignInScreen from '@/app/components/SignInScreen';
import Avatar from '@/app/components/Avatar';
import ShiftGrid, { DayView, ShiftBar, ShiftIcon, DAY_NAMES, shortDate } from '@/app/components/ShiftGrid';
import ShiftPreview from '@/app/components/ShiftPreview';
import { useShiftNav } from '@/lib/useShiftNav';
import { applyShift, buildShiftGrid, hasOverlap, minutesToTime, range12, shiftMinutes, hoursLabel, type Cell, type Row, type ShiftKind, type Slot } from '@/lib/shifts';
import { clearShifts, fetchShifts, saveShifts, type ShiftsData } from '@/lib/shiftsData';
import { TEAM_SHIFTS_SQL } from '@/lib/shiftsSql';

type Mode = ShiftKind | 'clear';
type Editing = { person: Row['person']; date: string };

export default function SchedulePage() {
  const { user, loading: sessionLoading } = useSession();
  const { profile } = useAppShell();
  const isAdmin = !!profile?.is_admin;
  const nav = useShiftNav();
  const { weekStart, weekEnd, days, today } = nav;

  const [data, setData] = useState<(ShiftsData & { from: string }) | null>(null);
  const [tick, setTick] = useState(0); // bump to read again after a save
  const [who, setWho] = useState('all');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [preview, setPreview] = useState(false);
  // the form
  const [editing, setEditing] = useState<Editing | null>(null);
  const [mode, setMode] = useState<Mode>('work');
  const [slots, setSlots] = useState<Slot[]>([{ start: '09:00', end: '17:00' }]);
  const [picked, setPicked] = useState<string[]>([]);


  useEffect(() => {
    if (!user || !isAdmin) return;
    let cancelled = false;
    (async () => {
      const d = await fetchShifts(weekStart, weekEnd);
      if (cancelled) return;
      setData({ ...d, from: weekStart });
    })();
    return () => {
      cancelled = true;
    };
  }, [user, isAdmin, weekStart, weekEnd, tick]);

  const loading = !data || data.from !== weekStart;

  const grid = useMemo(() => buildShiftGrid(data?.people ?? [], data?.shifts ?? [], data?.tasks ?? [], days), [data, days]);
  const rows = useMemo(() => grid.rows.filter((r) => who === 'all' || r.person.id === who), [grid, who]);
  const openCell = (row: Row, cell: Cell) => {
    // start from what is set on the day; otherwise from the person's other shifts this week, or 09:00 - 17:00
    const sample = row.cells.find((c) => c.kind === 'work');
    const have = cell.slots.length > 0 ? cell.slots : sample?.slots ?? [];
    setSlots(have.length > 0 ? have.map((x) => ({ ...x })) : [{ start: '09:00', end: '17:00' }]);
    setMode(cell.kind === 'off' ? 'off' : 'work');
    setPicked([cell.date]);
    setError(null);
    setEditing({ person: row.person, date: cell.date });
  };

  const setSlot = (i: number, patch: Partial<Slot>) => setSlots((all) => all.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  // a new shift starts where the last one ends, for an hour or two
  const addSlot = () =>
    setSlots((all) => {
      const last = all[all.length - 1];
      const [h, m] = (last?.end ?? '17:00').split(':').map(Number);
      const to = (n: number) => `${String(Math.min(23, n)).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}`;
      return [...all, { start: to(h + 1), end: to(h + 3) }];
    });
  const removeSlot = (i: number) => setSlots((all) => (all.length > 1 ? all.filter((_, k) => k !== i) : all));
  // Ctrl + drag on the day timeline: add a shift from the first hour to the last one, next to the shifts the day already has
  const addRange = async (row: Row, cell: Cell, from: number, to: number) => {
    const slot: Slot = { start: minutesToTime(from), end: minutesToTime(to) };
    const all = [...cell.slots, slot];
    if (hasOverlap(all)) return setError(`${range12(slot.start, slot.end)} shares time with a shift that day. Pick free hours, or click the day to change it.`);
    setBusy(true);
    setError(null);
    const r = await saveShifts(applyShift(row.person.id, [cell.date], 'work', all));
    if (r.error) setError(r.error);
    else setTick((t) => t + 1);
    setBusy(false);
  };
  // stretch a bar by its edge: the same shift with a new start or end
  const resizeShift = async (row: Row, cell: Cell, slot: number, from: number, to: number) => {
    const all = cell.slots.map((s, i) => (i === slot ? { start: minutesToTime(from), end: minutesToTime(to) } : s));
    if (hasOverlap(all)) return setError('That would run into another shift that day.');
    setBusy(true);
    setError(null);
    const r = await saveShifts(applyShift(row.person.id, [cell.date], 'work', all));
    if (r.error) setError(r.error);
    else setTick((t) => t + 1);
    setBusy(false);
  };
  const togglePick = (d: string) => setPicked((p) => (p.includes(d) ? p.filter((x) => x !== d) : [...p, d]));

  const save = async () => {
    if (!editing || picked.length === 0) return;
    if (mode === 'work') {
      if (slots.some((x) => !x.start || !x.end || x.start === x.end)) return setError('Each shift needs a start and an end time that are different.');
      if (hasOverlap(slots)) return setError('Two shifts in the same day share some time. Change a time so they do not overlap.');
    }
    setBusy(true);
    setError(null);
    const r = mode === 'clear' ? await clearShifts(editing.person.id, picked) : await saveShifts(applyShift(editing.person.id, picked, mode, slots));
    if (r.error) setError(r.error);
    else {
      setEditing(null);
      setTick((t) => t + 1);
    }
    setBusy(false);
  };

  if (sessionLoading) return null;
  if (!user) return <SignInScreen />;
  if (profile && !isAdmin) {
    return (
      <main className="content">
        <section className="pm-panel pm-lock">
          <h1 className="page-title">Schedule</h1>
          <p className="page-sub">This page is for admins. Ask an admin to set your shifts.</p>
        </section>
      </main>
    );
  }

  const previewHours = mode === 'work' ? slots.reduce((sum, x) => sum + shiftMinutes(x.start, x.end), 0) : 0;

  return (
    <>
      <TopbarActions>{null}</TopbarActions>
      <main className="content">
        <div className="pj-head">
          <div>
            <h1 className="page-title">Schedule</h1>
            <p className="page-sub">Set who works when. Click a day to set a shift or a day off; the team sees it on the Shifts page.</p>
          </div>
        </div>

        {(error && !editing) && <div className="pm-error">{error}</div>}
        {data?.error && <div className="pm-error">{data.error}</div>}
        {data && !data.shiftsReady && (
          <div className="gt-setup">
            <div><b>One-time setup needed for shifts.</b> Run it once in the Supabase SQL Editor, then reload this page.</div>
            <button type="button" className="btn btn-ghost" onClick={() => { void navigator.clipboard.writeText(TEAM_SHIFTS_SQL); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? 'Copied' : 'Copy SQL'}</button>
          </div>
        )}

        <section className="pm-panel sh-panel">
          <ShiftBar people={data?.people ?? []} who={who} onWho={setWho} nav={nav}>
            <button type="button" className="btn btn-ghost" onClick={() => setPreview(true)} disabled={rows.length === 0}><ShiftIcon name="eye" size={15} /> Preview</button>
          </ShiftBar>
          {nav.view === 'week' ? (
            <ShiftGrid rows={rows} days={days} today={today} loading={loading} onCell={data?.shiftsReady ? openCell : undefined} />
          ) : (
            <DayView rows={rows} date={nav.day} today={today} loading={loading} onCell={data?.shiftsReady ? openCell : undefined} onResize={data?.shiftsReady && !busy ? (r, c, i, a, b) => void resizeShift(r, c, i, a, b) : undefined} onRange={data?.shiftsReady && !busy ? (r, c, a, b) => void addRange(r, c, a, b) : undefined} />
          )}
        </section>

        {editing && (
          <div className="sh-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) setEditing(null); }}>
            <div className="sh-modal" role="dialog" aria-modal="true" aria-label="Set the shift">
              <div className="sh-modal-head">
                <Avatar person={editing.person} size={42} />
                <div className="sh-modal-who">
                  <div className="sh-modal-title">{editing.person.full_name}</div>
                  <div className="sh-modal-sub">Week of {shortDate(weekStart)} – {shortDate(weekEnd)}</div>
                </div>
                <button type="button" className="sh-close" onClick={() => setEditing(null)} disabled={busy} aria-label="Close">×</button>
              </div>

              <div className="sh-field">
                <div className="sh-label">Status</div>
                <div className="sh-seg" role="group" aria-label="Kind">
                  <button type="button" className={mode === 'work' ? 'active' : ''} onClick={() => setMode('work')}><i className="dot work" />Working</button>
                  <button type="button" className={mode === 'off' ? 'active' : ''} onClick={() => setMode('off')}><i className="dot off" />Day off</button>
                  <button type="button" className={mode === 'clear' ? 'active' : ''} onClick={() => setMode('clear')}><i className="dot clear" />Clear</button>
                </div>
              </div>

              {mode === 'work' ? (
                <div className="sh-field">
                  <div className="sh-label-row">
                    <div className="sh-label">Shifts in the day</div>
                    {slots.length > 1 && <span className="sh-total-note tabular">Total {previewHours > 0 ? hoursLabel(previewHours) : '—'}</span>}
                  </div>
                  {slots.map((slot, i) => (
                    <div className="sh-timebox" key={i}>
                      <label><span>Start</span><input type="time" value={slot.start} onChange={(e) => setSlot(i, { start: e.target.value })} /></label>
                      <span className="sh-to" aria-hidden="true">→</span>
                      <label><span>End</span><input type="time" value={slot.end} onChange={(e) => setSlot(i, { end: e.target.value })} /></label>
                      <b className="sh-hours tabular">{shiftMinutes(slot.start, slot.end) > 0 ? hoursLabel(shiftMinutes(slot.start, slot.end)) : '—'}</b>
                      {slots.length > 1 && <button type="button" className="sh-remove" onClick={() => removeSlot(i)} aria-label={`Remove shift ${i + 1}`}>×</button>}
                    </div>
                  ))}
                  <button type="button" className="sh-add" onClick={addSlot}>+ Add another shift</button>
                </div>
              ) : (
                <div className="sh-field">
                  <p className="sh-note">{mode === 'off' ? 'Marks these days as a day off for this person.' : 'Takes the shift off these days, so nothing is set.'}</p>
                </div>
              )}

              <div className="sh-field">
                <div className="sh-label-row">
                  <div className="sh-label">Apply to</div>
                  <div className="sh-quick">
                    <button type="button" onClick={() => setPicked(days.slice(0, 5))}>Mon to Fri</button>
                    <button type="button" onClick={() => setPicked(days)}>All week</button>
                    <button type="button" onClick={() => setPicked([editing.date])}>Just this day</button>
                  </div>
                </div>
                <div className="sh-days">
                  {days.map((d, i) => (
                    <button key={d} type="button" className={picked.includes(d) ? 'on' : ''} onClick={() => togglePick(d)} aria-pressed={picked.includes(d)}>
                      <b>{DAY_NAMES[i]}</b>
                      <span>{shortDate(d).replace(/^\D*/, '')}</span>
                    </button>
                  ))}
                </div>
              </div>

              {error && <div className="pm-error">{error}</div>}
              <div className="sh-modal-foot">
                <span className="sh-summary">
                  {picked.length === 0 ? 'Pick at least one day' : mode === 'work' && previewHours > 0 ? `${picked.length} day${picked.length === 1 ? '' : 's'} · ${hoursLabel(previewHours * picked.length)}` : `${picked.length} day${picked.length === 1 ? '' : 's'}`}
                </span>
                <button type="button" className="btn btn-ghost" onClick={() => setEditing(null)} disabled={busy}>Cancel</button>
                <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={busy || picked.length === 0}>{busy ? 'Saving…' : mode === 'clear' ? 'Clear shift' : 'Save shift'}</button>
              </div>
            </div>
          </div>
        )}
        {preview && <ShiftPreview rows={rows} days={days} today={today} onClose={() => setPreview(false)} />}
      </main>
    </>
  );
}
