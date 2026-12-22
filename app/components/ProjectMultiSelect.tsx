'use client';

import { useEffect, useRef, useState } from 'react';

type Option = { id: string; name: string };

// A dropdown with a checkbox per project: pick none ("No project"), one or several. The list is fixed-positioned so scrolling parents never clip it.
export default function ProjectMultiSelect({
  options,
  value,
  onChange,
  className = '',
  label,
  compact = false,
}: {
  options: Option[];
  value: string[];
  onChange: (ids: string[]) => void;
  className?: string;
  label?: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; width: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setOpen(false);
    }
    function close() { setOpen(false); }
    document.addEventListener('mousedown', onDown);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [open]);

  function toggleOpen(e: React.MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    if (open) { setOpen(false); return; }
    const r = btnRef.current?.getBoundingClientRect();
    if (r) {
      const width = Math.max(r.width, 230);
      const below = window.innerHeight - r.bottom;
      setPos({ left: Math.min(r.left, window.innerWidth - width - 8), top: below > 260 ? r.bottom + 6 : Math.max(8, r.top - 6 - 260), width });
    }
    setOpen(true);
  }

  function toggle(id: string) {
    onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  }

  const picked = options.filter((o) => value.includes(o.id));
  const text = picked.length === 0 ? 'No project' : picked.length === 1 ? picked[0].name : `${picked.length} projects`;

  return (
    <>
      <button ref={btnRef} type="button" className={`pms-btn${compact ? ' compact' : ''} ${className}`} onClick={toggleOpen} aria-haspopup="listbox" aria-expanded={open} aria-label={label}>
        <span className="pms-text">{text}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && pos && (
        <div ref={popRef} className="pms-pop" style={{ left: pos.left, top: pos.top, width: pos.width }} role="listbox" aria-multiselectable="true" onClick={(e) => e.stopPropagation()}>
          <button type="button" className={`pms-opt none${value.length === 0 ? ' on' : ''}`} onClick={() => onChange([])}>No project</button>
          {options.map((o) => (
            <label key={o.id} className={`pms-opt${value.includes(o.id) ? ' on' : ''}`}>
              <input type="checkbox" checked={value.includes(o.id)} onChange={() => toggle(o.id)} />
              <span>{o.name}</span>
            </label>
          ))}
        </div>
      )}
    </>
  );
}
