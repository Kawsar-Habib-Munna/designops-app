'use client';

// Screen 12 — Payment Request (admin)। বিদ্যমান invoices/payments টেবিল রিইউজ
// (ফেজ ১৪) — SOW-এর ঠিক same draft/sent প্যাটার্ন: draft ক্লায়েন্টের কাছে RLS-এই
// অদৃশ্য, request_number sow_number-এর মতো অটো-জেনারেটেড, sent_at/viewed_at real
// ট্র্যাকিং (mark_invoice_viewed RPC)। Payment amount কখনো signedSow.project_value-এর
// বিপরীতে চেক করা হয় বাকি (non-cancelled) ইনভয়েসগুলোর যোগফল দিয়ে — "amount
// differs from SOW schedule" ওয়ার্নিং ফ্যাব্রিকেটেড parsing না করে real ডেটা থেকে।
//
// Screen 13 (client-side transaction submission, submit_payment RPC ও admin-এর
// "Confirm Payment" রিভিউ) অপরিবর্তিত রাখা হয়েছে — এটা পরবর্তী স্ক্রিন, এখানে শুধু
// রিইউজ করা হলো যাতে পুরনো ফ্লো ভেঙে না যায়।

import { Fragment, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import '../project.css';
import './payments.css';
import { supabase } from '@/lib/supabaseClient';
import { useSession } from '@/lib/useSession';
import { todayISO, formatDateLong } from '@/lib/format';
import { shortReceiptNo } from '@/lib/receiptNumber';
import { pickNextDue } from '@/lib/nextPayment';

// "29 Oct 2026"
function formatBnDate(d: string | null | undefined): string {
  return d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
}
import { currencySymbol, formatMoney } from '@/lib/currency';
import { uploadFileToDrive } from '@/lib/driveUpload';
import SignInScreen from '@/app/components/SignInScreen';
import RichTextField from '@/app/components/RichTextField';
import ReceiptPreviewModal from '@/app/components/ReceiptPreviewModal';
import PaymentRequestDocument from '@/app/components/PaymentRequestDocument';
import ShareLinkButtons from '@/app/components/ShareLinkButtons';
import { paymentLinkPath } from '@/lib/shareLinks';

const ICON_PATHS: Record<string, string> = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
  folder: '<path d="M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7z"/>',
  check: '<path d="M9 12l2 2 4-4"/><circle cx="12" cy="12" r="9"/>',
  checklist: '<path d="M9 6h11"/><path d="M9 12h11"/><path d="M9 18h11"/><path d="M4 6l1 1 2-2"/><path d="M4 12l1 1 2-2"/><path d="M4 18l1 1 2-2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4"/><path d="M8 3v4"/><path d="M3 10h18"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  building: '<path d="M6 22V4a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v18"/><path d="M6 12h12"/><path d="M6 22h14"/>',
  file: '<path d="M14 3v4a1 1 0 0 0 1 1h4"/><path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/>',
  bar: '<path d="M3 21h18"/><rect x="6" y="12" width="3" height="6"/><rect x="11" y="8" width="3" height="10"/><rect x="16" y="4" width="3" height="14"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6"/><path d="M10 21a2 2 0 0 0 4 0"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.6V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.6 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.6 1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  'file-check': '<path d="M4 22h14a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v4"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="m3 15 2 2 4-4"/>',
  receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 17.5v-11"/>',
  'chevron-down': '<path d="M6 9l6 6 6-6"/>',
  back: '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/>',
  menu: '<path d="M3 6h18"/><path d="M3 12h18"/><path d="M3 18h18"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  message: '<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 8.4 8.4 0 0 1-3.9-.9L3 21l1.9-5.6A8.4 8.4 0 0 1 3.5 11.5 8.5 8.5 0 1 1 21 11.5z"/>',
  layers: '<path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>',
  upload: '<path d="M12 3v12"/><path d="M7 8l5-5 5 5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
  download: '<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M4 21h16"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
};
type IconName = keyof typeof ICON_PATHS;
function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: ICON_PATHS[name] }} />;
}


const TYPE_OPTIONS = ['Initial Deposit', 'Milestone Payment', 'Final Payment', 'Additional Work', 'Custom'];
const DEFAULT_DESCRIPTION: Record<string, string> = {
  'Initial Deposit': 'Initial Project Deposit',
  'Milestone Payment': 'Milestone Payment',
  'Final Payment': 'Final Project Payment',
  'Additional Work': 'Additional Work Payment',
  Custom: '',
};
const METHOD_OPTIONS = ['Bank Transfer', 'bKash', 'Nagad', 'Other'];
const BANK_PLACEHOLDER = `Account Name: ...\nBank: ...\nAccount Number: ...\nReference: (this request's number)`;

function slugify(label: string) {
  return label.toLowerCase().replace(/\s+/g, '_');
}
function humanizeType(slug: string) {
  return slug.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
function toOne<T>(v: T | T[] | null | undefined): T | null {
  if (!v) return null;
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

type ProfileRow = { id: string; full_name: string; role: string | null; avatar_color: string | null; avatar_url?: string | null; behance_url?: string | null; linkedin_url?: string | null };
type ClientBrief = { company_name: string; primary_contact: string | null; contact_phone?: string | null };
type ProjectBrief = { id: string; name: string; client_id: string | null; budget: number | null; clients: ClientBrief | ClientBrief[] | null };
type SowBrief = { id: string; status: string; sow_number: string | null; version: number; project_value: number | null; currency: string | null };
type MilestoneRow = { id: string; title: string };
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
  notify_client: boolean;
  sow_id: string | null;
  milestone_id: string | null;
  client_instructions: string | null;
  internal_note: string | null;
  document_url: string | null;
  sent_at: string | null;
  viewed_at: string | null;
  cancelled_at: string | null;
  created_at: string;
};
type Payment = {
  id: string;
  invoice_id: string;
  amount: number | null;
  payment_method: string | null;
  transaction_id: string | null;
  payment_date: string | null;
  notes: string | null;
  submitted_by: string;
  confirmed_at: string | null;
  status: string;
  proof_url: string | null;
  sender_name: string | null;
  correction_reason: string | null;
  receipt_number: string | null;
  created_at: string;
  confirmed_by?: string | null;
};

function paymentStatusMeta(p: Payment): { label: string; cls: string } {
  if (p.status === 'confirmed') return { label: 'Confirmed', cls: 's-done' };
  if (p.status === 'correction_requested') return { label: 'Action Required', cls: 's-overdue' };
  if (p.status === 'unable_to_verify') return { label: 'Unable to Verify', cls: 's-danger' };
  return { label: 'Awaiting Verification', cls: 's-review' };
}

function statusMeta(inv: Invoice): { label: string; cls: string } {
  if (inv.status === 'draft') return { label: 'Draft', cls: 's-todo' };
  if (inv.status === 'cancelled') return { label: 'Cancelled', cls: 's-todo' };
  if (inv.status === 'failed') return { label: 'Failed', cls: 's-danger' };
  if (inv.status === 'refunded') return { label: 'Refunded', cls: 's-review' };
  if (inv.status === 'paid') return { label: 'Paid ✓', cls: 's-done' };
  if (inv.status === 'processing') return { label: 'Under Review', cls: 's-review' };
  if (inv.due_date && inv.due_date < todayISO()) return { label: 'Overdue', cls: 's-overdue' };
  if (inv.viewed_at) return { label: 'Viewed', cls: 's-review' };
  if (inv.sent_at) return { label: 'Sent · Pending Payment', cls: 's-review' };
  return { label: 'Pending Payment', cls: 's-review' };
}

// Ring of the project value: paid / awaiting / not yet requested, with the paid share in the centre. Three arcs with
// small gaps on a track; the legend next to it names every segment, so colour is never the only cue.
function PaymentRing({ paid, awaiting, rest }: { paid: number; awaiting: number; rest: number }) {
  const size = 156;
  const stroke = 15;
  const radius = (size - stroke) / 2 - 2;
  const circ = 2 * Math.PI * radius;
  const total = paid + awaiting + rest;
  const parts = [
    { key: 'paid', value: paid, color: 'var(--positive)' },
    { key: 'wait', value: awaiting, color: 'var(--warning)' },
    { key: 'rest', value: rest, color: 'var(--border)' },
  ].filter((p) => p.value > 0);
  const multi = parts.length > 1;
  const pct = total > 0 ? Math.round((paid / total) * 100) : 0;
  return (
    <div className="pay-ring" role="img" aria-label={`${pct}% of the project value collected`}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={radius - stroke / 2 - 8} fill="none" stroke="var(--border)" strokeWidth={1} />
        <circle cx={size / 2} cy={size / 2} r={radius - stroke / 2 - 14} fill="none" stroke="var(--border-soft)" strokeWidth={1} strokeDasharray="2 4" />
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--border-soft)" strokeWidth={stroke} />
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          {parts.map((p, i) => {
            const before = parts.slice(0, i).reduce((n, q) => n + q.value, 0);
            const len = (p.value / total) * circ;
            const dash = multi ? Math.max(len - stroke - 4, 0.1) : circ;
            const offset = (before / total) * circ + (multi ? (stroke + 4) / 2 : 0);
            return <circle key={p.key} cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={p.color} strokeWidth={stroke} strokeLinecap={multi ? 'round' : 'butt'} strokeDasharray={`${dash} ${circ - dash}`} strokeDashoffset={-offset} />;
          })}
        </g>
      </svg>
      <div className="pay-ring-center">
        <span className="pay-ring-pct tabular">{pct}%</span>
        <span className="pay-ring-sub">collected</span>
      </div>
    </div>
  );
}

