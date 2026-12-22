'use client';

// Screen 11 — SOW Signature (dedicated route)। Screen 10 (/sow) পুরো ডকুমেন্ট
// দেখায় + স্ট্যাটাস; এই পাতা শুধু সাইনিং-এর জন্য — কম্প্যাক্ট agreement summary +
// confirmation checklist + signature capture (Type/Draw/Upload)। sign_sow() RPC-ই
// একমাত্র সত্যিকারের সোর্স অফ ট্রুথ (security-definer, version-mismatch protection
// সহ) — ক্লায়েন্ট-সাইড বাটন ডিজেবল করাটা শুধু UX, নিরাপত্তা না।
//
// Draw/Upload signature আসলেই Google Drive পাইপলাইনে যায় (lib/driveUpload.ts,
// Files পেজে ক্লায়েন্ট আগে থেকেই এটা ব্যবহার করে) — signature_image_url কলামে
// (ফেজ ১২) রিয়েল URL সেভ হয়, কোনো fake/local-only "preview" না।
//
// signed_at ক্লায়েন্ট ঘড়ি থেকে না — sign_sow() সফল হওয়ার পর sows রো আবার fetch
// করে ডাটাবেজের আসল timestamptz দেখানো হয় (success স্ক্রিনে "Signed On" এটাই)।

import ClientAvatar from '@/app/components/ClientAvatar';
import { parseScheduleLine, scheduleAmountText } from '@/lib/paymentSchedule';
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';
import { fetchOwnClient, type ClientRecord } from '@/lib/clientPortal';
import { formatDateLong, formatDateTime, todayISO } from '@/lib/format';
import { uploadFileToDrive, driveThumbnailUrl } from '@/lib/driveUpload';
import { CURRENCY_SYMBOL } from '@/lib/currency';
import '../../../../client-shared.css';
import './sign.css';

type ProjectBrief = {
  id: string;
  name: string;
  client_id: string;
  project_manager: { full_name: string; role: string | null } | { full_name: string; role: string | null }[] | null;
};
type Sow = {
  id: string;
  version: number;
  sow_number: string | null;
  status: string;
  valid_until: string | null;
  start_date: string | null;
  delivery_date: string | null;
  project_value: number | null;
  currency: string | null;
  scope: string | null;
  payment_terms: string | null;
  revision_policy: string | null;
  signed_at: string | null;
  signed_by_name: string | null;
  signature_method: string | null;
  signature_image_url: string | null;
  viewed_at: string | null;
};

function toOne<T>(v: T | T[] | null | undefined): T | null {
  if (!v) return null;
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

const WHATSAPP_URL_BASE = 'https://wa.me/8801804409235';
const MAX_SIGNATURE_BYTES = 5 * 1024 * 1024;

const CHECKLIST_ITEMS = [
  'I have reviewed the complete Statement of Work.',
  'I understand the project scope and deliverables.',
  'I understand the project timeline and payment terms.',
  'I understand the revision and additional-work policy.',
  'I confirm that the information in this agreement is correct.',
];

// app/client/project/[id]/sow/page.tsx (full document)-এর parseServiceRows/
// parsePaymentRows-এর সাথে হুবহু মেলানো ফরম্যাট ("• service || deliverable ||
// quantity" ইত্যাদি) - এই কমপ্যাক্ট "Before You Sign" সামারিতে পুরো টেবিলের বদলে
// শুধু এক-লাইন সামারি স্ট্রিং দেখানো হয়।
function parseBulletList(text: string | null): string[] {
  if (!text) return [];
  return text
    .split('\n')
    .filter((l) => l.trim().startsWith('•'))
    .map((l) => l.replace(/^•\s*/, '').trim().split(' || ')[0]);
}
function parsePaymentSummaries(paymentTerms: string | null, projectValue?: number | null, currency?: string | null): string[] {
  if (!paymentTerms) return [];
  return paymentTerms
    .split('\n')
    .filter((l) => l.trim().startsWith('•'))
    .map((l) => {
      const { description, amount, dueDate } = parseScheduleLine(l);
      return `${description}${amount ? ` — ${scheduleAmountText(amount, projectValue, currency)}` : ''}${dueDate ? ` (${dueDate})` : ''}`;
    });
}

type SigMethod = 'typed' | 'drawn' | 'uploaded';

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
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 4.9.8c0 1.7-2.4 2-2.4 3.7"/><path d="M12 17h.01"/>',
};
// one clean line style for every icon: thin round strokes, no tinted fills
const PLAIN_FILL = / fill="currentColor" fill-opacity="0\.\d+"/g;
function Icon({ name, size = 14 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: (ICONS[name] ?? '').replace(PLAIN_FILL, '') }} />;
}

