'use client';

// The filter row of the Tasks list, built like the Team tasks board in /workspace: one search box, then Status, Person and
// Date dropdowns, and a coloured bar that sums up the tasks that match. Styles are in tasks.css (.tfb-*).

import { useState, type ReactNode } from 'react';
import { DATE_PRESETS, NO_DATE_FILTER, dateLabel, type DateBy, type DateFilter } from '@/lib/dateFilter';

export const ICON = {
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  filter: '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
  team: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8"/><path d="M18 14.3c2.1.7 3.5 2.6 3.5 5.7"/>',
  cal: '<rect width="18" height="17" x="3" y="5" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',
  chev: '<path d="m6 9 6 6 6-6"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h12l-2 4 2 4H5"/>',
  circle: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
};
export function Ic({ d, size = 16 }: { d: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: d }} />;
}

export function Dropdown({ icon, label, active, children }: { icon: string; label: string; active: boolean; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="tfb-menu">
      <button type="button" className={`tfb-btn${active ? ' on' : ''}`} onClick={() => setOpen((o) => !o)} aria-haspopup="dialog" aria-expanded={open}>
        <Ic d={icon} size={16} />
        <span className="tfb-btn-l">{label}</span>
        {active && <i className="tfb-dot" />}
        <Ic d={ICON.chev} size={13} />
      </button>
      {open && (
        <>
          <button type="button" className="tfb-scrim" aria-label="Close menu" onClick={() => setOpen(false)} />
          <div className="tfb-pop">{children(() => setOpen(false))}</div>
        </>
      )}
    </div>
  );
}

export type StatusPart = { label: string; color: string; n: number };

export default function TaskFilterBar({
  search, onSearch, views, view, onView, people, person, onPerson, date, onDate, parts, onClear, canClear,
}: {
  search: string;
  onSearch: (v: string) => void;
  views: { value: string; label: string }[];
  view: string;
  onView: (v: string) => void;
  people: { value: string; label: string }[] | null; // null hides the Person filter
  person: string;
  onPerson: (v: string) => void;
  date: DateFilter;
  onDate: (f: DateFilter) => void;
  parts: StatusPart[];
  onClear: () => void;
  canClear: boolean;
}) {
  const viewLabel = views.find((v) => v.value === view)?.label ?? 'All Tasks';
  const dateOn = date.key !== 'any';
  const shown = parts.filter((p) => p.n > 0);
  return (
    <div className="tfb">
      <label className="tfb-search">
        <Ic d={ICON.search} size={16} />
        <input type="search" value={search} onChange={(e) => onSearch(e.target.value)} placeholder="Search tasks" aria-label="Search tasks" />
      </label>

      <Dropdown icon={ICON.filter} label={view === 'all' ? 'Filter' : viewLabel} active={view !== 'all'}>
        {(close) => (
          <ul className="tfb-list">
            {views.map((v) => (
              <li key={v.value}>
                <button type="button" className={view === v.value ? 'on' : ''} onClick={() => { onView(v.value); close(); }}>
                  <span>{v.label}</span>{view === v.value && <Ic d={ICON.check} size={15} />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Dropdown>

      {people && (
        <Dropdown icon={ICON.team} label={person === 'all' ? 'Person' : people.find((p) => p.value === person)?.label.replace(/ \(\d+\)$/, '').split(' ')[0] ?? 'Person'} active={person !== 'all'}>
          {(close) => (
            <ul className="tfb-list">
              {people.map((p) => (
                <li key={p.value}>
                  <button type="button" className={person === p.value ? 'on' : ''} onClick={() => { onPerson(p.value); close(); }}>
                    <span>{p.label}</span>{person === p.value && <Ic d={ICON.check} size={15} />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Dropdown>
      )}

      <Dropdown icon={ICON.cal} label={dateLabel(date)} active={dateOn}>
        {(close) => (
          <div className="tfb-datepop">
            <div className="tfb-by" role="tablist" aria-label="Which date">
              {(['due', 'assigned'] as DateBy[]).map((b) => (
                <button type="button" key={b} role="tab" aria-selected={date.by === b} className={date.by === b ? 'on' : ''} onClick={() => onDate({ ...date, by: b })}>{b === 'due' ? 'Due date' : 'Assigned date'}</button>
              ))}
            </div>
            <ul className="tfb-list">
              {DATE_PRESETS.map((o) => (
                <li key={o.value}>
                  <button type="button" className={date.key === o.value ? 'on' : ''} onClick={() => { onDate({ ...date, key: o.value }); close(); }}>
                    <span>{o.label}</span>{date.key === o.value && <Ic d={ICON.check} size={15} />}
                  </button>
                </li>
              ))}
            </ul>
            <div className={`tfb-range${date.key === 'custom' ? ' on' : ''}`}>
              <span>Between</span>
              <input type="date" value={date.from} max={date.to || undefined} aria-label="From" onChange={(e) => onDate({ ...date, key: 'custom', from: e.target.value })} />
              <input type="date" value={date.to} min={date.from || undefined} aria-label="To" onChange={(e) => onDate({ ...date, key: 'custom', to: e.target.value })} />
            </div>
            {dateOn && <button type="button" className="tfb-clear" onClick={() => { onDate(NO_DATE_FILTER); close(); }}>Clear date filter</button>}
          </div>
        )}
      </Dropdown>

      {canClear && <button type="button" className="tfb-reset" onClick={onClear}>Clear</button>}

      <div className="tfb-sbar" role="img" aria-label={shown.map((p) => `${p.label}: ${p.n}`).join(', ') || 'No tasks'}>
        {shown.length === 0 ? <i className="empty" /> : shown.map((p) => <i key={p.label} style={{ flex: p.n, background: p.color }} title={`${p.label}: ${p.n}`} />)}
      </div>
    </div>
  );
}
