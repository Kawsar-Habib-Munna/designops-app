'use client';

// Screen 12 — Payments (client)। v3: এখন একটা কনসোলিডেটেড payments hub —
// Payment Schedule (timeline, বিদ্যমান SOW-signed project value থেকে), Payment
// Summary counts, ফিল্টারযোগ্য Payment History টেবিল (real CSV export সহ),
// আর একটা "View Payment Request" বাটন যেটা বর্তমান actionable (pending/
// processing) রিকোয়েস্টে নিয়ে যায় — Screen 14 (Payment History)-এর ডেটা
// এখানেই দেখানো হচ্ছে যেহেতু ইউজার এক্সপ্লিসিটলি এই কনসোলিডেটেড ভিউ চেয়েছেন,
// কোনো নতুন টেবিল/মডেল লাগেনি, বিদ্যমান invoices/payments-ই একমাত্র সোর্স।
//
// "Continue to Payment"/সাবমিশন এখনো dedicated Screen 13 (./confirm) রুটেই হয়
// (submit_payment RPC, proof আপলোড, correction/resubmit ফ্লো) — এই পাতা শুধু
// দেখায়/লিংক করে, কোনো ডুপ্লিকেট ফর্ম না। internal_note কলাম এখানে কখনো select
// করা হয় না — client-safe কলাম লিস্টই একমাত্র সুরক্ষা।

import { shortReceiptNo } from '@/lib/receiptNumber';
import ClientAvatar from '@/app/components/ClientAvatar';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';
import { fetchOwnClient, type ClientRecord } from '@/lib/clientPortal';
import { formatDateLong, todayISO } from '@/lib/format';
import { CURRENCY_SYMBOL, formatMoney } from '@/lib/currency';
import ReceiptPreviewModal from '@/app/components/ReceiptPreviewModal';
import PaymentStatement from '@/app/components/PaymentStatement';
import { AGENCY_INFO } from '@/lib/agencyInfo';
import { pickNextDue } from '@/lib/nextPayment';
import { renderReceiptPdf, renderDocumentImage } from '@/lib/receiptPdf';
import ClientBottomNav from '@/app/components/ClientBottomNav';
import '../../../client-shared.css';
import './payments.css';
import './payments-v2.css';

const ICONS: Record<string, string> = {
  grid: '<rect x="3" y="3" width="8" height="10" rx="2" fill="currentColor" fill-opacity="0.13"/><rect x="13" y="3" width="8" height="6" rx="2" fill="currentColor" fill-opacity="0.13"/><rect x="13" y="11" width="8" height="10" rx="2" fill="currentColor" fill-opacity="0.13"/><rect x="3" y="15" width="8" height="6" rx="2" fill="currentColor" fill-opacity="0.13"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" fill="currentColor" fill-opacity="0.13"/><path d="M3 10.5h18"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" fill="currentColor" fill-opacity="0.13"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" fill="currentColor" fill-opacity="0.13"/><path d="M14 3v5h5"/><path d="m9.5 14.5 1.8 1.8 3.2-3.6"/>',
  card: '<rect x="2.5" y="5" width="19" height="14" rx="2.5" fill="currentColor" fill-opacity="0.13"/><path d="M2.5 10h19"/><path d="M6.5 15h3.5"/>',
  message: '<path d="M20 4H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h3.5v3.5L12 17h8a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1Z" fill="currentColor" fill-opacity="0.13"/><path d="M8 9.5h8M8 12.5h5"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>',
  menu: '<path d="M3 6h18"/><path d="M3 12h18"/><path d="M3 18h18"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>',
  wallet: '<path d="M3 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2"/><path d="M3 7v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2H8"/><circle cx="16" cy="14" r="1.5"/>',
  shield: '<path d="M12 2 4 5v6c0 5 3.5 9 8 11 4.5-2 8-6 8-11V5z"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  calendarcheck: '<path d="M8 2v4"/><path d="M16 2v4"/><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M3 10h18"/><path d="m9 16 2 2 4-4"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
  arrow: '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 4.9.8c0 1.7-2.4 2-2.4 3.7"/><path d="M12 17h.01"/>',
  download: '<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M4 21h16"/>',
  alert: '<path d="M12 9v4"/><path d="M12 17h.01"/><circle cx="12" cy="12" r="9"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18"/><path d="M8 3v4"/><path d="M16 3v4"/>',
};
// one clean line style for every icon: thin round strokes, no tinted fills
const PLAIN_FILL = / fill="currentColor" fill-opacity="0\.\d+"/g;
function Icon({ name, size = 14 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: (ICONS[name] ?? '').replace(PLAIN_FILL, '') }} />;
}

type ProjectBrief = { id: string; name: string; client_id: string; budget: number | null };
type SowBrief = { id: string; sow_number: string | null; version: number; status: string; project_value: number | null; currency: string | null };
type Invoice = {
  id: string;
  request_number: string | null;
  payment_type: string;
  description: string | null;
  amount: number;
  currency: string;
  percentage: number | null;
  due_date: string | null;
  payment_method: string | null;
  status: string;
  sow_id: string | null;
  created_at: string;
};
type Payment = { id: string; invoice_id: string; payment_method: string | null; transaction_id: string | null; payment_date: string | null; confirmed_at: string | null; status: string; receipt_number: string | null };

