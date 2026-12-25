'use client';

// Tasks > Hired tasks (admin only): people hired for a project who never log in. We keep a name, give them tasks (one by
// one or imported from AI text), tick them off, and share their tasks as a PDF or a WhatsApp message. None of this ever
// counts in a project, milestone or team progress: it lives in its own tables (sql/hired_tasks.sql).

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import './hired-tasks.css';
import { supabase } from '@/lib/supabaseClient';
import { todayISO } from '@/lib/format';
import { renderDocumentImage, renderReceiptPdf } from '@/lib/receiptPdf';
import { HIRED_SQL } from '@/lib/hiredSql';
import { matchMember, parseTaskText } from '@/lib/taskImport';
import { addDays } from '@/lib/milestones';
import { fetchHired, PRIORITY_LABEL, shareText, shortDate, type HiredCheck, type HiredPerson, type HiredPriority, type HiredTask } from '@/lib/hired';

type Project = { id: string; name: string };
// the filters of the list and of the preview (the preview starts from the list's and can be changed on its own)
type HFilter = { q: string; person: string; project: string; status: 'open' | 'done' | 'all'; prio: '' | HiredPriority; due: '' | 'overdue' | 'today' | 'week' | 'none'; aFrom: string; aTo: string; dFrom: string; dTo: string };
// every filter except the status one
function hiredMatches(t: HiredTask, f: HFilter, people: HiredPerson[], today: string): boolean {
  const needle = f.q.trim().toLowerCase();
  if (needle && !`${t.title} ${t.description ?? ''} ${people.find((p) => p.id === t.person_id)?.full_name ?? ''}`.toLowerCase().includes(needle)) return false;
  if (f.person && t.person_id !== f.person) return false;
  if (f.project && (f.project === 'none' ? t.project_id !== null : t.project_id !== f.project)) return false;
  if (f.prio && t.priority !== f.prio) return false;
  const assigned = new Date(t.created_at).toLocaleDateString('en-CA'); // the day it was given, in local time
  if (f.aFrom && assigned < f.aFrom) return false;
  if (f.aTo && assigned > f.aTo) return false;
  if ((f.dFrom || f.dTo) && !t.due_date) return false;
  if (f.dFrom && t.due_date && t.due_date < f.dFrom) return false;
  if (f.dTo && t.due_date && t.due_date > f.dTo) return false;
  if (f.due === 'none') return !t.due_date;
  if (f.due === 'overdue') return t.status !== 'done' && !!t.due_date && t.due_date < today;
  if (f.due === 'today') return t.due_date === today;
  if (f.due === 'week') return !!t.due_date && t.due_date >= today && t.due_date <= addDays(today, 6);
  return true;
}
const statusOk = (t: HiredTask, s: HFilter['status']) => s === 'all' || (s === 'done' ? t.status === 'done' : t.status !== 'done');
type PersonForm = { id: string | null; name: string; note: string };
type TaskForm = { id: string | null; personId: string; title: string; description: string; projectId: string; priority: HiredPriority; due: string; hours: string; checklist: string[] };

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';

