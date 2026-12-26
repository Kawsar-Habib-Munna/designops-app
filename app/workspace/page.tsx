'use client';

// /workspace: the simple dashboard for team members and hired people. Only their own tasks and the projects those tasks
// belong to. No budgets, clients, payments or other people's work. The one thing they can do is tick a task (or one of its
// steps) done or not done. See sql/workspace.sql for how hired logins are kept apart from team accounts.
//
// Look: monday.com. Top navigation, a "Main table | Kanban" board with a Search / Filter / Sort toolbar, solid-colour
// status and priority labels, white Kanban cards with small chips, and a detail panel that slides in from the right.
import { driveThumbnailUrl } from '@/lib/driveUpload';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import './workspace.css';
import { supabase } from '@/lib/supabaseClient';
import { useSession } from '@/lib/useSession';
import {
  fetchWorkspace, fetchTeamTasks, setCheckDone, setTaskDone, setTaskStatus, checksProgress, PRIORITY_LABEL, STATUS_LABEL,
  type WsCheck, type WsData, type WsStatus, type WsTask,
} from '@/lib/workspace';

type View = { kind: 'home' } | { kind: 'tasks' } | { kind: 'projects' } | { kind: 'project'; id: string } | { kind: 'team' };
type GroupKey = 'overdue' | 'today' | 'week' | 'later' | 'none' | 'done';
type HomeTab = 'upcoming' | 'overdue' | 'done';
type Mode = 'table' | 'kanban' | 'gantt';
type StatusFilter = 'all' | 'overdue' | WsStatus;
type SortKey = 'due' | 'priority' | 'name';

const GROUPS: { key: GroupKey; label: string; color: string }[] = [
  { key: 'overdue', label: 'Overdue', color: '#e2445c' },
  { key: 'today', label: 'Today', color: '#0073ea' },
  { key: 'week', label: 'Next 7 days', color: '#a25ddc' },
  { key: 'later', label: 'Later', color: '#579bfc' },
  { key: 'none', label: 'No due date', color: '#9699a6' },
  { key: 'done', label: 'Completed', color: '#33d391' },
];
// the Kanban lanes and the status colours (monday's pastel set)
const LANES: { key: WsStatus; color: string }[] = [
  { key: 'todo', color: '#787d96' },
  { key: 'in_progress', color: '#fdbc64' },
  { key: 'review', color: '#a25ddc' },
  { key: 'done', color: '#33d391' },
];
const laneColor = (s: WsStatus) => LANES.find((l) => l.key === s)?.color ?? '#787d96';
const PROJECT_COLORS = ['#0073ea', '#a25ddc', '#33d391', '#fdbc64', '#e2445c', '#037f4c', '#579bfc', '#ff642e'];
const projectColor = (id: string) => {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PROJECT_COLORS[h % PROJECT_COLORS.length];
};
const PRIO_RANK = { urgent: 0, high: 1, normal: 2, low: 3 } as const;
const PRIO_COLOR = { urgent: '#e2445c', high: '#401694', normal: '#5559df', low: '#579bfc' } as const;

// today in the person's own timezone (todayISO() in lib/format is UTC and can be a day off)
function localISO(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function shiftISO(iso: string, days: number) {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return localISO(d);
}
// the Date filter: which day field to look at, and a ready-made range (or the person's own from/to)
type DateBy = 'due' | 'assigned';
type DateKey = 'any' | 'today' | 'tomorrow' | 'week' | 'next7' | 'month' | 'none' | 'custom';
type DateFilter = { by: DateBy; key: DateKey; from: string; to: string };
const NO_DATE_FILTER: DateFilter = { by: 'due', key: 'any', from: '', to: '' };
const DATE_PRESETS: { value: DateKey; label: string }[] = [
  { value: 'any', label: 'Any date' }, { value: 'today', label: 'Today' }, { value: 'tomorrow', label: 'Tomorrow' }, { value: 'week', label: 'This week' },
  { value: 'next7', label: 'Next 7 days' }, { value: 'month', label: 'This month' }, { value: 'none', label: 'No date' },
];
function dateRange(f: DateFilter, today: string): [string, string] | null {
  if (f.key === 'today') return [today, today];
  if (f.key === 'tomorrow') return [shiftISO(today, 1), shiftISO(today, 1)];
  if (f.key === 'next7') return [today, shiftISO(today, 6)];
  if (f.key === 'week') {
    const dow = (new Date(today + 'T00:00:00').getDay() + 6) % 7; // Monday = 0
    return [shiftISO(today, -dow), shiftISO(today, 6 - dow)];
  }
  if (f.key === 'month') {
    const d = new Date(today + 'T00:00:00');
    return [localISO(new Date(d.getFullYear(), d.getMonth(), 1)), localISO(new Date(d.getFullYear(), d.getMonth() + 1, 0))];
  }
  if (f.key === 'custom') return [f.from, f.to];
  return null;
}
function dateMatches(t: WsTask, f: DateFilter, today: string): boolean {
  if (f.key === 'any') return true;
  const d = f.by === 'due' ? t.dueDate : t.assignedDate;
  if (f.key === 'none') return !d;
  const r = dateRange(f, today);
  if (!r || !d) return !d ? false : true;
  return (!r[0] || d >= r[0]) && (!r[1] || d <= r[1]);
}
function dateLabel(f: DateFilter): string {
  if (f.key === 'any') return 'Date';
  const base = f.key === 'custom' ? [f.from && niceDate(f.from), f.to && niceDate(f.to)].filter(Boolean).join(' – ') || 'Custom' : DATE_PRESETS.find((p) => p.value === f.key)?.label ?? 'Date';
  return f.by === 'assigned' ? `Assigned: ${base}` : base;
}

function niceDate(iso: string) {
  return new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
// a day in words: Today, Tomorrow, Yesterday, otherwise "28 Dec"
function dayLabel(iso: string | null, today: string): string {
  if (!iso) return '—';
  if (iso === today) return 'Today';
  if (iso === shiftISO(today, 1)) return 'Tomorrow';
  if (iso === shiftISO(today, -1)) return 'Yesterday';
  return niceDate(iso);
}
function fullDate(iso: string) {
  return new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}
// "3 days overdue", "Due today", "In 5 days"
function dueHint(task: WsTask, today: string): string {
  if (!task.dueDate) return '';
  if (task.status === 'done') return 'Completed';
  const n = Math.round((new Date(task.dueDate + 'T00:00:00').getTime() - new Date(today + 'T00:00:00').getTime()) / 86400000);
  if (n < 0) return `${-n} ${-n === 1 ? 'day' : 'days'} overdue`;
  if (n === 0) return 'Due today';
  if (n === 1) return 'Due tomorrow';
  return `In ${n} days`;
}
function dueLabel(task: WsTask, today: string): { text: string; tone: '' | 'late' | 'soon' } {
  if (!task.dueDate) return { text: '—', tone: '' };
  if (task.status === 'done') return { text: niceDate(task.dueDate), tone: '' };
  if (task.dueDate < today) return { text: dayLabel(task.dueDate, today), tone: 'late' };
  if (task.dueDate === today) return { text: 'Today', tone: 'soon' };
  if (task.dueDate === shiftISO(today, 1)) return { text: 'Tomorrow', tone: '' };
  return { text: niceDate(task.dueDate), tone: '' };
}
function groupOf(t: WsTask, today: string): GroupKey {
  if (t.status === 'done') return 'done';
  if (!t.dueDate) return t.assignedDate === today ? 'today' : 'none';
  if (t.dueDate < today) return 'overdue';
  if (t.dueDate === today) return 'today';
  return t.dueDate <= shiftISO(today, 7) ? 'week' : 'later';
}
function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}
function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';
}