const WHATSAPP_URL_BASE = 'https://wa.me/8801804409235';
const TABS = [
  { key: 'all', label: 'All' },
  { key: 'paid', label: 'Paid' },
  { key: 'pending', label: 'Pending' },
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'overdue', label: 'Overdue' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

function humanizeType(slug: string) {
  return slug.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

type RingSegment = { key: string; label: string; color: string; value: number };

// Ring (donut) of the project value split by payment status, with the paid share in the middle. Segments are stroked arcs
// with small gaps on a track; the legend next to it names every segment, so colour is never the only cue.
function PayRing({ segments, centerPct }: { segments: RingSegment[]; centerPct: number }) {
  const size = 156;
  const stroke = 18;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const total = segments.reduce((sum, seg) => sum + seg.value, 0);
  const visible = segments.filter((seg) => seg.value > 0);
  const gap = visible.length > 1 ? 3 : 0;
  return (
    <div className="pm-ring" role="img" aria-label={`${centerPct}% of the project value paid`}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--bg)" strokeWidth={stroke} />
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          {visible.map((seg, i) => {
            const before = visible.slice(0, i).reduce((sum, v) => sum + v.value, 0);
            const len = total > 0 ? (seg.value / total) * circ : 0;
            const dash = Math.max(len - gap, 0.5);
            return <circle key={seg.key} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={seg.color} strokeWidth={stroke} strokeDasharray={`${dash} ${circ - dash}`} strokeDashoffset={-((before / total) * circ)} />;
          })}
        </g>
      </svg>
      <div className="pm-ring-center">
        <span className="pm-ring-pct tabular">{centerPct}%</span>
        <span className="pm-ring-sub">paid</span>
      </div>
    </div>
  );
}

// compact progress ring used inside the KPI cards
function PayMiniRing({ pct }: { pct: number }) {
  const size = 46;
  const stroke = 5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, pct));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="dx-ring" aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border)" strokeWidth={stroke} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--positive)" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${(c * p) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
    </svg>
  );
}

function daysBetween(fromISO: string, toISO: string) {
  return Math.round((new Date(`${toISO}T00:00:00`).getTime() - new Date(`${fromISO}T00:00:00`).getTime()) / 86400000);
}

type ScheduleKey = Exclude<TabKey, 'all'> | 'other';
function scheduleStatus(inv: Invoice, today: string): { key: ScheduleKey; label: string } {
  if (inv.status === 'paid') return { key: 'paid', label: 'Paid' };
  if (inv.status === 'processing') return { key: 'pending', label: 'Pending' };
  if (inv.status === 'cancelled') return { key: 'other', label: 'Cancelled' };
  if (inv.status === 'failed') return { key: 'other', label: 'Failed' };
  if (inv.due_date && inv.due_date < today) return { key: 'overdue', label: 'Overdue' };
  return { key: 'upcoming', label: 'Upcoming' };
}