export default function HiredTasks({ projects, userId, onBack }: { projects: Project[]; userId: string | null; onBack: () => void }) {
  const [ready, setReady] = useState(true);
  const [loading, setLoading] = useState(true);
  const [people, setPeople] = useState<HiredPerson[]>([]);
  const [tasks, setTasks] = useState<HiredTask[]>([]);
  // filters: finished tasks are hidden unless the status filter says otherwise
  const [q, setQ] = useState('');
  const [fPerson, setFPerson] = useState('');
  const [fProject, setFProject] = useState('');
  const [fStatus, setFStatus] = useState<'open' | 'done' | 'all'>('open');
  const [fPrio, setFPrio] = useState<'' | HiredPriority>('');
  const [fDue, setFDue] = useState<'' | 'overdue' | 'today' | 'week' | 'none'>('');
  // date ranges: the day a task was given (assigned) and its due date
  const [aFrom, setAFrom] = useState('');
  const [aTo, setATo] = useState('');
  const [dFrom, setDFrom] = useState('');
  const [dTo, setDTo] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [personForm, setPersonForm] = useState<PersonForm | null>(null);
  // logins for the /workspace dashboard: who already has one, and the "Give login" form
  const [loginIds, setLoginIds] = useState<Set<string>>(new Set());
  const [loginForm, setLoginForm] = useState<{ id: string; name: string; email: string; password: string } | null>(null);
  const [taskForm, setTaskForm] = useState<TaskForm | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [preview, setPreview] = useState<{ personId: string | null } | null>(null);
  const [saving, setSaving] = useState(false);

  const flash = (m: string) => {
    setMsg(m);
    window.setTimeout(() => setMsg(null), 3200);
  };
  const apply = useCallback((r: Awaited<ReturnType<typeof fetchHired>>) => {
    setReady(r.ready);
    setPeople(r.people);
    setTasks(r.tasks);
    setLoading(false);
  }, []);
  const reload = useCallback(async () => apply(await fetchHired()), [apply]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await fetchHired();
      if (!cancelled) apply(r);
    })();
    return () => {
      cancelled = true;
    };
  }, [apply]);

  const loadLogins = useCallback(async () => {
    // user_id only exists after sql/workspace.sql has been run; until then nobody has a login and the query just fails quietly
    const { data, error } = await supabase.from('hired_people').select('id, user_id');
    if (error) return;
    setLoginIds(new Set(((data as { id: string; user_id: string | null }[]) ?? []).filter((r) => r.user_id).map((r) => r.id)));
  }, []);
  useEffect(() => {
    let off = false;
    void supabase.from('hired_people').select('id, user_id').then(({ data, error }) => {
      if (off || error) return;
      setLoginIds(new Set(((data as { id: string; user_id: string | null }[]) ?? []).filter((r) => r.user_id).map((r) => r.id)));
    });
    return () => {
      off = true;
    };
  }, []);

  const projectName = useCallback((id: string | null) => (id ? projects.find((p) => p.id === id)?.name ?? null : null), [projects]);
  const today = todayISO();

  // ---------------------------------------------------------------- people
  async function savePerson(e: FormEvent) {
    e.preventDefault();
    if (!personForm || !personForm.name.trim()) return;
    setSaving(true);
    const fields = { full_name: personForm.name.trim(), note: personForm.note.trim() || null };
    const { error } = personForm.id ? await supabase.from('hired_people').update(fields).eq('id', personForm.id) : await supabase.from('hired_people').insert({ ...fields, created_by: userId });
    setSaving(false);
    if (error) return flash(error.code === '23505' ? 'That name is already in the list.' : error.message);
    setPersonForm(null);
    await reload();
  }
  async function createLogin(e: FormEvent) {
    e.preventDefault();
    if (!loginForm) return;
    setSaving(true);
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch('/api/team/create-hired-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
      body: JSON.stringify({ personId: loginForm.id, email: loginForm.email.trim(), password: loginForm.password }),
    });
    const result = (await res.json().catch(() => ({}))) as { error?: string };
    setSaving(false);
    if (!res.ok) return flash(result.error ?? 'Could not create the login.');
    flash(`Login created for ${loginForm.name}. Send them the email, the password and the /workspace link.`);
    setLoginForm(null);
    await loadLogins();
  }
  async function removePerson(p: HiredPerson) {
    const n = tasks.filter((t) => t.person_id === p.id).length;
    if (!window.confirm(`Remove ${p.full_name}${n > 0 ? ` and their ${n} task${n === 1 ? '' : 's'}` : ''}? This cannot be undone.`)) return;
    const { error } = await supabase.from('hired_people').delete().eq('id', p.id);
    if (error) flash(error.message);
    await reload();
  }

  // ---------------------------------------------------------------- tasks
  function openTask(personId: string, t?: HiredTask) {
    setTaskForm(t
      ? { id: t.id, personId: t.person_id, title: t.title, description: t.description ?? '', projectId: t.project_id ?? '', priority: t.priority, due: t.due_date ?? '', hours: t.estimated_hours != null ? String(t.estimated_hours) : '', checklist: t.checklist.map((c) => c.label) }
      : { id: null, personId, title: '', description: '', projectId: '', priority: 'normal', due: '', hours: '', checklist: [''] });
  }
  async function saveTask(e: FormEvent) {
    e.preventDefault();
    if (!taskForm || !taskForm.title.trim() || !taskForm.personId) return;
    setSaving(true);
    const old = taskForm.id ? tasks.find((t) => t.id === taskForm.id) : null;
    const labels = taskForm.checklist.map((c) => c.trim()).filter(Boolean);
    // a step that keeps its words keeps its tick
    const checklist: HiredCheck[] = labels.map((label) => ({ label, done: old?.checklist.find((c) => c.label === label)?.done ?? false }));
    const hours = parseFloat(taskForm.hours);
    const fields = {
      person_id: taskForm.personId,
      project_id: taskForm.projectId || null,
      title: taskForm.title.trim(),
      description: taskForm.description.trim() || null,
      priority: taskForm.priority,
      due_date: taskForm.due || null,
      estimated_hours: Number.isFinite(hours) && hours > 0 ? hours : null,
      checklist,
    };
    const { error } = taskForm.id ? await supabase.from('hired_tasks').update(fields).eq('id', taskForm.id) : await supabase.from('hired_tasks').insert({ ...fields, created_by: userId });
    setSaving(false);
    if (error) return flash(error.message);
    setTaskForm(null);
    await reload();
  }
  async function toggleDone(t: HiredTask) {
    const done = t.status !== 'done';
    const patch = { status: done ? 'done' : 'todo', completed_at: done ? new Date().toISOString() : null };
    setTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, ...patch, status: patch.status as HiredTask['status'] } : x)));
    const { error } = await supabase.from('hired_tasks').update(patch).eq('id', t.id);
    if (error) {
      flash(error.message);
      await reload();
    }
  }
  async function toggleStep(t: HiredTask, i: number) {
    const checklist = t.checklist.map((c, k) => (k === i ? { ...c, done: !c.done } : c));
    setTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, checklist } : x)));
    const { error } = await supabase.from('hired_tasks').update({ checklist }).eq('id', t.id);
    if (error) {
      flash(error.message);
      await reload();
    }
  }
  async function removeTask(t: HiredTask) {
    if (!window.confirm(`Delete "${t.title}"?`)) return;
    const { error } = await supabase.from('hired_tasks').delete().eq('id', t.id);
    if (error) flash(error.message);
    await reload();
  }

  // every filter except the status one: it also decides what the preview and the shared sheet contain
  const pageFilter: HFilter = { q, person: fPerson, project: fProject, status: fStatus, prio: fPrio, due: fDue, aFrom, aTo, dFrom, dTo };
  const matchesFilters = (t: HiredTask) => hiredMatches(t, pageFilter, people, today);
  const filteredTasks = tasks.filter((t) => matchesFilters(t) && statusOk(t, fStatus));
  const shownTasks = (personId: string) => filteredTasks.filter((t) => t.person_id === personId);
  const filtering = !!(q.trim() || fPerson || fProject || fPrio || fDue || aFrom || aTo || dFrom || dTo || fStatus !== 'open');
  const visiblePeople = filtering ? people.filter((p) => shownTasks(p.id).length > 0) : people;
  const clearFilters = () => {
    setQ('');
    setFPerson('');
    setFProject('');
    setFPrio('');
    setFDue('');
    setAFrom('');
    setATo('');
    setDFrom('');
    setDTo('');
    setFStatus('open');
  };

  if (loading) return <p className="ht-note">Loading…</p>;
  if (!ready) {
    return (
      <div className="ht-card">
        <div><button type="button" className="ht-back" onClick={onBack}>← Back to tasks</button></div>
        <h2 className="ht-h">Hired tasks need a one-time setup</h2>
        <p className="ht-note">Copy this SQL, run it in the Supabase SQL editor, then reload this page. It is safe to run again.</p>
        <div><button type="button" className="btn btn-accent btn-sm" onClick={() => { void navigator.clipboard?.writeText(HIRED_SQL); setCopied(true); window.setTimeout(() => setCopied(false), 2000); }}>{copied ? 'Copied' : 'Copy SQL'}</button></div>
      </div>
    );
  }

  return (
    <div className="ht">
      {msg && <div className="ht-toast">{msg}</div>}
      <button type="button" className="ht-back" onClick={onBack}>← Back to tasks</button>
      <div className="ht-top">
        <div>
          <h2 className="ht-h">Hired tasks</h2>
          <p className="ht-note">People hired for a project. They only need a name here; give them a login if they should see their own tasks at /workspace. These tasks are never counted in any progress.</p>
        </div>
        <div className="ht-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPersonForm({ id: null, name: '', note: '' })}>+ Add person</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowImport(true)}>Import from AI</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPreview({ personId: null })} disabled={tasks.length === 0}>Preview</button>
          <button type="button" className="btn btn-accent btn-sm" onClick={() => openTask(people[0]?.id ?? '')} disabled={people.length === 0}>+ Hired task</button>
        </div>
      </div>

      {people.length > 0 && (
        <div className="ht-filters" role="search" aria-label="Filter hired tasks">
          <input className="ht-f-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks or people…" aria-label="Search" />
          <select value={fPerson} onChange={(e) => setFPerson(e.target.value)} aria-label="Person">
            <option value="">All people</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </select>
          <select value={fProject} onChange={(e) => setFProject(e.target.value)} aria-label="Project">
            <option value="">All projects</option>
            <option value="none">No project</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select value={fStatus} onChange={(e) => setFStatus(e.target.value as 'open' | 'done' | 'all')} aria-label="Status">
            <option value="open">Open</option>
            <option value="done">Finished</option>
            <option value="all">Open and finished</option>
          </select>
          <select value={fPrio} onChange={(e) => setFPrio(e.target.value as '' | HiredPriority)} aria-label="Priority">
            <option value="">Any priority</option>
            {(Object.keys(PRIORITY_LABEL) as HiredPriority[]).map((k) => <option key={k} value={k}>{PRIORITY_LABEL[k]}</option>)}
          </select>
          <select value={fDue} onChange={(e) => setFDue(e.target.value as typeof fDue)} aria-label="Due date">
            <option value="">Any due status</option>
            <option value="overdue">Overdue</option>
            <option value="today">Due today</option>
            <option value="week">Due in 7 days</option>
            <option value="none">No due date</option>
          </select>
          <div className="ht-f-range" role="group" aria-label="Assigned date">
            <span>Assigned</span>
            <input type="date" value={aFrom} max={aTo || undefined} onChange={(e) => setAFrom(e.target.value)} aria-label="Assigned from" />
            <i>–</i>
            <input type="date" value={aTo} min={aFrom || undefined} onChange={(e) => setATo(e.target.value)} aria-label="Assigned to" />
          </div>
          <div className="ht-f-range" role="group" aria-label="Due date range">
            <span>Due</span>
            <input type="date" value={dFrom} max={dTo || undefined} onChange={(e) => setDFrom(e.target.value)} aria-label="Due from" />
            <i>–</i>
            <input type="date" value={dTo} min={dFrom || undefined} onChange={(e) => setDTo(e.target.value)} aria-label="Due to" />
          </div>
          {filtering && <button type="button" className="ht-f-clear" onClick={clearFilters}>Clear filters</button>}
        </div>
      )}

      {people.length === 0 ? (
        <div className="ht-card ht-empty">
          <strong>No hired people yet</strong>
          <span>Add a name, or import tasks from AI and the names in them are added for you.</span>
          <div className="ht-actions">
            <button type="button" className="btn btn-accent btn-sm" onClick={() => setPersonForm({ id: null, name: '', note: '' })}>+ Add person</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowImport(true)}>Import from AI</button>
          </div>
        </div>
      ) : (
        <div className="ht-grid">
          {visiblePeople.length === 0 && (
            <div className="ht-card ht-empty" style={{ gridColumn: '1 / -1' }}>
              <strong>No tasks match these filters</strong>
              <div><button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters}>Clear filters</button></div>
            </div>
          )}
          {visiblePeople.map((p) => {
            const mine = tasks.filter((t) => t.person_id === p.id);
            const done = mine.filter((t) => t.status === 'done').length;
            const list = shownTasks(p.id);
            return (
              <section className="ht-person" key={p.id}>
                <header className="ht-person-head">
                  <span className="ht-avatar" aria-hidden="true">{initials(p.full_name)}</span>
                  <div className="ht-person-name">
                    <b>{p.full_name}</b>
                    <small>{p.note ? `${p.note} · ` : ''}{mine.length - done} open · {done} done</small>
                  </div>
                  <button type="button" className="ht-icon" title="Add a task" aria-label={`Add a task for ${p.full_name}`} onClick={() => openTask(p.id)}>+</button>
                </header>
                <div className="ht-person-tools">
                  <button type="button" onClick={() => setPreview({ personId: p.id })} disabled={mine.length === 0}>Preview &amp; share</button>
                  {loginIds.has(p.id) ? (
                    <button type="button" disabled title="This person can sign in at /workspace">Has login</button>
                  ) : (
                    <button type="button" onClick={() => setLoginForm({ id: p.id, name: p.full_name, email: '', password: '' })}>Give login</button>
                  )}
                  <button type="button" onClick={() => setPersonForm({ id: p.id, name: p.full_name, note: p.note ?? '' })}>Rename</button>
                  <button type="button" className="danger" onClick={() => void removePerson(p)}>Remove</button>
                </div>
                {list.length === 0 ? (
                  <p className="ht-none">{mine.length === 0 ? 'No tasks yet.' : 'Nothing open. All tasks are done.'}</p>
                ) : (
                  <ul className="ht-tasks">
                    {list.map((t) => {
                      const isDone = t.status === 'done';
                      const late = !isDone && !!t.due_date && t.due_date < today;
                      const steps = t.checklist.filter((c) => c.done).length;
                      return (
                        <li className={`ht-task${isDone ? ' done' : ''}`} key={t.id}>
                          <button type="button" className="ht-circle" onClick={() => void toggleDone(t)} aria-pressed={isDone} aria-label={isDone ? `Reopen ${t.title}` : `Mark ${t.title} as done`} title={isDone ? 'Reopen' : 'Mark as done'}>{isDone ? '✓' : ''}</button>
                          <div className="ht-task-body">
                            <div className="ht-task-top">
                              <span className="ht-title">{t.title}</span>
                              <button type="button" className="ht-mini" onClick={() => openTask(p.id, t)} aria-label="Edit">Edit</button>
                              <button type="button" className="ht-mini danger" onClick={() => void removeTask(t)} aria-label="Delete">Delete</button>
                            </div>
                            <div className="ht-meta">
                              {projectName(t.project_id) && <b>{projectName(t.project_id)}</b>}
                              {(t.status === 'in_progress' || t.status === 'review') && <span className={`ht-st ${t.status}`}>{t.status === 'review' ? 'In review' : 'Working on it'}</span>}
                              <span className={`ht-prio ${t.priority}`}>{PRIORITY_LABEL[t.priority]}</span>
                              {t.due_date && <span className={late ? 'ht-late' : ''}>{late ? 'Overdue · ' : 'Due '}{shortDate(t.due_date)}</span>}
                              {t.estimated_hours ? <span>{t.estimated_hours}h</span> : null}
                              {t.checklist.length > 0 && <span>{steps}/{t.checklist.length} steps</span>}
                            </div>
                            {t.description && <p className="ht-desc">{t.description}</p>}
                            {t.checklist.length > 0 && (
                              <ul className="ht-steps">
                                {t.checklist.map((c, i) => (
                                  <li key={i}><button type="button" className={c.done ? 'done' : ''} onClick={() => void toggleStep(t, i)}><i>{c.done ? '✓' : ''}</i>{c.label}</button></li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}

      {personForm && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setPersonForm(null); }}>
          <div className="modal-box">
            <div className="modal-title">{personForm.id ? 'Rename' : 'Add a hired person'}</div>
            <form onSubmit={savePerson}>
              <label className="field-label">Name</label>
              <input className="field-input" value={personForm.name} onChange={(e) => setPersonForm({ ...personForm, name: e.target.value })} placeholder="e.g. Rahim Uddin" autoFocus required />
              <label className="field-label">Note (optional)</label>
              <input className="field-input" value={personForm.note} onChange={(e) => setPersonForm({ ...personForm, note: e.target.value })} placeholder="e.g. Illustrator" />
              <div className="modal-foot">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPersonForm(null)}>Cancel</button>
                <button type="submit" className="btn btn-accent btn-sm" disabled={saving || !personForm.name.trim()}>{saving ? 'Saving…' : 'Save'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {loginForm && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget && !saving) setLoginForm(null); }}>
          <div className="modal-box">
            <div className="modal-title">Give {loginForm.name} a login</div>
            <p className="ht-note">They sign in at <b>/workspace</b> and see only their own tasks, where they can mark them done. They cannot see budgets, clients or anyone else&apos;s work.</p>
            <form onSubmit={createLogin}>
              <label className="field-label">Email</label>
              <input className="field-input" type="email" value={loginForm.email} onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })} placeholder="name@example.com" autoFocus required />
              <label className="field-label">Password (at least 8 characters)</label>
              <input className="field-input" type="text" value={loginForm.password} onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })} minLength={8} required autoComplete="off" />
              <div className="modal-foot">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLoginForm(null)}>Cancel</button>
                <button type="submit" className="btn btn-accent btn-sm" disabled={saving || !loginForm.email.trim() || loginForm.password.length < 8}>{saving ? 'Creating…' : 'Create login'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {taskForm && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget && !saving) setTaskForm(null); }}>
          <div className="modal-box modal-box-lg">
            <div className="modal-title">{taskForm.id ? 'Edit hired task' : 'New hired task'}</div>
            <form onSubmit={saveTask}>
              <label className="field-label">Hired person</label>
              <select className="field-input" value={taskForm.personId} onChange={(e) => setTaskForm({ ...taskForm, personId: e.target.value })} required>
                <option value="" disabled>Choose…</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
              <label className="field-label">Task</label>
              <input className="field-input" value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} placeholder="e.g. Draw the icon set" autoFocus required />
              <label className="field-label">Description (optional)</label>
              <textarea className="field-input" rows={3} value={taskForm.description} onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })} />
              <label className="field-label">Steps (optional)</label>
              <div className="ht-steps-edit">
                {taskForm.checklist.map((c, i) => (
                  <div className="ht-step-row" key={i}>
                    <input className="field-input" value={c} onChange={(e) => setTaskForm({ ...taskForm, checklist: taskForm.checklist.map((x, k) => (k === i ? e.target.value : x)) })} placeholder={`Step ${i + 1}`} />
                    <button type="button" className="ht-mini danger" onClick={() => setTaskForm({ ...taskForm, checklist: taskForm.checklist.length === 1 ? [''] : taskForm.checklist.filter((_, k) => k !== i) })} aria-label="Remove step">×</button>
                  </div>
                ))}
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTaskForm({ ...taskForm, checklist: [...taskForm.checklist, ''] })}>+ Add step</button>
              </div>
              <label className="field-label">Project (optional)</label>
              <select className="field-input" value={taskForm.projectId} onChange={(e) => setTaskForm({ ...taskForm, projectId: e.target.value })}>
                <option value="">No project</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <div className="ht-row3">
                <div>
                  <label className="field-label">Priority</label>
                  <select className="field-input" value={taskForm.priority} onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value as HiredPriority })}>
                    {(Object.keys(PRIORITY_LABEL) as HiredPriority[]).map((k) => <option key={k} value={k}>{PRIORITY_LABEL[k]}</option>)}
                  </select>
                </div>
                <div>
                  <label className="field-label">Due date</label>
                  <input className="field-input" type="date" value={taskForm.due} onChange={(e) => setTaskForm({ ...taskForm, due: e.target.value })} />
                </div>
                <div>
                  <label className="field-label">Hours</label>
                  <input className="field-input" inputMode="decimal" value={taskForm.hours} onChange={(e) => setTaskForm({ ...taskForm, hours: e.target.value })} placeholder="e.g. 4" />
                </div>
              </div>
              <div className="modal-foot">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTaskForm(null)} disabled={saving}>Cancel</button>
                <button type="submit" className="btn btn-accent btn-sm" disabled={saving || !taskForm.title.trim() || !taskForm.personId}>{saving ? 'Saving…' : taskForm.id ? 'Save changes' : 'Create task'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showImport && <ImportModal people={people} projects={projects} userId={userId} onClose={() => setShowImport(false)} onDone={async (m) => { setShowImport(false); flash(m); await reload(); }} />}
      {preview && <PreviewModal people={people} tasks={tasks} projects={projects} initial={{ ...pageFilter, status: 'open', person: preview.personId ?? pageFilter.person }} lockPerson={!!preview.personId} projectName={projectName} onClose={() => setPreview(null)} flash={flash} />}
    </div>
  );
}

