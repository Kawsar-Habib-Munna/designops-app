'use client';

// "Milestone" picker for the task and to-do forms: the milestones of the chosen project. It shows nothing when there is
// no project, no milestone, or the milestone setup SQL has not been run yet.

import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { fetchMilestones, rangeText, type Milestone } from '@/lib/milestones';

type Props = {
  projectId: string;
  value: string;
  onChange: (id: string, milestone: Milestone | null) => void;
  // for an edit form: read what the task is under at the moment (kept separate so the form works without the setup SQL)
  loadTaskId?: string | null;
  className?: string;
  labelClassName?: string;
};

export default function MilestoneSelect({ projectId, value, onChange, loadTaskId, className = 'field-input', labelClassName = 'field-label' }: Props) {
  const [list, setList] = useState<{ projectId: string; items: Milestone[] }>({ projectId: '', items: [] });
  const changeRef = useRef(onChange);
  useEffect(() => {
    changeRef.current = onChange;
  });

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    (async () => {
      const r = await fetchMilestones(projectId);
      if (cancelled) return;
      const items = r.ready ? r.milestones : [];
      setList({ projectId, items });
      if (loadTaskId && r.ready) {
        const t = await supabase.from('tasks').select('milestone_id').eq('id', loadTaskId).maybeSingle();
        if (cancelled) return;
        const id = (t.data as { milestone_id: string | null } | null)?.milestone_id ?? '';
        const m = items.find((x) => x.id === id) ?? null;
        if (m) changeRef.current(m.id, m);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, loadTaskId]);

  const items = list.projectId === projectId ? list.items : [];
  if (!projectId || items.length === 0) return null;
  const chosen = items.find((m) => m.id === value);

  return (
    <>
      <label className={labelClassName}>Milestone</label>
      <select className={className} value={value} onChange={(e) => onChange(e.target.value, items.find((m) => m.id === e.target.value) ?? null)} aria-label="Milestone">
        <option value="">Not under a milestone</option>
        {items.map((m) => <option key={m.id} value={m.id}>{m.title} ({rangeText(m.start_date, m.due_date)})</option>)}
      </select>
      {chosen && <p style={{ fontSize: 11.5, color: 'var(--ink-faint)', margin: '2px 0 14px' }}>The due date must be inside this milestone. The work counts on that day.</p>}
    </>
  );
}