function downloadCsv(filename: string, rows: string[][]) {
  const csv = rows.map((r) => r.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ---- shared sidebar/topbar shell (identical structure to Screen 9/10) ----
function PaymentsShell({
  project,
  client,
  mobileNavOpen,
  setMobileNavOpen,
  onSignOut,
  children,
}: {
  project: { id: string; name: string };
  client: ClientRecord;
  mobileNavOpen: boolean;
  setMobileNavOpen: (v: boolean) => void;
  onSignOut: () => void;
  children: ReactNode;
}) {
  return (
    <div className="shell">
      <div className={`mobile-backdrop${mobileNavOpen ? ' open' : ''}`} onClick={() => setMobileNavOpen(false)}></div>
      <aside className={`sidebar${mobileNavOpen ? ' open' : ''}`}>
        <div>
          <div className="cp-brand cp-brand-sidebar">
            <span className="cp-brand-art">
              <img src="/sidebar-logo.webp" alt="FLOW 53 - Innovate-Design-Elevate" className="cp-brand-logo-combined" />
            </span>
            <button type="button" className="sidebar-close-btn" onClick={() => setMobileNavOpen(false)} aria-label="Close menu">
              <Icon name="close" size={16} />
            </button>
          </div>
          <nav className="nav-group">
            <Link href="/client/dashboard" className="nav-item">
              <Icon name="grid" /> Overview
            </Link>
            <Link href={`/client/project/${project.id}`} className="nav-item">
              <Icon name="folder" /> My Project
            </Link>
            <Link href={`/client/project/${project.id}/messages`} className="nav-item">
              <Icon name="message" /> Messages
            </Link>
            <Link href={`/client/project/${project.id}/files`} className="nav-item">
              <Icon name="file" /> Files
            </Link>
            <Link href={`/client/project/${project.id}/sow`} className="nav-item">
              <Icon name="doc" /> SOW
            </Link>
            <Link href={`/client/project/${project.id}/payments`} className="nav-item active">
              <Icon name="card" /> Payments
            </Link>
          </nav>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button type="button" className="icon-btn menu-btn" onClick={() => setMobileNavOpen(true)} aria-label="Open menu">
            <Icon name="menu" />
          </button>
          <span className="topbar-title">Payments</span>
                  <button type="button" className="topbar-avatar" aria-label="Sign out" onClick={() => { if (window.confirm('Sign out of your account?')) (onSignOut)(); }}>
            <ClientAvatar src={client.avatar_url} name={client.primary_contact ?? client.company_name} />
          </button>
</header>

        <header className="page-topbar">
          <div className="breadcrumb">
            <Link href="/client/dashboard">Client Portal</Link> / Payments
          </div>
          <a
            className="page-help-link"
            href={`${WHATSAPP_URL_BASE}?text=${encodeURIComponent(`Hi FLOW53, I have a question about my payments for ${project.name}.`)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Icon name="help" size={13} /> Need help?
          </a>
        <button type="button" className="profile-card topbar-profile" onClick={onSignOut} title="Sign out">
          <div className="avatar" style={{ width: 32, height: 32, fontSize: 12 }}>
            <ClientAvatar src={client.avatar_url} name={client.primary_contact ?? client.company_name} />
          </div>
          <div className="profile-meta">
            <div className="profile-name">{client.primary_contact ?? client.company_name}</div>
            <div className="profile-role">{client.company_name}</div>
          </div>
        </button>
</header>

        <main className="content">
          {children}
        </main>
      </div>
      <ClientBottomNav projectId={project.id} active="payments" />
    </div>
  );
}

export default function ClientPaymentsPage() {
  const params = useParams();
  const projectId = params.id as string;
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [project, setProject] = useState<ProjectBrief | null>(null);
  const [client, setClient] = useState<ClientRecord | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [sows, setSows] = useState<SowBrief[]>([]);
  const [filterTab, setFilterTab] = useState<TabKey>('all');

  const [viewingReceipt, setViewingReceipt] = useState<{ inv: Invoice; pay: Payment } | null>(null);
  const statementRef = useRef<HTMLDivElement>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState<'pdf' | 'image' | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      setLoadError(false);
      try {
        const own = await fetchOwnClient();
        if (!own) {
          router.replace('/client/sign-in');
          return;
        }
        const { data: projectData } = await supabase.from('projects').select('id, name, client_id, budget').eq('id', projectId).maybeSingle();
        if (!projectData || (projectData as ProjectBrief).client_id !== own.id) {
          router.replace('/client/dashboard');
          return;
        }
        setProject(projectData as ProjectBrief);
        setClient(own);

        const [invoicesRes, paymentsRes, sowsRes] = await Promise.all([
          supabase
            .from('invoices')
            .select('id, request_number, payment_type, description, amount, currency, percentage, due_date, payment_method, status, sow_id, created_at')
            .eq('project_id', projectId)
            .order('created_at', { ascending: true }),
          supabase.from('payments').select('id, invoice_id, payment_method, transaction_id, payment_date, confirmed_at, status, receipt_number').eq('project_id', projectId).order('created_at', { ascending: false }),
          supabase.from('sows').select('id, sow_number, version, status, project_value, currency').eq('project_id', projectId),
        ]);
        const invoiceRows = (invoicesRes.data as Invoice[]) ?? [];
        setInvoices(invoiceRows);
        setPayments((paymentsRes.data as Payment[]) ?? []);
        setSows((sowsRes.data as SowBrief[]) ?? []);

        const actionable = invoiceRows.find((i) => i.status === 'pending' || i.status === 'processing');
        if (actionable && actionable.status === 'pending') {
          await supabase.rpc('mark_invoice_viewed', { p_invoice_id: actionable.id });
        }

        setLoading(false);
      } catch {
        setLoadError(true);
        setLoading(false);
      }
    }

    load();
  }, [router, projectId]);

  async function handleSignOut() {
    await supabase.auth.signOut();
    router.push('/client');
  }

  if (loading) {
    return (
      <div className="client-portal client-payments-root">
        <div className="shell">
          <aside className="sidebar">
            <div style={{ height: 30 }} />
          </aside>
          <div className="main">
            <main className="content">
              <div className="skel" style={{ height: 60, marginBottom: 18 }} />
              <div className="skel" style={{ height: 320, marginBottom: 18 }} />
            </main>
          </div>
        </div>
      </div>
    );
  }

  if (loadError || !project || !client) {
    return (
      <div className="client-portal client-payments-root">
        <div className="pm-bare-shell">
          <div className="pm-state-card">
            <div className="pm-state-title">Unable to load payments</div>
            <p className="pm-state-sub">Please try again.</p>
            <div className="pm-state-actions">
              <button type="button" className="cp-btn cp-btn-primary" onClick={() => window.location.reload()}>
                Try Again
              </button>
              <Link href={`/client/project/${projectId}`} className="cp-btn cp-btn-secondary">
                Back to Project
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (invoices.length === 0) {
    return (
      <div className="client-portal client-payments-root">
        <PaymentsShell project={project} client={client} mobileNavOpen={mobileNavOpen} setMobileNavOpen={setMobileNavOpen} onSignOut={handleSignOut}>
          <div className="pm-state-card">
            <div className="pm-state-title">No payments yet</div>
            <p className="pm-state-sub">Payment requests will appear here when action is required.</p>
            <div className="pm-state-actions">
              <Link href={`/client/project/${project.id}`} className="cp-btn cp-btn-primary">
                Back to Project
              </Link>
            </div>
          </div>
        </PaymentsShell>
      </div>
    );
  }

  const today = todayISO();
  const signedSow = sows.find((s) => s.status === 'signed') ?? null;
  const currency = signedSow?.currency ?? invoices[0]?.currency ?? 'BDT';
  const sym = CURRENCY_SYMBOL[currency] ?? currency;
  const totalValue = signedSow?.project_value ?? project.budget ?? null;
  const totalPaid = invoices.filter((i) => i.status === 'paid').reduce((sum, i) => sum + i.amount, 0);
  const outstanding = totalValue != null ? Math.max(0, totalValue - totalPaid) : null;
  const paymentPct = totalValue && totalValue > 0 ? Math.min(100, Math.round((totalPaid / totalValue) * 100)) : 0;

  const actionable = invoices.find((i) => i.status === 'pending' || i.status === 'processing');

  const counts = { paid: 0, pending: 0, upcoming: 0, overdue: 0 };
  invoices.forEach((inv) => {
    const key = scheduleStatus(inv, today).key;
    if (key !== 'other') counts[key] += 1;
  });

  // amounts by status, for the ring / progress bar / installments chart
  const live = invoices.filter((inv) => scheduleStatus(inv, today).key !== 'other');
  const sumBy = (key: ScheduleKey) => live.filter((inv) => scheduleStatus(inv, today).key === key).reduce((sum, inv) => sum + inv.amount, 0);
  const amountBy = { paid: sumBy('paid'), pending: sumBy('pending'), upcoming: sumBy('upcoming'), overdue: sumBy('overdue') };
  const scheduledTotal = amountBy.paid + amountBy.pending + amountBy.upcoming + amountBy.overdue;
  const ringTotal = Math.max(totalValue ?? 0, scheduledTotal);
  const notYetRequested = Math.max(ringTotal - scheduledTotal, 0);
  const ringSegments: RingSegment[] = [
    { key: 'paid', label: 'Paid', color: 'var(--positive)', value: amountBy.paid },
    { key: 'pending', label: 'Awaiting confirmation', color: 'var(--warning)', value: amountBy.pending },
    { key: 'upcoming', label: 'Upcoming', color: 'var(--accent)', value: amountBy.upcoming },
    { key: 'overdue', label: 'Overdue', color: 'var(--danger)', value: amountBy.overdue },
    { key: 'rest', label: 'Not yet requested', color: 'var(--border)', value: notYetRequested },
  ];
  const countByKey: Record<string, number> = { paid: counts.paid, pending: counts.pending, upcoming: counts.upcoming, overdue: counts.overdue };
  const barMax = Math.max(...live.map((inv) => inv.amount), 1);
  // the payment to look at next: one waiting on the client or the team, else the soonest upcoming one
  const nextPayment =
    actionable ??
    [...invoices]
      .filter((inv) => ['upcoming', 'overdue'].includes(scheduleStatus(inv, today).key))
      .sort((a, b) => (a.due_date ?? '9999') .localeCompare(b.due_date ?? '9999'))[0] ??
    null;
  const nextStatus = nextPayment ? scheduleStatus(nextPayment, today) : null;
  // no invoice is waiting, but part of the project value is still to come: show the remaining balance
  const balanceNext = !nextPayment ? pickNextDue(invoices, null, true, { value: totalValue, currency }) : null;
  const nextDays = nextPayment?.due_date ? daysBetween(today, nextPayment.due_date) : null;

  const filteredInvoices = filterTab === 'all' ? invoices : invoices.filter((inv) => scheduleStatus(inv, today).key === filterTab);
  const tableRows = [...filteredInvoices].reverse();

  function handleExport() {
    if (!project) return;
    // the agency details come first ("Billed by"), then a blank line, then one row per payment
    const rows: string[][] = [['Billed by', AGENCY_INFO.name, AGENCY_INFO.address, AGENCY_INFO.email], [], ['Payment', 'Description', 'Amount', 'Currency', 'Date', 'Method', 'Status', 'Receipt']];
    invoices.forEach((inv) => {
      const pay = payments.find((p) => p.invoice_id === inv.id);
      const status = scheduleStatus(inv, today);
      rows.push([inv.request_number ?? '', inv.description || humanizeType(inv.payment_type), inv.amount.toFixed(2), inv.currency, pay?.payment_date ?? inv.due_date ?? '', pay?.payment_method ?? inv.payment_method ?? '', status.label, pay?.receipt_number ?? '']);
    });
    downloadCsv(`payments-${project.name.replace(/\s+/g, '-').toLowerCase()}.csv`, rows);
  }

  // the whole payment statement as a PDF or one tall image
  async function handleExportDocument(kind: 'pdf' | 'image') {
    if (!project) return;
    const node = statementRef.current;
    setExportOpen(false);
    setExportError(null);
    if (!node) return;
    setExporting(kind);
    try {
      const name = `payments-${project.name.replace(/\s+/g, '-').toLowerCase()}`;
      const blob = kind === 'pdf' ? (await renderReceiptPdf(node)).blob : await renderDocumentImage(node);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${name}.${kind === 'pdf' ? 'pdf' : 'png'}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setExportError("Couldn't create the file. Please try again.");
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className="client-portal client-payments-root">
      <PaymentsShell project={project} client={client} mobileNavOpen={mobileNavOpen} setMobileNavOpen={setMobileNavOpen} onSignOut={handleSignOut}>
        <div className="dx">
          {/* ---- hero ---- */}
          <section className="dx-hero">
            <div className="dx-hero-text">
              <div className="dx-eyebrow">
                <span className="dx-date-icon"><Icon name="folder" size={14} /></span>
                {project.name}
              </div>
              <div className="dx-greet">
                <span className="dx-pay-mark"><Icon name="wallet" size={26} /></span>
                <div className="dx-greet-text">
                  <h1 className="dx-title">Your payments</h1>
                  <p className="dx-sub">Track your project payments, balances and receipts in one place.</p>
                </div>
              </div>
              {exportError && <p className="dx-export-error">{exportError}</p>}
              <div className="dx-hero-actions">
                {actionable && (
                  <Link href={`/client/project/${project.id}/payments/confirm`} className="btn btn-accent">
                    <Icon name="doc" size={13} /> {actionable.status === 'processing' ? 'View submission' : 'View payment request'}
                  </Link>
                )}
                <div className="dx-export">
                  <button type="button" className="btn btn-ghost" onClick={() => setExportOpen((v) => !v)} aria-haspopup="menu" aria-expanded={exportOpen} disabled={exporting !== null}>
                    <Icon name="download" size={13} /> {exporting ? 'Preparing…' : 'Export'}
                  </button>
                  {exportOpen && (
                    <>
                      <div className="dx-export-backdrop" onClick={() => setExportOpen(false)} />
                      <div className="dx-export-menu" role="menu">
                        <button type="button" role="menuitem" onClick={() => handleExportDocument('pdf')}>
                          <Icon name="doc" size={14} /> <span><strong>PDF statement</strong><small>Printable, A4</small></span>
                        </button>
                        <button type="button" role="menuitem" onClick={() => handleExportDocument('image')}>
                          <Icon name="image" size={14} /> <span><strong>Image (PNG)</strong><small>One picture, easy to share</small></span>
                        </button>
                        <button type="button" role="menuitem" onClick={() => { setExportOpen(false); handleExport(); }}>
                          <Icon name="download" size={14} /> <span><strong>CSV spreadsheet</strong><small>For Excel or Sheets</small></span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
            <div className="dx-hero-progress">
              <div className="dx-ring-col">
                <div className="dx-hero-ring">
                  <PayRing segments={ringSegments} centerPct={paymentPct} />
                </div>
                <span className="dx-ring-currency">{currency} ({sym})</span>
              </div>
              <ul className="dx-hero-stats">
                <li>
                  <span className="dx-hero-stat-label">Paid</span>
                  <strong>{formatMoney(totalPaid, currency)}</strong>
                </li>
                <li>
                  <span className="dx-hero-stat-label">Outstanding</span>
                  <strong>{outstanding != null ? formatMoney(outstanding, currency) : '—'}</strong>
                </li>
              </ul>
            </div>
          </section>

          {/* ---- what needs attention ---- */}
          {actionable ? (
            <section className="dx-action">
              <div className="dx-action-head">
                <div className="dx-action-icon">
                  <Icon name={actionable.status === 'processing' ? 'clock' : 'card'} size={18} />
                </div>
                <span className="dx-action-label">{actionable.status === 'processing' ? 'Awaiting confirmation' : actionable.due_date && actionable.due_date < today ? 'Payment overdue' : 'Payment due'}</span>
                {actionable.status !== 'processing' && actionable.due_date && (
                  <span className="dx-action-due"><Icon name="calendar" size={14} /> Due : {new Date(`${actionable.due_date.slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                )}
              </div>
              <div className="dx-action-row">
                <div className="dx-action-body dx-action-money">
                  <div className="dx-action-amount tabular">{formatMoney(actionable.amount, actionable.currency)}</div>
                  <div className="dx-action-title">{actionable.description || humanizeType(actionable.payment_type)}</div>
                  <p className="dx-action-desc">
                    {actionable.status === 'processing'
                      ? 'We received your payment details and are confirming them.'
                      : actionable.due_date
                        ? `${nextDays != null && nextDays >= 0 ? (nextDays === 0 ? 'Due today.' : `Due in ${nextDays} day${nextDays === 1 ? '' : 's'}.`) : 'This payment is past its due date.'}`
                        : 'Due before project completion.'}
                  </p>
                </div>
                <div className="dx-action-cta">
                  <Link href={`/client/project/${project.id}/payments/confirm`} className="btn btn-accent">
                    {actionable.status === 'processing' ? 'View submission' : 'Pay now'}
                  </Link>
                </div>
              </div>
            </section>
          ) : (
            <section className="dx-clear">
              <span className="dx-clear-icon">
                <Icon name="check" size={22} />
              </span>
              <div className="dx-clear-body">
                <div className="dx-clear-title-row">
                  <div className="dx-clear-title">You&apos;re all caught up</div>
                  <span className="dx-clear-pill">
                    <span className="dx-clear-dot" />
                    Up to date
                  </span>
                </div>
                <p className="dx-clear-desc">No payment is waiting on you right now. Receipts stay available in the history below.</p>
              </div>
            </section>
          )}

          {/* ---- key numbers ---- */}
          <section className="dx-kpis">
            <Link href={`/client/project/${project.id}/sow`} className="dx-kpi">
              <span className="dx-kpi-top">
                <span className="dx-kpi-icon dx-tone-accent"><Icon name="card" size={20} /></span>
                <span className="dx-kpi-go" aria-hidden="true"><Icon name="arrow" size={14} /></span>
              </span>
              <span className="dx-kpi-label">Project value</span>
              <strong className="dx-kpi-value">{totalValue != null ? formatMoney(totalValue, currency) : '—'}</strong>
              <span className="dx-kpi-sub">{signedSow ? `Per signed ${signedSow.sow_number ?? `v${signedSow.version}`}` : 'Agreed project total'}</span>
            </Link>
            <Link href="#payment-history" className="dx-kpi">
              <span className="dx-kpi-top">
                <span className="dx-kpi-icon dx-tone-green"><Icon name="wallet" size={20} /></span>
                <span className="dx-kpi-go" aria-hidden="true"><Icon name="arrow" size={14} /></span>
                <span className="dx-kpi-mini" aria-hidden="true">
                  <PayMiniRing pct={paymentPct} />
                  <span className="dx-kpi-mini-num">{paymentPct}%</span>
                </span>
              </span>
              <span className="dx-kpi-label">Total paid</span>
              <strong className="dx-kpi-value">{formatMoney(totalPaid, currency)}</strong>
              <span className="dx-kpi-sub">{counts.paid} payment{counts.paid === 1 ? '' : 's'} confirmed</span>
            </Link>
            <Link href="#payment-schedule" className="dx-kpi">
              <span className="dx-kpi-top">
                <span className="dx-kpi-icon dx-tone-amber"><Icon name="clock" size={20} /></span>
                <span className="dx-kpi-go" aria-hidden="true"><Icon name="arrow" size={14} /></span>
              </span>
              <span className="dx-kpi-label">Outstanding</span>
              <strong className="dx-kpi-value">{outstanding != null ? formatMoney(outstanding, currency) : '—'}</strong>
              <span className="dx-kpi-sub">{counts.overdue > 0 ? `${counts.overdue} overdue` : counts.upcoming + counts.pending > 0 ? `${counts.upcoming + counts.pending} still to come` : 'Nothing left to pay'}</span>
            </Link>
            <Link href={actionable ? `/client/project/${project.id}/payments/confirm` : "#payment-schedule"} className="dx-kpi">
              <span className="dx-kpi-top">
                <span className="dx-kpi-icon dx-tone-blue"><Icon name="calendarcheck" size={20} /></span>
                <span className="dx-kpi-go" aria-hidden="true"><Icon name="arrow" size={14} /></span>
              </span>
              <span className="dx-kpi-label">{nextPayment ? 'Next payment' : 'No payment due'}</span>
              <strong className="dx-kpi-value">{nextPayment ? formatMoney(nextPayment.amount, nextPayment.currency) : '—'}</strong>
              <span className={`dx-kpi-sub${nextDays != null && nextDays < 0 ? ' dx-warn' : ''}`}>
                {nextPayment ? (nextPayment.due_date ? `${formatDateLong(nextPayment.due_date)}${nextDays != null ? ` · ${nextDays < 0 ? `${-nextDays}d overdue` : nextDays === 0 ? 'today' : `in ${nextDays}d`}` : ''}` : 'Due before project completion') : 'All settled'}
              </span>
            </Link>
          </section>

          {/* ---- payment history ---- */}
          <section className="dx-card" id="payment-history">
            <div className="dx-card-head">
              <div>
                <h2 className="dx-card-title">Payment history</h2>
                <div className="dx-row-sub">Every payment request and transaction.</div>
              </div>
            </div>
            <div className="ph-tabs" role="tablist">
              {TABS.map((t) => {
                const n = t.key === 'all' ? invoices.length : counts[t.key];
                return (
                  <button key={t.key} type="button" role="tab" aria-selected={filterTab === t.key} className={`ph-tab${filterTab === t.key ? ' active' : ''}`} onClick={() => setFilterTab(t.key)}>
                    {t.label}
                    <span className="ph-tab-count">{n}</span>
                  </button>
                );
              })}
            </div>
            <div className="ph-wrap">
              <table className="ph-table">
                <thead>
                  <tr>
                    <th>Payment</th>
                    <th>Date</th>
                    <th>Method</th>
                    <th>Status</th>
                    <th className="ph-right">Amount</th>
                    <th className="ph-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {tableRows.length === 0 ? (
                    <tr className="ph-empty-row">
                      <td colSpan={6}>No payments in this category.</td>
                    </tr>
                  ) : (
                    tableRows.map((inv) => {
                      const status = scheduleStatus(inv, today);
                      const pay = payments.find((p) => p.invoice_id === inv.id);
                      return (
                        <tr key={inv.id}>
                          <td data-label="Payment">
                            <div className="ph-name">{inv.description || humanizeType(inv.payment_type)}</div>
                            {inv.request_number && <div className="ph-ref">{inv.request_number}</div>}
                          </td>
                          <td data-label="Date">{status.key === 'paid' && pay?.payment_date ? formatDateLong(pay.payment_date) : inv.due_date ? formatDateLong(inv.due_date) : '—'}</td>
                          <td data-label="Method">{pay?.payment_method ?? inv.payment_method ?? '—'}</td>
                          <td data-label="Status">
                            <span className={`ps-status ${status.key}`}>
                              <span className="ps-status-icon">
                                <Icon name={status.key === 'paid' ? 'check' : status.key === 'pending' ? 'clock' : status.key === 'overdue' ? 'alert' : 'calendar'} size={8} />
                              </span>
                              {status.label}
                            </span>
                          </td>
                          <td data-label="Amount" className="ph-right ph-amount tabular">{formatMoney(inv.amount, inv.currency)}</td>
                          <td data-label="Action" className="ph-right">
                            {status.key === 'paid' && pay ? (
                              <button type="button" className="ph-action" onClick={() => setViewingReceipt({ inv, pay })} title={pay.receipt_number ?? undefined}>
                                <Icon name="doc" size={14} /> View receipt
                              </button>
                            ) : inv.status === 'pending' || inv.status === 'processing' ? (
                              <Link href={`/client/project/${project.id}/payments/confirm`} className="ph-action primary">
                                {inv.status === 'processing' ? 'View submission' : 'Pay now'} <Icon name="arrow" size={13} />
                              </Link>
                            ) : (
                              <span className="ph-none">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <div className="dx-quad">
          <div className="dx-pair">
            {/* ---- progress ---- */}
            <section className="dx-card">
              <div className="dx-card-head">
                <h2 className="dx-card-title"><span className="dx-title-ico"><Icon name="wallet" size={15} /></span>Payment progress</h2>
              </div>
              <div className="pg-donut">
                <PayRing segments={ringSegments} centerPct={paymentPct} />
                <span className="dx-ring-currency">{currency} ({sym})</span>
              </div>
              <ul className="pm-legend">
                {ringSegments.map((seg) => (
                  <li key={seg.key}>
                    <span className="pm-legend-dot" style={{ background: seg.color }} />
                    <span className="pm-legend-label">{seg.label}</span>
                    {countByKey[seg.key] != null && <span className="pm-legend-count">{countByKey[seg.key]}</span>}
                    <b className="pm-legend-amount tabular">{formatMoney(seg.value, currency)}</b>
                  </li>
                ))}
              </ul>
            </section>

            {/* ---- installments ---- */}
            <section className="dx-card">
              <div className="dx-card-head">
                <h2 className="dx-card-title"><span className="dx-title-ico"><Icon name="card" size={15} /></span>Installments</h2>
              </div>
              <div className="pm-bars" role="list" aria-label="Installment amounts">
                {live.map((inv) => {
                  const st = scheduleStatus(inv, today);
                  return (
                    <div className="pm-bar-col" role="listitem" key={inv.id} title={`${inv.description || humanizeType(inv.payment_type)} — ${formatMoney(inv.amount, inv.currency)} (${st.label})`}>
                      <span className="pm-bar-value tabular">{formatMoney(inv.amount, inv.currency)}</span>
                      <div className="pm-bar-slot">
                        <span className={`pm-bar ${st.key}`} style={{ height: `${Math.max((inv.amount / barMax) * 100, 4)}%` }} />
                      </div>
                      <span className="pm-bar-label">{humanizeType(inv.payment_type)}</span>
                      <span className={`pm-bar-status ${st.key}`}>{st.label}</span>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          <div className="dx-cols">
            <div className="dx-col">
              {/* ---- payment schedule ---- */}
              <section className="dx-card" id="payment-schedule">
                <div className="dx-card-head">
                  <h2 className="dx-card-title"><span className="dx-title-ico"><Icon name="calendar" size={15} /></span>Payment schedule</h2>
                </div>
                {signedSow && (
                  <div className="ps-source">
                    <span>Based on signed {signedSow.sow_number ?? `v${signedSow.version}`} · v{signedSow.version}.0</span>
                    <Link href={`/client/project/${project.id}/sow`} className="dx-link">View SOW</Link>
                  </div>
                )}
                {nextPayment && (
                  <div className="ps-next">
                    <div className="ps-next-label">Next payment due</div>
                    <div className="ps-next-row">
                      <div className="ps-next-main">
                        <strong className="ps-next-amount tabular">{formatMoney(nextPayment.amount, nextPayment.currency)}</strong>
                        <span className="ps-next-for">{nextPayment.description || humanizeType(nextPayment.payment_type)}</span>
                      </div>
                      <span className={`ps-next-date${nextDays != null && nextDays < 0 ? ' late' : ''}`}>
                        {nextPayment.due_date
                          ? `Due ${formatDateLong(nextPayment.due_date)}${nextDays != null ? ` · ${nextDays < 0 ? `${-nextDays} day${-nextDays === 1 ? '' : 's'} overdue` : nextDays === 0 ? 'today' : `in ${nextDays} day${nextDays === 1 ? '' : 's'}`}` : ''}`
                          : 'Due date to be confirmed'}
                      </span>
                    </div>
                  </div>
                )}
                {balanceNext && (
                  <div className="ps-next">
                    <div className="ps-next-label">Next payment due</div>
                    <div className="ps-next-row">
                      <div className="ps-next-main">
                        <strong className="ps-next-amount tabular">{formatMoney(balanceNext.amount, balanceNext.currency)}</strong>
                        <span className="ps-next-for">{balanceNext.description}</span>
                      </div>
                      <span className="ps-next-date">We will send a payment request</span>
                    </div>
                  </div>
                )}
                {invoices.length > 0 && (() => {
                  const paidCount = invoices.filter((i) => scheduleStatus(i, today).key === 'paid').length;
                  return (
                    <div className="ps-summary">
                      <div className="ps-summary-row"><span>Installments paid</span><strong>{paidCount} of {invoices.length}</strong></div>
                      <div className="ps-summary-bar" aria-hidden="true"><span style={{ width: `${Math.round((paidCount / invoices.length) * 100)}%` }} /></div>
                    </div>
                  );
                })()}
                <div className="ps-cols" aria-hidden="true"><span>Installment</span><span>Amount</span><span>Status</span></div>
                <ol className="ps-list">
                  {invoices.map((inv) => {
                    const status = scheduleStatus(inv, today);
                    const pay = payments.find((p) => p.invoice_id === inv.id);
                    const isNext = !!actionable && actionable.id === inv.id;
                    const whenText = status.key === 'paid' && pay?.payment_date ? `Paid on ${formatDateLong(pay.payment_date)}` : inv.due_date ? `Due ${formatDateLong(inv.due_date)}` : 'Due before project completion';
                    return (
                      <li className={`ps-item ${status.key}${isNext ? ' next' : ''}`} key={inv.id}>
                        <span className="ps-marker"><Icon name={status.key === 'paid' ? 'check' : status.key === 'pending' ? 'clock' : status.key === 'overdue' ? 'alert' : 'calendar'} size={14} /></span>
                        <div className="ps-body">
                          <div className="ps-name">{inv.description || humanizeType(inv.payment_type)}</div>
                          <div className="ps-sub">{inv.percentage != null && <span className="ps-pct">{inv.percentage}%</span>}<span className="ps-when"><Icon name="calendar" size={12} />{whenText}</span></div>
                        </div>
                        <div className="ps-side">
                          <span className={`ps-status ${status.key}`}>
                            <span className="ps-status-icon">
                              <Icon name={status.key === 'paid' ? 'check' : status.key === 'pending' ? 'clock' : status.key === 'overdue' ? 'alert' : 'calendar'} size={8} />
                            </span>
                            {status.label}
                          </span>
                          <div className="ps-amount tabular">{formatMoney(inv.amount, inv.currency)}</div>
                        </div>
                        {(pay?.receipt_number || isNext) && (
                          <div className="ps-actions">
                            {isNext && (
                              <Link href={`/client/project/${project.id}/payments/confirm`} className="btn btn-accent btn-sm">
                                {inv.status === 'processing' ? 'View submission' : 'Pay now'}
                              </Link>
                            )}
                            {pay?.receipt_number && (
                              <button type="button" className="ps-link" onClick={() => setViewingReceipt({ inv, pay })}>
                                <Icon name="doc" size={13} /> Receipt {shortReceiptNo(pay.receipt_number)}
                              </button>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </section>

            </div>

            <div className="dx-col">
              {/* ---- need help / trust ---- */}
              <section className="dx-card dx-trust">
                <div className="dx-card-head">
                  <h2 className="dx-card-title"><span className="dx-title-ico"><Icon name="shield" size={15} /></span>Secure &amp; transparent</h2>
                </div>
                <p className="dx-empty">Your payment information is only visible to you and your project team. Receipts are available once payments are confirmed. We never store your card or bank details.</p>
                <a
                  href={`${WHATSAPP_URL_BASE}?text=${encodeURIComponent(`Hi FLOW53, I have a question about my payments for ${project.name}.`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-ghost btn-sm"
                >
                  <Icon name="help" size={13} /> Ask your project manager
                </a>
              </section>
            </div>
          </div>
          </div>
        </div>
      </PaymentsShell>

      <div className="receipt-doc-offscreen" aria-hidden="true">
        <PaymentStatement
          docRef={statementRef}
          data={{
            generatedText: formatDateLong(today),
            clientName: client.primary_contact ?? client.company_name,
            company: client.primary_contact ? client.company_name : null,
            projectName: project.name,
            currencyLabel: `${currency} (${sym})`,
            totalText: totalValue != null ? formatMoney(totalValue, currency) : '—',
            paidText: formatMoney(totalPaid, currency),
            outstandingText: outstanding != null ? formatMoney(outstanding, currency) : '—',
            rows: invoices.map((inv) => {
              const pay = payments.find((p) => p.invoice_id === inv.id);
              const st = scheduleStatus(inv, today);
              return {
                ref: inv.request_number,
                description: inv.description || humanizeType(inv.payment_type),
                dateText: st.key === 'paid' && pay?.payment_date ? formatDateLong(pay.payment_date) : inv.due_date ? formatDateLong(inv.due_date) : '—',
                amountText: formatMoney(inv.amount, inv.currency),
                status: st.label,
                method: pay?.payment_method ?? inv.payment_method,
                transactionId: pay?.transaction_id ?? null,
              };
            }),
          }}
        />
      </div>

      {viewingReceipt && project && client && (
        <ReceiptPreviewModal
          title={`${shortReceiptNo(viewingReceipt.pay.receipt_number) ?? viewingReceipt.inv.request_number ?? 'Receipt'}.pdf`}
          subtitle="Payment receipt"
          onClose={() => setViewingReceipt(null)}
          data={{
            receiptNumber: viewingReceipt.pay.receipt_number,
            requestNumber: viewingReceipt.inv.request_number,
            dateText: formatDateLong(viewingReceipt.pay.payment_date),
            confirmedText: viewingReceipt.pay.confirmed_at ? formatDateLong(viewingReceipt.pay.confirmed_at) : null,
            clientName: client.primary_contact ?? client.company_name,
            company: client.primary_contact ? client.company_name : null,
            projectName: project.name,
            description: viewingReceipt.inv.description || humanizeType(viewingReceipt.inv.payment_type),
            currency: viewingReceipt.inv.currency,
            amount: viewingReceipt.inv.amount,
            method: viewingReceipt.pay.payment_method,
            transactionId: viewingReceipt.pay.transaction_id,
            nextDue: pickNextDue(invoices, viewingReceipt.inv.id, true, { value: totalValue, currency }),
            projectTotal: totalValue,
          }}
        />
      )}
    </div>
  );
}