// সাইডবার/টপবার শেল — বাকি client-portal প্রজেক্ট পেজগুলোর (SowShell/
// PaymentsShell) মতোই, যাতে সাইনিং ফ্লোতে এসেও পুরো পোর্টাল নেভিগেশন (ও
// "Need help?") হাতের নাগালে থাকে — আগে এই পেজটা পুরোপুরি sidebar-less,
// standalone একটা ফর্ম ছিল।
function SignShell({
  project,
  client,
  mobileNavOpen,
  setMobileNavOpen,
  onSignOut,
  children,
}: {
  project: ProjectBrief;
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
            <Link href={`/client/project/${project.id}/sow`} className="nav-item active">
              <Icon name="doc" /> SOW
            </Link>
            <Link href={`/client/project/${project.id}/payments`} className="nav-item">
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
          <span className="topbar-title">Statement of Work</span>
                  <button type="button" className="topbar-avatar" aria-label="Sign out" onClick={() => { if (window.confirm('Sign out of your account?')) (onSignOut)(); }}>
            <ClientAvatar src={client.avatar_url} name={client.primary_contact ?? client.company_name} />
          </button>
</header>

        <header className="page-topbar">
          <div className="breadcrumb">
            <Link href="/client/dashboard">Client Portal</Link> / <Link href={`/client/project/${project.id}`}>{project.name}</Link> / Statement of Work
          </div>
          <a
            className="page-help-link"
            href={`${WHATSAPP_URL_BASE}?text=${encodeURIComponent(`Hi FLOW53, I need help with the Statement of Work for ${project.name}.`)}`}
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

        <main className="content">{children}</main>
      </div>
    </div>
  );
}