// thin outline icons, like monday's
// a round profile picture, or the person's initials on their colour when there is no picture
function Face({ name, color, url, small }: { name: string; color: string | null; url: string | null; small?: boolean }) {
  const [failed, setFailed] = useState(false);
  const cls = `ws-avatar${small ? ' sm' : ''}`;
  if (url && !failed) {
    return (
      <span className={cls} aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={driveThumbnailUrl(url)} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      </span>
    );
  }
  return <span className={cls} style={color ? { background: color } : undefined} aria-hidden="true">{initials(name)}</span>;
}

function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: d }} />;
}
const I = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  team: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8"/><path d="M18 14.3c2.1.7 3.5 2.6 3.5 5.7"/>',
  tasks: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  grid: '<rect width="7" height="7" x="3" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="3" rx="1.5"/><rect width="7" height="7" x="3" y="14" rx="1.5"/><rect width="7" height="7" x="14" y="14" rx="1.5"/>',
  chev: '<path d="m6 9 6 6 6-6"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  cal: '<rect width="18" height="17" x="3" y="5" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',
  filter: '<path d="M3 5h18l-7 8.5V20l-4-2v-4.5L3 5Z"/>',
  sort: '<path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/>',
  steps: '<rect width="7" height="7" x="3" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="14" rx="1.5"/><path d="M6.5 10v6a2 2 0 0 0 2 2H14"/>',
  table: '<rect width="18" height="16" x="3" y="4" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h12l-2.5 4L17 12H5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  gantt: '<rect width="9" height="4" x="3" y="4" rx="1.5"/><rect width="13" height="4" x="8" y="10" rx="1.5"/><rect width="9" height="4" x="5" y="16" rx="1.5"/>',
  kanban: '<rect width="5" height="18" x="3" y="3" rx="1.5"/><rect width="5" height="12" x="10" y="3" rx="1.5"/><rect width="4" height="8" x="17" y="3" rx="1.5"/>',
};

