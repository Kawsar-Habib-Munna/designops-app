'use client';

// Project templates (beta, admins only): save a project's milestones and tasks as a template, and add a template's milestones
// and tasks to a project with every date counted from a start day you choose. Applying only adds; it never changes or deletes
// what the project already has. The rules are in lib/pm/templates.ts.

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import '../../projects/projects.css';
import '../pm.css';
import './templates.css';
import { useSession } from '@/lib/useSession';
import { TopbarActions, useAppShell } from '@/app/components/appShellContext';
import SignInScreen from '@/app/components/SignInScreen';
import { formatDate, todayISO } from '@/lib/format';
import { PM_TEMPLATE_SQL } from '@/lib/pm/templateSql';
import { instantiate, spanDays } from '@/lib/pm/templates';
import { applyTemplate, deleteTemplate, fetchTemplates, projectCounts, saveTemplate, structureOfProject, type Template, type TemplateData } from '@/lib/pm/templateData';

export default function TemplatesPage() {
  const { user, loading: sessionLoading } = useSession();
  const { profile } = useAppShell();
  const isAdmin = !!profile?.is_admin;

  const [data, setData] = useState<TemplateData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // save a project as a template
  const [saving, setSaving] = useState(false);
  const [srcProject, setSrcProject] = useState('');
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  // apply a template
  const [applying, setApplying] = useState<Template | null>(null);
  const [target, setTarget] = useState('');
  const [start, setStart] = useState(todayISO());
  const [existing, setExisting] = useState<{ milestones: number; tasks: number } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setData(await fetchTemplates());
    setLoading(false);
  }, []);
  useEffect(() => {
    if (!user || !isAdmin) return;
    let cancelled = false;
    (async () => {
      const d = await fetchTemplates();
      if (cancelled) return;
      setData(d);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user, isAdmin]);

  const pickTarget = async (id: string) => {
    setTarget(id);
    setExisting(id ? await projectCounts(id) : null);
    const p = data?.projects.find((x) => x.id === id);
    if (p?.start_date) setStart(p.start_date);
  };

  const preview = useMemo(() => (applying ? instantiate(applying.structure, start) : null), [applying, start]);

  const doSave = async () => {
    if (!srcProject) return setError('Choose the project to copy.');
    if (!name.trim()) return setError('Give the template a name.');
    setBusy(true);
    setError(null);
    const s = await structureOfProject(srcProject);
    if (s.error) setError(s.error);
    else if (s.structure.milestones.length === 0 && s.structure.tasks.length === 0) setError('That project has no milestones or tasks to save.');
    else {
      const r = await saveTemplate(name, desc, s.structure, user?.id ?? null);
      if (r.error) setError(r.error);
      else {
        setDone(`Saved “${name.trim()}” with ${s.structure.milestones.length} milestones and ${s.structure.tasks.length} tasks.`);
        setSaving(false);
        setName('');
        setDesc('');
        setSrcProject('');
        await load();
      }
    }
    setBusy(false);
  };
  const doApply = async () => {
    if (!applying || !target) return setError('Choose the project to add this to.');
    setBusy(true);
    setError(null);
    const r = await applyTemplate(target, applying.structure, start, user?.id ?? null);
    if (r.error) setError(r.error);
    else {
      setDone(`Added ${r.milestones} milestones and ${r.tasks} tasks to ${data?.projects.find((p) => p.id === target)?.name ?? 'the project'}.`);
      setApplying(null);
      setTarget('');
    }
    setBusy(false);
  };

  if (sessionLoading) return null;
  if (!user) return <SignInScreen />;
  if (profile && !isAdmin) {
    return (
      <main className="content">
        <section className="pm-panel pm-lock">
          <h1 className="page-title">Templates</h1>
          <p className="page-sub">This page is being tested by admins only. Ask an admin if you need access.</p>
        </section>
      </main>
    );
  }

  const templates = data?.templates ?? [];

  return (
    <>
      <TopbarActions>{null}</TopbarActions>
      <main className="content">
        <div className="pj-head">
          <div>
            <h1 className="page-title">Project templates <span className="pm-beta">Beta · admins only</span></h1>
            <p className="page-sub">Reuse a project&apos;s milestones and tasks. Dates are counted from the start day you pick.</p>
          </div>
          <div className="tp-actions">
            <Link href="/pm" className="btn btn-ghost">← Control Center</Link>
            {data?.ready && <button type="button" className="btn btn-primary" onClick={() => { setSaving(true); setApplying(null); setDone(null); }}>Save a project as a template</button>}
          </div>
        </div>

        {(error || data?.error) && <div className="pm-error">{error ?? data?.error}</div>}
        {done && <div className="tp-done">{done}</div>}

        {data && !data.ready && (
          <div className="gt-setup">
            <div><b>One-time setup needed.</b> Run it once in the Supabase SQL Editor, then reload this page.</div>
            <button type="button" className="btn btn-ghost" onClick={() => { void navigator.clipboard.writeText(PM_TEMPLATE_SQL); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? 'Copied' : 'Copy SQL'}</button>
          </div>
        )}

        {saving && (
          <section className="pm-panel tp-form">
            <h3>Save a project as a template</h3>
            <div className="tp-grid">
              <label>Copy this project
                <select className="filter-select" value={srcProject} onChange={(e) => { setSrcProject(e.target.value); const p = data?.projects.find((x) => x.id === e.target.value); if (p && !name) setName(p.name); }}>
                  <option value="">Choose a project…</option>
                  {(data?.projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}{p.client ? ` · ${p.client}` : ''}</option>)}
                </select>
              </label>
              <label>Template name<input type="text" value={name} onChange={(e) => setName(e.target.value)} /></label>
              <label className="tp-full">Description (optional)<input type="text" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="When to use it" /></label>
            </div>
            <p className="pm-muted tp-hint">It saves the project&apos;s milestones, tasks, priorities, estimates and dates (as days from its first date). No people, no progress, no files.</p>
            <div className="tp-form-actions">
              <button type="button" className="btn btn-primary" onClick={() => void doSave()} disabled={busy}>{busy ? 'Saving…' : 'Save template'}</button>
              <button type="button" className="btn btn-ghost" onClick={() => setSaving(false)} disabled={busy}>Cancel</button>
            </div>
          </section>
        )}

        {applying && preview && (
          <section className="pm-panel tp-form">
            <h3>Add “{applying.name}” to a project</h3>
            <div className="tp-grid">
              <label>Project
                <select className="filter-select" value={target} onChange={(e) => void pickTarget(e.target.value)}>
                  <option value="">Choose a project…</option>
                  {(data?.projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}{p.client ? ` · ${p.client}` : ''}</option>)}
                </select>
              </label>
              <label>Day 1 is<input type="date" value={start} onChange={(e) => e.target.value && setStart(e.target.value)} /></label>
            </div>
            {existing && (existing.milestones > 0 || existing.tasks > 0) && (
              <p className="tp-warn">This project already has {existing.milestones} milestones and {existing.tasks} tasks. The template&apos;s are added next to them; nothing is changed or removed.</p>
            )}
            <div className="tp-preview">
              {preview.milestones.map((m) => (
                <div key={m.key} className="tp-pv-ms">
                  <div className="tp-pv-head"><b>{m.title}</b><span>{formatDate(m.start)} → {formatDate(m.end)}</span></div>
                  {preview.tasks.filter((t) => t.milestone === m.key).map((t, i) => <div key={i} className="tp-pv-task"><span>{t.title}</span><span>due {formatDate(t.due)}</span></div>)}
                </div>
              ))}
              {preview.tasks.some((t) => !t.milestone) && (
                <div className="tp-pv-ms">
                  <div className="tp-pv-head"><b>No milestone</b></div>
                  {preview.tasks.filter((t) => !t.milestone).map((t, i) => <div key={i} className="tp-pv-task"><span>{t.title}</span><span>due {formatDate(t.due)}</span></div>)}
                </div>
              )}
            </div>
            <div className="tp-form-actions">
              <button type="button" className="btn btn-primary" onClick={() => void doApply()} disabled={busy || !target}>{busy ? 'Adding…' : `Add ${preview.milestones.length} milestones and ${preview.tasks.length} tasks`}</button>
              <button type="button" className="btn btn-ghost" onClick={() => setApplying(null)} disabled={busy}>Cancel</button>
            </div>
          </section>
        )}

        {loading && !data ? (
          <div className="tp-empty">Loading…</div>
        ) : data?.ready && templates.length === 0 ? (
          <section className="pm-panel tp-empty">No templates yet. Save a project that already has milestones and tasks, and you can reuse it here.</section>
        ) : (
          <div className="tp-cards">
            {templates.map((t) => (
              <section key={t.id} className="pm-panel tp-card">
                <h3>{t.name}</h3>
                {t.description && <p className="tp-desc">{t.description}</p>}
                <div className="tp-facts">
                  <span><b>{t.structure.milestones.length}</b> milestones</span>
                  <span><b>{t.structure.tasks.length}</b> tasks</span>
                  <span><b>{spanDays(t.structure)}</b> days</span>
                </div>
                <div className="tp-card-actions">
                  <button type="button" className="btn btn-primary" onClick={() => { setApplying(t); setSaving(false); setDone(null); setTarget(''); setExisting(null); }}>Use template</button>
                  <button type="button" className="btn btn-ghost" disabled={busy} onClick={async () => { if (window.confirm(`Delete the template “${t.name}”? Projects that used it are not affected.`)) { setBusy(true); const r = await deleteTemplate(t.id); if (r.error) setError(r.error); else await load(); setBusy(false); } }}>Delete</button>
                </div>
              </section>
            ))}
          </div>
        )}
      </main>
    </>
  );
}