export default function SowSignPage() {
  const params = useParams();
  const projectId = params.id as string;
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [project, setProject] = useState<ProjectBrief | null>(null);
  const [client, setClient] = useState<ClientRecord | null>(null);
  const [sow, setSow] = useState<Sow | null>(null);

  const [fullName, setFullName] = useState('');
  const [checks, setChecks] = useState<boolean[]>(() => CHECKLIST_ITEMS.map(() => false));
  const [sigMethod, setSigMethod] = useState<SigMethod>('typed');

  const [hasDrawn, setHasDrawn] = useState(false);
  const [strokeCount, setStrokeCount] = useState(0);
  const [drawing, setDrawing] = useState(false);
  const strokesRef = useRef<{ x: number; y: number }[][]>([]);
  const currentStrokeRef = useRef<{ x: number; y: number }[]>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [uploadedUrl, setUploadedUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [nameError, setNameError] = useState<string | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [signing, setSigning] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);
  const [justSigned, setJustSigned] = useState(false);
  const [versionMismatch, setVersionMismatch] = useState(false);

  useEffect(() => {
    async function load() {
      setLoadError(false);
      try {
        const own = await fetchOwnClient();
        if (!own) {
          router.replace('/client/sign-in');
          return;
        }
        const { data: projectData } = await supabase
          .from('projects')
          .select('id, name, client_id, project_manager:profiles!project_manager_id(full_name, role)')
          .eq('id', projectId)
          .maybeSingle();
        if (!projectData || (projectData as ProjectBrief).client_id !== own.id) {
          router.replace('/client/dashboard');
          return;
        }
        setProject(projectData as ProjectBrief);
        setClient(own);
        setFullName(own.primary_contact ?? '');

        const { data: sowData } = await supabase.from('sows').select('*').eq('project_id', projectId).order('version', { ascending: false }).limit(1).maybeSingle();
        const sowRow = (sowData as Sow) ?? null;
        setSow(sowRow);

        if (sowRow && sowRow.status === 'sent' && !sowRow.viewed_at) {
          await supabase.rpc('mark_sow_viewed', { p_sow_id: sowRow.id });
        }

        setLoading(false);
      } catch {
        setLoadError(true);
        setLoading(false);
      }
    }
    load();
  }, [router, projectId]);

  // ---- draw canvas ----
  const redrawCanvas = useCallback((liveStroke?: { x: number; y: number }[]) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#232128';
    const strokes = liveStroke ? [...strokesRef.current, liveStroke] : strokesRef.current;
    for (const stroke of strokes) {
      if (stroke.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(stroke[0].x, stroke[0].y);
      for (let i = 1; i < stroke.length; i++) ctx.lineTo(stroke[i].x, stroke[i].y);
      ctx.stroke();
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    const ctx = canvas.getContext('2d');
    ctx?.scale(dpr, dpr);
    redrawCanvas();
  }, [sigMethod, redrawCanvas]);

  function canvasPoint(e: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
  function handlePointerDown(e: ReactPointerEvent<HTMLCanvasElement>) {
    e.preventDefault();
    canvasRef.current?.setPointerCapture(e.pointerId);
    currentStrokeRef.current = [canvasPoint(e)];
    setDrawing(true);
  }
  function handlePointerMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drawing) return;
    e.preventDefault();
    currentStrokeRef.current.push(canvasPoint(e));
    redrawCanvas(currentStrokeRef.current);
  }
  function handlePointerUp(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drawing) return;
    canvasRef.current?.releasePointerCapture(e.pointerId);
    if (currentStrokeRef.current.length > 1) {
      strokesRef.current = [...strokesRef.current, currentStrokeRef.current];
      setHasDrawn(true);
      setStrokeCount(strokesRef.current.length);
    }
    currentStrokeRef.current = [];
    setDrawing(false);
    redrawCanvas();
  }
  function undoStroke() {
    strokesRef.current = strokesRef.current.slice(0, -1);
    setHasDrawn(strokesRef.current.length > 0);
    setStrokeCount(strokesRef.current.length);
    redrawCanvas();
  }
  function clearCanvas() {
    strokesRef.current = [];
    setHasDrawn(false);
    setStrokeCount(0);
    redrawCanvas();
  }

  // ---- upload ----
  async function handleUploadFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      setUploadError('Please upload a PNG or JPG image.');
      return;
    }
    if (file.size > MAX_SIGNATURE_BYTES) {
      setUploadError('Image is too large — please upload a file under 5MB.');
      return;
    }
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (!accessToken) return;
    setUploading(true);
    try {
      const result = await uploadFileToDrive(file, accessToken);
      setUploadedUrl(result.webViewLink);
    } catch {
      setUploadError('Upload failed — please try again.');
    }
    setUploading(false);
  }

  const allChecked = checks.every(Boolean);
  const hasValidSignature = sigMethod === 'typed' ? fullName.trim().length > 0 : sigMethod === 'drawn' ? hasDrawn : !!uploadedUrl;
  const canSign = allChecked && fullName.trim().length > 0 && hasValidSignature && !signing && !!sow && sow.status === 'sent';

  function openConfirm() {
    if (!fullName.trim()) {
      setNameError('Please enter your full legal name.');
      return;
    }
    setNameError(null);
    setShowConfirmModal(true);
  }

  async function handleConfirmSign() {
    if (!sow || !client) return;
    setSigning(true);
    setSignError(null);

    let signatureImageUrl: string | null = null;
    if (sigMethod === 'drawn') {
      const canvas = canvasRef.current;
      if (!canvas) { setSigning(false); return; }
      const blob: Blob | null = await new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
      if (blob) {
        const { data: sessionData } = await supabase.auth.getSession();
        const accessToken = sessionData.session?.access_token;
        if (accessToken) {
          try {
            const file = new File([blob], `signature-${Date.now()}.png`, { type: 'image/png' });
            const result = await uploadFileToDrive(file, accessToken);
            signatureImageUrl = result.webViewLink;
          } catch {
            setSigning(false);
            setShowConfirmModal(false);
            setSignError('Could not save your drawn signature. Please try again.');
            return;
          }
        }
      }
    } else if (sigMethod === 'uploaded') {
      signatureImageUrl = uploadedUrl;
    }

    const confirmationStatements = CHECKLIST_ITEMS.map((t, i) => `${i + 1}. ${t}`).join('\n');

    const { error } = await supabase.rpc('sign_sow', {
      p_sow_id: sow.id,
      p_full_name: fullName.trim(),
      p_signature: fullName.trim(),
      p_signature_method: sigMethod,
      p_signature_image_url: signatureImageUrl,
      p_confirmation_statements: confirmationStatements,
      p_expected_version: sow.version,
    });

    if (error) {
      setSigning(false);
      setShowConfirmModal(false);
      if (error.message.includes('VERSION_MISMATCH')) {
        setVersionMismatch(true);
        return;
      }
      setSignError(error.message);
      return;
    }

    const { data: fresh } = await supabase.from('sows').select('*').eq('id', sow.id).maybeSingle();
    if (fresh) setSow(fresh as Sow);

    await supabase.from('activity_log').insert({
      actor_id: null,
      action: 'sow_signed',
      entity_type: 'client',
      entity_id: client.id,
      detail: `${fullName.trim()} signed SOW ${sow.sow_number ?? `v${sow.version}`}`,
    });

    setSigning(false);
    setShowConfirmModal(false);
    setJustSigned(true);
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
    router.push('/client');
  }

  if (loading) {
    return (
      <div className="client-portal client-sign-root">
        <div className="cp-loading-shell">Loading…</div>
      </div>
    );
  }

  if (loadError || !project || !client) {
    return (
      <div className="client-portal client-sign-root">
        <div className="sg-shell">
          <div className="sg-state-card">
            <div className="sg-state-title">Unable to load Statement of Work</div>
            <p className="sg-state-sub">We couldn&apos;t retrieve this document right now.</p>
            <div className="sg-state-actions">
              <button type="button" className="cp-btn cp-btn-primary" onClick={() => window.location.reload()}>Try Again</button>
              <Link href={`/client/project/${projectId}`} className="cp-btn cp-btn-secondary">Back to Project</Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!sow) {
    return (
      <div className="client-portal client-sign-root">
        <SignShell project={project} client={client} mobileNavOpen={mobileNavOpen} setMobileNavOpen={setMobileNavOpen} onSignOut={handleSignOut}>
          <div className="sg-shell">
            <div className="sg-state-card">
              <div className="sg-state-title">Statement of Work is being prepared</div>
              <p className="sg-state-sub">Our team is currently preparing your project agreement.</p>
            </div>
          </div>
        </SignShell>
      </div>
    );
  }

  if (versionMismatch) {
    return (
      <div className="client-portal client-sign-root">
        <SignShell project={project} client={client} mobileNavOpen={mobileNavOpen} setMobileNavOpen={setMobileNavOpen} onSignOut={handleSignOut}>
          <div className="sg-shell">
            <div className="sg-state-card">
              <div className="sg-state-title">This Statement of Work has been updated</div>
              <p className="sg-state-sub">A newer version is available. Please review the latest version before signing.</p>
              <div className="sg-state-actions">
                <button type="button" className="cp-btn cp-btn-primary" onClick={() => window.location.reload()}>View Latest Version</button>
              </div>
            </div>
          </div>
        </SignShell>
      </div>
    );
  }

  if (sow.status === 'cancelled') {
    return (
      <div className="client-portal client-sign-root">
        <SignShell project={project} client={client} mobileNavOpen={mobileNavOpen} setMobileNavOpen={setMobileNavOpen} onSignOut={handleSignOut}>
          <div className="sg-shell">
            <div className="sg-state-card">
              <div className="sg-state-title">Signing Unavailable</div>
              <p className="sg-state-sub">This Statement of Work is no longer active.</p>
              <div className="sg-state-actions">
                <Link href={`/client/project/${project.id}`} className="cp-btn cp-btn-primary">Back to Project</Link>
              </div>
            </div>
          </div>
        </SignShell>
      </div>
    );
  }

  if (sow.status === 'superseded') {
    return (
      <div className="client-portal client-sign-root">
        <SignShell project={project} client={client} mobileNavOpen={mobileNavOpen} setMobileNavOpen={setMobileNavOpen} onSignOut={handleSignOut}>
          <div className="sg-shell">
            <div className="sg-state-card">
              <div className="sg-state-title">New Version Available</div>
              <p className="sg-state-sub">This version has been replaced by a newer Statement of Work.</p>
              <div className="sg-state-actions">
                <Link href={`/client/project/${project.id}/sow`} className="cp-btn cp-btn-primary">View Latest Version</Link>
              </div>
            </div>
          </div>
        </SignShell>
      </div>
    );
  }

  const isExpired = sow.status === 'sent' && !!sow.valid_until && sow.valid_until < todayISO();
  if (isExpired) {
    return (
      <div className="client-portal client-sign-root">
        <SignShell project={project} client={client} mobileNavOpen={mobileNavOpen} setMobileNavOpen={setMobileNavOpen} onSignOut={handleSignOut}>
          <div className="sg-shell">
            <div className="sg-state-card">
              <div className="sg-state-title">Signature Request Expired</div>
              <p className="sg-state-sub">This Statement of Work is no longer available for signing.</p>
              <div className="sg-state-actions">
                <a href={`${WHATSAPP_URL_BASE}?text=${encodeURIComponent(`Hi FLOW53, my SOW for ${project.name} has expired — could you resend it?`)}`} target="_blank" rel="noopener noreferrer" className="cp-btn cp-btn-primary">
                  Contact Project Manager
                </a>
                <Link href={`/client/project/${project.id}`} className="cp-btn cp-btn-secondary">Back to Project</Link>
              </div>
            </div>
          </div>
        </SignShell>
      </div>
    );
  }

  const manager = toOne(project.project_manager);
  const sym = CURRENCY_SYMBOL[sow.currency ?? 'BDT'] ?? sow.currency ?? '';
  const services = parseBulletList(sow.scope);
  const paymentDescriptions = parsePaymentSummaries(sow.payment_terms, sow.project_value, sow.currency);

  // ---- already signed / just signed ----
  if (sow.status === 'signed') {
    return (
      <div className="client-portal client-sign-root">
        <SignShell project={project} client={client} mobileNavOpen={mobileNavOpen} setMobileNavOpen={setMobileNavOpen} onSignOut={handleSignOut}>
          <div className="sg-shell">
            <div className="sg-success-card">
              <div className="sg-success-icon">✓</div>
              <h1 className="sg-success-title">{justSigned ? 'SOW signed successfully' : 'SOW Already Signed'}</h1>
              <p className="sg-success-sub">
                {justSigned
                  ? `Your Statement of Work for ${project.name} has been signed and confirmed.`
                  : `This Statement of Work for ${project.name} was already signed.`}
              </p>

              <table className="sg-table sg-table-cols">
                <thead>
                  <tr>
                    <th>Project</th>
                    <th>SOW</th>
                    <th>Version</th>
                    <th>Signed by</th>
                    <th>Signed on</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td data-label="Project">{project.name}</td>
                    <td data-label="SOW">{sow.sow_number ?? `v${sow.version}`}</td>
                    <td data-label="Version">v{sow.version}.0</td>
                    <td data-label="Signed by">{sow.signed_by_name}</td>
                    <td data-label="Signed on">{sow.signed_at ? formatDateTime(sow.signed_at) : ''}</td>
                  </tr>
                </tbody>
              </table>

              {sow.signature_image_url && (
                <div className="sg-success-sig-preview">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={driveThumbnailUrl(sow.signature_image_url)} alt="Signature" />
                </div>
              )}

              <div className="sg-success-next">
                <div className="sg-success-next-title">Next Step</div>
                <p>Your agency will provide the next project step shortly.</p>
              </div>

              <div className="sg-state-actions">
                <Link href={`/client/project/${project.id}`} className="cp-btn cp-btn-primary">Back to Project</Link>
                <Link href={`/client/project/${project.id}/sow${justSigned ? '?signed=1' : ''}`} className="cp-btn cp-btn-secondary">View Signed SOW</Link>
              </div>
            </div>
          </div>
        </SignShell>
      </div>
    );
  }

  // ---- signing form ----
  return (
    <div className="client-portal client-sign-root">
      <SignShell project={project} client={client} mobileNavOpen={mobileNavOpen} setMobileNavOpen={setMobileNavOpen} onSignOut={handleSignOut}>
      <div className="sg-shell">
        <div className="sg-header-row">
          <div>
            <h1 className="sg-title">Sign Statement of Work</h1>
            <p className="sg-sub">Confirm the agreement details and provide your signature.</p>
          </div>
          <Link href={`/client/project/${project.id}/sow`} className="cp-btn cp-btn-secondary cp-btn-sm">View Full SOW</Link>
        </div>

        <div className="sg-progress">
          <span className="sg-progress-step sg-done">1. Review ✓</span>
          <span className="sg-progress-line" />
          <span className={`sg-progress-step ${allChecked ? 'sg-done' : 'sg-active'}`}>2. Confirm {allChecked ? '✓' : '●'}</span>
          <span className="sg-progress-line" />
          <span className="sg-progress-step">3. Sign ○</span>
        </div>

        <div className="sg-layout">
          <div className="sg-layout-left">
            <div className="sg-summary-card">
              <div className="sg-summary-top">
                <div>
                  <div className="sg-summary-project">{project.name}</div>
                  <div className="sg-summary-client">{client.primary_contact} · {client.company_name}</div>
                </div>
                <span className="cp-badge cp-badge-pending">Awaiting Signature</span>
              </div>
              <table className="sg-table">
                <tbody>
                  <tr>
                    <th>SOW</th>
                    <td>{sow.sow_number ?? `v${sow.version}`}</td>
                  </tr>
                  <tr>
                    <th>Version</th>
                    <td>v{sow.version}.0</td>
                  </tr>
                  {sow.project_value != null && (
                    <tr>
                      <th>Project Value</th>
                      <td>{sym}{sow.project_value.toLocaleString('en-US')}</td>
                    </tr>
                  )}
                  {(sow.start_date || sow.delivery_date) && (
                    <tr>
                      <th>Timeline</th>
                      <td>{sow.start_date ? formatDateLong(sow.start_date) : '—'} – {sow.delivery_date ? formatDateLong(sow.delivery_date) : '—'}</td>
                    </tr>
                  )}
                </tbody>
              </table>
              <Link href={`/client/project/${project.id}/sow`} className="sg-view-full-link">View Full SOW →</Link>
            </div>

            <div className="sg-panel">
              <div className="sg-panel-title">Before You Sign</div>
              <table className="sg-table">
                <tbody>
                  {services.length > 0 && (
                    <tr>
                      <th>Deliverables</th>
                      <td><ul className="sg-before-list">{services.map((s) => <li key={s}>{s}</li>)}</ul></td>
                    </tr>
                  )}
                  {paymentDescriptions.length > 0 && (
                    <tr>
                      <th>Payment</th>
                      <td><ul className="sg-before-list">{paymentDescriptions.map((p, i) => <li key={i}>{p}</li>)}</ul></td>
                    </tr>
                  )}
                  {sow.revision_policy && (
                    <tr>
                      <th>Revisions</th>
                      <td><p className="sg-before-text">{sow.revision_policy}</p></td>
                    </tr>
                  )}
                </tbody>
              </table>
              <p className="sg-before-note">Please review the full Statement of Work before signing.</p>
              <Link href={`/client/project/${project.id}/sow`} className="cp-btn cp-btn-secondary cp-btn-sm">View Full SOW</Link>
            </div>

            <div className="sg-panel">
              <div className="sg-panel-title">Confirm Your Agreement</div>
              {CHECKLIST_ITEMS.map((label, i) => (
                <label className="sg-check-row" key={label}>
                  <span
                    className={`sg-check${checks[i] ? ' checked' : ''}`}
                    role="checkbox"
                    aria-checked={checks[i]}
                    tabIndex={0}
                    onClick={() => setChecks((prev) => prev.map((c, idx) => (idx === i ? !c : c)))}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setChecks((prev) => prev.map((c, idx) => (idx === i ? !c : c))); } }}
                  >
                    {checks[i] ? '✓' : ''}
                  </span>
                  <span className="sg-check-label">{label}</span>
                </label>
              ))}
              <p className="sg-legal-text">
                By signing this Statement of Work, you confirm that you have reviewed and agree to the scope, deliverables, timeline, payment terms, responsibilities and other terms described in {sow.sow_number ?? `SOW v${sow.version}`}, version v{sow.version}.0.
              </p>
            </div>

            {signError && (
              <div className="sg-panel">
                <div className="cp-alert cp-alert-error">Your signature was not submitted. Please try again.</div>
                <div className="sg-canvas-actions">
                  <button type="button" className="cp-btn cp-btn-primary cp-btn-sm" onClick={() => { setSignError(null); openConfirm(); }}>Try Again</button>
                  <Link href={`/client/project/${project.id}/sow`} className="cp-btn cp-btn-secondary cp-btn-sm">Back to SOW</Link>
                </div>
              </div>
            )}
          </div>

          <div className="sg-layout-right">
            <div className="sg-panel">
              <div className="sg-panel-title">Your Signature</div>

              <div className="cp-field">
                <label className="cp-label">Full Legal Name</label>
                <input className={`cp-input${nameError ? ' cp-input-error' : ''}`} type="text" value={fullName} onChange={(e) => { setFullName(e.target.value); setNameError(null); }} placeholder="Your full legal name" />
                {nameError && <div className="cp-error-text">{nameError}</div>}
              </div>

              <div className="sg-tabs" role="tablist">
                <button type="button" role="tab" aria-selected={sigMethod === 'typed'} className={`sg-tab${sigMethod === 'typed' ? ' active' : ''}`} onClick={() => setSigMethod('typed')}>Type</button>
                <button type="button" role="tab" aria-selected={sigMethod === 'drawn'} className={`sg-tab${sigMethod === 'drawn' ? ' active' : ''}`} onClick={() => setSigMethod('drawn')}>Draw</button>
                <button type="button" role="tab" aria-selected={sigMethod === 'uploaded'} className={`sg-tab${sigMethod === 'uploaded' ? ' active' : ''}`} onClick={() => setSigMethod('uploaded')}>Upload</button>
              </div>

              {sigMethod === 'typed' && (
                <div className="sg-sig-interface">
                  <div className="sg-typed-preview">{fullName.trim() || 'Your Signature'}</div>
                  <div className="sg-sig-caption">Typed Signature — a visual representation only, not a cryptographic signature.</div>
                </div>
              )}

              {sigMethod === 'drawn' && (
                <div className="sg-sig-interface">
                  <p className="sg-canvas-instruction">Draw your signature using your mouse, trackpad, finger or stylus.</p>
                  <canvas
                    ref={canvasRef}
                    className="sg-canvas"
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerLeave={handlePointerUp}
                    aria-label="Signature drawing area"
                  />
                  <div className="sg-canvas-actions">
                    <button type="button" className="cp-btn cp-btn-secondary cp-btn-sm" onClick={undoStroke} disabled={strokeCount === 0}>Undo</button>
                    <button type="button" className="cp-btn cp-btn-secondary cp-btn-sm" onClick={clearCanvas} disabled={strokeCount === 0}>Clear</button>
                  </div>
                </div>
              )}

              {sigMethod === 'uploaded' && (
                <div className="sg-sig-interface">
                  {uploadError && <div className="cp-alert cp-alert-error">{uploadError}</div>}
                  {uploadedUrl ? (
                    <div className="sg-upload-preview">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={driveThumbnailUrl(uploadedUrl)} alt="Uploaded signature" />
                      <div className="sg-canvas-actions">
                        <button type="button" className="cp-btn cp-btn-secondary cp-btn-sm" onClick={() => fileInputRef.current?.click()}>Replace</button>
                        <button type="button" className="cp-btn cp-btn-secondary cp-btn-sm" onClick={() => setUploadedUrl(null)}>Remove</button>
                      </div>
                    </div>
                  ) : (
                    <button type="button" className="cp-btn cp-btn-secondary cp-btn-block" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                      {uploading && <span className="cp-spinner" />}
                      {uploading ? 'Uploading…' : 'Upload Signature'}
                    </button>
                  )}
                  <input ref={fileInputRef} type="file" accept="image/png,image/jpeg" className="sg-file-input" onChange={handleUploadFile} />
                  <div className="sg-sig-caption">PNG or JPG, up to 5MB.</div>
                </div>
              )}

              <span className="sg-panel-title-sm">Signature Preview</span>
              <table className="sg-table">
                <tbody>
                  <tr>
                    <th>Signed by</th>
                    <td>{fullName.trim() || '—'}</td>
                  </tr>
                  <tr>
                    <th>Company</th>
                    <td>{client.company_name}</td>
                  </tr>
                  <tr>
                    <th>Method</th>
                    <td>{sigMethod === 'typed' ? 'Typed Signature' : sigMethod === 'drawn' ? 'Drawn Signature' : 'Uploaded Signature'}</td>
                  </tr>
                  <tr>
                    <th>Signing Date</th>
                    <td>Will be recorded when submitted</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="sg-trust-note">
          <strong>Secure electronic signing.</strong> Your signature and signing information will be recorded with this SOW.
        </div>

        <div className="sg-sticky-cta">
          <button type="button" className="cp-btn cp-btn-primary cp-btn-block" disabled={!canSign} onClick={openConfirm}>
            Sign &amp; Accept SOW
          </button>
          <a
            href={`${WHATSAPP_URL_BASE}?text=${encodeURIComponent(`Hi FLOW53, I have a question about my SOW for ${project.name} (${sow.sow_number ?? `v${sow.version}`}).`)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="sg-question-link"
          >
            Have a question about this SOW? Message Project Manager
          </a>
        </div>
      </div>
      </SignShell>

      {showConfirmModal && (
        <div className="sg-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget && !signing) setShowConfirmModal(false); }}>
          <div className="sg-modal-box" role="dialog" aria-modal="true" aria-labelledby="sg-modal-title">
            <h3 id="sg-modal-title" className="sg-modal-title">Sign Statement of Work?</h3>
            <p className="sg-modal-desc">
              You&apos;re about to electronically sign {sow.sow_number ?? `SOW v${sow.version}`} (v{sow.version}.0) for the {project.name} project.
            </p>
            <table className="sg-table">
              <tbody>
                <tr>
                  <th>Client</th>
                  <td>{fullName.trim()}</td>
                </tr>
                {sow.project_value != null && (
                  <tr>
                    <th>Project Value</th>
                    <td>{sym}{sow.project_value.toLocaleString('en-US')}</td>
                  </tr>
                )}
                <tr>
                  <th>Version</th>
                  <td>v{sow.version}.0</td>
                </tr>
                <tr>
                  <th>Manager</th>
                  <td>{manager?.full_name ?? 'FLOW 53'}</td>
                </tr>
              </tbody>
            </table>
            <p className="sg-modal-note">By continuing, you confirm that you have reviewed and agree to this Statement of Work.</p>
            <div className="sg-modal-actions">
              <button type="button" className="cp-btn cp-btn-secondary" disabled={signing} onClick={() => setShowConfirmModal(false)}>Cancel</button>
              <button type="button" className="cp-btn cp-btn-primary" disabled={signing} onClick={handleConfirmSign}>
                {signing && <span className="cp-spinner" />}
                {signing ? 'Signing…' : 'Yes, Sign & Accept'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
