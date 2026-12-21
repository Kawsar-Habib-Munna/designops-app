'use client';

// One dropdown design for the whole dashboard.
//
// Every native <select> keeps working exactly as before (value, onChange, disabled, forms), but its open list is replaced by this
// rounded popover: the same look as the "Advanced filters" menu. It listens on the document, so no page needs to change.
// Opt a select out with data-native, e.g. <select data-native>. Multi-selects and list boxes keep the native control.

import { useCallback, useEffect, useRef, useState } from 'react';

type Item =
  | { kind: 'group'; label: string }
  | { kind: 'option'; index: number; label: string; disabled: boolean; selected: boolean };

type Open = { select: HTMLSelectElement; items: Item[]; left: number; top: number; width: number; maxHeight: number; up: boolean };

const MENU_MAX = 320;
const GAP = 6;

function eligible(el: EventTarget | null): el is HTMLSelectElement {
  return el instanceof HTMLSelectElement && !el.disabled && !el.multiple && el.size <= 1 && !el.hasAttribute('data-native');
}

function itemsOf(select: HTMLSelectElement): Item[] {
  const out: Item[] = [];
  const push = (o: HTMLOptionElement) => {
    if (o.hidden) return;
    out.push({ kind: 'option', index: o.index, label: o.text || '\u00A0', disabled: o.disabled, selected: o.index === select.selectedIndex });
  };
  for (const child of Array.from(select.children)) {
    if (child instanceof HTMLOptGroupElement) {
      if (child.label) out.push({ kind: 'group', label: child.label });
      for (const o of Array.from(child.children)) if (o instanceof HTMLOptionElement) push(o);
    } else if (child instanceof HTMLOptionElement) push(child);
  }
  return out;
}

export default function SelectMenu() {
  const [open, setOpen] = useState<Open | null>(null);
  const [active, setActive] = useState(-1); // index in `open.items`
  const menuRef = useRef<HTMLDivElement | null>(null);
  const openRef = useRef<Open | null>(null);
  useEffect(() => { openRef.current = open; }, [open]);

  const close = useCallback((refocus = false) => {
    const o = openRef.current;
    setOpen(null);
    if (refocus && o) o.select.focus({ preventScroll: true });
  }, []);

  const show = useCallback((select: HTMLSelectElement) => {
    const rect = select.getBoundingClientRect();
    const items = itemsOf(select);
    const width = Math.max(rect.width, 200);
    const below = window.innerHeight - rect.bottom - GAP - 12;
    const above = rect.top - GAP - 12;
    const wanted = Math.min(MENU_MAX, items.length * 42 + 16);
    const up = below < Math.min(wanted, 200) && above > below;
    const maxHeight = Math.max(120, Math.min(MENU_MAX, up ? above : below));
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const top = up ? rect.top - GAP : rect.bottom + GAP;
    setOpen({ select, items, left, top, width, maxHeight, up });
    const sel = items.findIndex((i) => i.kind === 'option' && i.selected);
    setActive(sel);
  }, []);

  const choose = useCallback((o: Open, optionIndex: number) => {
    const { select } = o;
    if (select.selectedIndex !== optionIndex) {
      // go through the native setter so React's controlled <select> sees the change event
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex')?.set;
      if (setter) setter.call(select, optionIndex);
      else select.selectedIndex = optionIndex;
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    setOpen(null);
    select.focus({ preventScroll: true });
  }, []);

  // open on press, close on a press outside
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const t = e.target;
      if (menuRef.current && t instanceof Node && menuRef.current.contains(t)) return;
      if (eligible(t)) {
        e.preventDefault(); // no native list
        t.focus({ preventScroll: true });
        if (openRef.current?.select === t) setOpen(null);
        else show(t);
        return;
      }
      if (openRef.current) setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => {
      const o = openRef.current;
      if (!o) {
        const t = e.target;
        if (eligible(t) && (e.key === ' ' || e.key === 'Enter' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')))) {
          e.preventDefault();
          show(t);
        }
        return;
      }
      const options = o.items.map((it, i) => (it.kind === 'option' && !it.disabled ? i : -1)).filter((i) => i >= 0);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
      if (e.key === 'Tab') { setOpen(null); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        if (options.length === 0) return;
        const pos = options.indexOf(active);
        let next = options[0];
        if (e.key === 'ArrowDown') next = options[Math.min(options.length - 1, pos + 1)];
        else if (e.key === 'ArrowUp') next = options[Math.max(0, pos < 0 ? 0 : pos - 1)];
        else if (e.key === 'End') next = options[options.length - 1];
        setActive(next);
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const it = o.items[active];
        if (it && it.kind === 'option' && !it.disabled) choose(o, it.index);
      }
    };
    const onMove = (e: Event) => {
      if (e.target instanceof Node && menuRef.current?.contains(e.target)) return; // scrolling the list itself
      if (openRef.current) setOpen(null);
    };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [show, close, choose, active]);

  // keep the highlighted row in view
  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  if (!open) return null;
  return (
    <div
      ref={menuRef}
      className="sm-menu"
      role="listbox"
      style={{ left: open.left, top: open.up ? undefined : open.top, bottom: open.up ? window.innerHeight - open.top : undefined, minWidth: open.width, maxHeight: open.maxHeight }}
    >
      {open.items.map((it, i) =>
        it.kind === 'group' ? (
          <div key={`g${i}`} className="sm-group">{it.label}</div>
        ) : (
          <button
            key={`o${it.index}`}
            type="button"
            role="option"
            aria-selected={it.selected}
            disabled={it.disabled}
            data-active={i === active}
            className={`sm-item${it.selected ? ' sel' : ''}${i === active ? ' act' : ''}`}
            onMouseEnter={() => !it.disabled && setActive(i)}
            onClick={() => choose(open, it.index)}
          >
            <span className="sm-label">{it.label}</span>
            {it.selected && (
              <svg className="sm-check" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
            )}
          </button>
        )
      )}
    </div>
  );
}