// -------------------------------------------------------------------- import from AI text
function ImportModal({ people, projects, userId, onClose, onDone }: { people: HiredPerson[]; projects: Project[]; userId: string | null; onClose: () => void; onDone: (message: string) => Promise<void> }) {
  const [text, setText] = useState('');
  const [projectId, setProjectId] = useState('');
  const [skip, setSkip] = useState<Record<number, boolean>>({});
  const [assign, setAssign] = useState<Record<number, string>>({}); // a task moved to an existing person by hand
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rows = useMemo(
    () =>
      parseTaskText(text).map((t, i) => {
        const found = (assign[i] ? people.find((p) => p.id === assign[i]) : null) ?? matchMember(t.memberName, people);
        const name = t.memberName.trim();
        return { ...t, index: i, person: found, isNew: !found && !!name, name: found?.full_name ?? name };
      }),
    [text, people, assign],
  );
  const ready = rows.filter((r) => !skip[r.index] && r.name);
  const newNames = [...new Map(ready.filter((r) => r.isNew).map((r) => [r.name.toLowerCase(), r.name])).values()];

  async function copyPrompt() {
    const names = people.map((p) => p.full_name).join(', ');
    const prompt = [
      `Create tasks for the people I hired. Use these names, written exactly as shown${names ? ': ' + names : ''}. If a person is not in the list, write their full name.`,
      'Reply in plain text only, using exactly this format, one block per task with a blank line between blocks. Do not add any other text.',
      '',
      'Member Name: <the person\'s name>',
      'Task Title: <short task title>',
      'Description: <what needs to be done>',
      'To-do:',
      '- <step 1>',
      '- <step 2>',
      'Priority: <low | normal | high | urgent>   (optional)',
      'Due: <YYYY-MM-DD>   (optional)',
      'Hours: <estimated hours as a number, e.g. 4>   (optional)',
      '',
      'Here is what I need:',
      '',
    ].join('\n');
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard blocked: nothing to do
    }
  }

  async function run() {
    if (ready.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    // new names become hired people first (a name that was added meanwhile is reused)
    const ids = new Map<string, string>(people.map((p) => [p.full_name.toLowerCase(), p.id]));
    for (const name of newNames) {
      if (ids.has(name.toLowerCase())) continue;
      const ins = await supabase.from('hired_people').insert({ full_name: name, created_by: userId }).select('id').single();
      if (ins.error || !ins.data) {
        const again = await supabase.from('hired_people').select('id').ilike('full_name', name).maybeSingle();
        if (!again.data) {
          setBusy(false);
          return setError(ins.error?.message ?? `Could not add ${name}.`);
        }
        ids.set(name.toLowerCase(), (again.data as { id: string }).id);
      } else ids.set(name.toLowerCase(), (ins.data as { id: string }).id);
    }
    const payload = ready.map((r) => ({
      person_id: ids.get(r.name.toLowerCase()) as string,
      project_id: projectId || null,
      title: r.title,
      description: r.description || null,
      priority: r.priority ?? 'normal',
      due_date: r.dueDate,
      estimated_hours: r.hours,
      checklist: r.todos.map((label) => ({ label, done: false })),
      created_by: userId,
    }));
    const { error: e } = await supabase.from('hired_tasks').insert(payload);
    setBusy(false);
    if (e) return setError(e.message);
    await onDone(`${payload.length} task${payload.length === 1 ? '' : 's'} imported${newNames.length ? `, ${newNames.length} new ${newNames.length === 1 ? 'person' : 'people'} added` : ''}.`);
  }

  return (
    <div className="is-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="is-box" role="dialog" aria-modal="true" aria-label="Import hired tasks from AI">
        <div className="is-head">
          <div>
            <div className="is-title">Import hired tasks from AI</div>
            <div className="is-sub">Paste on the left. The tasks it finds, grouped by person, appear on the right.</div>
          </div>
          <button type="button" className="is-close" onClick={onClose} disabled={busy} aria-label="Close">×</button>
        </div>

        <div className="is-main">
          <div className="is-left">
            <label className="is-label" htmlFor="hi-project">Project</label>
            <select id="hi-project" className="is-select" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">No project</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <div className="is-label-row">
              <label className="is-label" htmlFor="hi-text">Text from ChatGPT or Claude</label>
              <button type="button" className={`is-link${copied ? ' done' : ''}`} onClick={() => void copyPrompt()}>{copied ? 'Prompt copied ✓' : 'Copy prompt'}</button>
            </div>
            <textarea
              id="hi-text"
              className="is-text"
              value={text}
              onChange={(e) => { setText(e.target.value); setSkip({}); setAssign({}); }}
              placeholder={'Member Name: Rahim Uddin\nTask Title: Draw the icon set\nDescription: 24 line icons for the app.\nTo-do:\n- Sketch\n- Final files\nPriority: high\nDue: 2026-12-20'}
            />
          </div>

          <div className="is-right">
            {rows.length === 0 ? (
              <div className="is-empty">
                <span className="is-empty-icon">✓</span>
                <div className="is-empty-title">{text.trim() ? 'No tasks found yet' : 'Tasks will appear here'}</div>
                <div className="is-empty-text">{text.trim() ? 'Each task needs a "Member Name:" line and a "Task Title:" line.' : 'Paste the text on the left to see who gets what.'}</div>
              </div>
            ) : (
              <>
                <div className="is-count"><b className="tabular">{ready.length}</b> of {rows.length} tasks ready{newNames.length > 0 ? ` · ${newNames.length} new ${newNames.length === 1 ? 'person' : 'people'} will be added` : ''}</div>
                <div className="is-groups">
                  {Object.values(
                    rows.reduce<Record<string, typeof rows>>((acc, r) => {
                      const key = r.person ? r.person.id : `name:${r.name.toLowerCase()}`;
                      (acc[key] ??= []).push(r);
                      return acc;
                    }, {}),
                  ).map((group) => {
                    const first = group[0];
                    return (
                      <div key={first.person ? first.person.id : `name:${first.name.toLowerCase()}`} className={`is-group${first.person ? '' : ' missing'}`}>
                        <div className="is-group-head">
                          {first.person ? <span className="ht-avatar ht-avatar-sm" aria-hidden="true">{initials(first.person.full_name)}</span> : <span className="is-noavatar" aria-hidden="true">+</span>}
                          <div className="is-group-name">{first.name || 'No name'}</div>
                          {first.person ? (
                            <span className="is-group-count tabular">{group.length} task{group.length === 1 ? '' : 's'}</span>
                          ) : (
                            <>
                              {first.name && <span className="ht-newtag">New person</span>}
                              {people.length > 0 && (
                                <select
                                  className="is-group-select"
                                  value=""
                                  onChange={(e) => {
                                    const id = e.target.value;
                                    setAssign((prev) => {
                                      const next = { ...prev };
                                      for (const g of group) next[g.index] = id;
                                      return next;
                                    });
                                  }}
                                  aria-label={`Choose an existing person for ${first.name || 'these tasks'}`}
                                >
                                  <option value="">{first.name ? 'Or choose existing…' : 'Choose person…'}</option>
                                  {people.map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}
                                </select>
                              )}
                            </>
                          )}
                        </div>
                        {group.map((r) => (
                          <label key={r.index} className={`is-task${skip[r.index] ? ' skipped' : ''}`}>
                            <input type="checkbox" className="is-check" checked={!skip[r.index]} onChange={(e) => setSkip((prev) => ({ ...prev, [r.index]: !e.target.checked }))} />
                            <span className="is-task-main">
                              <span className="is-task-title">{r.title || 'Untitled task'}</span>
                              <span className="is-task-meta">
                                {[r.todos.length > 0 ? `${r.todos.length} to-do${r.todos.length > 1 ? 's' : ''}` : null, r.priority, r.hours ? `${r.hours}h` : null, r.dueDate ? `due ${r.dueDate}` : null].filter(Boolean).join(' · ') || 'No to-dos'}
                              </span>
                            </span>
                          </label>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
            {error && <p className="ht-error">{error}</p>}
          </div>
        </div>

        <div className="is-foot">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="btn btn-accent btn-sm" onClick={() => void run()} disabled={busy || ready.length === 0}>
            {busy ? 'Creating…' : `Create ${ready.length} task${ready.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
}

// -------------------------------------------------------------------- preview, PDF and WhatsApp
function PreviewModal({ people, tasks: allTasks, projects, initial, lockPerson, projectName, onClose, flash }: { people: HiredPerson[]; tasks: HiredTask[]; projects: Project[]; initial: HFilter; lockPerson: boolean; projectName: (id: string | null) => string | null; onClose: () => void; flash: (m: string) => void }) {
  const sheet = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1); // how much the visible sheet is shrunk to fit a narrow screen
  useEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, Math.max(0.3, (el.clientWidth - 24) / 794)));
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // the preview starts from the list's filters and has its own, so what is shared can be narrowed here
  const [f, setF] = useState<HFilter>(initial);
  const set = <K extends keyof HFilter>(k: K, v: HFilter[K]) => setF((cur) => ({ ...cur, [k]: v }));
  const today = todayISO();
  const tasks = allTasks.filter((t) => hiredMatches(t, f, people, today) && statusOk(t, f.status));
  const shown = people.filter((p) => tasks.some((t) => t.person_id === p.id));
  const text = shareText(shown, tasks, projectName, f.status !== 'open');
  const total = tasks.length;
  const personId = f.person || null;
  const title = lockPerson || f.person ? shown[0]?.full_name ?? 'Hired tasks' : 'Hired tasks';
  const narrowed = JSON.stringify(f) !== JSON.stringify(initial);

  // The PDF and the picture are made first, as soon as the preview opens (and again if what it shows changes). The buttons
  // stay off until both are ready: a share window has to open the moment a button is pressed, which is impossible while a file
  // is still being drawn.
  const key = `${personId ?? 'all'}|${f.status}|${text}`;
  const [made, setMade] = useState<{ key: string; pdf: File | null; image: File | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const ready = !!made && made.key === key && !!made.pdf && !!made.image;
  const failed = !!made && made.key === key && (!made.pdf || !made.image);

  useEffect(() => {
    if (total === 0) return;
    let cancelled = false;
    (async () => {
      try {
        await document.fonts?.ready;
        await new Promise((r) => window.setTimeout(r, 200)); // let the full-size copy finish drawing
        if (cancelled || !sheet.current) return;
        const who = personId && shown[0] ? '-' + shown[0].full_name.replace(/\s+/g, '-').toLowerCase() : '';
        const name = (ext: string) => `team-tasks${who}-${todayISO()}.${ext}`;
        const pdf = new File([(await renderReceiptPdf(sheet.current, { x: 10, y: 12 })).blob], name('pdf'), { type: 'application/pdf' });
        if (cancelled || !sheet.current) return;
        const image = new File([await renderDocumentImage(sheet.current, { x: 10, y: 12 })], name('png'), { type: 'image/png' });
        if (!cancelled) setMade({ key, pdf, image });
      } catch {
        if (!cancelled) setMade({ key, pdf: null, image: null });
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key stands for what the sheet shows; attempt is the retry button
  }, [key, total, attempt]);

  function save(file: File) {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    URL.revokeObjectURL(url);
  }
  function download(kind: 'pdf' | 'image') {
    const file = made?.[kind];
    if (file) save(file);
  }
  // opens the share window of the phone or computer with the finished file; where that is not possible the file is saved instead
  async function share(kind: 'pdf' | 'image') {
    const file = made?.[kind];
    if (!file) return;
    try {
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Team tasks' });
      } else {
        save(file);
        flash('Sharing a file is not available here, so it was saved. Attach it in WhatsApp.');
        window.open('https://wa.me/', '_blank', 'noopener');
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) flash('Could not share the file.');
    }
  }

  // the sheet is always laid out at its full page width (so the PDF and the picture are the same on every screen); on a
  // narrow screen the visible copy is shrunk to fit, and the file is made from the hidden full-size copy
  const sheetBody = (
    <>
      <div className="ht-sheet-head">
        <div>
          <div className="ht-sheet-brand">FLOW 53</div>
          <div className="ht-sheet-sub">Team tasks</div>
        </div>
        <div className="ht-sheet-date">{shortDate(todayISO())}</div>
      </div>
      {shown.length === 0 ? <p className="ht-none">Nothing matches these filters.</p> : shown.map((p) => {
        const mine = tasks.filter((t) => t.person_id === p.id);
        return (
          <div className="ht-sheet-person" key={p.id}>
            <h3>{p.full_name}{p.note ? <small> · {p.note}</small> : null}</h3>
            <table>
              <thead><tr><th>SL</th><th>Task</th><th>Project</th><th>Priority</th><th>Due</th></tr></thead>
              <tbody>
                {mine.map((t, i) => (
                  <tr key={t.id}>
                    <td>{i + 1}</td>
                    <td>
                      <b style={t.status === 'done' ? { textDecoration: 'line-through', color: '#A3A3AE' } : undefined}>{t.status === 'done' ? '✓ ' : ''}{t.title}</b>
                      {t.description && <div className="ht-sheet-desc">{t.description}</div>}
                      {t.checklist.map((c, k) => <div className="ht-sheet-step" key={k}>{c.done ? '✓' : '○'} {c.label}</div>)}
                    </td>
                    <td>{projectName(t.project_id) ?? '—'}</td>
                    <td>{PRIORITY_LABEL[t.priority]}</td>
                    <td className="nowrap">{t.due_date ? shortDate(t.due_date) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </>
  );

  return (
    <div className="ht-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="ht-preview" role="dialog" aria-modal="true" aria-label="Preview">
        <div className="ht-preview-bar">
          <div><b>{title}</b><small>{total} {f.status === 'open' ? 'open ' : f.status === 'done' ? 'finished ' : ''}task{total === 1 ? '' : 's'}</small></div>
          <button type="button" className="ht-preview-close" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="ht-preview-actions">
          <button type="button" className="btn btn-accent btn-sm" onClick={() => void share('pdf')} disabled={!ready || total === 0}>{ready || total === 0 ? 'Share PDF' : 'Preparing…'}</button>
          <button type="button" className="btn btn-accent btn-sm" onClick={() => void share('image')} disabled={!ready || total === 0}>{ready || total === 0 ? 'Share image' : 'Preparing…'}</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => download('pdf')} disabled={!ready || total === 0}>Download PDF</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => download('image')} disabled={!ready || total === 0}>Download image</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void navigator.clipboard?.writeText(text).then(() => flash('Copied.'))}>Copy text</button>
        </div>
        <div className="ht-filters ht-preview-filters" role="search" aria-label="Filter the preview">
          <input className="ht-f-search" type="search" value={f.q} onChange={(e) => set('q', e.target.value)} placeholder="Search…" aria-label="Search" />
          {!lockPerson && (
            <select value={f.person} onChange={(e) => set('person', e.target.value)} aria-label="Person">
              <option value="">All people</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
            </select>
          )}
          <select value={f.project} onChange={(e) => set('project', e.target.value)} aria-label="Project">
            <option value="">All projects</option>
            <option value="none">No project</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select value={f.status} onChange={(e) => set('status', e.target.value as HFilter['status'])} aria-label="Status">
            <option value="open">Open</option>
            <option value="done">Finished</option>
            <option value="all">Open and finished</option>
          </select>
          <select value={f.prio} onChange={(e) => set('prio', e.target.value as HFilter['prio'])} aria-label="Priority">
            <option value="">Any priority</option>
            {(Object.keys(PRIORITY_LABEL) as HiredPriority[]).map((k) => <option key={k} value={k}>{PRIORITY_LABEL[k]}</option>)}
          </select>
          <select value={f.due} onChange={(e) => set('due', e.target.value as HFilter['due'])} aria-label="Due date">
            <option value="">Any due status</option>
            <option value="overdue">Overdue</option>
            <option value="today">Due today</option>
            <option value="week">Due in 7 days</option>
            <option value="none">No due date</option>
          </select>
          <div className="ht-f-range" role="group" aria-label="Assigned date">
            <span>Assigned</span>
            <input type="date" value={f.aFrom} max={f.aTo || undefined} onChange={(e) => set('aFrom', e.target.value)} aria-label="Assigned from" />
            <i>–</i>
            <input type="date" value={f.aTo} min={f.aFrom || undefined} onChange={(e) => set('aTo', e.target.value)} aria-label="Assigned to" />
          </div>
          <div className="ht-f-range" role="group" aria-label="Due date range">
            <span>Due</span>
            <input type="date" value={f.dFrom} max={f.dTo || undefined} onChange={(e) => set('dFrom', e.target.value)} aria-label="Due from" />
            <i>–</i>
            <input type="date" value={f.dTo} min={f.dFrom || undefined} onChange={(e) => set('dTo', e.target.value)} aria-label="Due to" />
          </div>
          {narrowed && <button type="button" className="ht-f-clear" onClick={() => setF(initial)}>Reset</button>}
        </div>
        {total > 0 && (
          <div className={`ht-preview-status${ready ? ' ok' : failed ? ' bad' : ''}`} role="status">
            {ready ? '✓ The PDF and the image are ready' : failed ? 'Could not prepare the files. ' : 'Preparing the PDF and the image…'}
            {failed && <button type="button" onClick={() => { setMade(null); setAttempt((n) => n + 1); }}>Try again</button>}
          </div>
        )}
        <div className="ht-preview-scroll" ref={scroll}>
          <div className="ht-sheet ht-sheet-view" style={{ zoom: scale }}>{sheetBody}</div>
        </div>
      </div>
      {/* the full-size copy the PDF and the picture are made from; never seen */}
      <div className="ht-sheet ht-sheet-capture" ref={sheet} aria-hidden="true">{sheetBody}</div>
    </div>
  );
}
