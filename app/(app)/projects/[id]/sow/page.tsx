'use client';

// Screen 10 — SOW (admin)। রিডিজাইন (v2, মকআপ অনুযায়ী সরলীকৃত): সংক্ষিপ্ত ফিল্ড
// সেট (Summary/Services/Milestones/Payment Schedule/Revision/Terms) + লাইভ
// ডকুমেন্ট প্রিভিউ (React state থেকেই রিয়েল-টাইমে রেন্ডার হয়, আলাদা কোনো sync
// লজিক লাগে না)। v1/v2/v3 ভার্সন ট্যাব প্যাটার্ন অক্ষত — sows টেবিলে
// (project_id, version) কম্বিনেশনে নতুন রো, পুরনো ভার্সন immutable।
// Services/Milestones structured input নেয় কিন্তু scope/timeline টেক্সট কলামেই
// ফরম্যাটেড বুলেট হিসেবে সেভ হয় (নতুন কোনো array/jsonb কলাম লাগেনি) — শুধু
// Start/Delivery Date real কলামে (sows.start_date/delivery_date, ফেজ ১৩)
// যাতে ফর্ম রিলোড করলে ঠিকভাবে দেখা যায়, টেক্সট পার্স করতে না হয়।
//
// v3: Agency sig-block আগে "sent হলেই Confirmed" — কোনো real signature action
// ছাড়াই। এখন real "Sign as Agency" মোডাল (client-এর সাইনিং ফ্লোর মতোই
// Type/Draw/Upload, canvas Pointer Events দিয়ে) যা sows.agency_* কলামে
// (ফেজ ১৮) সেভ করে — RPC না, direct .update() (admin-এর নিজস্ব রো, আগে থেকেই
// "team can update sows" RLS পলিসি আছে)।
//
// v4: Documents & Attachments (SOW-11) — নতুন sow_documents টেবিল (ফেজ ১৯,
// প্রতি SOW ভার্সনে একাধিক real Drive ফাইল)। "Attach MSA" toggle (single
// document_url) আগের মতোই থেকে যায় — এটা আলাদা, reference/contract ফাইলের
// জন্য মাল্টি-আপলোড লিস্ট।
//
// v5: Locked SOW banner (SOW-09) + "Jump to section" TOC (SOW-03) — preview
// মোডে সিগনেচার হয়ে গেলে কেন Edit বাটন নেই সেটা স্পষ্ট করে, আর anchor-link
// pill nav দিয়ে দ্রুত সেকশনে জাম্প করা যায়।
//
// v6: TOC pill-nav → real tabs (SOW-02) — এখন activeTab state দিয়ে একবারে
// একটা সেকশন দেখায় (আগে anchor-scroll সব সেকশন একসাথে দেখাত)। print/PDF-এর
// জন্য .sow-tab-hidden { display:block !important } — নাহলে "Download Signed
// PDF" শুধু বর্তমান ট্যাবই প্রিন্ট করত, বাকিটা বাদ পড়ে যেত। "All SOWs" লিঙ্ক
// (নতুন /sows পাতা, SOW-01) header-এ যোগ হলো।

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import '../project.css';
import './sow.css';
import { supabase } from '@/lib/supabaseClient';
import { useSession } from '@/lib/useSession';
import { formatBnDateLong } from '@/lib/format';
import { uploadFileToDrive, driveThumbnailUrl } from '@/lib/driveUpload';
import SignInScreen from '@/app/components/SignInScreen';
import SowDocument, { type SowDocData } from '@/app/components/SowDocument';
import RichTextField from '@/app/components/RichTextField';
import { CURRENCIES, currencyLabel } from '@/lib/currency';
import { parseScheduleLine, percentAmount, percentValue } from '@/lib/paymentSchedule';
import { decodeCustomPlan, customPlanToSowTerms, type CustomInstallment } from '@/lib/customPayment';
import { formatMoney } from '@/lib/currency';
import { getProjectCurrency } from '@/lib/projectCurrency';
import SignatureFonts from '@/app/components/SignatureFonts';
import ShareLinkButtons from '@/app/components/ShareLinkButtons';
import { sowLinkPath } from '@/lib/shareLinks';
import { SIGNATURE_FONTS, signatureStyle } from '@/lib/signatureFonts';
import { DEFAULT_SLOT, MAX_CUSTOM_SECTIONS, SLOTS, cleanCustomSections, layoutNumbers, newSectionId, parseCustomSections, type CustomSection, type Slot } from '@/lib/sowCustom';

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
  back: '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/>',
  menu: '<path d="M3 6h18"/><path d="M3 12h18"/><path d="M3 18h18"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  message: '<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 8.4 8.4 0 0 1-3.9-.9L3 21l1.9-5.6A8.4 8.4 0 0 1 3.5 11.5 8.5 8.5 0 1 1 21 11.5z"/>',
  layers: '<path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>',
  upload: '<path d="M12 3v12"/><path d="M7 8l5-5 5 5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
  send: '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/>',
  eye: '<path d="M2 12s4-8 10-8 10 8 10 8-4 8-10 8-10-8-10-8z"/><circle cx="12" cy="12" r="3"/>',
  edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z"/>',
  download: '<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M4 21h16"/>',
  dollar: '<path d="M12 1v22"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  'chevron-down': '<path d="M6 9l6 6 6-6"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v6h-6"/>',
};
type IconName = keyof typeof ICON_PATHS;
function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: ICON_PATHS[name] }} />;
}


const STATUS_META: Record<string, { label: string; cls: string }> = {
  draft: { label: 'Draft', cls: 'sp-draft' },
  sent: { label: 'Sent · Awaiting Signature', cls: 'sp-sent' },
  signed: { label: 'Signed ✓', cls: 'sp-signed' },
  superseded: { label: 'Superseded', cls: 'sp-draft' },
  cancelled: { label: 'Voided', cls: 'sp-declined' },
};
const DEFAULT_REVISION = 'Up to 2 rounds of revisions per deliverable included.';
const DEFAULT_TERMS = `Ownership: Upon full payment, all final deliverables become the property of the Client. FLOW 53 retains the right to display finished work in its portfolio unless confidentiality is requested in writing.

Confidentiality: Both parties agree to keep all non-public project information confidential.

Termination: Either party may terminate this SOW with 14 days written notice; the Client will be billed for work completed to date on a pro-rata basis.

Governing Law: This SOW is governed by the laws of Bangladesh.`;

type ProfileRow = { id: string; full_name: string; role: string | null; avatar_color: string | null; avatar_url?: string | null; behance_url?: string | null; linkedin_url?: string | null };
type ProjectBrief = {
  id: string;
  name: string;
  description: string | null;
  payment_structure: string | null;
  client_id: string | null;
  budget: number | null;
  clients: { company_name: string; primary_contact: string | null; contact_phone?: string | null } | { company_name: string; primary_contact: string | null; contact_phone?: string | null }[] | null;
  project_manager: { full_name: string; role: string | null } | { full_name: string; role: string | null }[] | null;
};
type Sow = {
  id: string;
  project_id: string;
  version: number;
  sow_number: string | null;
  status: string;
  start_date: string | null;
  delivery_date: string | null;
  project_value: number | null;
  currency: string | null;
  scope: string | null;
  objectives: string | null;
  timeline: string | null;
  payment_terms: string | null;
  revision_policy: string | null;
  terms: string | null;
  document_url: string | null;
  notify_client: boolean;
  sent_at: string | null;
  viewed_at: string | null;
  signed_at: string | null;
  signed_by_name: string | null;
  signature_method: string | null;
  signature_image_url: string | null;
  agency_signed_at: string | null;
  agency_signer_name: string | null;
  agency_signature_method: string | null;
  agency_signature_image_url: string | null;
  agency_signature_font?: string | null;
  custom_sections?: unknown;
};
type MilestoneRow = { id: string; label: string; week: string };
type FormSnapshot = {
  summary: string;
  services: ServiceRow[];
  startDate: string;
  deliveryDate: string;
  milestones: MilestoneRow[];
  projectValue: string;
  currency: string;
  paymentRows: PaymentRow[];
  revisionPolicy: string;
  terms: string;
  customSections: CustomSection[];
  attachMSA: boolean;
};
type Draft = { base: string; value: FormSnapshot; savedAt: number };
const draftKey = (sowId: string) => `sow-draft:${sowId}`;
function readDraft(sowId: string): Draft | null {
  try {
    const raw = window.localStorage.getItem(draftKey(sowId));
    return raw ? (JSON.parse(raw) as Draft) : null;
  } catch {
    return null;
  }
}
function writeDraft(sowId: string, d: Draft | null) {
  try {
    if (d) window.localStorage.setItem(draftKey(sowId), JSON.stringify(d));
    else window.localStorage.removeItem(draftKey(sowId));
  } catch {
    /* storage full or blocked: the backup is a convenience, saving to the server still works */
  }
}
type AgencySigMethod = 'typed' | 'drawn' | 'uploaded';
const MAX_AGENCY_SIGNATURE_BYTES = 5 * 1024 * 1024;
type SowAttachment = { id: string; sow_id: string; file_name: string; file_url: string; file_size: number | null; file_type: string | null; uploaded_at: string };
function formatBytes(bytes: number | null): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
function fileExtension(name: string): string {
  const parts = name.split('.');
  return parts.length > 1 ? (parts.pop() as string).toUpperCase() : 'FILE';
}

