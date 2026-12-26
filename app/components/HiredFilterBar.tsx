'use client';

// The filter row of the Hired tasks page and of its preview, built like the Team tasks board in /workspace:
// a search box and dropdowns (Person, Project, Status, Priority, Date). Uses the .tfb-* styles from the Tasks page.

import { Dropdown, ICON, Ic } from '@/app/(app)/tasks/TaskFilterBar';
import { PRIORITY_LABEL, type HiredPriority } from '@/lib/hired';

export type HFilter = { q: string; person: string; project: string; status: 'open' | 'done' | 'all'; prio: '' | HiredPriority; due: '' | 'overdue' | 'today' | 'week' | 'none'; aFrom: string; aTo: string; dFrom: string; dTo: string };

const STATUS: { value: HFilter['status']; label: string }[] = [{ value: 'all', label: 'Open and finished' }, { value: 'open', label: 'Open only' }, { value: 'done', label: 'Finished only' }];
const DUE: { value: HFilter['due']; label: string }[] = [{ value: '', label: 'Any due date' }, { value: 'overdue', label: 'Overdue' }, { value: 'today', label: 'Due today' }, { value: 'week', label: 'Due in 7 days' }, { value: 'none', label: 'No due date' }];

function Pick<T extends string>({ icon, label, active, value, options, onPick }: { icon: string; label: string; active: boolean; value: T; options: { value: T; label: string }[]; onPick: (v: T) => void }) {
  return (
    <Dropdown icon={icon} label={label} active={active}>
      {(close) => (
        <ul className="tfb-list">
          {options.map((o) => (
            <li key={o.value}>
              <button type="button" className={value === o.value ? 'on' : ''} onClick={() => { onPick(o.value); close(); }}>
                <span>{o.label}</span>{value === o.value && <Ic d={ICON.check} size={15} />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dropdown>
  );
}

export default function HiredFilterBar({
  value, onChange, people, projects, lockPerson, canClear, onClear, clearLabel = 'Clear',
}: {
  value: HFilter;
  onChange: (patch: Partial<HFilter>) => void;
  people: { id: string; full_name: string }[];
  projects: { id: string; name: string }[];
  lockPerson?: boolean;
  canClear: boolean;
  onClear: () => void;
  clearLabel?: string;
}) {
  const f = value;
  const rangeOn = !!(f.aFrom || f.aTo || f.dFrom || f.dTo);
  const dateOn = !!f.due || rangeOn;
  const dateLabel = f.due ? DUE.find((d) => d.value === f.due)?.label ?? 'Date' : rangeOn ? 'Dates' : 'Date';
  return (
    <div className="tfb hfb" role="search" aria-label="Filter hired tasks">
      <label className="tfb-search">
        <Ic d={ICON.search} size={16} />
        <input type="search" value={f.q} onChange={(e) => onChange({ q: e.target.value })} placeholder="Search tasks or people" aria-label="Search" />
      </label>

      {!lockPerson && (
        <Pick
          icon={ICON.team} label={f.person ? people.find((p) => p.id === f.person)?.full_name.split(' ')[0] ?? 'Person' : 'Person'} active={!!f.person} value={f.person} onPick={(v) => onChange({ person: v })}
          options={[{ value: '', label: 'All people' }, ...people.map((p) => ({ value: p.id, label: p.full_name }))]}
        />
      )}
      <Pick
        icon={ICON.folder} label={f.project ? (f.project === 'none' ? 'No project' : projects.find((p) => p.id === f.project)?.name ?? 'Project') : 'Project'} active={!!f.project} value={f.project} onPick={(v) => onChange({ project: v })}
        options={[{ value: '', label: 'All projects' }, { value: 'none', label: 'No project' }, ...projects.map((p) => ({ value: p.id, label: p.name }))]}
      />
      <Pick
        icon={ICON.circle} label={f.status === 'all' ? 'Status' : STATUS.find((s) => s.value === f.status)?.label ?? 'Status'} active={f.status !== 'all'} value={f.status} onPick={(v) => onChange({ status: v })}
        options={STATUS}
      />
      <Pick
        icon={ICON.flag} label={f.prio ? PRIORITY_LABEL[f.prio] : 'Priority'} active={!!f.prio} value={f.prio} onPick={(v) => onChange({ prio: v })}
        options={[{ value: '' as '' | HiredPriority, label: 'Any priority' }, ...(Object.keys(PRIORITY_LABEL) as HiredPriority[]).map((k) => ({ value: k, label: PRIORITY_LABEL[k] }))]}
      />

      <Dropdown icon={ICON.cal} label={dateLabel} active={dateOn}>
        {(close) => (
          <div className="tfb-datepop">
            <ul className="tfb-list">
              {DUE.map((o) => (
                <li key={o.value || 'any'}>
                  <button type="button" className={f.due === o.value ? 'on' : ''} onClick={() => { onChange({ due: o.value }); close(); }}>
                    <span>{o.label}</span>{f.due === o.value && <Ic d={ICON.check} size={15} />}
                  </button>
                </li>
              ))}
            </ul>
            <div className={`tfb-range${f.dFrom || f.dTo ? ' on' : ''}`}>
              <span>Due between</span>
              <input type="date" value={f.dFrom} max={f.dTo || undefined} aria-label="Due from" onChange={(e) => onChange({ dFrom: e.target.value })} />
              <input type="date" value={f.dTo} min={f.dFrom || undefined} aria-label="Due to" onChange={(e) => onChange({ dTo: e.target.value })} />
            </div>
            <div className={`tfb-range${f.aFrom || f.aTo ? ' on' : ''}`}>
              <span>Assigned between</span>
              <input type="date" value={f.aFrom} max={f.aTo || undefined} aria-label="Assigned from" onChange={(e) => onChange({ aFrom: e.target.value })} />
              <input type="date" value={f.aTo} min={f.aFrom || undefined} aria-label="Assigned to" onChange={(e) => onChange({ aTo: e.target.value })} />
            </div>
            {dateOn && <button type="button" className="tfb-clear" onClick={() => { onChange({ due: '', aFrom: '', aTo: '', dFrom: '', dTo: '' }); close(); }}>Clear date filter</button>}
          </div>
        )}
      </Dropdown>

      {canClear && <button type="button" className="tfb-reset" onClick={onClear}>{clearLabel}</button>}
    </div>
  );
}