export default function WorkspacePage() {
  const router = useRouter();
  const { user, loading: sessionLoading } = useSession();
  const [data, setData] = useState<WsData | null>(null);
  const [view, setView] = useState<View>({ kind: 'home' });
  const [homeTab, setHomeTab] = useState<HomeTab>('upcoming');
  const [mode, setMode] = useState<Mode>('table');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [dragId, setDragId] = useState<string | null>(null);
  const [overLane, setOverLane] = useState<WsStatus | null>(null);
  const [homeQuery, setHomeQuery] = useState('');
  const [homeProject, setHomeProject] = useState('all');
  const [sortBy, setSortBy] = useState<SortKey>('due');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<GroupKey>>(new Set(['done']));
  const [error, setError] = useState<string | null>(null);
  const [team, setTeam] = useState<Awaited<ReturnType<typeof fetchTeamTasks>> | null>(null);
  const [teamPick, setTeamPick] = useState('all');
  const [dateF, setDateF] = useState<DateFilter>(NO_DATE_FILTER);

  const metaName = (user?.user_metadata as { full_name?: string } | undefined)?.full_name ?? '';

  const load = useCallback(async () => {
    if (!user) return;
    setData(await fetchWorkspace(user.id, metaName));
  }, [user, metaName]);

  useEffect(() => {
    if (!user) return;
    let off = false;
    fetchWorkspace(user.id, metaName).then((d) => {
      if (!off) setData(d);
    });
    return () => {
      off = true;
    };
  }, [user, metaName]);

  // admins: load everyone's tasks the first time the Team page opens
  const isAdmin = !!data?.person?.isAdmin;
  const onTeam = view.kind === 'team';
  useEffect(() => {
    if (!isAdmin || !onTeam || team) return;
    let off = false;
    fetchTeamTasks().then((d) => {
      if (!off) setTeam(d);
    });
    return () => {
      off = true;
    };
  }, [isAdmin, onTeam, team]);

  // signed out (or signing out): go to the workspace login page
  useEffect(() => {
    if (!sessionLoading && !user) router.replace('/workspace/sign-in');
  }, [sessionLoading, user, router]);

  // Esc closes the detail panel
  useEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId]);

  const today = localISO();
  const tasks = useMemo(() => data?.tasks ?? [], [data]);
  const readOnly = view.kind === 'team'; // the admin Team page only looks, it never changes anything
  const selected = (readOnly ? team?.tasks ?? [] : tasks).find((t) => t.id === selectedId) ?? null;

  function patchTask(id: string, fn: (t: WsTask) => WsTask) {
    setData((prev) => (prev ? { ...prev, tasks: prev.tasks.map((t) => (t.id === id ? fn(t) : t)) } : prev));
  }
  async function toggleDone(task: WsTask) {
    if (readOnly) return;
    const done = task.status !== 'done';
    setError(null);
    patchTask(task.id, (t) => ({ ...t, status: done ? 'done' : 'todo', checks: done ? t.checks.map((c) => ({ ...c, done: true })) : t.checks }));
    const err = await setTaskDone(task, done);
    if (err) {
      setError(err);
      await load();
    }
  }
  // move a task to another status (dragging a card to a lane, or picking a status from a menu)
  async function moveTask(task: WsTask, status: WsStatus) {
    if (readOnly) return;
    if (task.status === status) return;
    setError(null);
    patchTask(task.id, (t) => ({ ...t, status, checks: status === 'done' ? t.checks.map((c) => ({ ...c, done: true })) : t.checks }));
    const err = await setTaskStatus(task, status);
    if (err) {
      setError(err);
      await load();
    }
  }
  async function toggleCheck(task: WsTask, check: WsCheck) {
    if (readOnly) return;
    const done = !check.done;
    setError(null);
    patchTask(task.id, (t) => ({ ...t, checks: t.checks.map((c) => (c.key === check.key ? { ...c, done } : c)) }));
    const err = await setCheckDone(task, check, done);
    if (err) {
      setError(err);
      await load();
    }
  }
  function go(v: View) {
    setView(v);
    setSelectedId(null);
    setQuery('');
  }
  // the search pill in the top bar works from anywhere: typing takes you to the task board
  function globalSearch(v: string) {
    setQuery(v);
    if (v && (view.kind === 'home' || view.kind === 'projects')) setView({ kind: 'tasks' });
  }
  function toggleGroup(k: GroupKey) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  }

  if (sessionLoading) return null;
  if (!user) return null;

  const person = data?.person;
  // everyone can use every status
  const allowed: WsStatus[] = LANES.map((l) => l.key);
  const name = person?.name || metaName || 'there';
  const open = tasks.filter((t) => t.status !== 'done');
  const done = tasks.filter((t) => t.status === 'done');
  const rank = (t: WsTask) => GROUPS.findIndex((g) => g.key === groupOf(t, today));
  const byUrgency = (a: WsTask, b: WsTask) => rank(a) - rank(b) || (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9') || a.title.localeCompare(b.title);
  const sorter =
    sortBy === 'priority' ? (a: WsTask, b: WsTask) => PRIO_RANK[a.priority] - PRIO_RANK[b.priority] || byUrgency(a, b)
    : sortBy === 'name' ? (a: WsTask, b: WsTask) => a.title.localeCompare(b.title)
    : byUrgency;

  const groupProjects = (list: WsTask[]) => {
    const map = new Map<string, { id: string; name: string; tasks: WsTask[] }>();
    for (const t of list) {
      const key = t.projectId ?? 'none';
      const entry = map.get(key) ?? { id: key, name: t.projectName ?? 'No project', tasks: [] };
      entry.tasks.push(t);
      map.set(key, entry);
    }
    return [...map.values()].sort((a, b) => (a.id === 'none' ? 1 : b.id === 'none' ? -1 : a.name.localeCompare(b.name)));
  };
  const projects = groupProjects(tasks);
  const stats = (list: WsTask[]) => {
    const d = list.filter((t) => t.status === 'done').length;
    return { done: d, total: list.length, pct: list.length === 0 ? 0 : Math.round((d / list.length) * 100) };
  };

  const navItems: { v: View; label: string; icon: string; count?: number }[] = [
    { v: { kind: 'home' }, label: 'Home', icon: I.home },
    { v: { kind: 'tasks' }, label: 'My tasks', icon: I.tasks, count: open.length },
    { v: { kind: 'projects' }, label: 'Projects', icon: I.grid },
    ...(isAdmin ? [{ v: { kind: 'team' } as View, label: 'Team', icon: I.team }] : []),
  ];
  const isOn = (v: View) => v.kind === view.kind || (v.kind === 'projects' && view.kind === 'project');

  // ---------------------------------------------------------------- the board (My tasks and each project)
  const table = (list: WsTask[], showProject: boolean) => (
    <div className="ws-groups">
      {GROUPS.map((g) => {
        const items = list.filter((t) => groupOf(t, today) === g.key).sort(sorter);
        if (items.length === 0) return null;
        const shut = collapsed.has(g.key) && !query.trim() && statusFilter === 'all';
        return (
          <section className="ws-group" key={g.key} style={{ ['--g' as string]: g.color }}>
            <button type="button" className="ws-group-h" onClick={() => toggleGroup(g.key)} aria-expanded={!shut}>
              <span className={`ws-group-chev${shut ? ' shut' : ''}`}><Icon d={I.chev} size={16} /></span>
              <b>{g.label}</b>
              <span className="ws-group-n">{items.length} {items.length === 1 ? 'task' : 'tasks'}</span>
            </button>
            {!shut && (
              <div className="ws-table" role="table">
                <div className={`ws-tr ws-th${showProject ? '' : ' no-proj'}`} role="row">
                  <span role="columnheader">Task</span>
                  {showProject && <span role="columnheader" className="ws-col-proj">Project</span>}
                  <span role="columnheader">Priority</span>
                  <span role="columnheader">Status</span>
                  <span role="columnheader" className="ws-col-asg">Assigned</span>
                  <span role="columnheader">Due date</span>
                  <span role="columnheader" className="ws-col-steps">Steps</span>
                </div>
                {items.map((t) => (
                  <TaskRow key={t.id} task={t} today={today} showProject={showProject} active={selectedId === t.id} allowed={allowed} onStatus={(st) => void moveTask(t, st)} onOpen={() => setSelectedId(t.id)} onToggle={() => void toggleDone(t)} />
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );

  const kanban = (list: WsTask[], showProject: boolean) => (
    <div className="ws-kanban">
      {LANES.filter((l) => allowed.includes(l.key)).map((l) => {
        const items = list.filter((t) => t.status === l.key).sort(sorter);
        return (
          <section
            className={`ws-lane${overLane === l.key ? ' over' : ''}`} key={l.key} style={{ ['--lc' as string]: l.color }}
            onDragOver={(e) => { if (dragId) { e.preventDefault(); setOverLane(l.key); } }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOverLane(null); }}
            onDrop={(e) => {
              e.preventDefault();
              const task = tasks.find((t) => t.id === (e.dataTransfer.getData('text/plain') || dragId));
              setOverLane(null);
              setDragId(null);
              if (task) void moveTask(task, l.key);
            }}
          >
            <header className="ws-lane-h"><b>{STATUS_LABEL[l.key]}</b><span>{items.length}</span></header>
            <div className="ws-lane-body">
              {items.length === 0 ? <p className="ws-lane-empty">No tasks</p> : items.map((t) => (
                <KCard
                  key={t.id} task={t} today={today} showProject={showProject} active={selectedId === t.id} dragging={dragId === t.id} allowed={allowed}
                  onStatus={(st) => void moveTask(t, st)} onOpen={() => setSelectedId(t.id)} onToggle={() => void toggleDone(t)}
                  onDragStart={(e) => { e.dataTransfer.setData('text/plain', t.id); e.dataTransfer.effectAllowed = 'move'; setDragId(t.id); }}
                  onDragEnd={() => { setDragId(null); setOverLane(null); }}
                />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );

  // admin Team page: one filter entry per person (hired people included), with how many tasks they have
  const teamPeople = (team?.members ?? [])
    .map((m) => ({ m, n: (team?.tasks ?? []).filter((t) => t.assignee?.key === m.key).length }))
    .filter((x) => x.n > 0)
    .sort((x, y) => y.n - x.n || x.m.name.localeCompare(y.m.name));

  const board = (list: WsTask[], showProject: boolean) => {
    const q = query.trim().toLowerCase();
    const shown = list
      .filter((t) => (statusFilter === 'all' ? true : statusFilter === 'overdue' ? t.status !== 'done' && !!t.dueDate && t.dueDate < today : t.status === statusFilter))
      .filter((t) => dateMatches(t, dateF, today))
      .filter((t) => !q || `${t.title} ${t.projectName ?? ''} ${t.assignee?.name ?? ''}`.toLowerCase().includes(q));
    const counts = LANES.map((l) => ({ ...l, n: shown.filter((t) => t.status === l.key).length })).filter((l) => l.n > 0);
    return (
      <>
        <div className="ws-bhead">
        <div className="ws-btabs" role="tablist" aria-label="Board view">
          <button type="button" role="tab" aria-selected={mode === 'table'} className={mode === 'table' ? 'on' : ''} onClick={() => setMode('table')}><Icon d={I.table} size={16} />Main table</button>
          <button type="button" role="tab" aria-selected={mode === 'kanban'} className={mode === 'kanban' ? 'on' : ''} onClick={() => setMode('kanban')}><Icon d={I.kanban} size={16} />Kanban</button>
          <button type="button" role="tab" aria-selected={mode === 'gantt'} className={mode === 'gantt' ? 'on' : ''} onClick={() => setMode('gantt')}><Icon d={I.gantt} size={16} />Gantt</button>
        </div>
        <div className="ws-toolbar">
          <label className="ws-tsearch"><Icon d={I.search} size={17} /><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Search tasks" /></label>
          <Menu
            icon={I.filter} label="Filter" active={statusFilter !== 'all'} value={statusFilter} onPick={setStatusFilter}
            options={[{ value: 'all', label: 'All tasks' }, { value: 'overdue', label: 'Overdue' }, ...LANES.map((l) => ({ value: l.key as StatusFilter, label: STATUS_LABEL[l.key] }))]}
          />
          {readOnly && (
            <Menu
              icon={I.team} label={teamPick === 'all' ? 'Person' : teamPeople.find((x) => x.m.key === teamPick)?.m.name.split(' ')[0] ?? 'Person'} active={teamPick !== 'all'} value={teamPick} onPick={setTeamPick}
              options={[{ value: 'all', label: `Everyone (${team?.tasks.length ?? 0})` }, ...teamPeople.map((x) => ({ value: x.m.key, label: `${x.m.name}${x.m.hired ? ' (hired)' : ''} (${x.n})` }))]}
            />
          )}
          <DateMenu value={dateF} onChange={setDateF} />
          <Menu
            icon={I.sort} label="Sort" active={sortBy !== 'due'} value={sortBy} onPick={setSortBy}
            options={[{ value: 'due', label: 'Due date' }, { value: 'priority', label: 'Priority' }, { value: 'name', label: 'Name' }]}
          />
          <div className="ws-sbar" role="img" aria-label={counts.map((c) => `${STATUS_LABEL[c.key]}: ${c.n}`).join(', ') || 'No tasks'}>
            {counts.length === 0 ? <i className="empty" /> : counts.map((c) => <i key={c.key} style={{ flex: c.n, background: c.color }} title={`${STATUS_LABEL[c.key]}: ${c.n}`} />)}
          </div>
        </div>
        </div>
        {shown.length === 0 ? (
          <div className="ws-card ws-empty"><p>{list.length === 0 ? 'No tasks here yet.' : 'No tasks match your search or filter.'}</p></div>
        ) : mode === 'table' ? table(shown, showProject) : mode === 'kanban' ? kanban(shown, showProject) : (
          <Gantt list={shown} today={today} selectedId={selectedId} onOpen={setSelectedId} onToggle={(t) => void toggleDone(t)} />
        )}
      </>
    );
  };

  // ---- Home (the reporting dashboard): the same tasks, narrowed by the filter row at the top
  const hq = homeQuery.trim().toLowerCase();
  const homeTasks = tasks.filter(
    (t) => (homeProject === 'all' || (homeProject === 'none' ? !t.projectId : t.projectId === homeProject)) && (!hq || `${t.title} ${t.projectName ?? ''}`.toLowerCase().includes(hq)),
  );
  const hOpen = homeTasks.filter((t) => t.status !== 'done');
  const hDone = homeTasks.filter((t) => t.status === 'done');
  const hOverdue = hOpen.filter((t) => t.dueDate && t.dueDate < today);
  const hProgress = hOpen.filter((t) => t.status === 'in_progress');
  const hProjects = groupProjects(homeTasks);
  const pieParts = LANES.map((l) => ({ ...l, n: homeTasks.filter((t) => t.status === l.key).length })).filter((p) => p.n > 0);
  const pieCss = (() => {
    if (pieParts.length === 0) return '#eceef5';
    let acc = 0;
    const stops = pieParts.map((p) => {
      const from = (acc / homeTasks.length) * 360;
      acc += p.n;
      return `${p.color} ${from}deg ${(acc / homeTasks.length) * 360}deg`;
    });
    return `conic-gradient(${stops.join(', ')})`;
  })();
  const dueBucket = (t: WsTask) => (!t.dueDate ? 'none' : t.dueDate < today ? 'overdue' : t.dueDate === today ? 'today' : t.dueDate <= shiftISO(today, 7) ? 'week' : 'later');
  const buckets = ([['overdue', 'Overdue'], ['today', 'Today'], ['week', 'Next 7 days'], ['later', 'Later'], ['none', 'No date']] as const).map(([key, label]) => {
    const segs = LANES.map((l) => ({ key: l.key, color: l.color, n: homeTasks.filter((t) => dueBucket(t) === key && t.status === l.key).length })).filter((s) => s.n > 0);
    return { key, label, segs, total: segs.reduce((a, s) => a + s.n, 0) };
  });
  const tickMax = Math.max(4, Math.ceil(Math.max(0, ...buckets.map((b) => b.total)) / 4) * 4);
  const homeList = homeTab === 'upcoming' ? hOpen.filter((t) => groupOf(t, today) !== 'overdue').sort(byUrgency) : homeTab === 'overdue' ? [...hOverdue].sort(byUrgency) : hDone;

  return (
    <div className={`ws-root${readOnly ? ' ws-ro' : ''}`}>
      <header className="ws-top">
        <div className="ws-top-in">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="ws-mlogo" src="/nav-logo-mark.svg" alt="Flow53" />
          <label className="ws-gsearch"><Icon d={I.search} size={17} /><input type="search" value={query} onChange={(e) => globalSearch(e.target.value)} placeholder="Search for anything…" aria-label="Search tasks" /></label>
          <div className="ws-me">
            <Face name={name} color={person?.color ?? null} url={person?.avatarUrl ?? null} />
            <span className="ws-me-name"><b>{name}</b><small>{person?.role || 'Designer'}</small></span>
            <button type="button" className="ws-icon-btn" onClick={() => void supabase.auth.signOut()} title="Sign out" aria-label="Sign out"><Icon d={I.out} size={17} /></button>
          </div>
        </div>
      </header>

      <div className="ws-body">
      <aside className="ws-rail">
        <nav className="ws-rail-nav" aria-label="Workspace">
          {navItems.map((n) => (
            <button key={n.label} type="button" className={isOn(n.v) ? 'on' : ''} aria-current={isOn(n.v) ? 'page' : undefined} onClick={() => go(n.v)}>
              <span className="ws-rail-ic"><Icon d={n.icon} size={22} />{n.count !== undefined && n.count > 0 && <em>{n.count}</em>}</span>
              <span className="ws-rail-lb">{n.label}</span>
            </button>
          ))}
        </nav>
        {person?.kind === 'team' && <Link className="ws-rail-foot" href="/dashboard">Full app</Link>}
      </aside>

      <div className={`ws-content${view.kind === 'home' ? ' dash' : ''}`}>
        <main className={`ws-main${view.kind === 'home' && data && !data.problem ? ' dash' : ''}`}>
          {error && <div className="ws-alert" role="alert">{error}<button type="button" onClick={() => setError(null)} aria-label="Dismiss">×</button></div>}

          {!data ? (
            <p className="ws-muted">Loading your tasks…</p>
          ) : data.problem === 'setup' ? (
            <div className="ws-card ws-empty"><h2>Your account is not ready yet</h2><p>Ask your admin to finish the setup for your login, then reload this page.</p></div>
          ) : data.problem ? (
            <div className="ws-card ws-empty"><h2>Could not load your tasks</h2><p>{data.message ?? 'Something went wrong.'}</p><button type="button" className="ws-btn" onClick={() => void load()}>Try again</button></div>
          ) : (
            <>
              {view.kind === 'home' && (
                <>
                  <div className="ws-dash-head">
                    <small>{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</small>
                    <h1>{greeting()}, {name.split(' ')[0]}</h1>
                  </div>
                  <div className="ws-dash-bar">
                    <input className="ws-dash-in" type="search" value={homeQuery} onChange={(e) => setHomeQuery(e.target.value)} placeholder="Type to filter" aria-label="Filter tasks" />
                    <Menu
                      icon={I.grid} label={homeProject === 'all' ? 'All projects' : projects.find((p) => p.id === homeProject)?.name ?? 'Project'} active={homeProject !== 'all'} value={homeProject} onPick={setHomeProject}
                      options={[{ value: 'all', label: 'All projects' }, ...projects.map((p) => ({ value: p.id, label: p.name }))]}
                    />
                    {(homeProject !== 'all' || homeQuery) && <button type="button" className="ws-reset" onClick={() => { setHomeProject('all'); setHomeQuery(''); }}>Reset</button>}
                  </div>

                  <div className="ws-dash-body">
                    <div className="ws-nums">
                      {([['All tasks', homeTasks.length], ['Working on it', hProgress.length], ['Overdue', hOverdue.length], ['Done', hDone.length]] as const).map(([t, n]) => (
                        <section className="ws-wcard ws-num" key={t}><header><h2>{t}</h2></header><div className="ws-num-v">{n}</div></section>
                      ))}
                    </div>

                    <div className="ws-charts">
                      <section className="ws-wcard">
                        <header><h2>Tasks by status</h2></header>
                        <div className="ws-pie-wrap">
                          <div className="ws-pie" style={{ background: pieCss }} role="img" aria-label={pieParts.map((p) => `${STATUS_LABEL[p.key]} ${p.n}`).join(', ') || 'No tasks'} />
                          <ul className="ws-legend">
                            {pieParts.length === 0 ? <li className="ws-faint">No tasks</li> : pieParts.map((p) => (
                              <li key={p.key}><i style={{ background: p.color }} /><span>{STATUS_LABEL[p.key]}</span><b>{Math.round((p.n / homeTasks.length) * 100)}%</b></li>
                            ))}
                          </ul>
                        </div>
                      </section>
                      <section className="ws-wcard">
                        <header><h2>Tasks by due date</h2></header>
                        <div className="ws-bchart">
                          <div className="ws-yaxis" aria-hidden="true">{[4, 3, 2, 1, 0].map((i) => <span key={i}>{(tickMax / 4) * i}</span>)}</div>
                          <div className="ws-plot">
                            {[0, 1, 2, 3, 4].map((i) => <i className="ws-grid-line" key={i} style={{ bottom: `${i * 25}%` }} />)}
                            <div className="ws-bars">
                              {buckets.map((b) => (
                                <div className="ws-bcol" key={b.key} title={b.segs.map((s) => `${STATUS_LABEL[s.key]}: ${s.n}`).join(', ') || 'No tasks'}>
                                  {b.total > 0 && <b className="ws-btotal">{b.total}</b>}
                                  <div className="ws-stack" style={{ height: `${(b.total / tickMax) * 100}%` }}>
                                    {b.segs.map((s) => <span key={s.key} style={{ flex: s.n, background: s.color }}>{s.n}</span>)}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                          <div className="ws-xaxis" aria-hidden="true">{buckets.map((b) => <span key={b.key}>{b.label}</span>)}</div>
                        </div>
                      </section>
                    </div>

                    <div className="ws-home">
                      <section className="ws-wcard ws-widget ws-wide">
                        <header><h2>My tasks</h2><button type="button" className="ws-linkbtn" onClick={() => go({ kind: 'tasks' })}>See all</button></header>
                        <div className="ws-wbody">
                          <div className="ws-tabs2" role="tablist">
                            {([['upcoming', 'Upcoming'], ['overdue', `Overdue${hOverdue.length ? ` (${hOverdue.length})` : ''}`], ['done', 'Completed']] as const).map(([k, l]) => (
                              <button key={k} type="button" role="tab" aria-selected={homeTab === k} className={homeTab === k ? 'on' : ''} onClick={() => setHomeTab(k)}>{l}</button>
                            ))}
                          </div>
                          {homeList.length === 0 ? <p className="ws-none">{homeTab === 'overdue' ? 'Nothing is overdue.' : homeTab === 'done' ? 'Nothing completed yet.' : 'You are all caught up.'}</p> : (
                            <div className="ws-ctable">
                              <div className="ws-ctr ws-cth" aria-hidden="true"><span /><span>Task</span><span className="ws-c-proj">Project</span><span className="ws-c-st">Status</span><span className="ws-c-asg">Assigned</span><span>Due date</span><span className="ws-c-steps">Steps</span></div>
                              <ul className="ws-compact">
                                {homeList.slice(0, 7).map((t) => {
                                  const due = dueLabel(t, today);
                                  return (
                                    <li className="ws-ctr" key={t.id} style={{ ['--rc' as string]: GROUPS.find((g) => g.key === groupOf(t, today))?.color }}>
                                      <button type="button" className={`ws-check${t.status === 'done' ? ' on' : ''}`} onClick={() => void toggleDone(t)} aria-pressed={t.status === 'done'} aria-label={t.status === 'done' ? `Mark "${t.title}" as not done` : `Mark "${t.title}" as done`}>{t.status === 'done' && <Icon d={I.check} size={12} />}</button>
                                      <button type="button" className="ws-compact-title" onClick={() => setSelectedId(t.id)}>{t.title}</button>
                                      <span className="ws-c-proj">{t.projectName ? <span className="ws-chip" style={{ ['--c' as string]: projectColor(t.projectId ?? t.projectName) }}>{t.projectName}</span> : <span className="ws-faint">—</span>}</span>
                                      <span className="ws-c-st"><StatusPick status={t.status} allowed={allowed} variant="cell" onPick={(st) => void moveTask(t, st)} /></span>
                                      <span className="ws-c-asg ws-date">{dayLabel(t.assignedDate, today)}</span>
                                      <span className={`ws-due ${due.tone}`}>{due.text}</span>
                                      <span className="ws-c-steps">{t.checks.length > 0 ? <span className="ws-steps-mini"><i style={{ width: `${checksProgress(t.checks)}%` }} /><b>{t.checks.filter((c) => c.done).length}/{t.checks.length}</b></span> : <span className="ws-faint">—</span>}</span>
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                          )}
                        </div>
                      </section>
                      <section className="ws-wcard ws-widget">
                        <header><h2>Projects</h2><button type="button" className="ws-linkbtn" onClick={() => go({ kind: 'projects' })}>See all</button></header>
                        <div className="ws-wbody">
                          {hProjects.length === 0 ? <p className="ws-none">No projects yet.</p> : (
                            <div className="ws-ptable">
                              <div className="ws-ptr ws-pth" aria-hidden="true"><span>Project</span><span>Progress</span></div>
                              <ul>
                                {hProjects.slice(0, 6).map((p) => {
                                  const st = stats(p.tasks);
                                  const color = p.id === 'none' ? '#9699a6' : projectColor(p.id);
                                  const next = p.tasks.filter((t) => t.status !== 'done' && t.dueDate).sort((x, y) => x.dueDate!.localeCompare(y.dueDate!))[0];
                                  return (
                                    <li key={p.id}>
                                      <button type="button" className="ws-ptr" onClick={() => go(p.id === 'none' ? { kind: 'tasks' } : { kind: 'project', id: p.id })}>
                                        <span className="ws-pcell">
                                          <span className="ws-pico" style={{ background: color }}><Icon d={I.kanban} size={17} /></span>
                                          <span className="ws-pname"><b>{p.name}</b><small>{st.done} of {st.total} done{next ? ` · Next due ${dayLabel(next.dueDate, today)}` : ''}</small></span>
                                        </span>
                                        <span className="ws-pprog"><span className="ws-pbar" aria-hidden="true"><i style={{ width: `${st.pct}%`, background: color }} /></span><em>{st.pct}%</em></span>
                                      </button>
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                          )}
                        </div>
                      </section>
                      <section className="ws-wcard ws-widget">
                        <header><h2>Tasks by priority</h2><span className="ws-hint">solid = open · light = done</span></header>
                        <div className="ws-wbody">
                          <ul className="ws-prio-list">
                            {(['urgent', 'high', 'normal', 'low'] as const).map((k) => {
                              const list = homeTasks.filter((t) => t.priority === k);
                              const doneN = list.filter((t) => t.status === 'done').length;
                              const openN = list.length - doneN;
                              const biggest = Math.max(1, ...(['urgent', 'high', 'normal', 'low'] as const).map((x) => homeTasks.filter((t) => t.priority === x).length));
                              return (
                                <li key={k}>
                                  <span className="ws-prio-name"><i style={{ background: PRIO_COLOR[k] }} />{PRIORITY_LABEL[k]}</span>
                                  <span className="ws-prio-track" aria-hidden="true">
                                    <span style={{ width: `${(list.length / biggest) * 100}%` }}>
                                      {openN > 0 && <i style={{ flex: openN, background: PRIO_COLOR[k] }} />}
                                      {doneN > 0 && <i style={{ flex: doneN, background: PRIO_COLOR[k], opacity: 0.3 }} />}
                                    </span>
                                  </span>
                                  <b>{list.length}</b>
                                </li>
                              );
                            })}
                          </ul>
                          {homeTasks.length === 0 && <p className="ws-none">No tasks yet.</p>}
                        </div>
                      </section>
                    </div>
                  </div>
                </>
              )}

              {view.kind === 'tasks' && (
                <>
                  <div className="ws-bh"><h1>My tasks</h1><p>{open.length} open · {done.length} done</p></div>
                  {board(tasks, true)}
                </>
              )}

              {view.kind === 'team' && isAdmin && (() => {
                if (!team) return <p className="ws-muted">Loading the team…</p>;
                if (team.error) return <div className="ws-card ws-empty"><p>{team.error}</p></div>;
                const picked = teamPick === 'all' ? team.tasks : team.tasks.filter((t) => t.assignee?.key === teamPick);
                const oN = picked.filter((t) => t.status !== 'done').length;
                return (
                  <>
                    <div className="ws-bh"><h1>Team tasks</h1><p>{oN} open · {picked.length - oN} done · view only</p></div>
                    {board(picked, true)}
                  </>
                );
              })()}

              {view.kind === 'projects' && (
                <>
                  <div className="ws-bh"><h1>Projects</h1><p>{projects.length} {projects.length === 1 ? 'project' : 'projects'} · {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}</p></div>
                  {projects.length === 0 ? <div className="ws-card ws-empty"><p>No projects yet. They show up here once you have tasks.</p></div> : (
                    <div className="ws-pgrid">
                      {projects.map((p) => {
                        const st = stats(p.tasks);
                        const color = p.id === 'none' ? '#9699a6' : projectColor(p.id);
                        const overdueN = p.tasks.filter((t) => t.status !== 'done' && !!t.dueDate && t.dueDate < today).length;
                        const next = p.tasks.filter((t) => t.status !== 'done' && t.dueDate && t.dueDate >= today).sort((x, y) => x.dueDate!.localeCompare(y.dueDate!))[0];
                        const segs = LANES.map((l) => ({ ...l, n: p.tasks.filter((t) => t.status === l.key).length })).filter((l) => l.n > 0);
                        return (
                          <button type="button" className="ws-pcard" key={p.id} onClick={() => go(p.id === 'none' ? { kind: 'tasks' } : { kind: 'project', id: p.id })} style={{ ['--pc' as string]: color }}>
                            <span className="ws-pc-top">
                              <span className="ws-pico big" style={{ background: color }}><Icon d={I.kanban} size={22} /></span>
                              <span className="ws-pc-name"><b>{p.name}</b><small>{st.total} {st.total === 1 ? 'task' : 'tasks'}</small></span>
                              <span className="ws-pc-pct">{st.pct}%</span>
                            </span>
                            <span className="ws-pc-stats">
                              <span><b>{st.total - st.done}</b><small>Open</small></span>
                              <span><b>{st.done}</b><small>Done</small></span>
                              <span className={overdueN > 0 ? 'late' : ''}><b>{overdueN}</b><small>Overdue</small></span>
                            </span>
                            <span className="ws-pc-bar" role="img" aria-label={segs.map((l) => `${STATUS_LABEL[l.key]}: ${l.n}`).join(', ')}>
                              {segs.map((l) => <i key={l.key} style={{ flex: l.n, background: l.color }} title={`${STATUS_LABEL[l.key]}: ${l.n}`} />)}
                            </span>
                            <span className="ws-pc-foot"><Icon d={I.cal} size={15} />{next ? `Next due ${dayLabel(next.dueDate, today)}` : 'No upcoming due date'}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {view.kind === 'project' && (() => {
                const p = projects.find((x) => x.id === view.id);
                if (!p) return <div className="ws-card ws-empty"><p>This project has no tasks for you.</p></div>;
                const s = stats(p.tasks);
                return (
                  <>
                    <button type="button" className="ws-back" onClick={() => go({ kind: 'projects' })}>← All projects</button>
                    <div className="ws-bh"><h1>{p.name}</h1><p>{s.done} of {s.total} tasks done · {s.pct}%</p></div>
                    {board(p.tasks, false)}
                  </>
                );
              })()}
            </>
          )}
        </main>
      </div>
      </div>

      {selected && (
        <>
          <button type="button" className="ws-scrim" aria-label="Close details" onClick={() => setSelectedId(null)} />
          <aside className="ws-panel" aria-label="Task details">
            <div className="ws-panel-top">
              <button type="button" className={`ws-complete${selected.status === 'done' ? ' on' : ''}`} onClick={() => void toggleDone(selected)}>
                <Icon d={I.check} size={15} />{selected.status === 'done' ? 'Done' : 'Mark as done'}
              </button>
              <button type="button" className="ws-icon-btn" onClick={() => setSelectedId(null)} aria-label="Close"><Icon d={I.close} size={18} /></button>
            </div>
            <div className="ws-panel-body">
              {selected.projectName && <span className="ws-chip ws-panel-proj" style={{ ['--c' as string]: projectColor(selected.projectId ?? selected.projectName) }}>{selected.projectName}</span>}
              <h2>{selected.title}</h2>

              {selected.status !== 'done' && selected.checks.length > 0 && selected.checks.every((c) => c.done) && (
                <div className="ws-ready">
                  <span><b>All steps are done.</b> Is this task finished?</span>
                  <button type="button" onClick={() => void toggleDone(selected)}>Mark as done</button>
                </div>
              )}

              <div className="ws-props">
                {selected.assignee && <div className="ws-prop"><span className="ws-prop-k"><Icon d={I.team} size={16} />Person</span><span className="ws-prop-v">{selected.assignee.name}{selected.assignee.hired ? ' (hired)' : ''}</span></div>}
                <div className="ws-prop"><span className="ws-prop-k"><Icon d={I.flag} size={16} />Priority</span><span className="ws-prop-v"><span className={`ws-label prio-${selected.priority}`}>{PRIORITY_LABEL[selected.priority]}</span></span></div>
                <div className="ws-prop"><span className="ws-prop-k"><Icon d={I.tasks} size={16} />Status</span><span className="ws-prop-v"><StatusPick status={selected.status} allowed={allowed} variant="field" onPick={(st) => void moveTask(selected, st)} /></span></div>
                <div className="ws-prop"><span className="ws-prop-k"><Icon d={I.clock} size={16} />Assigned</span><span className="ws-prop-v"><span className="ws-date">{selected.assignedDate ? fullDate(selected.assignedDate) : '—'}</span></span></div>
                <div className="ws-prop">
                  <span className="ws-prop-k"><Icon d={I.cal} size={16} />Due date</span>
                  <span className="ws-prop-v">
                    {selected.dueDate ? (
                      <span className="ws-prop-due"><span className={`ws-due ${dueLabel(selected, today).tone}`}>{fullDate(selected.dueDate)}</span><small className={dueLabel(selected, today).tone}>{dueHint(selected, today)}</small></span>
                    ) : <span className="ws-faint">No due date</span>}
                  </span>
                </div>
              </div>

              <section className="ws-sec">
                <h3>Description</h3>
                {selected.description ? <p className="ws-desc">{selected.description}</p> : <p className="ws-desc faint">No description.</p>}
              </section>

              {selected.checks.length > 0 && (
                <section className="ws-sec">
                  <div className="ws-steps-h"><h3>Steps</h3><span>{selected.checks.filter((c) => c.done).length} of {selected.checks.length} done · {checksProgress(selected.checks)}%</span></div>
                  <div className="ws-pbar wide" aria-hidden="true"><i style={{ width: `${checksProgress(selected.checks)}%`, background: '#33d391' }} /></div>
                  <ul className="ws-steps">
                    {selected.checks.map((c) => (
                      <li key={c.key}>
                        <label className={c.done ? 'done' : ''}>
                          <input type="checkbox" checked={c.done} onChange={() => void toggleCheck(selected, c)} />
                          <span>{c.label}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </aside>
        </>
      )}
    </div>
  );
}

// the Date filter button: pick due or assigned date, a ready-made range, or your own from / to days
function DateMenu({ value, onChange }: { value: DateFilter; onChange: (f: DateFilter) => void }) {
  const [openMenu, setOpenMenu] = useState(false);
  const active = value.key !== 'any';
  return (
    <div className="ws-menu">
      <button type="button" className={`ws-tbtn${active ? ' on' : ''}`} onClick={() => setOpenMenu((o) => !o)} aria-haspopup="dialog" aria-expanded={openMenu}>
        <Icon d={I.cal} size={17} />{dateLabel(value)}{active && <i className="ws-tbtn-dot" />}<Icon d={I.chev} size={14} />
      </button>
      {openMenu && (
        <>
          <button type="button" className="ws-menu-scrim" aria-label="Close menu" onClick={() => setOpenMenu(false)} />
          <div className="ws-menu-list ws-date-pop" role="dialog" aria-label="Filter by date">
            <div className="ws-date-by" role="tablist" aria-label="Which date">
              {(['due', 'assigned'] as const).map((b) => (
                <button type="button" key={b} role="tab" aria-selected={value.by === b} className={value.by === b ? 'on' : ''} onClick={() => onChange({ ...value, by: b })}>{b === 'due' ? 'Due date' : 'Assigned date'}</button>
              ))}
            </div>
            <ul>
              {DATE_PRESETS.map((o) => (
                <li key={o.value}>
                  <button type="button" className={value.key === o.value ? 'on' : ''} onClick={() => { onChange({ ...value, key: o.value }); setOpenMenu(false); }}>
                    <span>{o.label}</span>{value.key === o.value && <Icon d={I.check} size={15} />}
                  </button>
                </li>
              ))}
            </ul>
            <div className={`ws-date-range${value.key === 'custom' ? ' on' : ''}`}>
              <span>Between</span>
              <input type="date" value={value.from} max={value.to || undefined} aria-label="From" onChange={(e) => onChange({ ...value, key: 'custom', from: e.target.value })} />
              <input type="date" value={value.to} min={value.from || undefined} aria-label="To" onChange={(e) => onChange({ ...value, key: 'custom', to: e.target.value })} />
            </div>
            {active && <button type="button" className="ws-date-clear" onClick={() => { onChange(NO_DATE_FILTER); setOpenMenu(false); }}>Clear date filter</button>}
          </div>
        </>
      )}
    </div>
  );
}

// a toolbar button with a small dropdown (Filter, Sort)
function Menu<T extends string>({ icon, label, active, value, options, onPick }: { icon: string; label: string; active: boolean; value: T; options: { value: T; label: string }[]; onPick: (v: T) => void }) {
  const [openMenu, setOpenMenu] = useState(false);
  return (
    <div className="ws-menu">
      <button type="button" className={`ws-tbtn${active ? ' on' : ''}`} onClick={() => setOpenMenu((o) => !o)} aria-haspopup="listbox" aria-expanded={openMenu}>
        <Icon d={icon} size={17} />{label}{active && <i className="ws-tbtn-dot" />}<Icon d={I.chev} size={14} />
      </button>
      {openMenu && (
        <>
          <button type="button" className="ws-menu-scrim" aria-label="Close menu" onClick={() => setOpenMenu(false)} />
          <ul className="ws-menu-list" role="listbox">
            {options.map((o) => (
              <li key={o.value}>
                <button type="button" role="option" aria-selected={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => { onPick(o.value); setOpenMenu(false); }}>
                  <span>{o.label}</span>{o.value === value && <Icon d={I.check} size={15} />}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// a status that can be changed: a coloured label (or chip) that opens a small list of the statuses
function StatusPick({ status, allowed, variant, onPick }: { status: WsStatus; allowed: WsStatus[]; variant: 'cell' | 'chip' | 'field'; onPick: (s: WsStatus) => void }) {
  const [openMenu, setOpenMenu] = useState(false);
  const cls = variant === 'chip' ? 'ws-schip ws-sp-btn' : `ws-label st-${status} ws-sp-btn${variant === 'field' ? ' field' : ''}`;
  return (
    <div className={`ws-sp ${variant}`} onClick={(e) => e.stopPropagation()}>
      <button type="button" className={cls} style={variant === 'chip' ? { ['--c' as string]: laneColor(status) } : undefined} onClick={() => setOpenMenu((o) => !o)} aria-haspopup="listbox" aria-expanded={openMenu} title="Change status">
        <span>{STATUS_LABEL[status]}</span><Icon d={I.chev} size={13} />
      </button>
      {openMenu && (
        <>
          <button type="button" className="ws-menu-scrim" aria-label="Close menu" onClick={() => setOpenMenu(false)} />
          <ul className="ws-menu-list ws-sp-list" role="listbox">
            {LANES.filter((l) => allowed.includes(l.key)).map((l) => (
              <li key={l.key}>
                <button type="button" role="option" aria-selected={l.key === status} className={l.key === status ? 'on' : ''} onClick={() => { setOpenMenu(false); onPick(l.key); }}>
                  <i className="ws-sp-dot" style={{ background: l.color }} /><span>{STATUS_LABEL[l.key]}</span>{l.key === status && <Icon d={I.check} size={15} />}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function TaskRow({ task, today, showProject, active, allowed, onStatus, onOpen, onToggle }: { task: WsTask; today: string; showProject: boolean; active: boolean; allowed: WsStatus[]; onStatus: (s: WsStatus) => void; onOpen: () => void; onToggle: () => void }) {
  const isDone = task.status === 'done';
  const due = dueLabel(task, today);
  const ticked = task.checks.filter((c) => c.done).length;
  return (
    <div className={`ws-tr ws-row${isDone ? ' done' : ''}${active ? ' active' : ''}${showProject ? '' : ' no-proj'}`} role="row">
      <div className="ws-cell-task" role="cell">
        <button type="button" className={`ws-check${isDone ? ' on' : ''}`} onClick={onToggle} aria-pressed={isDone} aria-label={isDone ? `Mark "${task.title}" as not done` : `Mark "${task.title}" as done`} title={isDone ? 'Mark as not done' : 'Mark as done'}>
          {isDone && <Icon d={I.check} size={12} />}
        </button>
        <button type="button" className="ws-task-title" onClick={onOpen}>
          <span>{task.title}</span>
          {task.assignee && <span className="ws-task-who"><Face name={task.assignee.name} color={task.assignee.color} url={task.assignee.avatarUrl} small />{task.assignee.name}</span>}
          <span className="ws-m-meta">
            {showProject && task.projectName && <span>{task.projectName}</span>}
            <span className={`ws-due ${due.tone}`}>{due.text}</span>
          </span>
        </button>
      </div>
      {showProject && (
        <div className="ws-cell ws-col-proj" role="cell">{task.projectName ? <span className="ws-chip" style={{ ['--c' as string]: projectColor(task.projectId ?? task.projectName) }}>{task.projectName}</span> : <span className="ws-faint">—</span>}</div>
      )}
      <div className="ws-cell ws-cell-prio" role="cell"><span className={`ws-label prio-${task.priority}`}>{PRIORITY_LABEL[task.priority]}</span></div>
      <div className="ws-cell" role="cell"><StatusPick status={task.status} allowed={allowed} variant="cell" onPick={onStatus} /></div>
      <div className="ws-cell ws-col-asg" role="cell"><span className="ws-date">{dayLabel(task.assignedDate, today)}</span></div>
      <div className="ws-cell ws-cell-due" role="cell"><span className={`ws-due ${due.tone}`}>{due.text}</span></div>
      <div className="ws-cell ws-col-steps" role="cell">{task.checks.length > 0 ? <span className="ws-steps-mini"><i style={{ width: `${checksProgress(task.checks)}%` }} /><b>{ticked}/{task.checks.length}</b></span> : <span className="ws-faint">—</span>}</div>
    </div>
  );
}

// The Gantt board: one bar per task, from the day it was assigned to its due date, on a day-by-day timeline.
const GANTT_DAY = 38;
const GANTT_ROW = 46;
function Gantt({ list, today, selectedId, onOpen, onToggle }: { list: WsTask[]; today: string; selectedId: string | null; onOpen: (id: string) => void; onToggle: (t: WsTask) => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const toN = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return Math.round(Date.UTC(y, m - 1, d) / 86400000);
  };
  const todayN = toN(today);
  const rows = list
    .map((t) => {
      const startIso = t.assignedDate ?? t.dueDate ?? today;
      const endIso = t.dueDate ?? startIso;
      let s = toN(startIso);
      let e = toN(endIso);
      if (e < s) [s, e] = [e, s];
      return { t, s, e, undated: !t.assignedDate && !t.dueDate };
    })
    .sort((a, b) => a.s - b.s || a.e - b.e || a.t.title.localeCompare(b.t.title));
  let minN = Math.min(todayN - 3, ...rows.map((r) => r.s));
  let maxN = Math.max(todayN + 21, ...rows.map((r) => r.e)) + 2;
  if (maxN - minN > 200) {
    minN = Math.max(minN, todayN - 60);
    maxN = Math.min(maxN, todayN + 140);
  }
  const days = maxN - minN + 1;
  const cells = Array.from({ length: days }, (_, i) => {
    const n = minN + i;
    const dt = new Date(n * 86400000);
    return { n, day: dt.getUTCDate(), dow: dt.getUTCDay(), month: dt.getUTCMonth(), year: dt.getUTCFullYear() };
  });
  const months: { label: string; count: number }[] = [];
  for (const c of cells) {
    const label = new Date(Date.UTC(c.year, c.month, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const last = months[months.length - 1];
    if (last && last.label === label) last.count += 1;
    else months.push({ label, count: 1 });
  }

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = Math.max(0, (todayN - minN - 3) * GANTT_DAY);
  }, [todayN, minN]);

  const clamp = (n: number) => Math.min(Math.max(n, minN), maxN);
  const bodyH = rows.length * GANTT_ROW;

  return (
    <div className="ws-gantt">
      <div className="ws-g-names">
        <div className="ws-g-nh">
          <span>Task</span>
          <button type="button" className="ws-g-today" onClick={() => { if (scroller.current) scroller.current.scrollTo({ left: Math.max(0, (todayN - minN - 3) * GANTT_DAY), behavior: 'smooth' }); }}>Today</button>
        </div>
        {rows.map(({ t }) => (
          <div className={`ws-g-nrow${selectedId === t.id ? ' active' : ''}`} key={t.id}>
            <button type="button" className={`ws-check${t.status === 'done' ? ' on' : ''}`} onClick={() => onToggle(t)} aria-pressed={t.status === 'done'} aria-label={t.status === 'done' ? `Mark "${t.title}" as not done` : `Mark "${t.title}" as done`}>{t.status === 'done' && <Icon d={I.check} size={12} />}</button>
            <button type="button" className={`ws-g-title${t.status === 'done' ? ' done' : ''}`} onClick={() => onOpen(t.id)} title={t.title}>{t.title}</button>
          </div>
        ))}
      </div>
      <div className="ws-g-scroll" ref={scroller}>
        <div className="ws-g-canvas" style={{ width: days * GANTT_DAY }}>
          <div className="ws-g-head">
            <div className="ws-g-months">{months.map((m) => <span key={m.label} style={{ width: m.count * GANTT_DAY }}>{m.label}</span>)}</div>
            <div className="ws-g-days">
              {cells.map((c) => (
                <span key={c.n} className={`${c.dow === 0 || c.dow === 6 ? 'we' : ''}${c.n === todayN ? ' today' : ''}`} style={{ width: GANTT_DAY }}>
                  <small>{'SMTWTFS'[c.dow]}</small>
                  <b>{c.day}</b>
                </span>
              ))}
            </div>
          </div>
          <div className="ws-g-body" style={{ height: bodyH }}>
            {cells.map((c, i) => (c.dow === 0 || c.dow === 6 ? <i className="ws-g-we" key={c.n} style={{ left: i * GANTT_DAY, width: GANTT_DAY }} /> : null))}
            <i className="ws-g-todayline" style={{ left: (todayN - minN) * GANTT_DAY + GANTT_DAY / 2 }} />
            {rows.map(({ t, s, e, undated }, i) => {
              const s2 = clamp(s);
              const e2 = clamp(e);
              const left = (s2 - minN) * GANTT_DAY + 3;
              const width = (e2 - s2 + 1) * GANTT_DAY - 6;
              const late = t.status !== 'done' && !!t.dueDate && t.dueDate < today;
              const pct = checksProgress(t.checks) ?? 0;
              return (
                <div className="ws-g-row" key={t.id} style={{ top: i * GANTT_ROW, height: GANTT_ROW }}>
                  <button
                    type="button"
                    className={`ws-g-bar${width < 120 ? ' short' : ''}${undated ? ' undated' : ''}${late ? ' late' : ''}${selectedId === t.id ? ' active' : ''}`}
                    style={{ left, width, background: undated ? 'transparent' : laneColor(t.status) }}
                    onClick={() => onOpen(t.id)}
                    title={`${t.title}${undated ? ' (no dates set)' : ''}`}
                  >
                    {pct > 0 && !undated && <i className="ws-g-fill" style={{ width: `${pct}%` }} />}
                    <span className="ws-g-lbl">{t.title}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

// a Kanban card: white, with small chips for the status, the date and the project
function KCard({ task, today, showProject, active, dragging, allowed, onStatus, onOpen, onToggle, onDragStart, onDragEnd }: { task: WsTask; today: string; showProject: boolean; active: boolean; dragging: boolean; allowed: WsStatus[]; onStatus: (s: WsStatus) => void; onOpen: () => void; onToggle: () => void; onDragStart: (e: React.DragEvent) => void; onDragEnd: () => void }) {
  const isDone = task.status === 'done';
  const due = dueLabel(task, today);
  const ticked = task.checks.filter((c) => c.done).length;
  return (
    <article className={`ws-kcard${isDone ? ' done' : ''}${active ? ' active' : ''}${dragging ? ' dragging' : ''}`} onClick={onOpen} draggable onDragStart={onDragStart} onDragEnd={onDragEnd}>
      <div className="ws-kcard-top">
        <button type="button" className={`ws-check${isDone ? ' on' : ''}`} onClick={(e) => { e.stopPropagation(); onToggle(); }} aria-pressed={isDone} aria-label={isDone ? `Mark "${task.title}" as not done` : `Mark "${task.title}" as done`}>
          {isDone && <Icon d={I.check} size={12} />}
        </button>
        <button type="button" className="ws-kcard-title" onClick={(e) => { e.stopPropagation(); onOpen(); }}>{task.title}</button>
      </div>
      <div className="ws-kchips">
        <StatusPick status={task.status} allowed={allowed} variant="chip" onPick={onStatus} />
        {task.dueDate && <span className={`ws-dchip ${due.tone}`}><Icon d={I.cal} size={14} />{due.text}</span>}
        {task.priority !== 'normal' && <span className={`ws-pchip prio-${task.priority}`}>{PRIORITY_LABEL[task.priority]}</span>}
      </div>
      {task.assignee && <div className="ws-kproj"><span className="ws-task-who"><Face name={task.assignee.name} color={task.assignee.color} url={task.assignee.avatarUrl} small />{task.assignee.name}</span></div>}
      {showProject && task.projectName && <div className="ws-kproj"><span className="ws-chip" style={{ ['--c' as string]: projectColor(task.projectId ?? task.projectName) }}>{task.projectName}</span></div>}
      {task.checks.length > 0 && <div className="ws-kfoot"><Icon d={I.steps} size={15} /><span>{ticked}/{task.checks.length}</span></div>}
    </article>
  );
}