export default function AdminPaymentsPage() {
  const params = useParams();
  const projectId = params.id as string;
  const { user, loading: sessionLoading } = useSession();
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  // which requests are opened (click a request to open or close it, like an FAQ); one waiting for review opens by itself
  const [reqOpen, setReqOpen] = useState<Record<string, boolean>>({});

  const [project, setProject] = useState<ProjectBrief | null>(null);
  const [signedSow, setSignedSow] = useState<SowBrief | null>(null);
  const [milestones, setMilestones] = useState<MilestoneRow[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  // who confirmed receiving each payment (the team member), looked up by name
  const [receivers, setReceivers] = useState<Record<string, string>>({});
  useEffect(() => {
    const ids = Array.from(new Set(payments.map((p) => p.confirmed_by).filter((x): x is string => !!x))).filter((id) => !(id in receivers));
    if (ids.length === 0) return;
    let off = false;
    supabase
      .from('profiles')
      .select('id, full_name')
      .in('id', ids)
      .then(({ data }) => {
        if (off || !data) return;
        setReceivers((prev) => ({ ...prev, ...Object.fromEntries((data as { id: string; full_name: string }[]).map((r) => [r.id, r.full_name])) }));
      });
    return () => {
      off = true;
    };
  }, [payments, receivers]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [mode, setMode] = useState<'list' | 'editor' | 'verify'>('list');
  const [verifyTargetId, setVerifyTargetId] = useState<string | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [correctionMode, setCorrectionMode] = useState<'correction' | 'unable' | null>(null);
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionNotify, setCorrectionNotify] = useState(true);
  const [submittingCorrection, setSubmittingCorrection] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [fType, setFType] = useState('Initial Deposit');
  const [fAmount, setFAmount] = useState('');
  const [fDescription, setFDescription] = useState(DEFAULT_DESCRIPTION['Initial Deposit']);
  const [fDueDate, setFDueDate] = useState('');
  const [fMethod, setFMethod] = useState('Bank Transfer');
  const [fMilestoneId, setFMilestoneId] = useState('');
  const [fClientInstructions, setFClientInstructions] = useState('');
  const [fInternalNote, setFInternalNote] = useState('');
  const [fNotify, setFNotify] = useState(true);
  const [fDocumentUrl, setFDocumentUrl] = useState<string | null>(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [saving, setSaving] = useState<'draft' | 'send' | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const docInputRef = useRef<HTMLInputElement>(null);

  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null);
  const [viewingRequest, setViewingRequest] = useState<Invoice | null>(null);
  const [viewingReceipt, setViewingReceipt] = useState<{ inv: Invoice; submission: Payment } | null>(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (!user || !projectId) return;

    async function run() {
      const [projectRes, sowRes, milestonesRes, invoicesRes, paymentsRes, profileRes] = await Promise.all([
        supabase.from('projects').select('id, name, client_id, budget, clients(company_name, primary_contact, contact_phone)').eq('id', projectId).maybeSingle(),
        supabase.from('sows').select('id, status, sow_number, version, project_value, currency').eq('project_id', projectId).order('version', { ascending: false }),
        supabase.from('milestones').select('id, title').eq('project_id', projectId).order('position'),
        supabase.from('invoices').select('*').eq('project_id', projectId).order('created_at', { ascending: false }),
        supabase.from('payments').select('*').eq('project_id', projectId).order('created_at', { ascending: false }),
        supabase.from('profiles').select('id, full_name, role, avatar_color, avatar_url, behance_url, linkedin_url').eq('id', user!.id).single(),
      ]);

      if (projectRes.error) setError(projectRes.error.message);
      setProject((projectRes.data as unknown as ProjectBrief) ?? null);
      setSignedSow(((sowRes.data as SowBrief[]) ?? []).find((s) => s.status === 'signed') ?? null);
      setMilestones((milestonesRes.data as MilestoneRow[]) ?? []);
      setInvoices((invoicesRes.data as Invoice[]) ?? []);
      setPayments((paymentsRes.data as Payment[]) ?? []);
      if (profileRes.data) setProfile(profileRes.data as ProfileRow);
      setLoading(false);
    }

    run();
  }, [user, projectId, reloadKey]);

  const client = project ? toOne(project.clients) : null;
  const currency = signedSow?.currency ?? 'BDT';
  const projectValue = signedSow?.project_value ?? project?.budget ?? null;
  const committedElsewhere = invoices.filter((i) => i.id !== editingId && !['draft', 'cancelled', 'failed'].includes(i.status)).reduce((sum, i) => sum + i.amount, 0);
  const remainingBalance = projectValue != null ? projectValue - committedElsewhere : null;
  const amountNum = Number(fAmount) || 0;
  const percentage = projectValue && projectValue > 0 ? Math.round((amountNum / projectValue) * 1000) / 10 : null;
  const exceedsRemaining = remainingBalance != null && amountNum > remainingBalance + 0.01;
  // overview band: collected (paid), awaiting (sent, not yet paid), and what has not been requested yet
  const paidTotal = invoices.filter((i) => i.status === 'paid').reduce((sum, i) => sum + i.amount, 0);
  const awaitingTotal = invoices.filter((i) => ['pending', 'processing'].includes(i.status)).reduce((sum, i) => sum + i.amount, 0);
  const notRequested = projectValue != null ? Math.max(projectValue - paidTotal - awaitingTotal, 0) : null;
  const overdueCount = invoices.filter((i) => i.status === 'pending' && i.due_date && i.due_date < todayISO()).length;
  const toReviewCount = invoices.filter((i) => i.status === 'processing').length;
  const money = (n: number) => `${currency} ${n.toLocaleString('en-US')}`;

  function openEditor(existing: Invoice | null) {
    setFormError(null);
    setEditingId(existing?.id ?? null);
    const typeLabel = existing ? (TYPE_OPTIONS.find((o) => slugify(o) === existing.payment_type) ?? 'Custom') : 'Initial Deposit';
    setFType(typeLabel);
    setFAmount(existing ? String(existing.amount) : '');
    setFDescription(existing?.description ?? DEFAULT_DESCRIPTION[typeLabel] ?? '');
    setFDueDate(existing?.due_date ?? '');
    setFMethod(existing?.payment_method ?? 'Bank Transfer');
    setFMilestoneId(existing?.milestone_id ?? '');
    setFClientInstructions(existing?.client_instructions ?? '');
    setFInternalNote(existing?.internal_note ?? '');
    setFNotify(existing?.notify_client ?? true);
    setFDocumentUrl(existing?.document_url ?? null);
    setMode('editor');
  }

  function handleTypeChange(label: string) {
    setFType(label);
    if (!fDescription || Object.values(DEFAULT_DESCRIPTION).includes(fDescription)) {
      setFDescription(DEFAULT_DESCRIPTION[label] ?? '');
    }
  }

  async function handleUploadDoc(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (!accessToken) return;
    setUploadingDoc(true);
    try {
      const result = await uploadFileToDrive(file, accessToken);
      setFDocumentUrl(result.webViewLink);
    } catch {
      // silently fail — আপলোড বাটন আবার দেখা যাবে
    }
    setUploadingDoc(false);
  }

  // a request already sent to the client: saving changes keeps it sent (no new request date, no back to draft)
  const editingSent = !!editingId && invoices.find((i) => i.id === editingId)?.status === 'pending';

  async function handleSave(sendNow: boolean) {
    if (!amountNum || amountNum <= 0) {
      setFormError('Please enter a valid amount greater than 0.');
      return;
    }
    if (sendNow && !fDueDate) {
      setFormError('Please choose a due date.');
      return;
    }
    if (!project?.client_id) return;

    setSaving(sendNow ? 'send' : 'draft');
    setFormError(null);

    let requestNumber: string | null = editingId ? (invoices.find((i) => i.id === editingId)?.request_number ?? null) : null;
    if (sendNow && !requestNumber) {
      const { count } = await supabase.from('invoices').select('id', { count: 'exact', head: true });
      requestNumber = `PAY-${new Date().getFullYear()}-${String((count ?? 0) + 1).padStart(3, '0')}`;
    }

    const payload: Record<string, unknown> = {
      project_id: projectId,
      client_id: project.client_id,
      payment_type: slugify(fType),
      description: fDescription.trim() || null,
      amount: amountNum,
      currency,
      percentage,
      due_date: fDueDate || null,
      payment_method: fMethod,
      sow_id: signedSow?.id ?? null,
      milestone_id: fMilestoneId || null,
      client_instructions: fClientInstructions.trim() || null,
      internal_note: fInternalNote.trim() || null,
      document_url: fDocumentUrl,
      notify_client: fNotify,
      status: sendNow ? 'pending' : 'draft',
    };
    if (editingSent) delete payload.status;
    else if (sendNow) payload.sent_at = new Date().toISOString();
    if (requestNumber) payload.request_number = requestNumber;

    const { error: saveError } = editingId ? await supabase.from('invoices').update(payload).eq('id', editingId) : await supabase.from('invoices').insert({ ...payload, created_by: user!.id });

    setSaving(null);
    if (saveError) {
      setFormError(saveError.message);
      return;
    }

    await supabase.from('activity_log').insert({
      actor_id: user!.id,
      action: editingSent ? 'payment_updated' : sendNow ? 'payment_requested' : 'payment_draft_saved',
      entity_type: 'client',
      entity_id: project.client_id,
      detail: editingSent ? `${fType} — ${currency} ${amountNum.toLocaleString('en-US')} পেমেন্ট রিকোয়েস্ট আপডেট করা হয়েছে` : sendNow ? `${fType} — ${currency} ${amountNum.toLocaleString('en-US')} পেমেন্ট রিকোয়েস্ট পাঠানো হয়েছে` : `${fType} পেমেন্ট রিকোয়েস্ট ড্রাফট সেভ করা হয়েছে`,
    });

    setMode('list');
    setReloadKey((k) => k + 1);
  }

  async function handleCancelRequest() {
    if (!cancelTargetId || !project?.client_id) return;
    setCancelling(true);
    const { error: cancelError } = await supabase.from('invoices').update({ status: 'cancelled', cancelled_at: new Date().toISOString() }).eq('id', cancelTargetId);
    setCancelling(false);
    if (cancelError) return;
    await supabase.from('activity_log').insert({ actor_id: user!.id, action: 'payment_cancelled', entity_type: 'client', entity_id: project.client_id, detail: 'পেমেন্ট রিকোয়েস্ট বাতিল করা হয়েছে' });
    setCancelTargetId(null);
    setReloadKey((k) => k + 1);
  }

  async function handleConfirm(invoiceId: string) {
    const payment = payments.find((p) => p.invoice_id === invoiceId && p.status !== 'confirmed');
    setConfirmingId(invoiceId);
    if (payment) {
      const receiptNumber = `F53-${payment.id.slice(0, 6).toUpperCase()}`;
      await supabase.from('payments').update({ confirmed_by: user!.id, confirmed_at: new Date().toISOString(), receipt_number: receiptNumber, status: 'confirmed' }).eq('id', payment.id);
    }
    await supabase.from('invoices').update({ status: 'paid' }).eq('id', invoiceId);
    const invoiceRef = invoices.find((i) => i.id === invoiceId);
    if (project?.client_id) {
      await supabase.from('activity_log').insert({ actor_id: user!.id, action: 'payment_received', entity_type: 'client', entity_id: project.client_id, detail: `পেমেন্ট কনফার্ম করা হয়েছে — ${invoiceRef?.currency ?? ''} ${invoiceRef?.amount?.toLocaleString('en-US') ?? ''}`.trim() });
    }
    setConfirmingId(null);
    setShowConfirmModal(false);
    setMode('list');
    setReloadKey((k) => k + 1);
  }

  async function handleCorrectionSubmit() {
    if (!verifyTargetId || !correctionMode || !project?.client_id) return;
    const payment = payments.find((p) => p.invoice_id === verifyTargetId && p.status !== 'confirmed');
    setSubmittingCorrection(true);
    if (payment) {
      await supabase
        .from('payments')
        .update({
          status: correctionMode === 'correction' ? 'correction_requested' : 'unable_to_verify',
          correction_reason: correctionReason.trim() || null,
          correction_requested_at: new Date().toISOString(),
          correction_requested_by: user!.id,
        })
        .eq('id', payment.id);
    }
    await supabase.from('invoices').update({ status: 'pending' }).eq('id', verifyTargetId);
    await supabase.from('activity_log').insert({
      actor_id: user!.id,
      action: correctionMode === 'correction' ? 'payment_correction_requested' : 'payment_unable_to_verify',
      entity_type: 'client',
      entity_id: project.client_id,
      detail: correctionMode === 'correction' ? 'পেমেন্ট সংশোধনের জন্য অনুরোধ পাঠানো হয়েছে' : 'পেমেন্ট যাচাই করা যায়নি বলে জানানো হয়েছে',
    });
    setSubmittingCorrection(false);
    setCorrectionMode(null);
    setCorrectionReason('');
    setMode('list');
    setReloadKey((k) => k + 1);
  }

  if (sessionLoading) return null;
  if (!user) return <SignInScreen />;

  return (
    <>
      <main className="content">
            {loading || !project ? (
              <p style={{ padding: 24, fontSize: 13, color: 'var(--ink-faint)' }}>লোড হচ্ছে…</p>
            ) : (
              <>
                <div className="pay-topbar">
                  <div className="pay-topbar-text">
                    <h1 className="pay-topbar-title">{mode === 'editor' ? (editingId ? 'Edit Payment Request' : 'Create Payment Request') : mode === 'verify' ? 'Payment Verification' : 'Payments'}</h1>
                    <p className="pay-topbar-sub">
                      {project.name}{client ? ` · ${client.company_name}` : ''}
                    </p>
                  </div>
                  {mode === 'list' ? (
                    <Link href={`/projects/${project.id}`} className="pay-back">
                      <span className="pay-back-icon"><Icon name="back" size={14} /></span>
                      Back to project
                    </Link>
                  ) : (
                    <button type="button" className="pay-back" onClick={() => setMode('list')} disabled={saving !== null}>
                      <span className="pay-back-icon"><Icon name="back" size={14} /></span>
                      Back to payments
                    </button>
                  )}
                </div>

                {error && <div style={{ marginBottom: 16, padding: '12px 16px', borderRadius: 'var(--radius-md)', background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: 13 }}>{error}</div>}

                {mode === 'verify' ? (
                  (() => {
                    const verifyInvoice = invoices.find((i) => i.id === verifyTargetId) ?? null;
                    const verifyPayment = verifyInvoice ? (payments.find((p) => p.invoice_id === verifyInvoice.id) ?? null) : null;
                    const verifySow = verifyInvoice?.sow_id ? signedSow : null;
                    const duplicateReference =
                      !!verifyPayment?.transaction_id &&
                      payments.some((p) => p.id !== verifyPayment.id && p.transaction_id === verifyPayment.transaction_id && p.status === 'confirmed');

                    if (!verifyInvoice) {
                      return (
                        <div className="summary-card" style={{ textAlign: 'center', padding: '40px 20px' }}>
                          <p style={{ fontSize: 13, color: 'var(--ink-soft)' }}>This submission could not be found.</p>
                          <button className="btn btn-ghost btn-sm" onClick={() => setMode('list')} style={{ marginTop: 12 }}>
                            Back to Payments
                          </button>
                        </div>
                      );
                    }

                    return (
                      <>
                        {duplicateReference && (
                          <div className="pay-warning-box" style={{ marginBottom: 16 }}>
                            Possible duplicate transaction — reference &quot;{verifyPayment?.transaction_id}&quot; already matches a confirmed payment on this project.
                          </div>
                        )}

                        <div className="pay-verify-grid">
                          <div className="summary-card">
                            <div className="dcard-title" style={{ marginBottom: 14 }}>
                              Request
                            </div>
                            <div className="pay-sum-row">
                              <span>Request</span>
                              <span>{verifyInvoice.request_number ?? '—'}</span>
                            </div>
                            <div className="pay-sum-row">
                              <span>Payment Type</span>
                              <span>{humanizeType(verifyInvoice.payment_type)}</span>
                            </div>
                            <div className="pay-sum-row">
                              <span>Requested Amount</span>
                              <span className="tabular">
                                {verifyInvoice.currency} {verifyInvoice.amount.toLocaleString('en-US')}
                              </span>
                            </div>
                            <div className="pay-sum-row">
                              <span>Due</span>
                              <span>{verifyInvoice.due_date ? formatBnDate(verifyInvoice.due_date) : '—'}</span>
                            </div>
                            <div className="pay-sum-row">
                              <span>Related SOW</span>
                              <span>{verifySow ? `${verifySow.sow_number ?? `v${verifySow.version}`} · Signed ✓` : '—'}</span>
                            </div>
                          </div>

                          <div className="summary-card">
                            <div className="dcard-title" style={{ marginBottom: 14 }}>
                              Verification
                            </div>
                            {verifyPayment ? (
                              <>
                                <div className="pay-sum-row">
                                  <span>Submitted Amount</span>
                                  <span className="tabular">
                                    {verifyInvoice.currency} {verifyPayment.amount?.toLocaleString('en-US') ?? '—'}
                                  </span>
                                </div>
                                <div className="pay-sum-row">
                                  <span>Reference</span>
                                  <span>{verifyPayment.transaction_id ?? '—'}</span>
                                </div>
                                <div className="pay-sum-row">
                                  <span>Sender Name</span>
                                  <span>{verifyPayment.sender_name ?? '—'}</span>
                                </div>
                                <div className="pay-sum-row">
                                  <span>Payment Date</span>
                                  <span>{verifyPayment.payment_date ? formatBnDate(verifyPayment.payment_date) : '—'}</span>
                                </div>
                                <div className="pay-sum-row">
                                  <span>Submitted At</span>
                                  <span>{formatBnDate(verifyPayment.created_at)}</span>
                                </div>
                                <div className="pay-sum-row">
                                  <span>Status</span>
                                  <span className={`status-pill ${paymentStatusMeta(verifyPayment).cls}`}>{paymentStatusMeta(verifyPayment).label}</span>
                                </div>
                                {verifyPayment.proof_url && (
                                  <div style={{ marginTop: 12 }}>
                                    <a href={verifyPayment.proof_url} target="_blank" rel="noopener noreferrer" className="pay-doc-link">
                                      📄 View Proof of Payment ↗
                                    </a>
                                  </div>
                                )}
                                {verifyPayment.notes && (
                                  <div style={{ marginTop: 12 }}>
                                    <div className="pay-context-label" style={{ marginBottom: 4 }}>
                                      Client Note
                                    </div>
                                    <p style={{ fontSize: 12.5, color: 'var(--ink-soft)', margin: 0 }}>{verifyPayment.notes}</p>
                                  </div>
                                )}
                              </>
                            ) : (
                              <p style={{ fontSize: 13, color: 'var(--ink-faint)' }}>No submission found for this request.</p>
                            )}
                          </div>
                        </div>

                        {verifyPayment && verifyPayment.status !== 'confirmed' && (
                          <div className="pay-verify-actions">
                            <button className="btn btn-ghost btn-sm" onClick={() => setCorrectionMode('unable')}>
                              Unable to Verify
                            </button>
                            <button className="btn btn-danger-ghost btn-sm" onClick={() => setCorrectionMode('correction')}>
                              Request Correction
                            </button>
                            <button className="btn btn-accent btn-sm" onClick={() => setShowConfirmModal(true)}>
                              Confirm Payment
                            </button>
                          </div>
                        )}
                      </>
                    );
                  })()
                ) : mode === 'list' ? (
                  <>
                    <div className="pay-split">
                    <div className="pay-split-left">
                    <section className="pyo" aria-label="Payment overview">
                      <div className="pyo-head">
                        <span className="pyo-badge"><Icon name="wallet" size={16} /></span>
                        <div className="pyo-head-text">
                          <div className="pyo-title">Payment overview</div>
                          <div className="pyo-sub">{projectValue != null ? `Project value ${money(projectValue)}` : 'No project value set yet'}</div>
                        </div>
                      </div>

                      {projectValue != null && projectValue > 0 ? (
                        <div className="pyo-body">
                          <div className="pyo-viz">
                            <PaymentRing paid={paidTotal} awaiting={awaitingTotal} rest={notRequested ?? 0} />
                          </div>
                          <ul className="pyo-rows">
                            {[
                              { key: 'paid', label: 'Collected', value: paidTotal },
                              { key: 'wait', label: 'Awaiting payment', value: awaitingTotal },
                              { key: 'rest', label: 'Not yet requested', value: notRequested ?? 0 },
                            ].map((r) => (
                              <li className="pyo-row" key={r.key}>
                                <i className={`is-${r.key}`} />
                                <span className="pyo-row-label">{r.label}</span>
                                <em className="pyo-leader" aria-hidden="true" />
                                <b className="pyo-row-value tabular"><span className="pyo-cur" aria-hidden="true">{currencySymbol(currency)}</span>{r.value.toLocaleString('en-US')}</b>
                                <span className="pyo-row-pct tabular">{Math.round((r.value / projectValue) * 100)}%</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : (
                        <p className="pay-hint pyo-empty">Set a project value (a signed SOW) to track payments against it.</p>
                      )}

                      <div className="pyo-strip">
                        <div className="pyo-item">
                          <span className="pyo-item-icon"><Icon name="users" size={15} /></span>
                          <span className="pyo-item-label">Client</span>
                          <span className="pyo-item-value">{client?.primary_contact ?? client?.company_name ?? '—'}</span>
                        </div>
                        <div className="pyo-item">
                          <span className="pyo-item-icon"><Icon name="file-check" size={15} /></span>
                          <span className="pyo-item-label">SOW</span>
                          <span className={`pyo-sow${signedSow ? ' signed' : ''}`}><i />{signedSow ? 'Signed' : 'Not signed'}</span>
                        </div>
                        <div className="pyo-item">
                          <span className="pyo-item-icon"><Icon name="bell" size={15} /></span>
                          <span className="pyo-item-label">Needs attention</span>
                          {toReviewCount + overdueCount === 0 ? (
                            <span className="pyo-sow signed"><i />All clear</span>
                          ) : (
                            <span className="pyo-flags">
                              {toReviewCount > 0 && <span className="pyo-flag is-review"><i />{toReviewCount} to review</span>}
                              {overdueCount > 0 && <span className="pyo-flag is-late"><i />{overdueCount} overdue</span>}
                            </span>
                          )}
                        </div>
                      </div>
                    </section>

                    {!signedSow && (
                      <div className="pay-gate">
                        <span className="pay-gate-icon"><Icon name="lock" size={16} /></span>
                        <div className="pay-gate-text">
                          <div className="pay-gate-title">SOW signature required</div>
                          <p className="pay-gate-sub">The client must sign the Statement of Work before a payment request can be sent.</p>
                        </div>
                        <Link href={`/projects/${project.id}/sow`} className="btn btn-accent btn-sm">
                          View SOW
                        </Link>
                      </div>
                    )}

                    </div>
                    <div className="pay-split-right">
                    <section className="pyr" aria-label="Payment requests">
                    <div className="pyr-head">
                      <span className="pyr-badge"><Icon name="receipt" size={16} /></span>
                      <div className="pyr-head-text">
                        <div className="pyr-title">Payment requests <span className="pyr-count tabular">{invoices.length}</span></div>
                        <div className="pyr-sub">{invoices.length === 0 ? 'Requests you send to the client appear here' : 'Everything requested from the client on this project'}</div>
                      </div>
                      {signedSow && (
                        <button className="btn btn-accent btn-sm pyr-create" onClick={() => openEditor(null)}>
                          <Icon name="plus" size={14} /> New request
                        </button>
                      )}
                    </div>

                    {invoices.length === 0 ? (
                      <div className="pay-empty">
                        <span className="pay-empty-icon">
                          <Icon name="file" size={20} />
                        </span>
                        <p className="pay-empty-title">No payment requests yet</p>
                        <p className="pay-empty-sub">{signedSow ? 'Create the first request to start collecting payments for this project.' : 'Requests appear here once the SOW is signed.'}</p>
                      </div>
                    ) : (
                      <div className="pyx-wrap">
                        <table className="pyx">
                          <thead>
                            <tr>
                              <th>Request</th>
                              <th className="num">Amount</th>
                              <th>Status</th>
                            </tr>
                          </thead>
                          <tbody>
                            {invoices.map((inv) => {
                              const meta = statusMeta(inv);
                              const submission = payments.find((p) => p.invoice_id === inv.id);
                              const canCancel = !['paid', 'cancelled', 'failed', 'refunded'].includes(inv.status);
                              const late = inv.status === 'pending' && !!inv.due_date && inv.due_date < todayISO();
                              const canViewRequest = inv.status !== 'draft';
                              const hasActions = canViewRequest || inv.status === 'draft' || inv.status === 'processing' || (inv.status === 'paid' && !!submission) || canCancel;
                              const showMore = !!submission || hasActions;
                              const isOpen = showMore && (reqOpen[inv.id] ?? inv.status === 'processing');
                              const toggle = () => setReqOpen((m) => ({ ...m, [inv.id]: !isOpen }));
                              const sub = [inv.request_number ?? 'Draft', inv.due_date ? `Due ${formatBnDate(inv.due_date)}` : null].filter(Boolean).join(' · ');
                              return (
                                <Fragment key={inv.id}>
                                  <tr
                                    className={`${showMore ? 'has-more is-clickable' : ''}${isOpen ? ' is-open' : ''}`.trim() || undefined}
                                    onClick={showMore ? toggle : undefined}
                                    onKeyDown={showMore ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } } : undefined}
                                    tabIndex={showMore ? 0 : undefined}
                                    aria-expanded={showMore ? isOpen : undefined}
                                  >
                                    <td>
                                      <div className="pyx-req">
                                        <div className="pyx-req-text">
                                          <div className="pyx-title">{humanizeType(inv.payment_type)}</div>
                                          <div className={`pyx-sub${late ? ' is-late' : ''}`}>{sub}</div>
                                        </div>
                                      </div>
                                    </td>
                                    <td className="num">
                                      <div className="pyx-amount tabular"><span className="pyx-cur">{currencySymbol(currency)}</span>{inv.amount.toLocaleString('en-US')}</div>
                                      {inv.percentage != null && <div className="pyx-pct tabular">{inv.percentage}%</div>}
                                    </td>
                                    <td>
                                      <span className={`pyx-status ${meta.cls}${late ? ' is-late' : ''}`}><i />{meta.label.replace(/\s*✓$/, '').replace(/ · .*$/, '')}</span>
                                      {showMore && <span className="pyx-chev" aria-hidden="true"><Icon name="chevron-down" size={14} /></span>}
                                    </td>
                                  </tr>
                                  {isOpen && (
                                    <tr className="pyx-more">
                                      <td colSpan={3}>
                                        <div className="pyx-more-inner">
                                          {submission && (
                                            <table className="pyx-subtable">
                                              <caption>Client submitted</caption>
                                              <thead>
                                                <tr>
                                                  <th>Method</th>
                                                  <th>Transaction ID</th>
                                                  <th>Date</th>
                                                  <th>Received by</th>
                                                  <th>Status</th>
                                                </tr>
                                              </thead>
                                              <tbody>
                                                <tr>
                                                  <td>{submission.payment_method ?? '—'}</td>
                                                  <td className="pyx-mono">{submission.transaction_id ?? '—'}</td>
                                                  <td>{formatBnDate(submission.payment_date)}</td>
                                                  <td>{submission.confirmed_by ? (receivers[submission.confirmed_by] ?? '…') : <span className="pyx-muted">Not yet</span>}</td>
                                                  <td><span className={`pyx-sstatus ${paymentStatusMeta(submission).cls}`}><i />{paymentStatusMeta(submission).label}</span></td>
                                                </tr>
                                              </tbody>
                                            </table>
                                          )}
                                          {hasActions && (
                                            <div className="pay-card-actions">
                                              {inv.status === 'draft' && (
                                                <button className="btn btn-ghost btn-sm" onClick={() => openEditor(inv)}>
                                                  Edit Draft
                                                </button>
                                              )}
                                              {inv.status === 'processing' && (
                                                <button
                                                  className="btn btn-accent btn-sm"
                                                  onClick={() => {
                                                    setVerifyTargetId(inv.id);
                                                    setMode('verify');
                                                  }}
                                                >
                                                  Review Submission
                                                </button>
                                              )}
                                              {inv.status === 'pending' && (
                                                <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEditor(inv)}>
                                                  <Icon name="edit" size={14} /> Edit
                                                </button>
                                              )}
                                              {inv.status === 'pending' && project && (
                                                <ShareLinkButtons
                                                  path={paymentLinkPath(project.id, inv.id)}
                                                  phone={Array.isArray(project.clients) ? project.clients[0]?.contact_phone : project.clients?.contact_phone}
                                                  message={(link) => `Hi ${(Array.isArray(project.clients) ? project.clients[0]?.primary_contact : project.clients?.primary_contact) ?? ''}, your payment request${inv.request_number ? ` ${inv.request_number}` : ''} for ${project.name} (${formatMoney(inv.amount, inv.currency)}) is ready. You can view the details and confirm your payment here: ${link}`}
                                                />
                                              )}
                                              {canViewRequest && (
                                                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setViewingRequest(inv)}>
                                                  <Icon name="eye" size={14} /> View Request
                                                </button>
                                              )}
                                              {inv.status === 'paid' && submission && (
                                                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setViewingReceipt({ inv, submission })}>
                                                  View Receipt
                                                </button>
                                              )}
                                              {canCancel && (
                                                <button className="btn btn-danger-ghost btn-sm" onClick={() => setCancelTargetId(inv.id)}>
                                                  Cancel
                                                </button>
                                              )}
                                            </div>
                                          )}
                                        </div>
                                        {submission?.notes && submission.notes.trim() !== (submission.transaction_id ?? '').trim() && <p className="pyx-note">{submission.notes}</p>}
                                      </td>
                                    </tr>
                                  )}
                                </Fragment>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                    </section>
                    </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="proj-header pay-actions-row">
                      <p className="pay-actions-hint">Request the next project payment from this client.</p>
                      <div className="header-actions">
                        <button className="btn btn-ghost btn-sm" onClick={() => setMode('list')} disabled={saving !== null}>
                          Cancel
                        </button>
                        {!editingSent && (
                          <button className="btn btn-ghost btn-sm" onClick={() => handleSave(false)} disabled={saving !== null}>
                            {saving === 'draft' ? 'সেভ হচ্ছে…' : 'Save Draft'}
                          </button>
                        )}
                        <button className="btn btn-accent btn-sm" onClick={() => handleSave(true)} disabled={saving !== null}>
                          {saving === 'send' ? 'সেভ হচ্ছে…' : editingSent ? 'Save Changes' : 'Send Payment Request'}
                        </button>
                      </div>
                    </div>

                    <div className="pay-context-card pcx pcx-table-wrap">
                      <table className="pcx-table">
                        <thead>
                          <tr>
                            <th>Client</th>
                            <th>Company</th>
                            <th>Project</th>
                            <th>Project value</th>
                            <th>SOW</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td data-label="Client" className="pcx-strong">{client?.primary_contact ?? client?.company_name ?? '—'}</td>
                            <td data-label="Company">{client?.company_name ?? '—'}</td>
                            <td data-label="Project">{project.name}</td>
                            <td data-label="Project value" className="pcx-strong tabular">{projectValue != null ? `${currency} ${projectValue.toLocaleString('en-US')}` : '—'}</td>
                            <td data-label="SOW"><span className="pcx-status"><svg className="pcx-check" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.5 2.5 4.5-5" /></svg>Signed{signedSow?.sow_number ? ` · ${signedSow.sow_number}` : ''}</span></td>
                          </tr>
                        </tbody>
                      </table>
                    </div>

                    {formError && <div style={{ marginBottom: 16, padding: '12px 16px', borderRadius: 'var(--radius-md)', background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: 13 }}>{formError}</div>}

                    <div className="pay-editor-grid">
                      <div className="pay-form-col">
                        <div className="pay-trio">
                        <div className="summary-card">
                          <div className="dcard-title" style={{ marginBottom: 14 }}>
                            Payment Details
                          </div>
                          <label className="field-label">Payment Type</label>
                          <select className="field-input" value={fType} onChange={(e) => handleTypeChange(e.target.value)}>
                            {TYPE_OPTIONS.map((o) => (
                              <option key={o} value={o}>
                                {o}
                              </option>
                            ))}
                          </select>

                          <div className="field-row">
                            <div>
                              <label className="field-label">Amount ({currency})</label>
                              <input className="field-input" type="number" min="0" step="0.01" value={fAmount} onChange={(e) => setFAmount(e.target.value)} required />
                            </div>
                            <div>
                              <label className="field-label">Percentage of project value (%)</label>
                              <input
                                className="field-input"
                                type="number"
                                min="0"
                                max="100"
                                step="0.1"
                                value={percentage != null ? percentage : ''}
                                disabled={!projectValue}
                                placeholder="—"
                                onChange={(e) => {
                                  if (e.target.value === '') {
                                    setFAmount('');
                                    return;
                                  }
                                  const p = Number(e.target.value);
                                  if (projectValue && projectValue > 0 && !Number.isNaN(p)) setFAmount(String(Math.round(projectValue * p) / 100));
                                }}
                              />
                            </div>
                          </div>

                          <label className="field-label">Payment For</label>
                          <input className="field-input" type="text" value={fDescription} onChange={(e) => setFDescription(e.target.value)} placeholder="e.g. 50% Initial Deposit" />

                          {exceedsRemaining && <div className="pay-warning-box">This amount differs from the agreed SOW payment schedule — it exceeds the remaining project balance.</div>}
                        </div>

                        <div className="summary-card">
                          <div className="dcard-title" style={{ marginBottom: 14 }}>
                            Due Date
                          </div>
                          <input className="field-input" type="date" min={todayISO()} value={fDueDate} onChange={(e) => setFDueDate(e.target.value)} style={{ marginBottom: 4 }} />
                          <p className="pay-hint">The client will see this deadline in their portal.</p>
                        </div>

                        <div className="summary-card">
                          <div className="dcard-title" style={{ marginBottom: 14 }}>
                            Payment Method
                          </div>
                          <select className="field-input" value={fMethod} onChange={(e) => setFMethod(e.target.value)}>
                            {METHOD_OPTIONS.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                          <label className="field-label">Client Instructions</label>
                          <RichTextField value={fClientInstructions} onChange={setFClientInstructions} textareaClassName="field-input" placeholder={fMethod === 'Bank Transfer' ? BANK_PLACEHOLDER : `How should ${client?.primary_contact ?? 'the client'} send this payment?`} rows={4} />
                        </div>

                        </div>
                        <div className="pay-ctx-row">
                        <div className="summary-card">
                          <div className="dcard-title" style={{ marginBottom: 14 }}>
                            Payment Schedule Context
                          </div>
                          <div className="pay-bar" aria-hidden="true">
                            <span className="pay-bar-done" style={{ width: `${(projectValue ?? 0) > 0 ? Math.min(100, (committedElsewhere / (projectValue as number)) * 100) : 0}%` }} />
                            <span className="pay-bar-this" style={{ width: `${(projectValue ?? 0) > 0 ? Math.max(0, Math.min(100 - Math.min(100, (committedElsewhere / (projectValue as number)) * 100), (amountNum / (projectValue as number)) * 100)) : 0}%` }} />
                          </div>
                          <div className="pay-bar-legend">
                            <span><i className="pay-dot-done" />Requested / paid</span>
                            <span><i className="pay-dot-this" />This request</span>
                            <span><i className="pay-dot-left" />Remaining</span>
                          </div>
                          <div className="pay-breakdown-row">
                            <span>Project Value</span>
                            <span className="tabular">{projectValue != null ? `${currency} ${projectValue.toLocaleString('en-US')}` : '—'}</span>
                          </div>
                          <div className="pay-breakdown-row">
                            <span>Already Requested / Paid</span>
                            <span className="tabular">
                              {currency} {committedElsewhere.toLocaleString('en-US')}
                            </span>
                          </div>
                          <div className="pay-breakdown-row">
                            <span>This Request</span>
                            <span className="tabular">
                              {currency} {amountNum.toLocaleString('en-US')}
                            </span>
                          </div>
                          <div className="pay-breakdown-row pay-breakdown-total">
                            <span>Remaining After This Request</span>
                            <span className="tabular">{remainingBalance != null ? `${currency} ${Math.max(0, remainingBalance - amountNum).toLocaleString('en-US')}` : '—'}</span>
                          </div>
                        </div>
                        <aside className="pay-summary-col">
                          <div className="pay-summary-stack">
                          <div className="summary-card pay-summary-sticky">
                            <div className="dcard-title" style={{ marginBottom: 12 }}>
                              Request Summary
                            </div>
                            <div className="pay-sum-row">
                              <span>Client</span>
                              <span>{client?.primary_contact ?? client?.company_name ?? '—'}</span>
                            </div>
                            <div className="pay-sum-row">
                              <span>Project</span>
                              <span>{project.name}</span>
                            </div>
                            <div className="pay-sum-row">
                              <span>Payment Type</span>
                              <span>{fType}</span>
                            </div>
                            <div className="pay-sum-row">
                              <span>Amount</span>
                              <span className="tabular">
                                {currency} {amountNum.toLocaleString('en-US')}
                              </span>
                            </div>
                            <div className="pay-sum-row">
                              <span>Due</span>
                              <span>{fDueDate ? formatBnDate(fDueDate) : '—'}</span>
                            </div>
                            <div className="pay-sum-row">
                              <span>Method</span>
                              <span>{fMethod}</span>
                            </div>
                            <div className="pay-sum-row">
                              <span>SOW</span>
                              <span className="pcx-status"><svg className="pcx-check" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.5 2.5 4.5-5" /></svg>Signed</span>
                            </div>
                            <div className="pay-sum-row">
                              <span>Notify Client</span>
                              <span>{fNotify ? 'ON' : 'OFF'}</span>
                            </div>
                            <div className="pay-sum-actions">
                              <button className="btn btn-accent" onClick={() => handleSave(true)} disabled={saving !== null}>
                                {saving === 'send' ? 'সেভ হচ্ছে…' : editingSent ? 'Save Changes' : 'Send Payment Request'}
                              </button>
                              {!editingSent && (
                                <button className="btn btn-ghost" onClick={() => handleSave(false)} disabled={saving !== null}>
                                  {saving === 'draft' ? 'সেভ হচ্ছে…' : 'Save Draft'}
                                </button>
                              )}
                            </div>
                          </div>
                            <div className="summary-card pay-note-card">
                              <div className="dcard-title" style={{ marginBottom: 14 }}>
                                Internal Note (optional)
                              </div>
                              <RichTextField value={fInternalNote} onChange={setFInternalNote} textareaClassName="field-input" placeholder="Visible to team only — never shown to the client." rows={3} />
                            </div>
                          </div>
                        </aside>
                        </div>

                        <div className="pay-trio">
                        <div className="summary-card">
                          <div className="dcard-title" style={{ marginBottom: 14 }}>
                            Related Milestone (optional)
                          </div>
                          <select className="field-input" value={fMilestoneId} onChange={(e) => setFMilestoneId(e.target.value)} style={{ marginBottom: 0 }}>
                            <option value="">No milestone</option>
                            {milestones.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.title}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="summary-card">
                          <div className="dcard-title" style={{ marginBottom: 14 }}>
                            Invoice / Attachment (optional)
                          </div>
                          <input ref={docInputRef} type="file" hidden onChange={handleUploadDoc} />
                          {fDocumentUrl ? (
                            <div className="pay-doc-row">
                              <a href={fDocumentUrl} target="_blank" rel="noopener noreferrer" className="pay-doc-link">
                                📄 View attached document ↗
                              </a>
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFDocumentUrl(null)}>
                                Remove
                              </button>
                            </div>
                          ) : (
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => docInputRef.current?.click()} disabled={uploadingDoc}>
                              <Icon name="upload" size={13} /> {uploadingDoc ? 'আপলোড হচ্ছে…' : 'Attach Document'}
                            </button>
                          )}
                        </div>

                        <div className="summary-card">
                          <div className="dcard-title" style={{ marginBottom: 10 }}>
                            Notification
                          </div>
                          <label className="notify-row">
                            <input type="checkbox" checked={fNotify} onChange={(e) => setFNotify(e.target.checked)} /> Notify Client
                          </label>
                          <p className="pay-hint">Send the client a notification when this payment request is sent.</p>
                        </div>
                        </div>
                      </div>

                    </div>
                  </>
                )}
              </>
            )}
          </main>
      {cancelTargetId && (
        <div
          className="modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCancelTargetId(null);
          }}
        >
          <div className="modal-box">
            <div className="modal-title" style={{ padding: '16px 18px', borderBottom: '1px solid var(--border-soft)' }}>
              Cancel payment request?
            </div>
            <div style={{ padding: 18 }}>
              <p style={{ fontSize: 13, color: 'var(--ink-soft)', margin: 0 }}>This request will no longer be payable by the client.</p>
            </div>
            <div className="modal-foot">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCancelTargetId(null)} disabled={cancelling}>
                Keep Request
              </button>
              <button type="button" className="btn btn-danger btn-sm" onClick={handleCancelRequest} disabled={cancelling}>
                {cancelling ? 'বাতিল হচ্ছে…' : 'Cancel Request'}
              </button>
            </div>
          </div>
        </div>
      )}
      {showConfirmModal &&
        (() => {
          const invoiceForModal = invoices.find((i) => i.id === verifyTargetId);
          const paymentForModal = invoiceForModal ? payments.find((p) => p.invoice_id === invoiceForModal.id) : null;
          if (!invoiceForModal) return null;
          return (
            <div
              className="modal-overlay"
              onClick={(e) => {
                if (e.target === e.currentTarget && confirmingId === null) setShowConfirmModal(false);
              }}
            >
              <div className="modal-box">
                <div className="modal-title" style={{ padding: '16px 18px', borderBottom: '1px solid var(--border-soft)' }}>
                  Confirm payment received?
                </div>
                <div style={{ padding: 18 }}>
                  <p style={{ fontSize: 13, color: 'var(--ink-soft)', margin: '0 0 14px' }}>
                    You&apos;re confirming that {invoiceForModal.currency} {invoiceForModal.amount.toLocaleString('en-US')} has been received for {invoiceForModal.request_number ?? 'this request'}.
                  </p>
                  <div className="pay-sum-row">
                    <span>Client</span>
                    <span>{client?.primary_contact ?? client?.company_name}</span>
                  </div>
                  <div className="pay-sum-row">
                    <span>Project</span>
                    <span>{project?.name}</span>
                  </div>
                  <div className="pay-sum-row">
                    <span>Amount</span>
                    <span className="tabular">
                      {invoiceForModal.currency} {invoiceForModal.amount.toLocaleString('en-US')}
                    </span>
                  </div>
                  <div className="pay-sum-row">
                    <span>Transaction Reference</span>
                    <span>{paymentForModal?.transaction_id ?? '—'}</span>
                  </div>
                </div>
                <div className="modal-foot">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowConfirmModal(false)} disabled={confirmingId !== null}>
                    Cancel
                  </button>
                  <button type="button" className="btn btn-accent btn-sm" onClick={() => handleConfirm(invoiceForModal.id)} disabled={confirmingId !== null}>
                    {confirmingId !== null ? 'কনফার্ম হচ্ছে…' : 'Confirm Payment'}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
      {correctionMode && (
        <div
          className="modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submittingCorrection) {
              setCorrectionMode(null);
              setCorrectionReason('');
            }
          }}
        >
          <div className="modal-box">
            <div className="modal-title" style={{ padding: '16px 18px', borderBottom: '1px solid var(--border-soft)' }}>
              {correctionMode === 'correction' ? 'Request Correction' : 'Mark unable to verify?'}
            </div>
            <div style={{ padding: 18 }}>
              <label className="field-label">Reason</label>
              <RichTextField value={correctionReason} onChange={setCorrectionReason} textareaClassName="field-input" placeholder={correctionMode === 'correction' ? 'The transaction reference could not be verified. Please check and resubmit.' : "We couldn't verify the payment using the information provided."} rows={3} />
              <label className="notify-row" style={{ marginTop: 4 }}>
                <input type="checkbox" checked={correctionNotify} onChange={(e) => setCorrectionNotify(e.target.checked)} /> Notify Client
              </label>
            </div>
            <div className="modal-foot">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setCorrectionMode(null);
                  setCorrectionReason('');
                }}
                disabled={submittingCorrection}
              >
                Cancel
              </button>
              <button type="button" className="btn btn-accent btn-sm" onClick={handleCorrectionSubmit} disabled={submittingCorrection}>
                {submittingCorrection ? 'পাঠানো হচ্ছে…' : 'Send Request'}
              </button>
            </div>
          </div>
        </div>
      )}
      {viewingRequest && project && (
        <ReceiptPreviewModal
          title={`${viewingRequest.request_number ?? 'Payment request'}.pdf`}
          subtitle="Payment Request"
          onClose={() => setViewingRequest(null)}
          doc={
            <PaymentRequestDocument
              data={{
                requestNumber: viewingRequest.request_number,
                sentText: formatDateLong(viewingRequest.sent_at ?? viewingRequest.created_at),
                dueText: viewingRequest.due_date ? formatDateLong(viewingRequest.due_date) : null,
                clientName: client?.primary_contact ?? client?.company_name ?? '—',
                company: client?.primary_contact ? client.company_name : null,
                projectName: project.name,
                typeLabel: humanizeType(viewingRequest.payment_type),
                description: viewingRequest.description || humanizeType(viewingRequest.payment_type),
                currency: viewingRequest.currency,
                amount: viewingRequest.amount,
                percentage: viewingRequest.percentage,
                paymentMethod: viewingRequest.payment_method,
                instructions: viewingRequest.client_instructions,
                statusLabel: statusMeta(viewingRequest).label,
                projectTotal: projectValue,
              }}
            />
          }
        />
      )}
      {viewingReceipt && project && (
        <ReceiptPreviewModal
          title={`${shortReceiptNo(viewingReceipt.submission.receipt_number) ?? viewingReceipt.inv.request_number ?? 'Receipt'}.pdf`}
          subtitle="Payment Receipt"
          onClose={() => setViewingReceipt(null)}
          data={{
            receiptNumber: viewingReceipt.submission.receipt_number,
            requestNumber: viewingReceipt.inv.request_number,
            dateText: formatDateLong(viewingReceipt.submission.payment_date),
            confirmedText: viewingReceipt.submission.confirmed_at ? formatDateLong(viewingReceipt.submission.confirmed_at) : null,
            clientName: client?.primary_contact ?? client?.company_name ?? '—',
            company: client?.primary_contact ? client.company_name : null,
            projectName: project.name,
            description: viewingReceipt.inv.description || humanizeType(viewingReceipt.inv.payment_type),
            currency: viewingReceipt.inv.currency,
            amount: viewingReceipt.submission.amount ?? viewingReceipt.inv.amount,
            method: viewingReceipt.submission.payment_method,
            transactionId: viewingReceipt.submission.transaction_id,
            senderName: viewingReceipt.submission.sender_name,
            notes: viewingReceipt.submission.notes,
            nextDue: pickNextDue(invoices, viewingReceipt.inv.id, false, { value: projectValue, currency }),
            projectTotal: projectValue,
          }}
        />
      )}
    </>
  );
}
