'use client';

// The week grid and its top bar, shared by the Shifts page (read only) and the Schedule page under Management (click a cell to edit).
// One row per person, one column per day. Styles: app/(app)/shifts/shifts.css (scoped to .pm-root).

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Avatar from './Avatar';
import { formatDate } from '@/lib/format';
import { hoursLabel, minutesToTime, range12, timelineSegments, type Cell, type Row } from '@/lib/shifts';
import type { ShiftNav } from '@/lib/useShiftNav';
import type { ShiftPerson } from '@/lib/shifts';

const ICONS = {
  prev: '<path d="M15 6l-6 6 6 6"/>',
  next: '<path d="M9 6l6 6-6 6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4"/><path d="M8 3v4"/><path d="M3 10h18"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  users: '<path d="M18 21a8 8 0 0 0-16 0"/><circle cx="10" cy="8" r="5"/><path d="M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3"/>',
};
export function ShiftIcon({ name, size = 16 }: { name: keyof typeof ICONS; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}

export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SHOWN = 2; // task titles shown in a cell before "+ more"
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const shortDate = (iso: string) => formatDate(iso).replace(/,? \d{4}$/, '');
const monthName = (iso: string) => MONTHS[Number(iso.slice(5, 7)) - 1];
// "December - (21 Dec to 27 Dec)"; a week that crosses two months names both: "December / January - (28 Dec to 3 Jan)"
export function weekHeading(from: string, to: string): string {
  const a = monthName(from);
  const b = monthName(to);
  return `${a === b ? a : `${a} / ${b}`} - (${shortDate(from)} to ${shortDate(to)})`;
}

// only a day an admin marked off is a day off; Saturday and Sunday are ordinary days until a shift or a day off is set
const isOff = (c: Cell) => c.kind === 'off';

function ShiftCell({ cell }: { cell: Cell }) {
  const open = cell.tasks.filter((t) => t.status !== 'done');
  const shown = cell.tasks.slice(0, SHOWN);
  const more = cell.tasks.length - shown.length;
  const all = cell.tasks.map((t) => t.title).join('\n');
  if (isOff(cell)) {
    return (
      <div className="sh-off" title={all || undefined}>
        <ShiftIcon name="calendar" size={16} />
        <span>Day off</span>
      </div>
    );
  }
  return (
    <div className={`sh-cell${cell.kind === 'work' ? ' has-shift' : ''}`} title={all || undefined}>
      {cell.kind === 'work' && cell.slots.map((s, i) => <b key={s.start} className={`sh-time tabular c${i % 4}`}>{range12(s.start, s.end)}</b>)}
      {cell.tasks.length === 0 ? (
        cell.kind === 'work' ? <span className="sh-none">No tasks</span> : <span className="sh-empty">—</span>
      ) : (
        <>
          {shown.map((t) => (
            <span key={t.id} className={`sh-task${t.status === 'done' ? ' done' : ''}`}>{t.title}</span>
          ))}
          {more > 0 && <span className="sh-more">+{more} more</span>}
        </>
      )}
      {cell.kind === 'none' && open.length === 0 && cell.tasks.length > 0 && <span className="sh-more">All done</span>}
    </div>
  );
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const weekdayOf = (iso: string) => WEEKDAYS[(new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7];
export const dayHeading = (iso: string) => `${weekdayOf(iso)}, ${formatDate(iso)}`;

// the member filter, the Week / Day switch, the arrows, and room on the right for page buttons
export function ShiftBar({ people, who, onWho, nav, children }: {
  people: ShiftPerson[];
  who: string;
  onWho: (id: string) => void;
  nav: ShiftNav;
  children?: ReactNode;
}) {
  const week = nav.view === 'week';
  return (
    <div className="sh-bar">
      <div className="sh-left">
        <label className="sh-who">
          <ShiftIcon name="users" size={16} />
          <select value={who} onChange={(e) => onWho(e.target.value)} aria-label="Team member">
            <option value="all">All team members</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>{p.full_name}</option>
            ))}
          </select>
        </label>
        <div className="sh-view" role="group" aria-label="View">
          <button type="button" className={week ? 'active' : ''} onClick={() => nav.setView('week')}>Week</button>
          <button type="button" className={!week ? 'active' : ''} onClick={() => nav.setView('day')}>Day</button>
        </div>
      </div>
      <div className="sh-week">
        <button type="button" className="sh-arrow" onClick={() => nav.move(-1)} aria-label={week ? 'Previous week' : 'Previous day'}><ShiftIcon name="prev" size={16} /></button>
        <span>{week ? `${shortDate(nav.weekStart)} – ${formatDate(nav.weekEnd)}` : dayHeading(nav.day)}</span>
        <button type="button" className="sh-arrow" onClick={() => nav.move(1)} aria-label={week ? 'Next week' : 'Next day'}><ShiftIcon name="next" size={16} /></button>
        {!nav.atNow && <button type="button" className="btn btn-ghost sh-now" onClick={nav.now}>{week ? 'This week' : 'Today'}</button>}
      </div>
      {children && <div className="sh-extra">{children}</div>}
    </div>
  );
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`;

// one day on a 24 hour line, like a Gantt chart: a row per person, the shifts as bars, and the day's tasks under the bar
const SNAP = 30; // minutes: a drag lands on half hours

export function DayView({ rows, date, today, loading, onCell, onRange, onResize }: {
  rows: Row[];
  date: string;
  today: string;
  loading: boolean;
  onCell?: (row: Row, cell: Cell) => void;
  onRange?: (row: Row, cell: Cell, from: number, to: number) => void; // Ctrl + drag across the hours makes a shift
  onResize?: (row: Row, cell: Cell, slot: number, from: number, to: number) => void; // stretch a bar by its edges
}) {
  const [size, setSize] = useState<{ id: string; slot: number; from: number; to: number; edge: 'l' | 'r' } | null>(null);
  // a Ctrl + drag in progress: which person, where it started, where it is now (minutes of the day)
  const [drag, setDrag] = useState<{ id: string; from: number; to: number } | null>(null);
  const dragged = useRef(false); // a finished drag must not also count as a click
  const minuteAt = (e: React.PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const raw = ((e.clientX - box.left) / box.width) * 1440;
    return Math.max(0, Math.min(1440, Math.round(raw / SNAP) * SNAP));
  };
  // the red "now" line, on today only; it moves once a minute
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => {
      const d = new Date();
      setNow(d.getHours() * 60 + d.getMinutes());
    };
    tick();
    const id = window.setInterval(tick, 60000);
    return () => window.clearInterval(id);
  }, []);

  const items = rows
    .map((r) => {
      const i = r.cells.findIndex((c) => c.date === date);
      return i < 0 ? null : { row: r, cell: r.cells[i], prev: i > 0 ? r.cells[i - 1] : null };
    })
    .filter((x): x is { row: Row; cell: Cell; prev: Cell | null } => !!x);
  const working = items.filter((x) => x.cell.kind === 'work').length;
  const off = items.filter((x) => x.cell.kind === 'off').length;
  const minutes = items.reduce((sum, x) => sum + x.cell.minutes, 0);
  const taskCount = items.reduce((sum, x) => sum + x.cell.tasks.length, 0);

  return (
    <div className="sd">
      <div className="sd-summary">
        <span><b className="tabular">{working}</b> working</span>
        <span><b className="tabular">{off}</b> day off</span>
        <span><b className="tabular">{hoursLabel(minutes)}</b> scheduled</span>
        <span><b className="tabular">{taskCount}</b> task{taskCount === 1 ? '' : 's'}</span>
        {onRange && <span className="sd-hint">Hold <kbd>Ctrl</kbd> and drag across the hours to add a shift</span>}
      </div>
      <div className="gt-frame">
        <div className="gt-board">
          <div className="gt-head">
            <div className="gt-corner">Team</div>
            <div className="gt-hours">
              {HOURS.map((h) => (
                <span key={h}>{hourLabel(h)}</span>
              ))}
            </div>
          </div>
          {loading && items.length === 0 ? (
            <div className="sh-state">Loading…</div>
          ) : items.length === 0 ? (
            <div className="sh-state">No team members to show.</div>
          ) : (
            items.map(({ row, cell, prev }) => {
              const segs = timelineSegments(cell, prev);
              const first = segs.length > 0 ? segs[0].from : 0;
              const lane = (
                <>
                  {cell.kind === 'off' && <span className="gt-off"><ShiftIcon name="calendar" size={14} /> Day off</span>}
                  {segs.map((g, i) => {
                    const sz = size && size.id === row.person.id && size.slot === g.slot && !g.fromPrev ? size : null;
                    const a = sz ? sz.from : g.from;
                    const b = sz ? sz.to : g.to;
                    const grip = (edge: 'l' | 'r') => (
                      <i
                        className={`gt-grip ${edge}`}
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          e.preventDefault();
                          e.stopPropagation();
                          e.currentTarget.setPointerCapture(e.pointerId);
                          setSize({ id: row.person.id, slot: g.slot, from: g.from, to: g.to, edge });
                        }}
                        onPointerMove={(e) => {
                          if (!sz || sz.edge !== edge) return;
                          const box = (e.currentTarget.closest('.gt-lane') as HTMLElement).getBoundingClientRect();
                          const m = Math.max(0, Math.min(1440, Math.round((((e.clientX - box.left) / box.width) * 1440) / SNAP) * SNAP));
                          setSize(edge === 'l' ? { ...sz, from: Math.min(m, sz.to - SNAP) } : { ...sz, to: Math.max(m, sz.from + SNAP) });
                        }}
                        onPointerUp={() => {
                          if (!sz || sz.edge !== edge) return;
                          setSize(null);
                          dragged.current = true;
                          if (sz.from !== g.from || sz.to !== g.to) onResize?.(row, cell, g.slot, sz.from, sz.to);
                        }}
                        onPointerCancel={() => setSize(null)}
                      />
                    );
                    return (
                    <span
                      key={i}
                      className={`gt-bar${g.toNext ? ' to-next' : ''}${g.fromPrev ? ' from-prev' : ''}${sz ? ' sizing' : ''}`}
                      style={{ left: `${(a / 1440) * 100}%`, width: `${((b - a) / 1440) * 100}%` }}
                      title={g.fromPrev ? `${g.label} (started the day before)` : g.toNext ? `${g.label} (ends the next day)` : g.label}
                    >
                      <b className="tabular">{sz ? range12(minutesToTime(a), minutesToTime(b)) : g.label}</b>
                      {onResize && !g.fromPrev && grip('l')}
                      {onResize && !g.fromPrev && !g.toNext && grip('r')}
                    </span>
                    );
                  })}
                  {drag && drag.id === row.person.id && drag.from !== drag.to && (
                    <span className="gt-bar ghost" style={{ left: `${(Math.min(drag.from, drag.to) / 1440) * 100}%`, width: `${(Math.abs(drag.to - drag.from) / 1440) * 100}%` }}>
                      <b className="tabular">{range12(minutesToTime(Math.min(drag.from, drag.to)), minutesToTime(Math.max(drag.from, drag.to)))}</b>
                    </span>
                  )}
                  {date === today && now !== null && <i className="gt-now" style={{ left: `${(now / 1440) * 100}%` }} aria-hidden="true" />}
                </>
              );
              return (
                <div className={`gt-row${cell.kind === 'off' ? ' off' : ''}`} key={row.person.id}>
                  <div className="gt-person">
                    <Avatar person={row.person} size={34} />
                    <span>
                      <b>{row.person.full_name}</b>
                      <em>{cell.kind === 'work' ? hoursLabel(cell.minutes) : cell.kind === 'off' ? 'Day off' : 'No shift set'}{cell.tasks.length > 0 ? ` · ${cell.tasks.length} task${cell.tasks.length === 1 ? '' : 's'}` : ''}</em>
                    </span>
                  </div>
                  <div className="gt-lane-wrap">
                    {onCell ? (
                      <button
                        type="button"
                        className={`gt-lane gt-lane-hit${drag?.id === row.person.id ? ' dragging' : ''}`}
                        onClick={() => {
                          if (dragged.current) {
                            dragged.current = false;
                            return;
                          }
                          onCell(row, cell);
                        }}
                        onPointerDown={(e) => {
                          if (!onRange || !(e.ctrlKey || e.metaKey) || e.button !== 0) return;
                          e.preventDefault();
                          e.currentTarget.setPointerCapture(e.pointerId);
                          const m = minuteAt(e);
                          setDrag({ id: row.person.id, from: m, to: m });
                        }}
                        onPointerMove={(e) => {
                          if (drag && drag.id === row.person.id) setDrag({ ...drag, to: minuteAt(e) });
                        }}
                        onPointerUp={(e) => {
                          if (!drag || drag.id !== row.person.id) return;
                          const from = Math.min(drag.from, minuteAt(e));
                          const to = Math.max(drag.from, minuteAt(e));
                          setDrag(null);
                          dragged.current = true; // the click that follows is part of the drag
                          if (to - from >= SNAP && onRange) onRange(row, cell, from, to);
                        }}
                        onPointerCancel={() => setDrag(null)}
                        aria-label={`Set the shift of ${row.person.full_name}`}
                      >
                        {lane}
                      </button>
                    ) : (
                      <div className="gt-lane">{lane}</div>
                    )}
                    {cell.tasks.length > 0 && (
                      <ul className="gt-tasks" style={{ marginLeft: `${(Math.min(first, 18 * 60) / 1440) * 100}%` }}>
                        {cell.tasks.map((t) => (
                          <li key={t.id} className={t.status === 'done' ? 'done' : undefined}>{t.title}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

export default function ShiftGrid({ rows, days, today, loading, onCell }: {
  rows: Row[];
  days: string[];
  today: string;
  loading: boolean;
  onCell?: (row: Row, cell: Cell) => void; // given on the Schedule page: the cells become buttons
}) {
  const total = rows.reduce((s, r) => s + r.minutes, 0);
  const dayTotal = days.map((_, i) => rows.reduce((s, r) => s + r.cells[i].minutes, 0));
  return (
    <div className="pm-scroll sh-scroll">
      <table className="sh-table">
        <thead>
          <tr>
            <th className="sh-first sh-heading">{weekHeading(days[0], days[6])}</th>
            {days.map((d, i) => (
              <th key={d} className={d === today ? 'today' : undefined}>{Number(d.slice(8))} {DAY_NAMES[i]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading && rows.length === 0 ? (
            <tr><td colSpan={8} className="sh-state">Loading…</td></tr>
          ) : rows.length === 0 ? (
            <tr><td colSpan={8} className="sh-state">No team members to show.</td></tr>
          ) : (
            rows.map((r) => (
              <tr key={r.person.id}>
                <th className="sh-first sh-person" scope="row">
                  <div className="sh-person-in">
                    <Avatar person={r.person} size={34} />
                    <span>
                      <b>{r.person.full_name}</b>
                      <em>{r.shifts > 0 ? `${hoursLabel(r.minutes)} · ${r.shifts} shift${r.shifts === 1 ? '' : 's'}` : 'No shifts set'}</em>
                    </span>
                  </div>
                </th>
                {r.cells.map((c) => (
                  <td key={c.date} className={`${c.date === today ? 'today' : ''}${isOff(c) ? ' off' : ''}`}>
                    {onCell ? (
                      <button type="button" className="sh-hit" onClick={() => onCell(r, c)} aria-label={`Set the shift of ${r.person.full_name} on ${shortDate(c.date)}`}>
                        <ShiftCell cell={c} />
                      </button>
                    ) : (
                      <ShiftCell cell={c} />
                    )}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
        {rows.length > 0 && (
          <tfoot>
            <tr>
              <th className="sh-first sh-total"><div className="sh-total-in"><span>Total hours</span><b className="tabular">{hoursLabel(total)}</b></div></th>
              {dayTotal.map((m, i) => (
                <td key={days[i]} className="sh-day-total tabular">{hoursLabel(m)}</td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
