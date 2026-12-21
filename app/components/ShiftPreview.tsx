'use client';

// A preview of the week's schedule as a page, with the PDF and the picture made from it (download or share), the same way the tasks
// previews work. The sheet is laid out at a fixed page width; the visible copy is shrunk to fit and the files come from a hidden
// full-size copy. Frame classes come from hired-tasks.css, the sheet's own look from shift-preview.css.

import { useEffect, useMemo, useRef, useState } from 'react';
import './hired-tasks.css';
import './shift-preview.css';
import { renderDocumentImage, renderReceiptPdf } from '@/lib/receiptPdf';
import { hoursLabel, range12, type Row } from '@/lib/shifts';
import { DAY_NAMES, weekHeading } from './ShiftGrid';

const PAGE_W = 794;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dmy = (iso: string) => `${iso.slice(8)} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

export default function ShiftPreview({ rows, days, today, onClose }: { rows: Row[]; days: string[]; today: string; onClose: () => void }) {
  const sheet = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, Math.max(0.3, (el.clientWidth - 24) / PAGE_W)));
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const heading = weekHeading(days[0], days[6]);
  const total = rows.reduce((s, r) => s + r.minutes, 0);
  const dayTotal = days.map((_, i) => rows.reduce((s, r) => s + r.cells[i].minutes, 0));
  // what the sheet shows, so the files are made again when it changes
  const key = useMemo(
    () => `${days[0]}|${rows.map((r) => `${r.person.id}:${r.cells.map((c) => `${c.kind}${c.slots.map((s) => s.start + s.end).join(',')}${c.tasks.map((t) => t.id + t.status).join(',')}`).join('/')}`).join(';')}`,
    [rows, days],
  );
  const [made, setMade] = useState<{ key: string; pdf: File | null; image: File | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const ready = !!made && made.key === key && !!made.pdf && !!made.image;
  const failed = !!made && made.key === key && (!made.pdf || !made.image);
  const empty = rows.length === 0;

  useEffect(() => {
    if (empty) return;
    let cancelled = false;
    (async () => {
      try {
        await document.fonts?.ready;
        await new Promise((r) => window.setTimeout(r, 200)); // let the full-size copy finish drawing
        if (cancelled || !sheet.current) return;
        const name = (ext: string) => `shifts-${days[0]}.${ext}`;
        const pdf = new File([(await renderReceiptPdf(sheet.current, { x: 8, y: 10 })).blob], name('pdf'), { type: 'application/pdf' });
        if (cancelled || !sheet.current) return;
        const image = new File([await renderDocumentImage(sheet.current, { x: 8, y: 10 })], name('png'), { type: 'image/png' });
        if (!cancelled) setMade({ key, pdf, image });
      } catch {
        if (!cancelled) setMade({ key, pdf: null, image: null });
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key stands for what the sheet shows; attempt is the retry button
  }, [key, empty, attempt]);

  const flash = (m: string) => {
    setNote(m);
    window.setTimeout(() => setNote(null), 3500);
  };
  function save(file: File) {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    URL.revokeObjectURL(url);
  }
  async function share(kind: 'pdf' | 'image') {
    const file = made?.[kind];
    if (!file) return;
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: 'Shifts' });
      else {
        save(file);
        flash('Sharing a file is not available here, so it was saved.');
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) flash('Could not share the file.');
    }
  }

  const body = (
    <>
      <div className="ss-head">
        <div>
          <div className="ss-brand">FLOW 53</div>
          <div className="ss-sub">Shifts · {heading}</div>
        </div>
        <div className="ss-date">{dmy(today)}</div>
      </div>
      <table className="ss-table">
        <thead>
          <tr>
            <th className="ss-name">Team</th>
            {days.map((d, i) => (
              <th key={d}>{Number(d.slice(8))} {DAY_NAMES[i]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.person.id}>
              <th className="ss-name" scope="row">
                <b>{r.person.full_name}</b>
                <em>{r.shifts > 0 ? `${hoursLabel(r.minutes)} · ${r.shifts} shift${r.shifts === 1 ? '' : 's'}` : 'No shifts set'}</em>
              </th>
              {r.cells.map((c) => (
                <td key={c.date} className={c.kind === 'off' ? 'off' : undefined}>
                  {c.kind === 'off' ? (
                    <span className="ss-off">Day off</span>
                  ) : (
                    <>
                      {c.slots.map((s, i) => (
                        <b className={`ss-time c${i % 4}`} key={s.start}>{range12(s.start, s.end)}</b>
                      ))}
                      {c.tasks.map((t) => (
                        <span key={t.id} className={`ss-task${t.status === 'done' ? ' done' : ''}`}>{t.title}</span>
                      ))}
                      {c.slots.length === 0 && c.tasks.length === 0 && <span className="ss-empty">—</span>}
                    </>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th className="ss-name">Total hours <b>{hoursLabel(total)}</b></th>
            {dayTotal.map((m, i) => (
              <td key={days[i]} className="ss-total">{hoursLabel(m)}</td>
            ))}
          </tr>
        </tfoot>
      </table>
    </>
  );

  return (
    <div className="ht-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="ht-preview" role="dialog" aria-modal="true" aria-label="Preview of the schedule">
        <div className="ht-preview-bar">
          <div><b>Shifts</b><small>{heading}</small></div>
          <button type="button" className="ht-preview-close" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="ht-preview-actions">
          <button type="button" className="btn btn-accent btn-sm" onClick={() => void share('pdf')} disabled={!ready || empty}>{ready || empty ? 'Share PDF' : 'Preparing…'}</button>
          <button type="button" className="btn btn-accent btn-sm" onClick={() => void share('image')} disabled={!ready || empty}>{ready || empty ? 'Share image' : 'Preparing…'}</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => made?.pdf && save(made.pdf)} disabled={!ready || empty}>Download PDF</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => made?.image && save(made.image)} disabled={!ready || empty}>Download image</button>
        </div>
        {!empty && (
          <div className={`ht-preview-status${ready ? ' ok' : failed ? ' bad' : ''}`} role="status">
            {note ?? (ready ? '✓ The PDF and the image are ready' : failed ? 'Could not prepare the files. ' : 'Preparing the PDF and the image…')}
            {failed && !note && <button type="button" onClick={() => { setMade(null); setAttempt((n) => n + 1); }}>Try again</button>}
          </div>
        )}
        <div className="ht-preview-scroll" ref={scroll}>
          {empty ? <p className="ss-none">There is nobody to show.</p> : <div className="ss-sheet ss-sheet-view" style={{ zoom: scale }}>{body}</div>}
        </div>
      </div>
      {/* the full-size copy the PDF and the picture are made from; never seen */}
      {!empty && <div className="ss-sheet ss-sheet-capture" ref={sheet} aria-hidden="true">{body}</div>}
    </div>
  );
}