function toOne<T>(v: T | T[] | null | undefined): T | null {
  if (!v) return null;
  return Array.isArray(v) ? (v[0] ?? null) : v;
}
let rowSeq = 0;
function newRowId() {
  rowSeq += 1;
  return `r${rowSeq}`;
}
type ServiceRow = { id: string; service: string; deliverable: string; quantity: string };
// প্রতিটা লাইন "• service || deliverable || quantity" ফরম্যাটে scope কলামে সেভ
// হয় (নতুন কোনো jsonb কলাম ছাড়াই, milestones/timeline-এর মতোই)। আগের সিঙ্গেল-
// স্ট্রিং সার্ভিস ডেটা (কোনো "||" নেই) ব্যাকওয়ার্ড-কম্প্যাটিবল থাকে — পুরনো লাইন
// পার্স করলে পুরোটাই service-এ বসে, deliverable/quantity খালি থাকে।
function parseServices(scope: string | null): ServiceRow[] {
  if (!scope) return [];
  return scope
    .split('\n')
    .map((l) => l.replace(/^[•\-]\s*/, '').trim())
    .filter(Boolean)
    .map((line) => {
      const [service, deliverable, quantity] = line.split(' || ');
      return { id: newRowId(), service: (service ?? '').trim(), deliverable: (deliverable ?? '').trim(), quantity: (quantity ?? '').trim() };
    });
}
function serializeServices(services: ServiceRow[]): string {
  return services
    .filter((s) => s.service.trim())
    .map((s) => `• ${s.service.trim()} || ${s.deliverable.trim()} || ${s.quantity.trim()}`)
    .join('\n');
}
function parseMilestones(timeline: string | null): MilestoneRow[] {
  if (!timeline) return [];
  return timeline
    .split('\n')
    .filter((l) => l.startsWith('•'))
    .map((l) => {
      const clean = l.replace(/^•\s*/, '');
      const [label, week] = clean.split(' — ');
      return { id: newRowId(), label: (label ?? '').trim(), week: (week ?? '').trim() };
    });
}
function serializeTimeline(milestones: MilestoneRow[]): string {
  return milestones
    .filter((m) => m.label.trim())
    .map((m) => `• ${m.label.trim()}${m.week.trim() ? ` — ${m.week.trim()}` : ''}`)
    .join('\n');
}
type PaymentRow = { id: string; description: string; amount: string; dueDate: string };
// Deliverables/Milestones-এর একই কনভেনশন - payment_terms কলামে "• description ||
// amount || dueDate" ফরম্যাটে structured রো সেভ হয় (নতুন jsonb কলাম ছাড়াই)।
// আগে এখানে "Total project value: X. schedule" টেক্সট থাকত - project value এর
// নিজস্ব real কলাম (project_value/currency) থাকায় সেটা এখন আর ডুপ্লিকেট করা হয় না।
function parsePaymentRows(paymentTerms: string | null): PaymentRow[] {
  if (!paymentTerms) return [];
  return paymentTerms
    .split('\n')
    .map((l) => l.replace(/^[•\-]\s*/, '').trim())
    .filter(Boolean)
    .map((line) => ({ id: newRowId(), ...parseScheduleLine(line) }));
}
function serializePaymentRows(rows: PaymentRow[]): string {
  return rows
    .filter((r) => r.description.trim())
    .map((r) => `• ${r.description.trim()} || ${r.amount.trim()} || ${r.dueDate.trim()}`)
    .join('\n');
}
export default function AdminSowPage() {
  const params = useParams();
  const projectId = params.id as string;
  const { user, loading: sessionLoading } = useSession();
  const [profile, setProfile] = useState<ProfileRow | null>(null);

  const [project, setProject] = useState<ProjectBrief | null>(null);
  const [versions, setVersions] = useState<Sow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [mode, setMode] = useState<'overview' | 'editor' | 'preview'>('overview');
  const [previewTheme, setPreviewTheme] = useState<'light' | 'dark'>('light');

  // ---- version dropdown ----
  const [versionMenuOpen, setVersionMenuOpen] = useState(false);
  const [deletingVersionId, setDeletingVersionId] = useState<string | null>(null);

  // ---- editable form state ----
  const [summary, setSummary] = useState('');
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [startDate, setStartDate] = useState('');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [milestones, setMilestones] = useState<MilestoneRow[]>([]);
  const [projectValue, setProjectValue] = useState('');
  const [currency, setCurrency] = useState('BDT');
  const [paymentRows, setPaymentRows] = useState<PaymentRow[]>([]);
  const [revisionPolicy, setRevisionPolicy] = useState(DEFAULT_REVISION);
  const [terms, setTerms] = useState(DEFAULT_TERMS);
  const [attachMSA, setAttachMSA] = useState(false);
  const [documentUrl, setDocumentUrl] = useState<string | null>(null);
  const [notify, setNotify] = useState(true);
  const [customSections, setCustomSections] = useState<CustomSection[]>([]);
  const [agencySigFont, setAgencySigFont] = useState('classic');
  const [restored, setRestored] = useState(false); // unsaved edits were brought back from this browser
  const [notice, setNotice] = useState<string | null>(null);
  const baselineRef = useRef('');
  const draftKeyRef = useRef<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [voiding, setVoiding] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [showSendConfirm, setShowSendConfirm] = useState(false);
  const [showVoidConfirm, setShowVoidConfirm] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ---- Agency Signature modal (Type/Draw/Upload — same real capture as client signing) ----
  const [showAgencySignModal, setShowAgencySignModal] = useState(false);
  const [agencyFullName, setAgencyFullName] = useState('');
  const [agencySigMethod, setAgencySigMethod] = useState<AgencySigMethod>('typed');
  const [agencyHasDrawn, setAgencyHasDrawn] = useState(false);
  const [agencyStrokeCount, setAgencyStrokeCount] = useState(0);
  const [agencyDrawing, setAgencyDrawing] = useState(false);
  const agencyStrokesRef = useRef<{ x: number; y: number }[][]>([]);
  const agencyCurrentStrokeRef = useRef<{ x: number; y: number }[]>([]);
  const agencyCanvasRef = useRef<HTMLCanvasElement>(null);
  const [agencyUploadedUrl, setAgencyUploadedUrl] = useState<string | null>(null);
  const [agencyUploading, setAgencyUploading] = useState(false);
  const [agencyUploadError, setAgencyUploadError] = useState<string | null>(null);
  const agencyFileInputRef = useRef<HTMLInputElement>(null);
  const [agencySigning, setAgencySigning] = useState(false);
  const [agencySignError, setAgencySignError] = useState<string | null>(null);

  // ---- Documents / Attachments (SOW-11) ----
  const [documents, setDocuments] = useState<SowAttachment[]>([]);
  const [docUploading, setDocUploading] = useState(false);
  const [docUploadProgress, setDocUploadProgress] = useState(0);
  const docFileInputRef = useRef<HTMLInputElement>(null);

  // The form as one value. It is what the editor shows, what a local backup holds, and what "unsaved changes" is judged by.
  function snapshotOf(sow: Sow): FormSnapshot {
    return {
      summary: sow.objectives ?? '',
      services: parseServices(sow.scope),
      startDate: sow.start_date ?? '',
      deliveryDate: sow.delivery_date ?? '',
      milestones: parseMilestones(sow.timeline),
      projectValue: sow.project_value != null ? String(sow.project_value) : '',
      currency: sow.currency ?? 'BDT',
      paymentRows: parsePaymentRows(sow.payment_terms),
      revisionPolicy: sow.revision_policy ?? DEFAULT_REVISION,
      terms: sow.terms ?? DEFAULT_TERMS,
      customSections: parseCustomSections(sow.custom_sections),
      attachMSA: !!sow.document_url,
    };
  }
  function applySnapshot(v: FormSnapshot) {
    setSummary(v.summary);
    setServices(v.services);
    setStartDate(v.startDate);
    setDeliveryDate(v.deliveryDate);
    setMilestones(v.milestones);
    setProjectValue(v.projectValue);
    setCurrency(v.currency);
    setPaymentRows(v.paymentRows);
    setRevisionPolicy(v.revisionPolicy);
    setTerms(v.terms);
    setCustomSections(v.customSections);
    setAttachMSA(v.attachMSA);
  }
  function loadFormFrom(sow: Sow) {
    const server = snapshotOf(sow);
    const serverJson = JSON.stringify(server);
    // edits that were typed but never saved (the page reloaded, the tab was closed...) come back, as long as the saved
    // version has not changed since they were typed
    const draft = readDraft(sow.id);
    const useDraft = !!draft && draft.base === serverJson && JSON.stringify(draft.value) !== serverJson;
    applySnapshot(useDraft ? (draft as Draft).value : server);
    setRestored(useDraft);
    baselineRef.current = serverJson;
    draftKeyRef.current = sow.status === 'draft' ? draftKey(sow.id) : null;
    setDocumentUrl(sow.document_url);
    setNotify(sow.notify_client);
  }

  // ভার্সন ড্রপডাউন বন্ধ করা — বাইরে ক্লিক করলে
  useEffect(() => {
    if (!versionMenuOpen) return;
    function close() {
      setVersionMenuOpen(false);
    }
    document.addEventListener('click', close);
    return () => {
      document.removeEventListener('click', close);
    };
  }, [versionMenuOpen]);

  const userId = user?.id ?? null;
  useEffect(() => {
    if (!userId || !projectId) return;

    async function run() {
      const [projectRes, sowsRes, profileRes] = await Promise.all([
        supabase.from('projects').select('id, name, description, client_id, budget, payment_structure, clients(company_name, primary_contact, contact_phone), project_manager:profiles!project_manager_id(full_name, role)').eq('id', projectId).maybeSingle(),
        supabase.from('sows').select('*').eq('project_id', projectId).order('version', { ascending: false }),
        supabase.from('profiles').select('id, full_name, role, avatar_color, avatar_url, behance_url, linkedin_url').eq('id', userId as string).single(),
      ]);

      if (projectRes.error) setError(projectRes.error.message);
      setProject((projectRes.data as unknown as ProjectBrief) ?? null);
      const rows = (sowsRes.data as Sow[]) ?? [];
      setVersions(rows);
      if (rows.length > 0) {
        // opening the page: show the live version (signed, sent...) rather than a draft that was only started
        const first = reloadKey === 0 && rows[0].status === 'draft' ? rows.find((r) => r.status !== 'draft' && r.status !== 'cancelled' && r.status !== 'superseded') ?? rows[0] : rows[0];
        setSelectedId(first.id);
        loadFormFrom(first);
        setMode(first.status === 'draft' ? 'editor' : 'preview');
      } else {
        setMode('overview');
      }
      if (profileRes.data) setProfile(profileRes.data as ProfileRow);
      setLoading(false);
    }

    run();
  }, [userId, projectId, reloadKey]);

  // keep a copy of what is typed in this browser, so nothing is lost if the page reloads or the tab is closed
  useEffect(() => {
    const key = draftKeyRef.current;
    if (!key || !selectedId || key !== draftKey(selectedId)) return;
    const value: FormSnapshot = { summary, services, startDate, deliveryDate, milestones, projectValue, currency, paymentRows, revisionPolicy, terms, customSections, attachMSA };
    const json = JSON.stringify(value);
    writeDraft(selectedId, json === baselineRef.current ? null : { base: baselineRef.current, value, savedAt: Date.now() });
  }, [selectedId, summary, services, startDate, deliveryDate, milestones, projectValue, currency, paymentRows, revisionPolicy, terms, customSections, attachMSA]);

  useEffect(() => {
    if (!selectedId) {
      const timer = setTimeout(() => setDocuments([]), 0);
      return () => clearTimeout(timer);
    }
    const sowId = selectedId;
    async function loadDocuments() {
      const { data } = await supabase.from('sow_documents').select('id, sow_id, file_name, file_url, file_size, file_type, uploaded_at').eq('sow_id', sowId).order('uploaded_at', { ascending: false });
      setDocuments((data as SowAttachment[]) ?? []);
    }
    loadDocuments();
  }, [selectedId]);

  function selectVersion(sow: Sow) {
    setSelectedId(sow.id);
    loadFormFrom(sow);
    setMode(sow.status === 'draft' ? 'editor' : 'preview');
  }

  const selected = versions.find((v) => v.id === selectedId) ?? null;
  const client = project ? toOne(project.clients) : null;
  const manager = project ? toOne(project.project_manager) : null;

  // the live preview renders the client's real document from the editor's current values, built the same way
  // handleSaveDraft stores them, so what shows here is what the client will receive once it is sent
  const previewSow = (selected
    ? {
        version: selected.version,
        sow_number: selected.sow_number,
        status: 'sent',
        start_date: startDate || null,
        delivery_date: deliveryDate || null,
        project_value: projectValue ? Number(projectValue) : null,
        currency,
        scope: serializeServices(services),
        objectives: summary,
        timeline: serializeTimeline(milestones),
        payment_terms: serializePaymentRows(paymentRows),
        revision_policy: revisionPolicy,
        terms,
        document_url: attachMSA ? documentUrl : null,
        custom_sections: cleanCustomSections(customSections),
        signed_at: null,
        signed_by_name: null,
        signature_method: null,
        signature_image_url: null,
        agency_signed_at: selected.agency_signed_at,
        agency_signer_name: selected.agency_signer_name,
        agency_signature_method: selected.agency_signature_method,
        agency_signature_image_url: selected.agency_signature_image_url,
        agency_signature_font: selected.agency_signature_font ?? null,
      }
    : null) as SowDocData;

  function addService() {
    setServices((prev) => [...prev, { id: newRowId(), service: '', deliverable: '', quantity: '' }]);
  }
  function updateService(id: string, patch: Partial<ServiceRow>) {
    setServices((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }
  function removeService(id: string) {
    setServices((prev) => prev.filter((s) => s.id !== id));
  }
  function addMilestone() {
    setMilestones((prev) => [...prev, { id: newRowId(), label: '', week: '' }]);
  }
  function updateMilestone(id: string, patch: Partial<MilestoneRow>) {
    setMilestones((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  }
  function removeMilestone(id: string) {
    setMilestones((prev) => prev.filter((m) => m.id !== id));
  }

  function addCustomSection() {
    setCustomSections((prev) => (prev.length >= MAX_CUSTOM_SECTIONS ? prev : [...prev, { id: newSectionId(), title: '', body: '', after: DEFAULT_SLOT }]));
  }
  function updateCustomSection(id: string, patch: Partial<CustomSection>) {
    setCustomSections((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }
  function removeCustomSection(id: string) {
    setCustomSections((prev) => prev.filter((c) => c.id !== id));
  }
  // up / down: swap with the nearest section in the same place (sections in different places never trade spots)
  function moveCustomSection(id: string, dir: -1 | 1) {
    setCustomSections((prev) => {
      const i = prev.findIndex((c) => c.id === id);
      if (i < 0) return prev;
      let j = i + dir;
      while (j >= 0 && j < prev.length && prev[j].after !== prev[i].after) j += dir;
      if (j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }
  const canMoveCustom = (id: string, dir: -1 | 1) => {
    const i = customSections.findIndex((c) => c.id === id);
    if (i < 0) return false;
    for (let j = i + dir; j >= 0 && j < customSections.length; j += dir) if (customSections[j].after === customSections[i].after) return true;
    return false;
  };

  function addPaymentRow() {
    setPaymentRows((prev) => [...prev, { id: newRowId(), description: '', amount: '', dueDate: '' }]);
  }
  function updatePaymentRow(id: string, patch: Partial<PaymentRow>) {
    setPaymentRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }
  function removePaymentRow(id: string) {
    setPaymentRows((prev) => prev.filter((r) => r.id !== id));
  }

  async function handleCreateFirst() {
    if (!user || !project) return;
    const projectCurrency = await getProjectCurrency(projectId);
    const { count } = await supabase.from('sows').select('id', { count: 'exact', head: true });
    const sowNumber = `SOW-${new Date().getFullYear()}-${String((count ?? 0) + 1).padStart(4, '0')}`;

    const { data, error: createError } = await supabase
      .from('sows')
      .insert({
        project_id: projectId,
        version: 1,
        created_by: user.id,
        sow_number: sowNumber,
        objectives: project.description ?? '',
        project_value: project.budget,
        currency: projectCurrency,
        ...(decodeCustomPlan(project.payment_structure) ? { payment_terms: customPlanToSowTerms(decodeCustomPlan(project.payment_structure) as CustomInstallment[]) } : {}),
        revision_policy: DEFAULT_REVISION,
        terms: DEFAULT_TERMS,
      })
      .select('*')
      .single();
    if (createError) {
      setError(createError.message);
      return;
    }
    setVersions([data as Sow]);
    selectVersion(data as Sow);
    setMode('editor');
  }

  async function handleCreateNewVersion() {
    if (!user || !selected) return;
    if (selected.status === 'signed' && !window.confirm('This SOW is signed. Start a new version? The signed version stays unchanged and you can come back to it from the version list.')) return;
    const nextVersion = (versions[0]?.version ?? 0) + 1;
    const { data, error: createError } = await supabase
      .from('sows')
      .insert({
        project_id: projectId,
        version: nextVersion,
        created_by: user.id,
        sow_number: selected.sow_number,
        start_date: selected.start_date,
        delivery_date: selected.delivery_date,
        project_value: selected.project_value,
        currency: selected.currency,
        scope: selected.scope,
        objectives: selected.objectives,
        timeline: selected.timeline,
        payment_terms: selected.payment_terms,
        revision_policy: selected.revision_policy,
        terms: selected.terms,
        document_url: selected.document_url,
      })
      .select('*')
      .single();
    if (createError) {
      setError(createError.message);
      return;
    }

    if (selected.status === 'sent') {
      await supabase.from('sows').update({ status: 'superseded', superseded_by: (data as Sow).id }).eq('id', selected.id).eq('status', 'sent'); // never overwrite a signed version
    }

    setVersions((prev) => [data as Sow, ...prev.map((v) => (v.id === selected.id && selected.status === 'sent' ? { ...v, status: 'superseded' } : v))]);
    selectVersion(data as Sow);
    setMode('editor');
  }

  async function handleSaveDraft() {
    if (!selected) return;
    if (selected.status === 'signed') {
      setError('This SOW is signed and locked. Start a new version to change it.');
      return;
    }
    setSaving(true);
    setNotice(null);
    const fields = {
      objectives: summary,
      scope: serializeServices(services),
      start_date: startDate || null,
      delivery_date: deliveryDate || null,
      timeline: serializeTimeline(milestones),
      project_value: projectValue ? Number(projectValue) : null,
      currency,
      payment_terms: serializePaymentRows(paymentRows),
      revision_policy: revisionPolicy,
      terms,
      document_url: attachMSA ? documentUrl : null,
    };
    const sections = cleanCustomSections(customSections);
    let { error: updateError } = await supabase.from('sows').update({ ...fields, custom_sections: sections }).eq('id', selected.id).neq('status', 'signed');
    if (updateError && /custom_sections/.test(updateError.message)) {
      // the one-time SQL (sql/sow_custom_sections.sql) has not been run yet: save everything else
      ({ error: updateError } = await supabase.from('sows').update(fields).eq('id', selected.id).neq('status', 'signed'));
      if (!updateError && sections.length > 0) setNotice('Saved, but the custom sections were not stored: the database setup for them (sql/sow_custom_sections.sql) has not been run yet.');
    }
    setSaving(false);
    if (updateError) {
      setError(updateError.message);
      return;
    }
    writeDraft(selected.id, null);
    setReloadKey((k) => k + 1);
  }

  async function handleConfirmSend() {
    if (!selected || !user) return;
    if (selected.status === 'signed') {
      setShowSendConfirm(false);
      setError('This SOW is already signed. It cannot be sent again.');
      return;
    }
    setSending(true);
    await handleSaveDraft();
    const { error: updateError } = await supabase
      .from('sows')
      .update({ status: 'sent', sent_at: new Date().toISOString(), notify_client: notify })
      .eq('id', selected.id)
      .neq('status', 'signed');
    setSending(false);
    setShowSendConfirm(false);
    if (updateError) {
      setError(updateError.message);
      return;
    }
    if (project?.client_id) {
      await supabase.from('activity_log').insert({ actor_id: user.id, action: 'sow_sent', entity_type: 'client', entity_id: project.client_id, detail: `SOW ${selected.sow_number ?? `Version ${selected.version}.0`} ক্লায়েন্টকে পাঠানো হয়েছে` });
    }
    setReloadKey((k) => k + 1);
  }

  async function handleConfirmVoid() {
    if (!selected || !user) return;
    setVoiding(true);
    const { error: updateError } = await supabase.from('sows').update({ status: 'cancelled' }).eq('id', selected.id);
    setVoiding(false);
    setShowVoidConfirm(false);
    if (updateError) {
      setError(updateError.message);
      return;
    }
    if (project?.client_id) {
      await supabase.from('activity_log').insert({ actor_id: user.id, action: 'sow_cancelled', entity_type: 'client', entity_id: project.client_id, detail: `SOW ${selected.sow_number ?? `v${selected.version}`} void করা হয়েছে` });
    }
    setReloadKey((k) => k + 1);
  }

  // Void SOW-এর বিপরীত — voided ভার্সনকে আবার "sent" স্ট্যাটাসে ফিরিয়ে আনে (কারণ
  // void করার আগে সেটা sent/viewed অবস্থাতেই ছিল)। এটা না থাকলে ভুল করে Void করলে
  // আর ফেরানোর কোনো উপায়ই ছিল না — শুধু নতুন ভার্সন তৈরি করা যেত।
  async function handleReactivateVersion() {
    if (!selected || !user) return;
    setVoiding(true);
    const { error: updateError } = await supabase.from('sows').update({ status: 'sent' }).eq('id', selected.id);
    setVoiding(false);
    if (updateError) {
      setError(updateError.message);
      return;
    }
    if (project?.client_id) {
      await supabase.from('activity_log').insert({ actor_id: user.id, action: 'sow_cancelled', entity_type: 'client', entity_id: project.client_id, detail: `SOW ${selected.sow_number ?? `v${selected.version}`} আবার সক্রিয় করা হয়েছে` });
    }
    setReloadKey((k) => k + 1);
  }

  // "sent"/"viewed"/"signed" ভার্সন হার্ড-ডিলিট করা যায় না — client-এর কাছে সেটার
  // একটা লিংক থাকতে পারে (sent/viewed) বা সেটা লিগ্যালি সাইন করা রেকর্ড (signed);
  // ওগুলোর জন্য Void SOW-ই সঠিক অ্যাকশন (উপরে handleConfirmVoid)। draft/cancelled/
  // superseded ভার্সন — কখনো client-কে পাঠানো হয়নি বা ইতিমধ্যে void/replace করা
  // হয়েছে — এগুলো সেফভাবে হার্ড-ডিলিট করা যায়। RLS-এও (sql/schema.sql) এই একই
  // শর্ত এনফোর্স করা আছে, শুধু UI-তে লুকানো না।
  async function handleDeleteVersion(v: Sow) {
    if (v.status === 'sent' || v.status === 'viewed' || v.status === 'signed') return;
    if (!window.confirm(`Version ${v.version}.0 ডিলিট করতে চান? এটা ফিরিয়ে আনা যাবে না।`)) return;
    setDeletingVersionId(v.id);
    const { error: deleteError } = await supabase.from('sows').delete().eq('id', v.id);
    setDeletingVersionId(null);
    if (deleteError) {
      setError(deleteError.message);
      return;
    }
    const remaining = versions.filter((x) => x.id !== v.id);
    setVersions(remaining);
    setVersionMenuOpen(false);
    if (v.id === selectedId) {
      if (remaining.length > 0) {
        selectVersion(remaining[0]);
      } else {
        setMode('overview');
        setSelectedId(null);
      }
    }
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (!accessToken) return;
    setUploading(true);
    setUploadProgress(0);
    try {
      const result = await uploadFileToDrive(file, accessToken, setUploadProgress);
      setDocumentUrl(result.webViewLink);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'আপলোড ব্যর্থ হয়েছে।');
    }
    setUploading(false);
  }

  async function handleDocUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0 || !selected || !user) return;
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (!accessToken) return;
    setDocUploading(true);
    setDocUploadProgress(0);
    try {
      for (const file of files) {
        const result = await uploadFileToDrive(file, accessToken, setDocUploadProgress);
        const { data } = await supabase
          .from('sow_documents')
          .insert({ sow_id: selected.id, file_name: file.name, file_url: result.webViewLink, file_size: file.size, file_type: file.type, uploaded_by: user.id })
          .select('id, sow_id, file_name, file_url, file_size, file_type, uploaded_at')
          .single();
        if (data) setDocuments((prev) => [data as SowAttachment, ...prev]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'আপলোড ব্যর্থ হয়েছে।');
    }
    setDocUploading(false);
  }

  async function handleDocRemove(docId: string) {
    const { error: deleteError } = await supabase.from('sow_documents').delete().eq('id', docId);
    if (deleteError) {
      setError(deleteError.message);
      return;
    }
    setDocuments((prev) => prev.filter((d) => d.id !== docId));
  }

  // ---- Agency signature: canvas drawing ----
  const redrawAgencyCanvas = useCallback((liveStroke?: { x: number; y: number }[]) => {
    const canvas = agencyCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#232128';
    const strokes = liveStroke ? [...agencyStrokesRef.current, liveStroke] : agencyStrokesRef.current;
    for (const stroke of strokes) {
      if (stroke.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(stroke[0].x, stroke[0].y);
      for (let i = 1; i < stroke.length; i++) ctx.lineTo(stroke[i].x, stroke[i].y);
      ctx.stroke();
    }
  }, []);

  useEffect(() => {
    if (!showAgencySignModal || agencySigMethod !== 'drawn') return;
    const canvas = agencyCanvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    const ctx = canvas.getContext('2d');
    ctx?.scale(dpr, dpr);
    redrawAgencyCanvas();
  }, [showAgencySignModal, agencySigMethod, redrawAgencyCanvas]);

  function agencyCanvasPoint(e: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = agencyCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
  function handleAgencyPointerDown(e: ReactPointerEvent<HTMLCanvasElement>) {
    e.preventDefault();
    agencyCanvasRef.current?.setPointerCapture(e.pointerId);
    agencyCurrentStrokeRef.current = [agencyCanvasPoint(e)];
    setAgencyDrawing(true);
  }
  function handleAgencyPointerMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!agencyDrawing) return;
    e.preventDefault();
    agencyCurrentStrokeRef.current.push(agencyCanvasPoint(e));
    redrawAgencyCanvas(agencyCurrentStrokeRef.current);
  }
  function handleAgencyPointerUp(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!agencyDrawing) return;
    agencyCanvasRef.current?.releasePointerCapture(e.pointerId);
    if (agencyCurrentStrokeRef.current.length > 1) {
      agencyStrokesRef.current = [...agencyStrokesRef.current, agencyCurrentStrokeRef.current];
      setAgencyHasDrawn(true);
      setAgencyStrokeCount(agencyStrokesRef.current.length);
    }
    agencyCurrentStrokeRef.current = [];
    setAgencyDrawing(false);
    redrawAgencyCanvas();
  }
  function undoAgencyStroke() {
    agencyStrokesRef.current = agencyStrokesRef.current.slice(0, -1);
    setAgencyHasDrawn(agencyStrokesRef.current.length > 0);
    setAgencyStrokeCount(agencyStrokesRef.current.length);
    redrawAgencyCanvas();
  }
  function clearAgencyCanvas() {
    agencyStrokesRef.current = [];
    setAgencyHasDrawn(false);
    setAgencyStrokeCount(0);
    redrawAgencyCanvas();
  }

  async function handleAgencyUploadFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAgencyUploadError(null);
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      setAgencyUploadError('Please upload a PNG or JPG image.');
      return;
    }
    if (file.size > MAX_AGENCY_SIGNATURE_BYTES) {
      setAgencyUploadError('Image is too large — please upload a file under 5MB.');
      return;
    }
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (!accessToken) return;
    setAgencyUploading(true);
    try {
      const result = await uploadFileToDrive(file, accessToken);
      setAgencyUploadedUrl(result.webViewLink);
    } catch {
      setAgencyUploadError('Upload failed — please try again.');
    }
    setAgencyUploading(false);
  }

  function openAgencySignModal() {
    setAgencyFullName(profile?.full_name ?? '');
    setAgencySigMethod('typed');
    agencyStrokesRef.current = [];
    setAgencyHasDrawn(false);
    setAgencyStrokeCount(0);
    setAgencyUploadedUrl(null);
    setAgencyUploadError(null);
    setAgencySignError(null);
    setShowAgencySignModal(true);
  }

  async function handleAgencySignSubmit() {
    if (!selected || !user || !agencyFullName.trim()) return;
    setAgencySigning(true);
    setAgencySignError(null);

    let signatureImageUrl: string | null = null;
    if (agencySigMethod === 'drawn') {
      const canvas = agencyCanvasRef.current;
      if (!canvas) {
        setAgencySigning(false);
        return;
      }
      const blob: Blob | null = await new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
      if (blob) {
        const { data: sessionData } = await supabase.auth.getSession();
        const accessToken = sessionData.session?.access_token;
        if (accessToken) {
          try {
            const file = new File([blob], `agency-signature-${Date.now()}.png`, { type: 'image/png' });
            const result = await uploadFileToDrive(file, accessToken);
            signatureImageUrl = result.webViewLink;
          } catch {
            setAgencySigning(false);
            setAgencySignError('Could not save the drawn signature. Please try again.');
            return;
          }
        }
      }
    } else if (agencySigMethod === 'uploaded') {
      signatureImageUrl = agencyUploadedUrl;
    }

    const { error: updateError } = await supabase
      .from('sows')
      .update({
        agency_signed_by: user.id,
        agency_signed_at: new Date().toISOString(),
        agency_signer_name: agencyFullName.trim(),
        agency_signature_method: agencySigMethod,
        agency_signature_image_url: signatureImageUrl,
      })
      .eq('id', selected.id);
    if (!updateError && agencySigMethod === 'typed' && agencySigFont !== 'classic') {
      // remembered separately so signing still works if the one-time SQL has not been run yet (the signature then shows in the classic style)
      await supabase.from('sows').update({ agency_signature_font: agencySigFont }).eq('id', selected.id);
    }

    setAgencySigning(false);
    if (updateError) {
      setAgencySignError(updateError.message);
      return;
    }
    if (project?.client_id) {
      await supabase.from('activity_log').insert({ actor_id: user.id, action: 'sow_agency_signed', entity_type: 'client', entity_id: project.client_id, detail: `${agencyFullName.trim()} SOW ${selected.sow_number ?? `v${selected.version}`}-এ agency-side সাইন করেছেন` });
    }
    setShowAgencySignModal(false);
    setReloadKey((k) => k + 1);
  }

  const agencyHasValidSignature = agencySigMethod === 'typed' ? agencyFullName.trim().length > 0 : agencySigMethod === 'drawn' ? agencyHasDrawn : !!agencyUploadedUrl;
  const canAgencySign = agencyFullName.trim().length > 0 && agencyHasValidSignature && !agencySigning;

  if (sessionLoading) return null;
  if (!user) return <SignInScreen />;

  return (
    <>
      <main className={`content${mode === 'editor' ? ' se-wide' : ''}`}>
            {loading || !project ? (
              <p style={{ padding: 24, fontSize: 13, color: 'var(--ink-faint)' }}>লোড হচ্ছে…</p>
            ) : (
              <>
                <div className="sow-topbar">
                  <div className="sow-topbar-text">
                    <h1 className="sow-topbar-title">{mode === 'editor' && selected ? (versions.length > 1 || selected.sent_at ? 'Edit Statement of Work' : 'Create Statement of Work') : 'Statement of Work'}</h1>
                    <p className="sow-topbar-sub">
                      {project.name}{client ? ` · ${client.company_name}` : ''}{mode === 'preview' && selected ? ` · Version ${selected.version}.0` : ''}
                    </p>
                  </div>
                  <Link href={`/projects/${project.id}`} className="sow-back">
                    <span className="sow-back-icon"><Icon name="back" size={14} /></span>
                    Back to project
                  </Link>
                </div>

                {error && <div style={{ marginBottom: 16, padding: '12px 16px', borderRadius: 'var(--radius-md)', background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: 13 }}>{error}</div>}
                {notice && <div style={{ marginBottom: 16, padding: '12px 16px', borderRadius: 'var(--radius-md)', background: 'var(--warning-soft, #fdf3e1)', color: 'var(--ink)', fontSize: 13 }}>{notice}</div>}
                {restored && mode === 'editor' && (
                  <div style={{ marginBottom: 16, padding: '12px 16px', borderRadius: 'var(--radius-md)', background: 'var(--accent-soft)', color: 'var(--ink)', fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <span>Your unsaved changes were brought back. Press <b>Save Draft</b> to keep them.</span>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => { if (selected && window.confirm('Throw away the unsaved changes and go back to the last saved version?')) { writeDraft(selected.id, null); loadFormFrom(selected); } }}>Discard them</button>
                  </div>
                )}

                {/* ---- OVERVIEW (no SOW yet) ---- */}
                {mode === 'overview' && (
                  <>
                    <div className="page-header-row sow-actions-row">
                      <div className="header-actions">
                        <Link href="/sows" className="btn btn-ghost btn-sm">
                          All SOWs
                        </Link>
                      </div>
                    </div>
                    <div className="dcard">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                        <span className="dcard-title" style={{ marginBottom: 0 }}>
                          Current Status
                        </span>
                        <span className="status-pill sp-none">
                          <span className="dot" style={{ background: 'var(--ink-faint)' }}></span>No SOW Created
                        </span>
                      </div>
                      <div className="sow-empty">
                        <div className="sow-empty-icon">
                          <Icon name="file" />
                        </div>
                        <div className="sow-empty-title">No Statement of Work yet</div>
                        <p className="sow-empty-sub">Create a SOW to define scope, timeline, and payment terms — then send it to {client?.primary_contact ?? client?.company_name} for review and e-signature.</p>
                        <button className="btn btn-accent" onClick={handleCreateFirst}>
                          <Icon name="plus" size={14} /> Create SOW
                        </button>
                      </div>
                    </div>
                    <div className="dcard" style={{ opacity: 0.6 }}>
                      <span className="dcard-title">Version History</span>
                      <p style={{ fontSize: 12, color: 'var(--ink-faint)' }}>No previous versions — this will appear here once a SOW is created and sent.</p>
                    </div>
                  </>
                )}

                {/* ---- EDITOR (draft) ---- */}
                {mode === 'editor' && selected && (
                  <>
                    <div className="se-head sow-actions-row">
                      <div className="se-head-actions">
                        <span className="se-chip">
                          <span className="se-chip-dot"></span>Draft · Version {selected.version}.0
                        </span>
                        {versions.length > 0 && (
                          <button className="btn btn-ghost btn-sm" onClick={() => setMode('overview')}>
                            All Versions
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="se-split">
                      {/* ---------- form ---------- */}
                      <div className="se-form">
                        <nav className="se-steps" aria-label="SOW sections">
                          <a href="#se-scope"><span>1</span>Scope</a>
                          <a href="#se-timeline"><span>2</span>Timeline</a>
                          <a href="#se-payment"><span>3</span>Payment</a>
                          <a href="#se-terms"><span>4</span>Terms</a>
                          <a href="#se-custom"><span>5</span>Custom sections</a>
                          <a href="#se-files"><span>6</span>Attachments</a>
                        </nav>

                        <section className="se-card" id="se-scope">
                          <div className="se-card-head">
                            <span className="se-step-num">1</span>
                            <div>
                              <h2 className="se-card-title">Scope of Work</h2>
                              <p className="se-card-hint">What you will deliver. Appears as section 01 of the document.</p>
                            </div>
                          </div>
                          <div className="field">
                            <label className="field-label">Project Summary</label>
                            <RichTextField value={summary} onChange={setSummary} textareaClassName="field-textarea" placeholder="A short overview of the project and its goals" showHint={false} />
                          </div>
                          <div className="field">
                            <label className="field-label">Deliverables</label>
                            {services.length > 0 && (
                              <div className="se-row-labels se-cols-deliverable">
                                <span>Service</span>
                                <span>Deliverable</span>
                                <span>Qty</span>
                                <span></span>
                              </div>
                            )}
                            {services.map((s) => (
                              <div className="deliverable-row-3" key={s.id}>
                                <input className="field-input" value={s.service} onChange={(e) => updateService(s.id, { service: e.target.value })} placeholder="e.g. UX Research & Discovery" />
                                <input className="field-input" value={s.deliverable} onChange={(e) => updateService(s.id, { deliverable: e.target.value })} placeholder="e.g. User interviews + findings report" />
                                <input className="field-input" value={s.quantity} onChange={(e) => updateService(s.id, { quantity: e.target.value })} placeholder="Qty" />
                                <button type="button" className="deliverable-remove" onClick={() => removeService(s.id)} aria-label="বাদ দিন">
                                  <Icon name="close" size={12} />
                                </button>
                              </div>
                            ))}
                            <button type="button" className="btn btn-ghost btn-sm" onClick={addService}>
                              <Icon name="plus" size={12} /> Add Deliverable
                            </button>
                          </div>
                        </section>

                        <section className="se-card" id="se-timeline">
                          <div className="se-card-head">
                            <span className="se-step-num">2</span>
                            <div>
                              <h2 className="se-card-title">Timeline</h2>
                              <p className="se-card-hint">Start and delivery dates, plus the milestones in between (section 02).</p>
                            </div>
                          </div>
                          <div className="field-grid-2">
                            <div className="field">
                              <label className="field-label">Start Date</label>
                              <input type="date" className="field-input" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                            </div>
                            <div className="field">
                              <label className="field-label">Expected Delivery</label>
                              <input type="date" className="field-input" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} />
                            </div>
                          </div>
                          <div className="field">
                            <label className="field-label">Milestones</label>
                            {milestones.length > 0 && (
                              <div className="se-row-labels se-cols-milestone">
                                <span>Milestone</span>
                                <span>Target date</span>
                                <span></span>
                              </div>
                            )}
                            {milestones.map((m) => (
                              <div className="deliverable-row" key={m.id}>
                                <input className="field-input" value={m.label} onChange={(e) => updateMilestone(m.id, { label: e.target.value })} placeholder="e.g. Wireframes — all core screens" />
                                <input className="field-input" style={{ maxWidth: 140 }} value={m.week} onChange={(e) => updateMilestone(m.id, { week: e.target.value })} placeholder="Target date" />
                                <button type="button" className="deliverable-remove" onClick={() => removeMilestone(m.id)} aria-label="বাদ দিন">
                                  <Icon name="close" size={12} />
                                </button>
                              </div>
                            ))}
                            <button type="button" className="btn btn-ghost btn-sm" onClick={addMilestone}>
                              <Icon name="plus" size={12} /> Add Milestone
                            </button>
                          </div>
                        </section>

                        <section className="se-card" id="se-payment">
                          <div className="se-card-head">
                            <span className="se-step-num">3</span>
                            <div>
                              <h2 className="se-card-title">Payment Terms</h2>
                              <p className="se-card-hint">The fee, how it is paid, and the revision policy (section 03).</p>
                            </div>
                          </div>
                          <div className="field-grid-2">
                            <div className="field">
                              <label className="field-label">Project Value</label>
                              <input type="number" min="0" className="field-input" value={projectValue} onChange={(e) => setProjectValue(e.target.value)} />
                            </div>
                            <div className="field">
                              <label className="field-label">Currency</label>
                              <select className="field-select" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                                {CURRENCIES.map((c) => (
                                  <option key={c.code} value={c.code}>
                                    {currencyLabel(c)}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                          <div className="field">
                            <label className="field-label">Payment Schedule</label>
                            {paymentRows.length > 0 && (
                              <div className="se-row-labels se-cols-payment">
                                <span>Description</span>
                                <span>Amount</span>
                                <span>Due date</span>
                                <span></span>
                              </div>
                            )}
                            {paymentRows.map((r) => (
                              <div className="payment-row-3" key={r.id}>
                                <input className="field-input" value={r.description} onChange={(e) => updatePaymentRow(r.id, { description: e.target.value })} placeholder="e.g. Due upon signing" />
                                <div className={`payment-amount-cell${percentValue(r.amount) != null ? ' has-hint' : ''}`}>
                                  <input className="field-input" value={r.amount} onChange={(e) => updatePaymentRow(r.id, { amount: e.target.value })} placeholder="e.g. 50% or $2,500" />
                                  {percentValue(r.amount) != null && (
                                    <span className="payment-amount-hint tabular">
                                      {percentAmount(r.amount, projectValue ? Number(projectValue) : null) != null ? formatMoney(percentAmount(r.amount, Number(projectValue)) as number, currency) : 'Set project value'}
                                    </span>
                                  )}
                                </div>
                                <input className="field-input" value={r.dueDate} onChange={(e) => updatePaymentRow(r.id, { dueDate: e.target.value })} placeholder="Due date" />
                                <button type="button" className="deliverable-remove" onClick={() => removePaymentRow(r.id)} aria-label="বাদ দিন">
                                  <Icon name="close" size={12} />
                                </button>
                              </div>
                            ))}
                            {paymentRows.some((r) => percentValue(r.amount) != null) && (
                              <div className={`payment-total-hint tabular${Math.round(paymentRows.reduce((n, r) => n + (percentValue(r.amount) ?? 0), 0) * 100) / 100 === 100 ? ' ok' : ''}`}>
                                Percentages add up to {Math.round(paymentRows.reduce((n, r) => n + (percentValue(r.amount) ?? 0), 0) * 100) / 100}%
                              </div>
                            )}
                            <button type="button" className="btn btn-ghost btn-sm" onClick={addPaymentRow}>
                              <Icon name="plus" size={12} /> Add Installment
                            </button>
                          </div>
                          <div className="field">
                            <label className="field-label">Revision Policy</label>
                            <input className="field-input" value={revisionPolicy} onChange={(e) => setRevisionPolicy(e.target.value)} />
                          </div>
                        </section>

                        <section className="se-card" id="se-terms">
                          <div className="se-card-head">
                            <span className="se-step-num">4</span>
                            <div>
                              <h2 className="se-card-title">Terms &amp; Conditions</h2>
                              <p className="se-card-hint">Shown in full to the client (section 04).</p>
                            </div>
                          </div>
                          <RichTextField value={terms} onChange={setTerms} textareaClassName="field-textarea large" showHint />
                          <div className="toggle-row">
                            <span className="toggle-label">📎 Attach Master Service Agreement</span>
                            <button type="button" className={`toggle-switch${attachMSA ? ' on' : ''}`} onClick={() => setAttachMSA((v) => !v)} aria-label="MSA সংযুক্তি টগল">
                              <div className="toggle-knob"></div>
                            </button>
                          </div>
                          {attachMSA && (
                            <div className="sow-doc-row" style={{ marginTop: 10, paddingBottom: 0, borderBottom: 'none' }}>
                              <input ref={fileInputRef} type="file" hidden onChange={handleUpload} />
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                                <Icon name="upload" size={13} /> {uploading ? `আপলোড হচ্ছে… ${uploadProgress}%` : documentUrl ? 'Replace Document' : 'Upload Document (PDF/DOC)'}
                              </button>
                              {documentUrl && (
                                <a href={documentUrl} target="_blank" rel="noopener noreferrer" className="sow-doc-link">
                                  View uploaded document ↗
                                </a>
                              )}
                            </div>
                          )}
                        </section>

                        <section className="se-card" id="se-custom">
                          <div className="se-card-head">
                            <span className="se-step-num">5</span>
                            <div>
                              <h2 className="se-card-title">Custom sections</h2>
                              <p className="se-card-hint">Add your own sections, for example Assumptions or Out of scope. Choose where each one goes: after Parties, Scope, Timeline, Payment Terms or Terms. Section numbers follow the order, and they are shown to the client. A section needs a title and some text.</p>
                            </div>
                          </div>
                          {customSections.map((c) => (
                            <div className="se-custom" key={c.id}>
                              <div className="se-custom-head">
                                <span className="se-custom-num">{layoutNumbers(cleanCustomSections(customSections)).custom[c.id] ? `Section ${layoutNumbers(cleanCustomSections(customSections)).custom[c.id]}` : 'Not shown yet'}</span>
                                <input className="field-input" value={c.title} onChange={(e) => updateCustomSection(c.id, { title: e.target.value })} placeholder="Section title" maxLength={80} />
                                <button type="button" className="deliverable-remove" onClick={() => moveCustomSection(c.id, -1)} disabled={!canMoveCustom(c.id, -1)} aria-label="Move up">↑</button>
                                <button type="button" className="deliverable-remove" onClick={() => moveCustomSection(c.id, 1)} disabled={!canMoveCustom(c.id, 1)} aria-label="Move down">↓</button>
                                <button type="button" className="deliverable-remove" onClick={() => removeCustomSection(c.id)} aria-label="Remove section">
                                  <Icon name="close" size={12} />
                                </button>
                              </div>
                              <label className="se-custom-place">Show it after
                                <select className="field-input" value={c.after} onChange={(e) => updateCustomSection(c.id, { after: e.target.value as Slot })}>
                                  {SLOTS.map((sl) => <option key={sl.key} value={sl.key}>{sl.label}</option>)}
                                </select>
                              </label>
                              <RichTextField value={c.body} onChange={(v) => updateCustomSection(c.id, { body: v })} textareaClassName="field-textarea" placeholder="What this section says" showHint={false} />
                            </div>
                          ))}
                          <button type="button" className="btn btn-ghost btn-sm" onClick={addCustomSection} disabled={customSections.length >= MAX_CUSTOM_SECTIONS}>
                            <Icon name="plus" size={12} /> Add a section
                          </button>
                        </section>

                        <section className="se-card" id="se-files">
                          <div className="se-card-head">
                            <span className="se-step-num">6</span>
                            <div>
                              <h2 className="se-card-title">Documents &amp; Attachments</h2>
                              <p className="se-card-hint">Reference files or contracts attached to this version — visible to the client once sent.</p>
                            </div>
                          </div>
                          {documents.length > 0 && (
                            <div className="sow-doc-list">
                              {documents.map((d) => (
                                <div className="sow-doc-item" key={d.id}>
                                  <span className="sow-doc-ext">{fileExtension(d.file_name)}</span>
                                  <div className="sow-doc-item-meta">
                                    <a href={d.file_url} target="_blank" rel="noopener noreferrer" className="sow-doc-item-name">
                                      {d.file_name}
                                    </a>
                                    <span className="sow-doc-item-size">{formatBytes(d.file_size)}</span>
                                  </div>
                                  <button type="button" className="deliverable-remove" onClick={() => handleDocRemove(d.id)} aria-label="সরান">
                                    <Icon name="close" size={12} />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                          <input ref={docFileInputRef} type="file" multiple hidden onChange={handleDocUpload} />
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => docFileInputRef.current?.click()} disabled={docUploading}>
                            <Icon name="upload" size={13} /> {docUploading ? `আপলোড হচ্ছে… ${docUploadProgress}%` : 'Upload Document(s)'}
                          </button>
                        </section>

                        <div className="se-actions">
                          <span className="se-actions-note">The preview updates as you type.</span>
                          <div className="se-actions-btns">
                            {selected.status === 'draft' && versions.length > 1 ? (
                              <button className="btn btn-ghost" onClick={() => handleDeleteVersion(selected)}>Discard draft</button>
                            ) : selected.status !== 'draft' ? (
                              <button className="btn btn-ghost" onClick={() => selectVersion(selected)}>Cancel</button>
                            ) : null}
                            <button className="btn btn-ghost" onClick={handleSaveDraft} disabled={saving}>
                              {saving ? 'সেভ হচ্ছে…' : 'Save Draft'}
                            </button>
                            <button className="btn btn-accent" onClick={() => setShowSendConfirm(true)} disabled={sending}>
                              <Icon name="send" /> Send for Signature
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* ---------- live preview: the client's real document ---------- */}
                      <div className="se-preview">
                        <div className="se-preview-bar">
                          <span className="se-preview-title">
                            <span className="preview-live-dot"></span> Live preview
                          </span>
                          <span className="se-preview-sub">Exactly what {client?.primary_contact ?? 'the client'} will see</span>
                          <div className="pd-seg se-theme-seg" role="group" aria-label="Client theme">
                            <button type="button" className={previewTheme === 'light' ? 'active' : ''} onClick={() => setPreviewTheme('light')}>Light</button>
                            <button type="button" className={previewTheme === 'dark' ? 'active' : ''} onClick={() => setPreviewTheme('dark')}>Dark</button>
                          </div>
                        </div>
                        <div className={`se-stage ${previewTheme}`}>
                          <SowDocument
                            sow={previewSow}
                            clientContact={client?.primary_contact ?? null}
                            companyName={client?.company_name ?? ''}
                            projectName={project.name}
                            manager={manager}
                            attachments={documents}
                            theme={previewTheme}
                          />
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {/* ---- PREVIEW & SIGNATURE STATUS ---- */}
                {mode === 'preview' && selected && (
                  <>
                    <section className={`pdh sow-hero st-${selected.status === 'signed' ? 'completed' : selected.status === 'sent' ? 'review' : selected.status === 'cancelled' ? 'cancelled' : 'draft'}`}>
                      <div className="pdh-left">
                        <div className="pdh-id">
                          <div className="pdh-icon"><Icon name="file" size={26} /></div>
                          <div className="pdh-titles">
                            <div className="pdh-title-row">
                              <div className="sow-version-dropdown-wrap">
                                <button
                                  type="button"
                                  className="sow-hero-pick"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setVersionMenuOpen((open) => !open);
                                  }}
                                  aria-haspopup="listbox"
                                  aria-expanded={versionMenuOpen}
                                >
                                  <span className="pdh-title">Version {selected.version}.0</span>
                                  <Icon name="chevron-down" size={15} />
                                </button>
                                {versionMenuOpen && (
                            <div className="sow-version-menu" onClick={(e) => e.stopPropagation()}>
                              {versions.map((v) => (
                                <div key={v.id} className={`sow-version-menu-item${v.id === selectedId ? ' active' : ''}`}>
                                  <button
                                    type="button"
                                    className="sow-version-menu-main"
                                    onClick={() => {
                                      selectVersion(v);
                                      setVersionMenuOpen(false);
                                    }}
                                  >
                                    <span className="sow-version-num">Version {v.version}.0</span>
                                    <span className={`status-pill ${STATUS_META[v.status]?.cls ?? 'sp-draft'}`}>{STATUS_META[v.status]?.label ?? v.status}</span>
                                  </button>
                                  {v.status !== 'sent' && v.status !== 'signed' && v.status !== 'viewed' && (
                                    <button
                                      type="button"
                                      className="sow-version-menu-delete"
                                      title="এই ভার্সন ডিলিট করুন"
                                      disabled={deletingVersionId === v.id}
                                      onClick={() => handleDeleteVersion(v)}
                                    >
                                      <Icon name="close" size={12} />
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                              </div>
                              <span className="pdh-status"><i />{(STATUS_META[selected.status]?.label ?? selected.status).replace(/\s*✓$/, '').replace(/ · .*$/, '')}</span>
                            </div>
                            <div className="pdh-chips">
                              {selected.sow_number && <span className="pdh-chip">{selected.sow_number}</span>}
                              <span className="pdh-chip"><Icon name="folder" size={13} />{project.name}</span>
                              {client && <span className="pdh-chip"><Icon name="building" size={13} />{client.company_name}</span>}
                            </div>
                          </div>
                          <div className="sow-hero-actions">
                            <Link href="/sows" className="sow-all-link">
                              <Icon name="file" size={14} /> All SOWs
                            </Link>
                      {selected.status !== 'draft' && selected.status !== 'superseded' && selected.status !== 'cancelled' && (
                        <button className="btn btn-ghost btn-sm" onClick={handleCreateNewVersion}>
                          <Icon name="plus" size={12} /> New Version
                        </button>
                      )}
                            <div className="pd-seg sv-theme-seg" role="group" aria-label="Client theme">
                              <button type="button" className={previewTheme === 'light' ? 'active' : ''} onClick={() => setPreviewTheme('light')}>Light</button>
                              <button type="button" className={previewTheme === 'dark' ? 'active' : ''} onClick={() => setPreviewTheme('dark')}>Dark</button>
                            </div>
                          </div>
                        </div>

                        {selected.status === 'signed' && (
                          <p className="pdh-desc sow-hero-note"><Icon name="lock" size={13} /> Signed and locked. To change scope, terms or pricing, create a new version.</p>
                        )}

                        <div className="pdt" role="table" aria-label="Signing progress">
                          {[
                            { icon: 'send' as IconName, label: 'Sent to client', value: selected.sent_at, sub: null as string | null },
                            { icon: 'eye' as IconName, label: 'Viewed', value: selected.viewed_at, sub: null as string | null },
                            { icon: 'edit' as IconName, label: 'Client signed', value: selected.signed_at, sub: selected.signed_by_name },
                            { icon: 'check' as IconName, label: 'Countersigned', value: selected.agency_signed_at, sub: selected.agency_signer_name },
                          ].map((c) => (
                            <div className="pdt-col" role="rowgroup" key={c.label}>
                              <div className="pdt-head" role="columnheader"><span className="pdt-icon"><Icon name={c.icon} size={15} /></span>{c.label}</div>
                              <div className="pdt-cell" role="cell">
                                <span className={`pdt-value${c.value ? '' : ' muted'}`}>{c.value ? new Date(c.value).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Not yet'}</span>
                                {c.sub && <span className="sow-hero-sub">{c.sub}</span>}
                              </div>
                            </div>
                          ))}
                        </div>

                      <nav className="sow-toc" aria-label="Jump to section">
                        <a href="#sec-scope" className="sow-toc-tab"><Icon name="layers" size={13} /> Scope</a>
                        <a href="#sec-timeline" className="sow-toc-tab"><Icon name="calendar" size={13} /> Timeline</a>
                        <a href="#sec-payment" className="sow-toc-tab"><Icon name="dollar" size={13} /> Payment</a>
                        <a href="#sec-terms" className="sow-toc-tab"><Icon name="check" size={13} /> Terms</a>
                        {parseCustomSections(selected.custom_sections).map((c, i) => <a key={c.id} href={`#sec-custom-${i + 1}`} className="sow-toc-tab"><Icon name="file" size={13} /> {c.title}</a>)}
                        <a href="#sec-signatures" className="sow-toc-tab"><Icon name="edit" size={13} /> Signatures</a>
                      </nav>
                      </div>
                    </section>

                    <div className="sow-preview-grid">
                      <div>
                        <div className={`sv-stage ${previewTheme}`}>
                          <SowDocument
                            sow={selected}
                            clientContact={client?.primary_contact ?? null}
                            companyName={client?.company_name ?? ''}
                            projectName={project.name}
                            manager={manager}
                            attachments={documents}
                            theme={previewTheme}
                          />
                        </div>
                      </div>

                      <div>
                        <div className="sig-status-card">
                          <span className="dcard-title">Signature Status</span>
                          <div className="sig-track-item">
                            <div className="sig-dot-wrap">
                              <div className={`sig-dot${selected.sent_at ? '' : ' pending'}`}>
                                <Icon name={selected.sent_at ? 'check' : 'edit'} size={12} />
                              </div>
                              <div className="sig-line"></div>
                            </div>
                            <div>
                              <div className="sig-text" style={!selected.sent_at ? { color: 'var(--ink-faint)' } : undefined}>
                                Sent to client
                              </div>
                              <div className="sig-time">{selected.sent_at ? formatBnDateLong(selected.sent_at) : '—'}</div>
                            </div>
                          </div>
                          <div className="sig-track-item">
                            <div className="sig-dot-wrap">
                              <div className={`sig-dot${selected.viewed_at ? '' : ' pending'}`}>
                                <Icon name={selected.viewed_at ? 'eye' : 'edit'} size={12} />
                              </div>
                              <div className="sig-line"></div>
                            </div>
                            <div>
                              <div className="sig-text" style={!selected.viewed_at ? { color: 'var(--ink-faint)' } : undefined}>
                                Viewed by {client?.primary_contact}
                              </div>
                              <div className="sig-time">{selected.viewed_at ? formatBnDateLong(selected.viewed_at) : '—'}</div>
                            </div>
                          </div>
                          <div className="sig-track-item">
                            <div className="sig-dot-wrap">
                              <div className={`sig-dot${selected.signed_at ? '' : ' pending'}`}>
                                <Icon name={selected.signed_at ? 'check' : 'edit'} size={11} />
                              </div>
                            </div>
                            <div>
                              <div className="sig-text" style={!selected.signed_at ? { color: 'var(--ink-faint)' } : undefined}>
                                {selected.signed_at ? `Signed by ${selected.signed_by_name}` : 'Awaiting signature'}
                              </div>
                              <div className="sig-time">{selected.signed_at ? formatBnDateLong(selected.signed_at) : '—'}</div>
                            </div>
                          </div>
                          {selected.status === 'signed' && (
                            <div className="sig-status-meta">
                              <div className="sig-meta-row">
                                <span>Signature Method</span>
                                <span style={{ textTransform: 'capitalize' }}>{selected.signature_method ?? 'Typed'}</span>
                              </div>
                              <div className="sig-meta-row">
                                <span>SOW Version</span>
                                <span>Version {selected.version}.0</span>
                              </div>
                              <div className="sig-meta-row">
                                <span>Status</span>
                                <span style={{ color: 'var(--positive)' }}>Signed</span>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="dcard" style={{ marginTop: 14 }}>
                          <span className="dcard-title">Actions</span>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                            {selected.status === 'cancelled' && (
                              <>
                                <p className="sow-action-note">এই ভার্সনটা void করা হয়েছে — client আর এটা সাইন করতে পারবে না।</p>
                                <button className="btn btn-ghost btn-block btn-sm" disabled={voiding} onClick={handleReactivateVersion}>
                                  <Icon name="refresh" size={12} /> {voiding ? 'সক্রিয় হচ্ছে…' : 'Reactivate (Send আবার)'}
                                </button>
                              </>
                            )}
                            {selected.status === 'superseded' && (
                              <p className="sow-action-note">এই ভার্সনটা একটা নতুন ভার্সন দিয়ে replace হয়ে গেছে — এখন শুধু history হিসেবে আছে।</p>
                            )}
                            {!selected.agency_signed_at && selected.status !== 'cancelled' && selected.status !== 'superseded' && (
                              <button className="btn btn-accent btn-block btn-sm" onClick={openAgencySignModal}>
                                <Icon name="edit" size={12} /> Sign as Agency
                              </button>
                            )}
                            {(selected.status === 'sent' || selected.status === 'viewed' || selected.status === 'declined') && (
                              <button className="btn btn-ghost btn-block btn-sm" onClick={() => setShowSendConfirm(true)}>
                                <Icon name="send" size={12} /> Resend to Client
                              </button>
                            )}
                            {(selected.status === 'sent' || selected.status === 'viewed' || selected.status === 'declined') && project && (
                              <ShareLinkButtons
                                block
                                path={sowLinkPath(project.id)}
                                phone={Array.isArray(project.clients) ? project.clients[0]?.contact_phone : project.clients?.contact_phone}
                                message={(link) => `Hi ${(Array.isArray(project.clients) ? project.clients[0]?.primary_contact : project.clients?.primary_contact) ?? ''}, the Statement of Work${selected.sow_number ? ` ${selected.sow_number}` : ''} for ${project.name} is ready for your review and signature: ${link}`}
                              />
                            )}
                            {selected.status === 'signed' && (
                              <button className="btn btn-ghost btn-block btn-sm" onClick={() => window.print()}>
                                <Icon name="download" size={12} /> Download Signed PDF
                              </button>
                            )}
                            {documentUrl && (
                              <a href={documentUrl} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-block btn-sm">
                                <Icon name="download" size={12} /> View Attached Document
                              </a>
                            )}
                            {(selected.status === 'sent' || selected.status === 'viewed' || selected.status === 'declined') && (
                              <button
                                className="btn btn-ghost btn-block btn-sm"
                                onClick={async () => {
                                  const { data: live } = await supabase.from('sows').select('status').eq('id', selected.id).maybeSingle();
                                  if ((live as { status?: string } | null)?.status === 'signed') {
                                    setError('The client has just signed this SOW, so it is locked. Start a new version to change it.');
                                    setReloadKey((k) => k + 1);
                                    return;
                                  }
                                  setMode('editor');
                                }}
                              >
                                <Icon name="edit" size={12} /> Edit SOW
                              </button>
                            )}
                            {(selected.status === 'sent' || selected.status === 'viewed' || selected.status === 'declined' || selected.status === 'draft') && (
                              <button className="btn btn-danger-ghost btn-block btn-sm" onClick={() => setShowVoidConfirm(true)}>
                                <Icon name="close" size={12} /> Void SOW
                              </button>
                            )}
                            {(selected.status === 'cancelled' || selected.status === 'superseded' || selected.status === 'draft') && (
                              <button className="btn btn-danger-ghost btn-block btn-sm" disabled={deletingVersionId === selected.id} onClick={() => handleDeleteVersion(selected)}>
                                <Icon name="close" size={12} /> {deletingVersionId === selected.id ? 'ডিলিট হচ্ছে…' : 'Delete This Version'}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </>
            )}
          </main>
      {showSendConfirm && selected && project && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setShowSendConfirm(false); }}>
          <div className="modal-box">
            <h3 style={{ margin: '0 0 14px', fontSize: 15, fontWeight: 700 }}>Send Statement of Work?</h3>
            <div className="sow-confirm-grid">
              <div>
                <span className="field-label">Client</span>
                <p style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>{client?.primary_contact ?? client?.company_name}</p>
              </div>
              <div>
                <span className="field-label">Project</span>
                <p style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>{project.name}</p>
              </div>
              <div>
                <span className="field-label">Version</span>
                <p style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>Version {selected.version}.0</p>
              </div>
            </div>
            <label className="sow-notify-row" style={{ margin: '16px 0' }}>
              <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Notify Client
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowSendConfirm(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn-accent btn-sm" disabled={sending} onClick={handleConfirmSend}>
                {sending ? 'পাঠানো হচ্ছে…' : 'Send SOW'}
              </button>
            </div>
          </div>
        </div>
      )}
      {showVoidConfirm && selected && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setShowVoidConfirm(false); }}>
          <div className="modal-box">
            <h3 style={{ margin: '0 0 10px', fontSize: 15, fontWeight: 700 }}>Void this SOW?</h3>
            <p style={{ fontSize: 13, color: 'var(--ink-soft)', marginBottom: 16 }}>{client?.primary_contact ?? client?.company_name} will no longer be able to sign v{selected.version}.</p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowVoidConfirm(false)}>
                Keep SOW
              </button>
              <button type="button" className="btn btn-ghost btn-sm sow-danger-btn" disabled={voiding} onClick={handleConfirmVoid}>
                {voiding ? 'ভয়েড হচ্ছে…' : 'Void SOW'}
              </button>
            </div>
          </div>
        </div>
      )}
      {showAgencySignModal && selected && (
        <div
          className="modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget && !agencySigning) setShowAgencySignModal(false);
          }}
        >
          <div className="modal-box" style={{ maxWidth: 480 }}>
            <h3 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 700 }}>Sign as Agency</h3>
            <p style={{ margin: '0 0 16px', fontSize: 12.5, color: 'var(--ink-soft)' }}>
              Countersign {selected.sow_number ?? `v${selected.version}`} on behalf of FLOW 53.
            </p>

            <div className="field">
              <label className="field-label">Full Name</label>
              <input className="field-input" value={agencyFullName} onChange={(e) => setAgencyFullName(e.target.value)} placeholder="Your full name" />
            </div>

            <div className="agsig-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={agencySigMethod === 'typed'} className={`agsig-tab${agencySigMethod === 'typed' ? ' active' : ''}`} onClick={() => setAgencySigMethod('typed')}>
                Type
              </button>
              <button type="button" role="tab" aria-selected={agencySigMethod === 'drawn'} className={`agsig-tab${agencySigMethod === 'drawn' ? ' active' : ''}`} onClick={() => setAgencySigMethod('drawn')}>
                Draw
              </button>
              <button type="button" role="tab" aria-selected={agencySigMethod === 'uploaded'} className={`agsig-tab${agencySigMethod === 'uploaded' ? ' active' : ''}`} onClick={() => setAgencySigMethod('uploaded')}>
                Upload
              </button>
            </div>

            {agencySigMethod === 'typed' && (
              <div className="agsig-interface">
                <SignatureFonts />
                <div className="agsig-typed-preview" style={signatureStyle(agencySigFont)}>{agencyFullName.trim() || 'Your Signature'}</div>
                <div className="agsig-fonts" role="radiogroup" aria-label="Signature style">
                  {SIGNATURE_FONTS.map((ft) => (
                    <button type="button" key={ft.key} role="radio" aria-checked={agencySigFont === ft.key} className={`agsig-font${agencySigFont === ft.key ? ' active' : ''}`} onClick={() => setAgencySigFont(ft.key)} title={ft.label}>
                      <span style={{ ...signatureStyle(ft.key), fontSize: Math.min(ft.size, 26) }}>{agencyFullName.trim() || 'Your name'}</span>
                      <em>{ft.label}</em>
                    </button>
                  ))}
                </div>
                <div className="agsig-caption">Typed Signature — a visual representation only.</div>
              </div>
            )}

            {agencySigMethod === 'drawn' && (
              <div className="agsig-interface">
                <canvas
                  ref={agencyCanvasRef}
                  className="agsig-canvas"
                  onPointerDown={handleAgencyPointerDown}
                  onPointerMove={handleAgencyPointerMove}
                  onPointerUp={handleAgencyPointerUp}
                  onPointerLeave={handleAgencyPointerUp}
                  aria-label="Signature drawing area"
                />
                <div className="agsig-canvas-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={undoAgencyStroke} disabled={agencyStrokeCount === 0}>
                    Undo
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={clearAgencyCanvas} disabled={agencyStrokeCount === 0}>
                    Clear
                  </button>
                </div>
              </div>
            )}

            {agencySigMethod === 'uploaded' && (
              <div className="agsig-interface">
                {agencyUploadError && <div style={{ marginBottom: 10, padding: '8px 12px', borderRadius: 'var(--radius-sm)', background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: 12 }}>{agencyUploadError}</div>}
                {agencyUploadedUrl ? (
                  <div className="agsig-upload-preview">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={driveThumbnailUrl(agencyUploadedUrl)} alt="Uploaded signature" />
                    <div className="agsig-canvas-actions">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => agencyFileInputRef.current?.click()}>
                        Replace
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAgencyUploadedUrl(null)}>
                        Remove
                      </button>
                    </div>
                  </div>
                ) : (
                  <button type="button" className="btn btn-ghost btn-sm" style={{ width: '100%' }} onClick={() => agencyFileInputRef.current?.click()} disabled={agencyUploading}>
                    {agencyUploading ? 'আপলোড হচ্ছে…' : 'Upload Signature'}
                  </button>
                )}
                <input ref={agencyFileInputRef} type="file" accept="image/png,image/jpeg" hidden onChange={handleAgencyUploadFile} />
                <div className="agsig-caption">PNG or JPG, up to 5MB.</div>
              </div>
            )}

            {agencySignError && <div style={{ margin: '10px 0 0', padding: '8px 12px', borderRadius: 'var(--radius-sm)', background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: 12 }}>{agencySignError}</div>}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
              <button type="button" className="btn btn-ghost btn-sm" disabled={agencySigning} onClick={() => setShowAgencySignModal(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn-accent btn-sm" disabled={!canAgencySign} onClick={handleAgencySignSubmit}>
                {agencySigning ? 'সাইন হচ্ছে…' : 'Sign & Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
