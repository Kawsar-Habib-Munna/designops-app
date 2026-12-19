// The headline-number card shared by the management pages: the same card as the stat cards on the Projects page
// (icon, arrow, number, progress ring, caption). Colour comes from the tone-* class, the ring shows `share` (0 to 1).

const ICONS = {
  layers: '<path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="M9 12l2 2 4-4"/><circle cx="12" cy="12" r="9"/>',
  wallet: '<path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  coins: '<circle cx="8" cy="8" r="6"/><path d="M18.1 10.4A6 6 0 1 1 10.4 18.1"/><path d="M7 6h1v4"/>',
  hourglass: '<path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.2a2 2 0 0 0-.6-1.4L12 12l-4.4 4.4a2 2 0 0 0-.6 1.4V22"/><path d="M7 2v4.2a2 2 0 0 0 .6 1.4L12 12l4.4-4.4a2 2 0 0 0 .6-1.4V2"/>',
  arrow: '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
};
export type StatIcon = Exclude<keyof typeof ICONS, 'arrow'>;

function Icon({ name, size = 16 }: { name: keyof typeof ICONS; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}

export default function PmStat({ id, tone, icon, value, label, share, foot, active = false, onClick }: { id: string; tone: string; icon: StatIcon; value: string | number | undefined; label: string; share: number; foot: string; active?: boolean; onClick: () => void }) {
  const pct = Math.max(0, Math.min(1, share));
  return (
    <button type="button" className={`pj-stat tone-${tone}${active ? ' is-selected' : ''}`} onClick={onClick} aria-pressed={active} aria-label={`Show ${label}`}>
      <span className="pj-stat-top">
        <span className="pj-stat-icon"><Icon name={icon} size={17} /></span>
        <span className="pj-stat-go" aria-hidden="true"><Icon name="arrow" size={13} /></span>
      </span>
      <span className="pj-stat-main">
        <span className="pj-stat-text">
          <b className="tabular">{value === undefined ? '—' : value}</b>
          <span>{label}</span>
        </span>
        <span className="pj-stat-ring" aria-hidden="true">
          <svg viewBox="0 0 48 48">
            <defs>
              <linearGradient id={`st-grad-${id}`} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" style={{ stopColor: 'var(--tone)' }} />
                <stop offset="100%" style={{ stopColor: 'color-mix(in srgb, var(--tone) 55%, #ffffff)' }} />
              </linearGradient>
            </defs>
            <circle cx={24} cy={24} r={20} fill="none" stroke="color-mix(in srgb, var(--tone) 12%, var(--surface))" strokeWidth={3.5} />
            {pct > 0 && <circle cx={24} cy={24} r={20} fill="none" stroke={`url(#st-grad-${id})`} strokeWidth={3.5} strokeLinecap="round" strokeDasharray={125.66} strokeDashoffset={125.66 - pct * 125.66} transform="rotate(-90 24 24)" />}
          </svg>
          <span className="pj-stat-ring-pct tabular">{Math.round(pct * 100)}%</span>
        </span>
      </span>
      <span className="pj-stat-foot"><i />{foot}</span>
    </button>
  );
}
