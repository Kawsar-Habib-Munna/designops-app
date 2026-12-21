'use client';

// Task List — টেবিল-ভিত্তিক ভিউ, পুরোপুরি Supabase-connected:
// tasks + projects + profiles (assignee) + checklist_items + comments +
// attachments + activity_log। RLS-এর জন্য sign-in লাগবে (lib/useSession.ts)।
//
// নোট: টুলবারের Import/Export/Sort/Group By/Date Range/Saved Views এবং
// Advanced Filters প্যানেলের চিপগুলো, আর বাল্ক বারের Assign/Stage/Label/
// Priority/Deadline/Archive/Export বাটনগুলো — এগুলো এখনো UI প্লেসহোল্ডার
// (disabled), ব্যাকএন্ডে কিছু করে না। Favorites ভিউ-ও তাই — schema-তে
// favorite/starred কলাম নেই বলে সবসময় খালি দেখাবে।

import { Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Manrope, Hind_Siliguri } from 'next/font/google';
import './tasks.css';
import { supabase } from '@/lib/supabaseClient';
import { useSession } from '@/lib/useSession';
import { relativeTimeBn, todayISO } from '@/lib/format';
import { STATUS_META, PRIORITY_META, type TaskStatus, type TaskPriority } from '@/lib/taskMeta';
import { sendNotifications } from '@/lib/notify';
import { parseTaskText, matchMember, matchProject } from '@/lib/taskImport';
import SignInScreen from '@/app/components/SignInScreen';
import Avatar from '@/app/components/Avatar';
import MilestoneSelect from '@/app/components/MilestoneSelect';
import HiredTasks from '@/app/components/HiredTasks';
import { fetchHired, PRIORITY_LABEL as HIRED_PRIORITY, type HiredPerson, type HiredTask } from '@/lib/hired';
import { clampDay, type Milestone } from '@/lib/milestones';
import RichTextField from '@/app/components/RichTextField';
import RichText from '@/app/components/RichText';

// PDF এক্সপোর্টের হিডেন ডকুমেন্টে (teamExportRef) ব্যবহারের জন্য — Arial-এর বদলে
// Manrope, Bengali টেক্সট এমনিতেই ব্রাউজারের সিস্টেম ফলব্যাকে রেন্ডার হবে কারণ
// Manrope-এ Bengali গ্লিফ নেই।
const manrope = Manrope({ subsets: ['latin'], weight: ['400', '500', '600', '700'], display: 'swap' });
// the shared team sheet (preview, picture and PDF): English in Manrope, Bangla letters in Hind Siliguri
const hindSiliguri = Hind_Siliguri({ subsets: ['bengali'], weight: ['400', '500', '600', '700'], display: 'swap' });
const SHEET_FONT = `${manrope.style.fontFamily}, ${hindSiliguri.style.fontFamily}, sans-serif`;

// a sheet drawn on the page, as a picture (white background, so it never follows the dark theme)
const CAPTURE_SCALE = 3;
async function captureNode(node: HTMLElement): Promise<HTMLCanvasElement> {
  const { default: html2canvas } = await import('html2canvas');
  await document.fonts.ready;
  await Promise.all([document.fonts.load(`500 14px ${hindSiliguri.style.fontFamily}`, 'অআকখ'), document.fonts.load(`700 14px ${hindSiliguri.style.fontFamily}`, 'অআকখ')]).catch(() => undefined);
  return html2canvas(node, { scale: CAPTURE_SCALE, backgroundColor: '#ffffff', useCORS: true });
}
function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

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
  settings: '<circle cx="12" cy="12" r="3"/><path d="M4 12h3"/><path d="M17 12h3"/>',
  chevrons: '<path d="M7 15l5 5 5-5"/><path d="M7 9l5-5 5 5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/>',
  menu: '<path d="M3 6h18"/><path d="M3 12h18"/><path d="M3 18h18"/>',
  reload: '<path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v6h-6"/>',
  import: '<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M4 19h16"/>',
  export: '<path d="M12 15V3"/><path d="M7 8l5-5 5 5"/><path d="M4 19h16"/>',
  whatsapp: '<path d="M3 21l1.65-4.95A8.5 8.5 0 1 1 8.6 19.4L3 21z"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  filter: '<path d="M4 4h16l-6 8v6l-4 2v-8z"/>',
  sort: '<path d="M7 4v16"/><path d="M3 8l4-4 4 4"/><path d="M17 20V4"/><path d="M21 16l-4 4-4-4"/>',
  layers: '<path d="M12 2l9 5-9 5-9-5z"/><path d="M3 12l9 5 9-5"/><path d="M3 17l9 5 9-5"/>',
  sliders: '<path d="M4 21v-7"/><path d="M4 10V3"/><path d="M12 21v-9"/><path d="M12 8V3"/><path d="M20 21v-5"/><path d="M20 12V3"/><path d="M1 14h6"/><path d="M9 8h6"/><path d="M17 16h6"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  message: '<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 8.4 8.4 0 0 1-3.9-.9L3 21l1.9-5.6A8.4 8.4 0 0 1 3.5 11.5 8.5 8.5 0 1 1 21 11.5z"/>',
  paperclip: '<path d="M21 11.5l-9.2 9.2a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8.2-8.2"/>',
  'chevron-right': '<path d="M9 6l6 6-6 6"/>',
  tick: '<path d="M20 6L9 17l-5-5"/>',
  figma: '<path d="M9 2h6a4 4 0 0 1 0 8H9z"/><path d="M9 10h6a4 4 0 0 1 0 8 4 4 0 0 1-8 0v-4a4 4 0 0 1 4-4z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<path d="M12 9v4"/><path d="M12 17h.01"/><circle cx="12" cy="12" r="9"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  'check-circle': '<circle cx="12" cy="12" r="9"/><path d="M9 12l2 2 4-4"/>',
  list: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
  'chevron-left': '<path d="M15 6l-6 6 6 6"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>',
  users2: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16v4"/><path d="M17 18h4"/>',
  edit: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/>',
};

type IconName = keyof typeof ICON_PATHS;

function Icon({ name, size = 15, color = 'currentColor' }: { name: IconName; size?: number; color?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      dangerouslySetInnerHTML={{ __html: ICON_PATHS[name] }}
    />
  );
}

type ProfileRow = { id: string; full_name: string; role: string | null; avatar_color: string | null; avatar_url?: string | null; is_admin?: boolean };
type ProjectOption = { id: string; name: string };
type AssigneeOption = { id: string; full_name: string; role?: string | null; avatar_color: string | null; avatar_url: string | null };

type TaskRow = {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  workflow_stage: string;
  priority: TaskPriority;
  is_blocked: boolean;
  due_date: string | null;
  assigned_date: string;
  estimated_hours: number | null;
  progress: number | null;
  updated_at: string;
  project_id: string | null;
  assignee_id: string | null;
  projects: { name: string } | null;
  profiles: { full_name: string; avatar_color: string | null; avatar_url: string | null } | null;
  commentCount: number;
  attachmentCount: number;
};

type ChecklistItem = { id: string; label: string; is_done: boolean; position: number };
type CommentRow = { id: string; body: string; created_at: string; profiles: { full_name: string; avatar_color: string | null; avatar_url: string | null } | null };
type AttachmentRow = { id: string; file_name: string; file_type: string | null; drive_url: string };
type TaskActivityRow = { id: string; detail: string | null; created_at: string; profiles: { full_name: string } | null };

type ExpandData = { checklist: ChecklistItem[]; comments: CommentRow[]; attachments: AttachmentRow[]; activity: TaskActivityRow[]; loading: boolean };

type SmartView = 'all' | 'mine' | 'today' | 'overdue' | 'blocked' | 'review' | 'progress' | 'completed' | 'favorites';



const SMART_VIEWS: { key: SmartView; label: string }[] = [
  { key: 'all', label: 'All Tasks' },
  { key: 'mine', label: 'My Tasks' },
  { key: 'today', label: 'আজকের টাস্ক' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'blocked', label: 'Blocked' },
  { key: 'review', label: 'Waiting for Review' },
  { key: 'progress', label: 'In Progress' },
  { key: 'completed', label: 'Completed' },
];

function isCompletedThisWeek(updatedAt: string) {
  return Date.now() - new Date(updatedAt).getTime() < 7 * 86400000;
}

const PRIORITY_EN: Record<string, { label: string; cls: string }> = {
  low: { label: 'Low', cls: 'low' },
  normal: { label: 'Normal', cls: 'normal' },
  high: { label: 'High', cls: 'high' },
  urgent: { label: 'Urgent', cls: 'urgent' },
};

// A task's progress follows its checklist (ticked items out of all items). Without a checklist a finished task is 100% and any
// other task keeps its saved number. The saved number alone was never updated when checklist items were ticked, so it stayed at 0%.
// "4", "4.5" or "" from a form field -> a number of hours, or null when it is empty or not a positive number
function parseHours(value: string): number | null {
  const n = parseFloat(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

function checklistProgress(items: { is_done: boolean }[] | undefined): number | null {
  if (!items || items.length === 0) return null;
  return Math.round((items.filter((c) => c.is_done).length / items.length) * 100);
}

function matchesView(t: TaskRow, view: SmartView, userId: string, today: string) {
  switch (view) {
    case 'all':
      return true;
    case 'mine':
      return t.assignee_id === userId;
    case 'today':
      return t.assigned_date === today;
    case 'overdue':
      return !!t.due_date && t.due_date < today && t.status !== 'done';
    case 'blocked':
      return t.is_blocked;
    case 'review':
      return t.status === 'review' || t.workflow_stage === 'ux_review' || t.workflow_stage === 'client_review';
    case 'progress':
      return t.status === 'in_progress';
    case 'completed':
      return t.status === 'done';
    case 'favorites':
      return false;
    default:
      return true;
  }
}

const TASK_SELECT =
  'id, title, description, status, workflow_stage, priority, is_blocked, due_date, assigned_date, estimated_hours, progress, updated_at, project_id, assignee_id, projects(name), profiles!assignee_id(full_name, avatar_color, avatar_url)';

// ---- Weekly Tasks / Weekly Plan (added alongside the existing table view,
// which becomes the "List" tab — no existing functionality removed) ----
type MainTab = 'list' | 'weekly-tasks' | 'weekly-plan';
type WeeklyScope = 'mine' | 'team';
type PlanItem = { id: string; plan_date: string; title: string; details: string | null; created_by: string | null; created_at: string };
type PlanChecklistItem = { id: string; label: string; is_done: boolean; position: number };

const DAY_LABELS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}
function startOfWeek(offset: number): Date {
  const now = new Date();
  const day = now.getDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday + offset * 7);
  return monday;
}
function formatWeekRange(start: Date, end: Date): string {
  const fmt = (d: Date) => d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
  const year = end.getFullYear();
  return `${fmt(start)} – ${fmt(end)} ${year}`;
}

export default function TasksPage() {
  return (
    <Suspense fallback={null}>
      <TasksPageInner />
    </Suspense>
  );
}

function TasksPageInner() {
  const { user, loading: sessionLoading } = useSession();
  const searchParams = useSearchParams();

  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [projectOptions, setProjectOptions] = useState<ProjectOption[]>([]);
  const [assigneeOptions, setAssigneeOptions] = useState<AssigneeOption[]>([]);
  const [checklistByTask, setChecklistByTask] = useState<Map<string, ChecklistItem[]>>(new Map());
  const [loading, setLoading] = useState(true);
  const [reloading, setReloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [activeView, setActiveView] = useState<SmartView>('all');
  const [search, setSearch] = useState('');
  const [dueDateFilter, setDueDateFilter] = useState('');
  const [assignedDateFilter, setAssignedDateFilter] = useState('');
  const [advOpen, setAdvOpen] = useState(false);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [filterMenuPos, setFilterMenuPos] = useState<{ top: number; left: number } | null>(null);
  // 'hired' (admin only): people hired for a project, with their own separate tasks
  const [listScope, setListScope] = useState<WeeklyScope | 'hired'>('team');
  const [exportingPdf, setExportingPdf] = useState(false);
  const [sharingPdf, setSharingPdf] = useState(false);
  const [sharePreviewOpen, setSharePreviewOpen] = useState(false);
  // the team tasks sheet as cards (the first look) or as a table, one per person
  const [shareLayout, setShareLayout] = useState<'cards' | 'table'>('cards');
  // admins can put the hired people on the same sheet (they stay marked "Hired": they are not part of any team progress)
  const [shareScope, setShareScope] = useState<'team' | 'both'>('team');
  const [hiredData, setHiredData] = useState<{ people: HiredPerson[]; tasks: HiredTask[] } | null>(null);
  const [sharePreparing, setSharePreparing] = useState(false);
  const shareFilesRef = useRef<{ pdf: File } | null>(null);
  const teamExportRef = useRef<HTMLDivElement>(null);
  // the Weekly Plan preview: the week as a sheet, shared as a PDF and a picture
  const [planPreviewOpen, setPlanPreviewOpen] = useState(false);
  const [planPreparing, setPlanPreparing] = useState(false);
  const [planBusy, setPlanBusy] = useState<'pdf' | 'image' | 'share' | null>(null);
  const [planNote, setPlanNote] = useState<string | null>(null);
  const planExportRef = useRef<HTMLDivElement>(null);
  const planFilesRef = useRef<{ pdf: File; image: File } | null>(null);

  const [expandData, setExpandData] = useState<Record<string, ExpandData>>({});
  const [newComment, setNewComment] = useState<Record<string, string>>({});
  const [newChecklistItem, setNewChecklistItem] = useState<Record<string, string>>({});
  const [editingChecklistItem, setEditingChecklistItem] = useState<string | null>(null);
  const [editChecklistValue, setEditChecklistValue] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newProjectId, setNewProjectId] = useState('');
  const [newMilestone, setNewMilestone] = useState<Milestone | null>(null);
  // edit form: undefined = left as it is, null = taken out of its milestone
  const [editMilestone, setEditMilestone] = useState<Milestone | null | undefined>(undefined);
  const [newAssigneeIds, setNewAssigneeIds] = useState<string[]>([]);
  const [newPriority, setNewPriority] = useState<TaskPriority>('normal');
  const [newDueDate, setNewDueDate] = useState('');
  const [newEstimate, setNewEstimate] = useState('');
  // "Assigned date" = কোন দিনের টাস্ক হিসেবে এটা দেখানো হবে (daily লিস্টে/
  // "আজকের টাস্ক"-এ) — ডেডলাইন (due_date) থেকে সম্পূর্ণ আলাদা, ডেডলাইন ভিন্ন ভিন্ন
  // দিন হতে পারে কিন্তু assigned date সবসময় থাকবে, ডিফল্ট আজ।
  const [newAssignedDate, setNewAssignedDate] = useState(todayISO());

  // ---- Import tasks from text written by ChatGPT / Claude: each block names its member and the task goes to that person ----
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState('');
  const [importMemberFor, setImportMemberFor] = useState<Record<number, string>>({});
  const [importSkip, setImportSkip] = useState<Record<number, boolean>>({});
  const [importProjectId, setImportProjectId] = useState('');
  const [importProjectFor, setImportProjectFor] = useState<Record<number, string>>({});
  const [importing, setImporting] = useState(false);
  const [importPromptCopied, setImportPromptCopied] = useState(false);
  const [newChecklist, setNewChecklist] = useState<string[]>(['']);
  const [creating, setCreating] = useState(false);

  // "Create Task" বাটনে ক্লিক করলে assigned date রিসেট হয়ে আজকের তারিখে আসে —
  // প্রতিদিনের টাস্ক যোগ করার সময় আলাদা করে বাছাই করতে না হয়; ডেডলাইন (due date)
  // ইচ্ছাকৃতভাবে খালি/অপরিবর্তিত থাকে, কারণ সেটা টাস্ক ভেদে ভিন্ন হতে পারে।
  // assigneeId: a member card's "+" opens the form with that person already chosen
  function openCreateTask(assigneeId?: string) {
    setNewAssignedDate(todayISO());
    if (assigneeId) setNewAssigneeIds([assigneeId]);
    setShowCreate(true);
  }

  // ---- List tab: per-person card view ----
  const [editTaskId, setEditTaskId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ title: '', projectId: '', assigneeId: '', priority: 'normal' as TaskPriority, status: 'todo' as TaskStatus, dueDate: '', assignedDate: '', description: '', estimate: '' });
  const [editSaving, setEditSaving] = useState(false);
  const editingTask = tasks.find((t) => t.id === editTaskId) ?? null;

  // ---- Weekly Tasks / Weekly Plan ----
  const [mainTab, setMainTab] = useState<MainTab>('list');
  const [weekOffset, setWeekOffset] = useState(0);
  const [weeklyScope, setWeeklyScope] = useState<WeeklyScope>('team');

  const [planItems, setPlanItems] = useState<PlanItem[]>([]);
  const [planChecklistByPlan, setPlanChecklistByPlan] = useState<Map<string, PlanChecklistItem[]>>(new Map());
  const [planLoading, setPlanLoading] = useState(false);
  const [addingPlanDate, setAddingPlanDate] = useState<string | null>(null);
  const [planDraft, setPlanDraft] = useState('');
  const [showAddPlanModal, setShowAddPlanModal] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [modalPlanDate, setModalPlanDate] = useState('');
  const [modalPlanTitle, setModalPlanTitle] = useState('');
  const [modalPlanDetails, setModalPlanDetails] = useState('');
  const [modalPlanChecklist, setModalPlanChecklist] = useState<string[]>(['']);
  const [planSaving, setPlanSaving] = useState(false);

  const weekStart = useMemo(() => startOfWeek(weekOffset), [weekOffset]);
  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, i) => new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i)), [weekStart]);
  const weekStartISO = isoDate(weekDays[0]);
  const weekEndISO = isoDate(weekDays[6]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    async function loadPlans() {
      setPlanLoading(true);
      const { data, error: err } = await supabase
        .from('weekly_plan_items')
        .select('id, plan_date, title, details, created_by, created_at')
        .gte('plan_date', weekStartISO)
        .lte('plan_date', weekEndISO)
        .order('created_at');

      const items = (data as PlanItem[]) ?? [];
      const ids = items.map((p) => p.id);
      const checklistMap = new Map<string, PlanChecklistItem[]>();
      if (ids.length > 0) {
        const { data: checklistData } = await supabase
          .from('weekly_plan_checklist_items')
          .select('id, plan_item_id, label, is_done, position')
          .in('plan_item_id', ids)
          .order('position');
        for (const row of (checklistData as (PlanChecklistItem & { plan_item_id: string })[]) ?? []) {
          const arr = checklistMap.get(row.plan_item_id) ?? [];
          arr.push(row);
          checklistMap.set(row.plan_item_id, arr);
        }
      }

      if (!cancelled) {
        if (!err) setPlanItems(items);
        setPlanChecklistByPlan(checklistMap);
        setPlanLoading(false);
      }
    }
    loadPlans();
    return () => {
      cancelled = true;
    };
  }, [user, weekStartISO, weekEndISO]);

  async function loadExpandData(taskId: string) {
    setExpandData((prev) => ({ ...prev, [taskId]: { checklist: [], comments: [], attachments: [], activity: [], loading: true } }));

    const [checklistRes, commentsRes, attachmentsRes, activityRes] = await Promise.all([
      supabase.from('checklist_items').select('id, label, is_done, position').eq('task_id', taskId).order('position'),
      supabase.from('comments').select('id, body, created_at, profiles(full_name, avatar_color, avatar_url)').eq('task_id', taskId).order('created_at'),
      supabase.from('attachments').select('id, file_name, file_type, drive_url').eq('task_id', taskId).order('uploaded_at', { ascending: false }),
      supabase
        .from('activity_log')
        .select('id, detail, created_at, profiles(full_name)')
        .eq('entity_type', 'task')
        .eq('entity_id', taskId)
        .order('created_at', { ascending: false })
        .limit(10),
    ]);

    setExpandData((prev) => ({
      ...prev,
      [taskId]: {
        checklist: (checklistRes.data as ChecklistItem[]) ?? [],
        comments: (commentsRes.data as unknown as CommentRow[]) ?? [],
        attachments: (attachmentsRes.data as AttachmentRow[]) ?? [],
        activity: (activityRes.data as unknown as TaskActivityRow[]) ?? [],
        loading: false,
      },
    }));
  }

  useEffect(() => {
    function applyAssigneeParam() {
      const assigneeParam = searchParams.get('assignee');
      if (assigneeParam) {
        setNewAssigneeIds([assigneeParam]);
        setNewAssignedDate(todayISO());
        setShowCreate(true);
      }
    }
    applyAssigneeParam();
  }, [searchParams]);

  // ড্যাশবোর্ডের "My Tasks" থেকে ?task=<id> দিয়ে এলে সেই টাস্কের এডিট মোডাল খোলে।
  // সরাসরি effect-এর ভেতর setState কল করলে react-hooks/set-state-in-effect লিন্ট
  // রুল ধরে — তাই setTimeout(fn, 0) দিয়ে মাইক্রোটাস্ক পরে কল করা হচ্ছে।
  useEffect(() => {
    const taskParam = searchParams.get('task');
    if (!taskParam) return;
    const timer = setTimeout(() => setEditTaskId(taskParam), 0);
    return () => clearTimeout(timer);
  }, [searchParams]);

  // editTaskId/tasks বদলালে ফর্ম আর কমেন্ট/অ্যাটাচমেন্ট/অ্যাক্টিভিটি রিফ্রেশ হয় —
  // কার্ড ক্লিক আর ?task= URL প্যারাম দুটো পথই এখানে মিলে যায়
  useEffect(() => {
    if (!editTaskId) return;
    const t = tasks.find((x) => x.id === editTaskId);
    const timer = setTimeout(() => {
      if (t) {
        setEditForm({
          title: t.title,
          projectId: t.project_id ?? '',
          assigneeId: t.assignee_id ?? '',
          priority: t.priority,
          status: t.status,
          dueDate: t.due_date ?? '',
          assignedDate: t.assigned_date,
          description: t.description ?? '',
          estimate: t.estimated_hours != null ? String(t.estimated_hours) : '',
        });
      }
      if (!expandData[editTaskId]) loadExpandData(editTaskId);
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadExpandData/expandData intentionally excluded, would refetch on every keystroke elsewhere
  }, [editTaskId, tasks]);


  async function fetchTasksData(uid: string) {
    const [tasksRes, commentsRes, attachmentsRes, projectsRes, teamRes, profileRes, checklistRes] = await Promise.all([
      supabase.from('tasks').select(TASK_SELECT).order('updated_at', { ascending: false }),
      supabase.from('comments').select('task_id'),
      supabase.from('attachments').select('task_id'),
      supabase.from('projects').select('id, name').order('name'),
      supabase.from('profiles').select('id, full_name, role, avatar_color, avatar_url').order('full_name'),
      supabase.from('profiles').select('id, full_name, role, avatar_color, avatar_url, behance_url, linkedin_url, is_admin').eq('id', uid).single(),
      supabase.from('checklist_items').select('id, task_id, label, is_done, position').order('position'),
    ]);

    const firstErrored = [tasksRes, commentsRes, attachmentsRes, projectsRes, teamRes, profileRes].find((r) => r.error);

    const commentCounts = new Map<string, number>();
    for (const row of (commentsRes.data as { task_id: string }[]) ?? []) {
      commentCounts.set(row.task_id, (commentCounts.get(row.task_id) ?? 0) + 1);
    }
    const attachmentCounts = new Map<string, number>();
    for (const row of (attachmentsRes.data as { task_id: string }[]) ?? []) {
      attachmentCounts.set(row.task_id, (attachmentCounts.get(row.task_id) ?? 0) + 1);
    }
    const checklistByTask = new Map<string, ChecklistItem[]>();
    for (const row of (checklistRes.data as (ChecklistItem & { task_id: string })[]) ?? []) {
      const arr = checklistByTask.get(row.task_id) ?? [];
      arr.push(row);
      checklistByTask.set(row.task_id, arr);
    }

    const rows = ((tasksRes.data as unknown as Omit<TaskRow, 'commentCount' | 'attachmentCount'>[]) ?? []).map((t) => ({
      ...t,
      commentCount: commentCounts.get(t.id) ?? 0,
      attachmentCount: attachmentCounts.get(t.id) ?? 0,
    }));

    return {
      errorMessage: firstErrored?.error?.message ?? null,
      tasks: rows,
      projectOptions: (projectsRes.data as ProjectOption[]) ?? [],
      assigneeOptions: (teamRes.data as AssigneeOption[]) ?? [],
      profile: (profileRes.data as ProfileRow | null) ?? null,
      checklistByTask,
    };
  }

  useEffect(() => {
    if (!user) return;

    async function run() {
      const result = await fetchTasksData(user!.id);
      setError(result.errorMessage);
      setTasks(result.tasks);
      setProjectOptions(result.projectOptions);
      setAssigneeOptions(result.assigneeOptions);
      setChecklistByTask(result.checklistByTask);
      if (result.profile) setProfile(result.profile);
      setLoading(false);
    }

    run();
  }, [user]);

  async function handleReload() {
    if (!user) return;
    setReloading(true);
    const result = await fetchTasksData(user.id);
    setError(result.errorMessage);
    setTasks(result.tasks);
    setProjectOptions(result.projectOptions);
    setAssigneeOptions(result.assigneeOptions);
    setChecklistByTask(result.checklistByTask);
    if (result.profile) setProfile(result.profile);
    setReloading(false);
  }

  const today = todayISO();

  const kpis = useMemo(() => {
    if (!user) return { total: 0, mine: 0, dueToday: 0, overdue: 0, review: 0, completedThisWeek: 0 };
    return {
      total: tasks.length,
      mine: tasks.filter((t) => t.assignee_id === user.id && t.status !== 'done').length,
      dueToday: tasks.filter((t) => t.due_date === today && t.status !== 'done').length,
      overdue: tasks.filter((t) => !!t.due_date && t.due_date < today && t.status !== 'done').length,
      review: tasks.filter((t) => matchesView(t, 'review', user.id, today)).length,
      completedThisWeek: tasks.filter((t) => t.status === 'done' && isCompletedThisWeek(t.updated_at)).length,
    };
  }, [tasks, user, today]);

  const filtered = useMemo(() => {
    if (!user) return [];
    const q = search.trim().toLowerCase();
    return tasks.filter(
      (t) =>
        matchesView(t, activeView, user.id, today) &&
        (!q || t.title.toLowerCase().includes(q)) &&
        (!dueDateFilter || t.due_date === dueDateFilter) &&
        (!assignedDateFilter || t.assigned_date === assignedDateFilter)
    );
  }, [tasks, activeView, search, dueDateFilter, assignedDateFilter, user, today]);

  // ---- List tab: per-person card grid (ঠিক /todos-এর member-grid
  // প্যাটার্নে, কিন্তু আসল tasks+checklist_items ডেটা দিয়ে)। প্রতি কার্ডের
  // progress/count real personTasks থেকে (সবসময়), তালিকায় দেখানো আইটেমগুলো
  // বর্তমান Smart View + সার্চ দিয়ে ফিল্টার করা (filtered থেকে) — যাতে
  // "My Tasks"/"Overdue" ইত্যাদি pill এখানেও কাজ করে। ----
  const importRows = useMemo(() => {
    return parseTaskText(importText).map((t, i) => {
      const auto = matchMember(t.memberName, assigneeOptions);
      const memberId = importMemberFor[i] !== undefined ? importMemberFor[i] : auto?.id ?? '';
      // a project chosen on the task wins, then the "Project:" line of the text, then the default project
      const written = matchProject(t.project, projectOptions);
      const projectId = importProjectFor[i] !== undefined ? importProjectFor[i] : written?.id ?? importProjectId;
      return { ...t, index: i, memberId, autoMatched: !!auto, projectId };
    });
  }, [importText, importMemberFor, importProjectFor, importProjectId, assigneeOptions, projectOptions]);
  const importReady = importRows.filter((r) => !importSkip[r.index] && r.memberId);

  const hiredOnSheet = useMemo(() => {
    if (shareScope !== 'both' || !hiredData) return [];
    const q = search.trim().toLowerCase();
    return hiredData.people
      .map((p) => ({
        person: p,
        tasks: hiredData.tasks.filter(
          (t) =>
            t.person_id === p.id &&
            t.status !== 'done' &&
            (!q || t.title.toLowerCase().includes(q)) &&
            (!dueDateFilter || t.due_date === dueDateFilter) &&
            (!assignedDateFilter || new Date(t.created_at).toLocaleDateString('en-CA') === assignedDateFilter),
        ),
      }))
      .filter((h) => h.tasks.length > 0);
  }, [shareScope, hiredData, search, dueDateFilter, assignedDateFilter]);

  const memberTaskCards = useMemo(() => {
    const noConstraint = activeView === 'all' && !search.trim() && !dueDateFilter && !assignedDateFilter;
    const people = listScope === 'mine' && user ? assigneeOptions.filter((p) => p.id === user.id) : assigneeOptions;
    return people
      .map((p) => {
        const personTasks = tasks.filter((t) => t.assignee_id === p.id);
        const shown = filtered.filter((t) => t.assignee_id === p.id);
        const active = personTasks.filter((t) => t.status !== 'done');
        const progressOf = (t: TaskRow) => checklistProgress(checklistByTask.get(t.id)) ?? (t.status === 'done' ? 100 : t.progress ?? 0);
        const avgProgress = personTasks.length > 0 ? Math.round(personTasks.reduce((sum, t) => sum + progressOf(t), 0) / personTasks.length) : 0;
        return { profile: p, personTasks, shown, activeCount: active.length, avgProgress };
      })
      .filter((m) => noConstraint || m.shown.length > 0);
  }, [assigneeOptions, tasks, filtered, activeView, search, dueDateFilter, assignedDateFilter, listScope, user, checklistByTask]);

  // Team tasks কার্ড-গ্রিড PDF এ এক্সপোর্ট — গ্রুপে শেয়ার করার জন্য। স্ক্রিনে
  // যা দেখা যাচ্ছে (ডার্ক মোডেও) তার বদলে সবসময় লাইট/প্রিন্ট-স্টাইল একটা হিডেন
  // ডকুমেন্ট (teamExportRef) ক্যাপচার করা হয় — PDF এর রং UI থিমের সাথে বদলানো উচিত না।
  // A member's card is never cut across two pages: when a card does not fit in the space left on the page, it starts on a new page.
  // Only a card taller than a whole page is split (by height), since it cannot fit anywhere.
  async function generateTeamTasksPdfBlob(): Promise<{ blob: Blob; filename: string }> {
    const node = teamExportRef.current;
    if (!node) throw new Error('Export content not ready');
    return pdfFromNode(node, `team-tasks-${todayISO()}.pdf`);
  }

  // an A4 PDF of a sheet whose children are its blocks (header, cards, days): a block is never cut across two pages
  async function pdfFromNode(node: HTMLElement, filename: string, rendered?: HTMLCanvasElement, landscape = false): Promise<{ blob: Blob; filename: string }> {
    const { default: jsPDF } = await import('jspdf');
    const SCALE = CAPTURE_SCALE;
    const canvas = rendered ?? (await captureNode(node));
    const pdf = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const marginMM = 12;
    const usableMM = pageHeight - marginMM * 2;

    // how tall one page is in the sheet's own pixels: the sheet is as wide as the page, so 1px of sheet = pageWidth / width mm
    const cssW = node.offsetWidth;
    const totalCss = node.offsetHeight;
    const pageCss = (usableMM * cssW) / pageWidth;

    // the places where a page may end: just after the header and after each member card
    const kids = Array.from(node.children) as HTMLElement[];
    const cuts: number[] = [];
    for (let i = 0; i < kids.length - 1; i++) cuts.push(kids[i].offsetTop + kids[i].offsetHeight + 11);

    const pages: [number, number][] = [];
    let start = 0;
    let lastFit = -1;
    for (const cut of cuts) {
      if (cut - start <= pageCss) {
        lastFit = cut;
      } else {
        // the next card does not fit: close the page before it (or split by height when one card alone is longer than a page)
        const end = lastFit > start ? lastFit : Math.min(start + pageCss, totalCss);
        pages.push([start, end]);
        start = end;
        lastFit = cut - start <= pageCss ? cut : -1;
      }
    }
    while (totalCss - start > pageCss) {
      const end = lastFit > start ? lastFit : start + pageCss;
      pages.push([start, end]);
      start = end;
      lastFit = -1;
    }
    pages.push([start, totalCss]);

    pages.forEach(([y0, y1], i) => {
      const slice = document.createElement('canvas');
      slice.width = canvas.width;
      slice.height = Math.max(1, Math.round((y1 - y0) * SCALE));
      const ctx = slice.getContext('2d');
      if (!ctx) throw new Error('canvas not available');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, slice.width, slice.height);
      ctx.drawImage(canvas, 0, Math.round(y0 * SCALE), canvas.width, slice.height, 0, 0, slice.width, slice.height);
      if (i > 0) pdf.addPage();
      const heightMM = ((y1 - y0) / cssW) * pageWidth;
      pdf.addImage(slice.toDataURL('image/png'), 'PNG', 0, marginMM, pageWidth, heightMM);
    });
    return { blob: pdf.output('blob'), filename };
  }

  // the PDF, built once when the preview opens so that pressing Share can hand it over at once
  async function prepareShareFiles(): Promise<{ pdf: File }> {
    const pdfPart = await generateTeamTasksPdfBlob();
    const files = { pdf: new File([pdfPart.blob], pdfPart.filename, { type: 'application/pdf' }) };
    shareFilesRef.current = files;
    return files;
  }

  // Preview: the team tasks sheet shown live in a window before it is shared
  function openSharePreview() {
    setSharePreviewOpen(true);
    setShareScope('team');
    if (profile?.is_admin) {
      void fetchHired().then((d) => setHiredData(d.ready && d.tasks.some((t) => t.status !== 'done') ? { people: d.people, tasks: d.tasks } : null));
    }
    shareFilesRef.current = null;
    setSharePreparing(true);
    // wait a moment so the sheet is on screen, then build the files in the background
    window.setTimeout(() => {
      prepareShareFiles()
        .catch((err) => console.error(err))
        .finally(() => setSharePreparing(false));
    }, 150);
  }
  // switching the look builds the PDF and the picture again from the new sheet
  function rebuildShareFiles() {
    shareFilesRef.current = null;
    setSharePreparing(true);
    window.setTimeout(() => {
      prepareShareFiles()
        .catch((err) => console.error(err))
        .finally(() => setSharePreparing(false));
    }, 250);
  }
  function changeShareLayout(layout: 'cards' | 'table') {
    if (layout === shareLayout) return;
    setShareLayout(layout);
    rebuildShareFiles();
  }
  function changeShareScope(scope: 'team' | 'both') {
    if (scope === shareScope) return;
    setShareScope(scope);
    rebuildShareFiles();
  }
  function closeSharePreview() {
    setSharePreviewOpen(false);
    setShareScope('team');
  }

  async function handleExportTeamTasksPdf() {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      const { blob, filename } = await generateTeamTasksPdfBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error(err);
      setError('PDF তৈরি করা যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setExportingPdf(false);
    }
  }

  // WhatsApp-এ শেয়ার: Web Share API ফাইল-সহ সাপোর্ট করলে (বেশিরভাগ মোবাইল ব্রাউজার)
  // নেটিভ শেয়ার শিট খোলে যেখানে WhatsApp অপশন থাকে। সাপোর্ট না থাকলে (যেমন ডেস্কটপ
  // ব্রাউজার) PDF ডাউনলোড করে WhatsApp Web-এ একটা মেসেজ বক্স খুলে দেওয়া হয়, যাতে
  // ইউজার ডাউনলোড হওয়া ফাইলটা ম্যানুয়ালি অ্যাটাচ করে পাঠাতে পারে — ব্রাউজার থেকে
  // সরাসরি ফাইল-অ্যাটাচড WhatsApp Web লিংক পাঠানোর কোনো পাবলিক API নেই।
  //
  // গুরুত্বপূর্ণ: navigator.share()/window.open() শুধু ক্লিকের পরের একটা ছোট্ট
  // "user activation" উইন্ডোর (Chromium-এ ~৫ সেকেন্ড) মধ্যেই কাজ করে। PDF বানাতে
  // (html2canvas + jsPDF) যদি তার বেশি সময় লাগে, তাহলে ওই সময় পার হয়ে গিয়ে
  // ব্রাউজার চুপচাপ শেয়ার/popup ব্লক করে দেয় — কোনো এরর ছাড়াই বাটন "কাজ করছে না"
  // মনে হয়। তাই ডেস্কটপ ফলব্যাক ট্যাবটা সব অ্যাসিঙ্ক কাজের আগেই (ক্লিকের একদম
  // সাথে সাথে, কোনো await-এর আগে) খুলে রাখা হয় — পরে শুধু তার URL বদলে দেওয়া হয়।
  async function handleShareTeamTasksWhatsApp() {
    if (sharingPdf) return;
    setSharingPdf(true);
    const dummyFiles = [new File([''], 'team-tasks.pdf', { type: 'application/pdf' })];
    const canShareFile = typeof navigator !== 'undefined' && !!navigator.canShare && !!navigator.share && navigator.canShare({ files: dummyFiles });
    const fallbackTab = canShareFile ? null : window.open('about:blank', '_blank', 'noopener');
    const todayLabel = new Date().toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' });
    const shareText = `Today's (${todayLabel}) team tasks`;
    try {
      // use the files built when the preview opened (instant); build them now only when sharing without the preview
      const { pdf } = shareFilesRef.current ?? (await prepareShareFiles());
      if (canShareFile) {
        await navigator.share({ files: [pdf], title: 'Team Tasks', text: shareText });
        return;
      }
      const url = URL.createObjectURL(pdf);
      const a = document.createElement('a');
      a.href = url;
      a.download = pdf.name;
      a.click();
      URL.revokeObjectURL(url);
      const waUrl = `https://web.whatsapp.com/send?text=${encodeURIComponent(`${shareText} — PDF ডাউনলোড হয়ে গেছে, এটা চ্যাটে অ্যাটাচ করে পাঠান।`)}`;
      if (fallbackTab) fallbackTab.location.href = waUrl;
      else window.open(waUrl, '_blank', 'noopener');
    } catch (err) {
      fallbackTab?.close();
      if ((err as Error)?.name !== 'AbortError') {
        console.error(err);
        setError('WhatsApp-এ শেয়ার করা যায়নি। আবার চেষ্টা করুন।');
      }
    } finally {
      setSharingPdf(false);
    }
  }

  // the PDF and the picture of the plan sheet, built once when the preview opens so that Share can hand them over at once
  async function buildPlanFiles(): Promise<{ pdf: File; image: File }> {
    const node = planExportRef.current;
    if (!node) throw new Error('Plan sheet not ready');
    const canvas = await captureNode(node);
    const base = `weekly-plan-${isoDate(weekDays[0])}`;
    const pdfPart = await pdfFromNode(node, `${base}.pdf`, canvas, true);
    const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('image failed'))), 'image/png'));
    const files = { pdf: new File([pdfPart.blob], pdfPart.filename, { type: 'application/pdf' }), image: new File([png], `${base}.png`, { type: 'image/png' }) };
    planFilesRef.current = files;
    return files;
  }
  function openPlanPreview() {
    setPlanPreviewOpen(true);
    setPlanNote(null);
    planFilesRef.current = null;
    setPlanPreparing(true);
    // wait a moment so the sheet is on screen, then build the files in the background
    window.setTimeout(() => {
      buildPlanFiles()
        .catch((err) => console.error(err))
        .finally(() => setPlanPreparing(false));
    }, 150);
  }
  async function handlePlanFile(kind: 'pdf' | 'image') {
    if (planBusy) return;
    setPlanBusy(kind);
    setPlanNote(null);
    try {
      const files = planFilesRef.current ?? (await buildPlanFiles());
      const file = kind === 'pdf' ? files.pdf : files.image;
      saveBlob(file, file.name);
    } catch (err) {
      console.error(err);
      setPlanNote('ফাইল তৈরি করা যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setPlanBusy(null);
    }
  }
  async function handlePlanShare() {
    if (planBusy) return;
    setPlanBusy('share');
    setPlanNote(null);
    try {
      const files = planFilesRef.current ?? (await buildPlanFiles());
      const list = [files.pdf, files.image];
      const text = `Weekly plan, ${formatWeekRange(weekDays[0], weekDays[6])}`;
      if (typeof navigator !== 'undefined' && navigator.canShare && navigator.share && navigator.canShare({ files: list })) {
        await navigator.share({ files: list, title: 'Weekly Plan', text });
      } else {
        // this browser cannot hand files to other apps: save both so they can be attached by hand
        saveBlob(files.pdf, files.pdf.name);
        saveBlob(files.image, files.image.name);
        setPlanNote('এই ব্রাউজার থেকে সরাসরি শেয়ার হয় না — PDF আর ছবি ডাউনলোড হয়েছে, চ্যাটে অ্যাটাচ করে পাঠান।');
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        console.error(err);
        setPlanNote('শেয়ার করা যায়নি। আবার চেষ্টা করুন।');
      }
    } finally {
      setPlanBusy(null);
    }
  }

  const weeklyScopedTasks = useMemo(() => (weeklyScope === 'mine' && user ? tasks.filter((t) => t.assignee_id === user.id) : tasks), [tasks, weeklyScope, user]);

  const tasksByDate = useMemo(() => {
    const map = new Map<string, TaskRow[]>();
    for (const t of weeklyScopedTasks) {
      if (!t.due_date) continue;
      const arr = map.get(t.due_date) ?? [];
      arr.push(t);
      map.set(t.due_date, arr);
    }
    return map;
  }, [weeklyScopedTasks]);

  const noDueDateCount = useMemo(() => weeklyScopedTasks.filter((t) => !t.due_date && t.status !== 'done').length, [weeklyScopedTasks]);

  function openTaskFromWeek(taskId: string) {
    setEditTaskId(taskId);
  }

  async function handleAddPlanItem(dateISO: string, title: string, details?: string) {
    const trimmed = title.trim();
    if (!trimmed || !user) return;
    setPlanSaving(true);
    const { data, error: err } = await supabase
      .from('weekly_plan_items')
      .insert({ plan_date: dateISO, title: trimmed, details: details?.trim() || null, created_by: user.id })
      .select('id, plan_date, title, details, created_by, created_at')
      .single();
    setPlanSaving(false);
    if (err || !data) {
      setError(err?.message ?? 'প্ল্যান আইটেম যোগ করা যায়নি।');
      return;
    }
    setPlanItems((prev) => [...prev, data as PlanItem]);
  }

  async function handleDeletePlanItem(id: string) {
    setPlanItems((prev) => prev.filter((p) => p.id !== id));
    setPlanChecklistByPlan((prev) => {
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
    const { error: err } = await supabase.from('weekly_plan_items').delete().eq('id', id);
    if (err) setError(err.message);
  }

  function openAddPlanModal(dateISO: string) {
    setEditingPlanId(null);
    setModalPlanDate(dateISO);
    setModalPlanTitle('');
    setModalPlanDetails('');
    setModalPlanChecklist(['']);
    setShowAddPlanModal(true);
  }

  function openEditPlanModal(item: PlanItem) {
    setEditingPlanId(item.id);
    setModalPlanDate(item.plan_date);
    setModalPlanTitle(item.title);
    setModalPlanDetails(item.details ?? '');
    const existing = planChecklistByPlan.get(item.id) ?? [];
    setModalPlanChecklist(existing.length > 0 ? existing.map((c) => c.label) : ['']);
    setShowAddPlanModal(true);
  }

  function updateModalPlanChecklistItem(index: number, value: string) {
    setModalPlanChecklist((prev) => prev.map((c, i) => (i === index ? value : c)));
  }
  function addModalPlanChecklistRow() {
    setModalPlanChecklist((prev) => [...prev, '']);
  }
  function removeModalPlanChecklistRow(index: number) {
    setModalPlanChecklist((prev) => (prev.length === 1 ? [''] : prev.filter((_, i) => i !== index)));
  }

  // মোডাল সাবমিট — editingPlanId থাকলে আপডেট, না থাকলে নতুন প্ল্যান আইটেম তৈরি।
  // চেকলিস্ট সবসময় "delete all → re-insert current list" দিয়ে sync হয় — ছোট,
  // সম্পূর্ণ user-managed লিস্ট বলে diff করার দরকার নেই।
  async function handleSavePlanItem(e: FormEvent) {
    e.preventDefault();
    const trimmedTitle = modalPlanTitle.trim();
    if (!trimmedTitle || !modalPlanDate || !user) return;
    const checklistLabels = modalPlanChecklist.map((c) => c.trim()).filter(Boolean);

    setPlanSaving(true);

    if (editingPlanId) {
      const { data, error: err } = await supabase
        .from('weekly_plan_items')
        .update({ title: trimmedTitle, details: modalPlanDetails.trim() || null })
        .eq('id', editingPlanId)
        .select('id, plan_date, title, details, created_by, created_at')
        .single();

      if (err || !data) {
        setPlanSaving(false);
        setError(err?.message ?? 'প্ল্যান আইটেম আপডেট করা যায়নি।');
        return;
      }

      await supabase.from('weekly_plan_checklist_items').delete().eq('plan_item_id', editingPlanId);
      let newChecklist: PlanChecklistItem[] = [];
      if (checklistLabels.length > 0) {
        const { data: checklistData } = await supabase
          .from('weekly_plan_checklist_items')
          .insert(checklistLabels.map((label, i) => ({ plan_item_id: editingPlanId, label, position: i })))
          .select('id, label, is_done, position');
        newChecklist = (checklistData as PlanChecklistItem[]) ?? [];
      }

      setPlanItems((prev) => prev.map((p) => (p.id === editingPlanId ? (data as PlanItem) : p)));
      setPlanChecklistByPlan((prev) => {
        const next = new Map(prev);
        next.set(editingPlanId, newChecklist);
        return next;
      });
    } else {
      const { data, error: err } = await supabase
        .from('weekly_plan_items')
        .insert({ plan_date: modalPlanDate, title: trimmedTitle, details: modalPlanDetails.trim() || null, created_by: user.id })
        .select('id, plan_date, title, details, created_by, created_at')
        .single();

      if (err || !data) {
        setPlanSaving(false);
        setError(err?.message ?? 'প্ল্যান আইটেম যোগ করা যায়নি।');
        return;
      }

      const row = data as PlanItem;
      setPlanItems((prev) => [...prev, row]);

      if (checklistLabels.length > 0) {
        const { data: checklistData } = await supabase
          .from('weekly_plan_checklist_items')
          .insert(checklistLabels.map((label, i) => ({ plan_item_id: row.id, label, position: i })))
          .select('id, label, is_done, position');
        if (checklistData) {
          setPlanChecklistByPlan((prev) => {
            const next = new Map(prev);
            next.set(row.id, checklistData as PlanChecklistItem[]);
            return next;
          });
        }
      }
    }

    setPlanSaving(false);
    setShowAddPlanModal(false);
  }

  async function togglePlanChecklistItem(planId: string, item: PlanChecklistItem) {
    const newDone = !item.is_done;
    setPlanChecklistByPlan((prev) => {
      const next = new Map(prev);
      next.set(planId, (next.get(planId) ?? []).map((c) => (c.id === item.id ? { ...c, is_done: newDone } : c)));
      return next;
    });
    await supabase.from('weekly_plan_checklist_items').update({ is_done: newDone }).eq('id', item.id);
  }

  async function toggleChecklistItem(taskId: string, item: ChecklistItem) {
    const newDone = !item.is_done;
    setExpandData((prev) => {
      const cur = prev[taskId];
      if (!cur) return prev;
      return { ...prev, [taskId]: { ...cur, checklist: cur.checklist.map((c) => (c.id === item.id ? { ...c, is_done: newDone } : c)) } };
    });
    await supabase.from('checklist_items').update({ is_done: newDone }).eq('id', item.id);
    const items = (expandData[taskId]?.checklist ?? []).map((c) => (c.id === item.id ? { ...c, is_done: newDone } : c));
    const progress = checklistProgress(items);
    if (progress !== null) {
      setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, progress } : t)));
      setChecklistByTask((prev) => new Map(prev).set(taskId, items.map((c) => ({ ...c }))));
      await supabase.from('tasks').update({ progress }).eq('id', taskId);
    }
  }

  async function addChecklistItem(taskId: string) {
    const label = (newChecklistItem[taskId] ?? '').trim();
    if (!label) return;

    const currentLength = expandData[taskId]?.checklist.length ?? 0;
    const { data, error } = await supabase
      .from('checklist_items')
      .insert({ task_id: taskId, label, position: currentLength })
      .select('id, label, is_done, position')
      .single();

    if (error) {
      setError(error.message);
      return;
    }

    setExpandData((prev) => {
      const cur = prev[taskId];
      if (!cur) return prev;
      return { ...prev, [taskId]: { ...cur, checklist: [...cur.checklist, data as ChecklistItem] } };
    });
    setNewChecklistItem((prev) => ({ ...prev, [taskId]: '' }));
  }

  async function updateChecklistItemLabel(taskId: string, item: ChecklistItem, newLabel: string) {
    const label = newLabel.trim();
    setEditingChecklistItem(null);
    if (!label || label === item.label) return;

    setExpandData((prev) => {
      const cur = prev[taskId];
      if (!cur) return prev;
      return { ...prev, [taskId]: { ...cur, checklist: cur.checklist.map((c) => (c.id === item.id ? { ...c, label } : c)) } };
    });
    await supabase.from('checklist_items').update({ label }).eq('id', item.id);
  }

  async function submitComment(taskId: string) {
    const body = (newComment[taskId] ?? '').trim();
    if (!body || !user) return;

    const { data, error } = await supabase
      .from('comments')
      .insert({ task_id: taskId, author_id: user.id, body })
      .select('id, body, created_at, profiles(full_name, avatar_color, avatar_url)')
      .single();

    if (error) {
      setError(error.message);
      return;
    }

    setExpandData((prev) => {
      const cur = prev[taskId];
      if (!cur) return prev;
      return { ...prev, [taskId]: { ...cur, comments: [...cur.comments, data as unknown as CommentRow] } };
    });
    setNewComment((prev) => ({ ...prev, [taskId]: '' }));
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, commentCount: t.commentCount + 1 } : t)));
  }

  // একাধিক অ্যাসাইনি বেছে নিলে প্রতিজনের জন্য আলাদা real রো তৈরি হয় (একই টাইটেল/
  // প্রজেক্ট/প্রায়োরিটি/ডিউ ডেট) — "Assign to N selected" মকআপ অনুযায়ী, কোনো
  // fake "multi-assignee" কলাম বানানো হয়নি, কারণ tasks.assignee_id একজনের।
  async function handleCreateTask(e: FormEvent) {
    e.preventDefault();
    if (!newTitle.trim() || !user) return;

    setCreating(true);
    const assigneeIds = newAssigneeIds.length > 0 ? newAssigneeIds : [null];
    const checklistLabels = newChecklist.map((c) => c.trim()).filter(Boolean);
    const createdRows: (Omit<TaskRow, 'commentCount' | 'attachmentCount'> & { commentCount: 0; attachmentCount: 0 })[] = [];
    const newChecklistEntries: [string, ChecklistItem[]][] = [];

    for (const assigneeId of assigneeIds) {
      const { data, error } = await supabase
        .from('tasks')
        .insert({
          title: newTitle.trim(),
          description: newDescription.trim() || null,
          project_id: newProjectId || null,
          ...(newMilestone && newProjectId ? { milestone_id: newMilestone.id } : {}),
          assignee_id: assigneeId,
          priority: newPriority,
          due_date: newDueDate || null,
          estimated_hours: parseHours(newEstimate),
          assigned_date: newAssignedDate || todayISO(),
          status: 'todo',
          workflow_stage: 'backlog',
          created_by: user.id,
        })
        .select(TASK_SELECT)
        .single();

      if (error) {
        setError(error.message);
        continue;
      }
      if (!data) continue;

      const row = data as unknown as Omit<TaskRow, 'commentCount' | 'attachmentCount'>;
      createdRows.push({ ...row, commentCount: 0, attachmentCount: 0 });
      await supabase.from('activity_log').insert({
        actor_id: user.id,
        action: 'task_created',
        entity_type: 'task',
        entity_id: row.id,
        detail: `"${row.title}" তৈরি করা হয়েছে`,
      });

      // প্রতিটা assignee-র জন্য আলাদা টাস্ক রো হলেও checklist একই লিস্টের
      // স্বাধীন কপি — "Create one To-do and assign independent copies" মকআপ অনুযায়ী
      if (checklistLabels.length > 0) {
        const { data: checklistData } = await supabase
          .from('checklist_items')
          .insert(checklistLabels.map((label, i) => ({ task_id: row.id, label, position: i })))
          .select('id, label, is_done, position');
        if (checklistData) newChecklistEntries.push([row.id, checklistData as ChecklistItem[]]);
      }

      if (assigneeId) {
        sendNotifications([{
          recipient_id: assigneeId,
          actor_id: user.id,
          type: 'task_assigned',
          title: `${profile?.full_name?.trim() || user.email || 'কেউ একজন'} আপনাকে একটা টাস্ক অ্যাসাইন করেছে`,
          subtitle: row.title,
          link: '/tasks',
        }]);
      }
    }

    if (createdRows.length > 0) {
      setTasks((prev) => [...createdRows, ...prev]);
    }
    if (newChecklistEntries.length > 0) {
      setChecklistByTask((prev) => {
        const next = new Map(prev);
        for (const [taskId, items] of newChecklistEntries) next.set(taskId, items);
        return next;
      });
    }

    setNewTitle('');
    setNewDescription('');
    setNewProjectId('');
    setNewMilestone(null);
    setNewAssigneeIds([]);
    setNewPriority('normal');
    setNewDueDate('');
    setNewEstimate('');
    setNewAssignedDate(todayISO());
    setNewChecklist(['']);
    setCreating(false);
    setShowCreate(false);
  }

  function closeImport() {
    setShowImport(false);
    setImportText('');
    setImportMemberFor({});
    setImportSkip({});
    setImportProjectId('');
    setImportProjectFor({});
  }

  // the instruction to give ChatGPT / Claude: it lists the real team names and the exact format the importer reads
  async function copyImportPrompt() {
    const names = assigneeOptions.map((a) => a.full_name).join(', ');
    const prompt = [
      'Create tasks for my team. Use ONLY these member names, written exactly as shown: ' + names + '.',
      'Reply in plain text only, using exactly this format, one block per task with a blank line between blocks. Do not add any other text.',
      '',
      'Member Name: <one name from the list>',
      'Task Title: <short task title>',
      'Description: <what needs to be done>',
      'To-do:',
      '- <step 1>',
      '- <step 2>',
      'Priority: <low | normal | high | urgent>   (optional)',
      'Due: <YYYY-MM-DD>   (optional)',
      'Hours: <estimated hours as a number, e.g. 4>   (optional)',
      ...(projectOptions.length > 0 ? ['Project: <one project name from this list: ' + projectOptions.map((p) => p.name).join(', ') + '>   (optional)'] : []),
      '',
      'Here is what I need:',
      '',
    ].join('\n');
    try {
      await navigator.clipboard.writeText(prompt);
      setImportPromptCopied(true);
      window.setTimeout(() => setImportPromptCopied(false), 2000);
    } catch {
      // clipboard blocked: nothing to do
    }
  }

  async function handleImportCreate() {
    if (!user || importReady.length === 0 || importing) return;
    setImporting(true);
    setError(null);
    const createdRows: (Omit<TaskRow, 'commentCount' | 'attachmentCount'> & { commentCount: 0; attachmentCount: 0 })[] = [];
    const checklistEntries: [string, ChecklistItem[]][] = [];
    for (const r of importReady) {
      const { data, error } = await supabase
        .from('tasks')
        .insert({
          title: r.title,
          description: r.description || null,
          project_id: r.projectId || null,
          assignee_id: r.memberId,
          priority: r.priority ?? 'normal',
          due_date: r.dueDate,
          estimated_hours: r.hours,
          assigned_date: todayISO(),
          status: 'todo',
          workflow_stage: 'backlog',
          created_by: user.id,
        })
        .select(TASK_SELECT)
        .single();
      if (error || !data) {
        setError(error?.message ?? 'A task could not be created.');
        continue;
      }
      const row = data as unknown as Omit<TaskRow, 'commentCount' | 'attachmentCount'>;
      createdRows.push({ ...row, commentCount: 0, attachmentCount: 0 });
      await supabase.from('activity_log').insert({ actor_id: user.id, action: 'task_created', entity_type: 'task', entity_id: row.id, detail: `"${row.title}" তৈরি করা হয়েছে` });
      if (r.todos.length > 0) {
        const { data: items } = await supabase
          .from('checklist_items')
          .insert(r.todos.map((label, i) => ({ task_id: row.id, label, position: i })))
          .select('id, label, is_done, position');
        if (items) checklistEntries.push([row.id, items as ChecklistItem[]]);
      }
      sendNotifications([{
        recipient_id: r.memberId,
        actor_id: user.id,
        type: 'task_assigned',
        title: `${profile?.full_name?.trim() || user.email || 'কেউ একজন'} আপনাকে একটা টাস্ক অ্যাসাইন করেছে`,
        subtitle: row.title,
        link: '/tasks',
      }]);
    }
    if (createdRows.length > 0) setTasks((prev) => [...createdRows, ...prev]);
    if (checklistEntries.length > 0) {
      setChecklistByTask((prev) => {
        const next = new Map(prev);
        for (const [taskId, items] of checklistEntries) next.set(taskId, items);
        return next;
      });
    }
    setImporting(false);
    if (createdRows.length === importReady.length) closeImport();
  }

  function updateNewChecklistItem(index: number, value: string) {
    setNewChecklist((prev) => prev.map((c, i) => (i === index ? value : c)));
  }
  function addNewChecklistRow() {
    setNewChecklist((prev) => [...prev, '']);
  }
  function removeNewChecklistRow(index: number) {
    setNewChecklist((prev) => (prev.length === 1 ? [''] : prev.filter((_, i) => i !== index)));
  }

  function toggleNewAssignee(id: string) {
    setNewAssigneeIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  // ---- List tab: single task edit / delete ----
  function openEditTask(task: TaskRow) {
    setEditMilestone(undefined);
    setEditForm({
      title: task.title,
      projectId: task.project_id ?? '',
      assigneeId: task.assignee_id ?? '',
      priority: task.priority,
      status: task.status,
      dueDate: task.due_date ?? '',
      estimate: task.estimated_hours != null ? String(task.estimated_hours) : '',
      assignedDate: task.assigned_date,
      description: task.description ?? '',
    });
    setEditTaskId(task.id);
  }

  async function handleEditTaskSubmit(e: FormEvent) {
    e.preventDefault();
    if (!editTaskId || !editForm.title.trim()) return;
    setEditSaving(true);
    const assignee = assigneeOptions.find((a) => a.id === editForm.assigneeId) ?? null;
    const { data, error: err } = await supabase
      .from('tasks')
      .update({
        title: editForm.title.trim(),
        project_id: editForm.projectId || null,
        ...(editMilestone === undefined ? {} : { milestone_id: editMilestone?.id ?? null }),
        assignee_id: editForm.assigneeId || null,
        priority: editForm.priority,
        status: editForm.status,
        due_date: editForm.dueDate || null,
        estimated_hours: parseHours(editForm.estimate),
        assigned_date: editForm.assignedDate || todayISO(),
        description: editForm.description.trim() || null,
      })
      .eq('id', editTaskId)
      .select(TASK_SELECT)
      .single();
    setEditSaving(false);
    if (err || !data) {
      setError(err?.message ?? 'টাস্ক আপডেট করা যায়নি।');
      return;
    }
    const row = data as unknown as Omit<TaskRow, 'commentCount' | 'attachmentCount'>;
    setTasks((prev) => prev.map((t) => (t.id === editTaskId ? { ...t, ...row, profiles: assignee ? { full_name: assignee.full_name, avatar_color: assignee.avatar_color, avatar_url: assignee.avatar_url } : row.profiles } : t)));
    setEditTaskId(null);
  }

  async function handleDeleteSingleTask(id: string) {
    if (!window.confirm('এই টাস্ক ডিলিট করতে চান? এটা ফিরিয়ে আনা যাবে না।')) return;
    setTasks((prev) => prev.filter((t) => t.id !== id));
    const { error: err } = await supabase.from('tasks').delete().eq('id', id);
    if (err) setError(err.message);
  }

  // Admin: the circle on a task card marks the whole task done (its checklist is ticked too), or opens it again
  async function toggleTaskDone(task: TaskRow) {
    if (!profile?.is_admin) return;
    const finish = task.status !== 'done';
    const checklist = checklistByTask.get(task.id) ?? [];
    const patch: { status: TaskStatus; workflow_stage: string; progress: number } = finish
      ? { status: 'done', workflow_stage: 'completed', progress: 100 }
      : { status: 'todo', workflow_stage: 'backlog', progress: checklistProgress(checklist) ?? 0 };
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, ...patch } : t)));
    if (finish && checklist.length > 0) setChecklistByTask((prev) => new Map(prev).set(task.id, checklist.map((c) => ({ ...c, is_done: true }))));
    const checks = finish && checklist.length > 0 ? await supabase.from('checklist_items').update({ is_done: true }).eq('task_id', task.id) : null;
    const { error: err } = await supabase.from('tasks').update(patch).eq('id', task.id);
    if (err || checks?.error) {
      setError(err?.message ?? checks?.error?.message ?? 'Could not update the task.');
      await handleReload();
      return;
    }
    await supabase.from('activity_log').insert({ actor_id: user?.id ?? null, action: finish ? 'task_completed' : 'task_reopened', entity_type: 'task', entity_id: task.id, detail: `"${task.title}" ${finish ? 'marked done' : 'reopened'}` });
  }

  async function toggleChecklistItemCard(taskId: string, item: ChecklistItem) {
    const newDone = !item.is_done;
    setChecklistByTask((prev) => {
      const next = new Map(prev);
      const items = (next.get(taskId) ?? []).map((c) => (c.id === item.id ? { ...c, is_done: newDone } : c));
      next.set(taskId, items);
      return next;
    });
    await supabase.from('checklist_items').update({ is_done: newDone }).eq('id', item.id);
    const items = (checklistByTask.get(taskId) ?? []).map((c) => (c.id === item.id ? { ...c, is_done: newDone } : c));
    const progress = checklistProgress(items);
    if (progress !== null) {
      setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, progress } : t)));
      await supabase.from('tasks').update({ progress }).eq('id', taskId);
    }
  }

  if (sessionLoading) return null;
  if (!user) return <SignInScreen />;

  // the team tasks sheet as a table, the same look as the Hired tasks preview (its classes, in hired-tasks.css): a header, then a
  // heading and a bordered table for each person
  const dmy = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const exportTableContent = (
    <>
      <div className="ht-sheet-head">
        <div>
          <div className="ht-sheet-brand">FLOW 53</div>
          <div className="ht-sheet-sub">{hiredOnSheet.length > 0 ? 'Team and hired tasks' : 'Team tasks'}</div>
        </div>
        <div className="ht-sheet-date">{dmy(today)}</div>
      </div>
      {memberTaskCards.map((m) => (
        <div className="ht-sheet-person" key={m.profile.id}>
          <h3>{m.profile.full_name}{m.profile.role ? <small> · {m.profile.role}</small> : null}</h3>
          {m.personTasks.length === 0 ? (
            <p className="ht-none">All clear</p>
          ) : m.shown.length === 0 ? (
            <p className="ht-none">No tasks match the current filter</p>
          ) : (
            <table>
              <thead><tr><th>SL</th><th>Task</th><th>Project</th><th>Priority</th><th>Due</th></tr></thead>
              <tbody>
                {m.shown.map((task, i) => {
                  const checklist = checklistByTask.get(task.id) ?? [];
                  const isDone = task.status === 'done';
                  const prio = PRIORITY_EN[task.priority] ?? PRIORITY_EN.normal;
                  return (
                    <tr key={task.id}>
                      <td style={{ color: '#5B4FE8' }}>{i + 1}</td>
                      <td>
                        <b style={isDone ? { textDecoration: 'line-through', color: '#A3A3AE' } : undefined}>{isDone ? '✓ ' : ''}{task.title}</b>
                        {task.description && <div className="ht-sheet-desc"><RichText text={task.description} /></div>}
                        {checklist.map((item) => <div className="ht-sheet-step" key={item.id} style={item.is_done ? { textDecoration: 'line-through', color: '#A3A3AE' } : undefined}>{item.is_done ? '✓' : '○'} {item.label}</div>)}
                      </td>
                      <td>{task.projects?.name ?? '—'}</td>
                      <td>{prio.label}</td>
                      <td className="nowrap">{task.due_date ? dmy(task.due_date) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      ))}
      {hiredOnSheet.map((h) => (
        <div className="ht-sheet-person" key={h.person.id}>
          <h3>{h.person.full_name}<small> · Hired{h.person.note ? ` · ${h.person.note}` : ''}</small></h3>
          <table>
            <thead><tr><th>SL</th><th>Task</th><th>Project</th><th>Priority</th><th>Due</th></tr></thead>
            <tbody>
              {h.tasks.map((t, i) => (
                <tr key={t.id}>
                  <td style={{ color: '#5B4FE8' }}>{i + 1}</td>
                  <td>
                    <b>{t.title}</b>
                    {t.description && <div className="ht-sheet-desc">{t.description}</div>}
                    {t.checklist.map((c, k) => <div className="ht-sheet-step" key={k} style={c.done ? { textDecoration: 'line-through', color: '#A3A3AE' } : undefined}>{c.done ? '✓' : '○'} {c.label}</div>)}
                  </td>
                  <td>{projectOptions.find((p) => p.id === t.project_id)?.name ?? '—'}</td>
                  <td>{HIRED_PRIORITY[t.priority]}</td>
                  <td className="nowrap">{t.due_date ? dmy(t.due_date) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </>
  );

  // the weekly plan sheet, drawn once like the team tasks sheet: the hidden copy is captured, the preview window shows the same thing live.
  // Its children are the blocks a PDF page may end between (header, one block per day), each with 22px below it.
  const planSheetContent = (
    <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 22, paddingBottom: 12, borderBottom: '1px solid #E8E8EC' }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>FLOW 53</div>
          <div style={{ fontSize: 20, fontWeight: 800, marginTop: 6 }}>Weekly Plan</div>
        </div>
        <div style={{ fontSize: 13, color: '#6E6E7A', textAlign: 'right' }}>{formatWeekRange(weekDays[0], weekDays[6])}</div>
      </div>
      <table style={{ width: '100%', tableLayout: 'fixed', borderCollapse: 'collapse', border: '1px solid #E8E8EC' }}>
        <thead>
          <tr>
            {weekDays.map((d, i) => {
              const dateISO = isoDate(d);
              const n = planItems.filter((p) => p.plan_date === dateISO).length;
              return (
                <th key={dateISO} style={{ padding: '14px 12px', textAlign: 'left', verticalAlign: 'middle', border: '1px solid #E8E8EC', background: dateISO === today ? '#F1EFFF' : '#FAFAFB', fontWeight: 400 }}>
                  <div style={{ display: 'table', width: '100%' }}>
                    <div style={{ display: 'table-cell', verticalAlign: 'middle' }}>
                      <span style={{ fontSize: 10.5, fontWeight: 700, color: '#6E6E7A', letterSpacing: '0.04em' }}>{DAY_LABELS[i]}</span>{' '}
                      <span style={{ fontSize: 16, fontWeight: 800, color: '#14141A' }}>{d.getDate()}</span>
                    </div>
                    <div style={{ display: 'table-cell', verticalAlign: 'middle', textAlign: 'right', fontSize: 10.5, color: '#A3A3AE', whiteSpace: 'nowrap' }}>{n} {n === 1 ? 'plan' : 'plans'}</div>
                  </div>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          <tr>
            {weekDays.map((d) => {
              const dateISO = isoDate(d);
              const dayPlans = planItems.filter((p) => p.plan_date === dateISO);
              return (
                <td key={dateISO} style={{ padding: 10, verticalAlign: 'top', border: '1px solid #E8E8EC', background: dateISO === today ? '#F8F7FF' : '#ffffff', minHeight: 160 }}>
                  {dayPlans.length === 0 ? (
                    <div style={{ padding: '28px 0', textAlign: 'center', fontSize: 11.5, color: '#A3A3AE' }}>No plans</div>
                  ) : (
                    dayPlans.map((p, idx) => {
                      const checklist = planChecklistByPlan.get(p.id) ?? [];
                      const doneCount = checklist.filter((c) => c.is_done).length;
                      return (
                        <div key={p.id} style={{ marginBottom: 8, padding: '10px 10px', border: '1px solid #E8E8EC', borderRadius: 10, background: '#ffffff' }}>
                          <div style={{ display: 'table', width: '100%' }}>
                            <div style={{ display: 'table-cell', width: 26, verticalAlign: 'top', fontSize: 12, lineHeight: 1.35 }}>
                              <span style={{ display: 'inline-block', width: 20, lineHeight: 1.35, textAlign: 'left', color: '#6E6E7A', fontSize: 12, fontWeight: 500 }}>{idx + 1}.</span>
                            </div>
                            <div style={{ display: 'table-cell', verticalAlign: 'top', fontSize: 12, fontWeight: 500, lineHeight: 1.35, wordBreak: 'break-word' }}>{p.title}</div>
                          </div>
                          {p.details && <div style={{ fontSize: 10.5, color: '#3A3A44', marginTop: 6, lineHeight: 1.45, wordBreak: 'break-word' }}><RichText text={p.details} /></div>}
                          {checklist.length > 0 && (
                            <div style={{ marginTop: 8, paddingTop: 6, borderTop: '1px dashed #E8E8EC' }}>
                              <div style={{ fontSize: 10, color: '#6E6E7A', marginBottom: 3 }}>{doneCount}/{checklist.length} done</div>
                              {checklist.map((item) => (
                                <div key={item.id} style={{ fontSize: 10.5, padding: '2px 0', color: item.is_done ? '#A3A3AE' : '#14141A', textDecoration: item.is_done ? 'line-through' : 'none', wordBreak: 'break-word' }}>
                                  {item.is_done ? '☑' : '☐'} {item.label}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </td>
              );
            })}
          </tr>
        </tbody>
      </table>
    </>
  );

  // the team tasks sheet, drawn once: the hidden copy is captured as the picture / PDF, and the preview window shows the same thing live
  const exportDocContent = (
    <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18, paddingBottom: 12, borderBottom: '1px solid #E8E8EC' }}>
        <div style={{ fontSize: 14, fontWeight: 700 }}>FLOW 53</div>
        <div style={{ fontSize: 11, color: '#6E6E7A' }}>
          {new Date().toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        </div>
      </div>
      {memberTaskCards.map((m) => {
        return (
          <div key={m.profile.id} style={{ marginBottom: 22, padding: 18, border: '1px solid #E8E8EC', borderRadius: 16, background: '#ffffff' }}>
            {/* the name and the task count */}
            <div style={{ display: 'table', width: '100%', marginBottom: 14 }}>
              <div style={{ display: 'table-cell', verticalAlign: 'middle' }}>
                <div style={{ fontSize: 13.5, fontWeight: 800 }}>{m.profile.full_name}</div>
                <div style={{ fontSize: 11, color: '#6E6E7A', marginTop: 3 }}>
                  {m.activeCount === 0 ? 'No active To-Dos' : `${m.activeCount} active To-Do${m.activeCount > 1 ? 's' : ''}`}
                </div>
              </div>
            </div>
            {m.personTasks.length === 0 ? (
              <div style={{ fontSize: 12, color: '#A3A3AE' }}>All clear</div>
            ) : m.shown.length === 0 ? (
              <div style={{ fontSize: 12, color: '#A3A3AE' }}>No tasks match the current filter</div>
            ) : (
              m.shown.map((task) => {
                const checklist = checklistByTask.get(task.id) ?? [];
                const checkDone = checklist.filter((c) => c.is_done).length;
                const isDone = task.status === 'done';
                const prio = PRIORITY_EN[task.priority] ?? PRIORITY_EN.normal;
                const prioColor = task.priority === 'urgent' ? '#E5484D' : task.priority === 'high' ? '#F5A524' : task.priority === 'low' ? '#A3A3AE' : '#5B4FE8';
                const metaParts = [
                  task.projects?.name ?? null,
                  prio.label,
                  checklist.length > 0 ? `${checkDone}/${checklist.length}` : null,
                  task.due_date ? `Due ${task.due_date.slice(8, 10)}/${task.due_date.slice(5, 7)}/${task.due_date.slice(0, 4)}` : null,
                ].filter(Boolean);
                return (
                  <div key={task.id} style={{ marginTop: 10, padding: '12px 14px', border: '1px solid #E8E8EC', borderRadius: 12, background: '#ffffff' }}>
                    {/* plain text characters for the round check and the boxes: they sit on the text baseline in the PDF */}
                    <div style={{ fontSize: 12, fontWeight: 700, textDecoration: isDone ? 'line-through' : 'none', color: isDone ? '#A3A3AE' : '#14141A' }}>
                      <span style={{ color: isDone ? '#17A34A' : task.status === 'in_progress' ? '#5B4FE8' : '#C9C9D1', fontWeight: 400 }}>{isDone ? '●' : '○'}</span> {task.title}
                    </div>
                    <div style={{ fontSize: 11, color: '#6E6E7A', marginTop: 4, marginLeft: 17 }}>
                      {metaParts.map((part, i) => (
                        <span key={i}>
                          {i > 0 ? '   ·   ' : ''}
                          {part === prio.label ? <span style={{ color: prioColor }}>● <span style={{ color: '#6E6E7A' }}>{part}</span></span> : part}
                        </span>
                      ))}
                    </div>
                    {task.description && (
                      <div style={{ fontSize: 11, color: isDone ? '#A3A3AE' : '#3A3A44', marginTop: 5, marginLeft: 17 }}><RichText text={task.description} /></div>
                    )}
                    {checklist.length > 0 && (
                      <div style={{ marginLeft: 17, marginTop: 8, paddingLeft: 12, borderLeft: '1.5px solid #E8E8EC' }}>
                        {checklist.map((item) => (
                          <div
                            key={item.id}
                            style={{ fontSize: 11.5, padding: '3px 0', color: item.is_done ? '#A3A3AE' : '#14141A', textDecoration: item.is_done ? 'line-through' : 'none' }}
                          >
                            {item.is_done ? '☑' : '☐'} {item.label}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        );
      })}
      {hiredOnSheet.map((h) => (
        <div key={h.person.id} style={{ marginBottom: 22, padding: 18, border: '1px solid #E8E8EC', borderRadius: 16, background: '#ffffff' }}>
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 13.5, fontWeight: 800 }}>{h.person.full_name} <span style={{ fontSize: 10, fontWeight: 700, color: '#6E6E7A', border: '1px solid #E8E8EC', borderRadius: 6, padding: '1px 6px', marginLeft: 4 }}>HIRED</span></div>
            <div style={{ fontSize: 11, color: '#6E6E7A', marginTop: 3 }}>{h.person.note ? `${h.person.note} · ` : ''}{h.tasks.length} open task{h.tasks.length > 1 ? 's' : ''}</div>
          </div>
          {h.tasks.map((t) => {
            const metaParts = [
              projectOptions.find((p) => p.id === t.project_id)?.name ?? null,
              HIRED_PRIORITY[t.priority],
              t.checklist.length > 0 ? `${t.checklist.filter((c) => c.done).length}/${t.checklist.length}` : null,
              t.due_date ? `Due ${t.due_date.slice(8, 10)}/${t.due_date.slice(5, 7)}/${t.due_date.slice(0, 4)}` : null,
            ].filter(Boolean);
            return (
              <div key={t.id} style={{ marginTop: 10, padding: '12px 14px', border: '1px solid #E8E8EC', borderRadius: 12, background: '#ffffff' }}>
                <div style={{ fontSize: 12, fontWeight: 700 }}><span style={{ color: '#C9C9D1', fontWeight: 400 }}>○</span> {t.title}</div>
                <div style={{ fontSize: 11, color: '#6E6E7A', marginTop: 4, marginLeft: 17 }}>{metaParts.join('   ·   ')}</div>
                {t.description && <div style={{ fontSize: 11, color: '#3A3A44', marginTop: 5, marginLeft: 17 }}>{t.description}</div>}
                {t.checklist.length > 0 && (
                  <div style={{ marginLeft: 17, marginTop: 8, paddingLeft: 12, borderLeft: '1.5px solid #E8E8EC' }}>
                    {t.checklist.map((c, k) => (
                      <div key={k} style={{ fontSize: 11.5, padding: '3px 0', color: c.done ? '#A3A3AE' : '#14141A', textDecoration: c.done ? 'line-through' : 'none' }}>{c.done ? '☑' : '☐'} {c.label}</div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </>
  );

  // the view switch and the My tasks / Team tasks switch, in one card
  const viewCard = (
    <div className="view-cards">
      <div className="view-card">
      <nav className="main-tabs" aria-label="View">
        <button className={`main-tab${mainTab === 'list' ? ' active' : ''}`} onClick={() => setMainTab('list')}>
          <Icon name="list" size={14} /> List
        </button>
        <button className={`main-tab${mainTab === 'weekly-tasks' ? ' active' : ''}`} onClick={() => setMainTab('weekly-tasks')}>
          <Icon name="calendar" size={14} /> Weekly Tasks
        </button>
        <button className={`main-tab${mainTab === 'weekly-plan' ? ' active' : ''}`} onClick={() => setMainTab('weekly-plan')}>
          <Icon name="calendar" size={14} /> Weekly Plan
        </button>
      </nav>
      </div>
      {mainTab === 'weekly-tasks' && (
        <div className="view-card week-card">
          <div className="week-nav week-nav-inline">
            <button className="week-nav-btn" onClick={() => setWeekOffset((w) => w - 1)} aria-label="আগের সপ্তাহ">
              <Icon name="chevron-left" size={16} />
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setWeekOffset(0)}>এই সপ্তাহ</button>
            <span className="week-range">{formatWeekRange(weekDays[0], weekDays[6])}</span>
            <button className="week-nav-btn" onClick={() => setWeekOffset((w) => w + 1)} aria-label="পরের সপ্তাহ">
              <Icon name="chevron-right" size={16} />
            </button>
          </div>
        </div>
      )}
      {mainTab === 'weekly-tasks' && (
        <div className="view-card view-card-right">
          <div className="scope-toggle">
            <button className={`scope-btn${weeklyScope === 'mine' ? ' active' : ''}`} onClick={() => setWeeklyScope('mine')}>
              <Icon name="user" size={13} /> My tasks
            </button>
            <button className={`scope-btn${weeklyScope === 'team' ? ' active' : ''}`} onClick={() => setWeeklyScope('team')}>
              <Icon name="users2" size={13} /> Team tasks
            </button>
          </div>
        </div>
      )}
      {mainTab === 'list' && (
      <div className="view-card view-card-right">
        <div className="scope-toggle">
            <button className={`scope-btn${listScope === 'mine' ? ' active' : ''}`} onClick={() => setListScope('mine')}>
              <Icon name="user" size={13} /> My tasks
            </button>
            <button className={`scope-btn${listScope === 'team' ? ' active' : ''}`} onClick={() => setListScope('team')}>
              <Icon name="users2" size={13} /> Team tasks
            </button>
            {profile?.is_admin && (
              <button className={`scope-btn${listScope === 'hired' ? ' active' : ''}`} onClick={() => setListScope('hired')}>
                <Icon name="user" size={13} /> Hired tasks
              </button>
            )}
          </div>
      </div>
    )}
    {mainTab === 'list' && listScope === 'team' && (
      <div className="view-card view-card-actions">
            <div className="scope-actions">
                    <button className="btn btn-ghost btn-sm" onClick={openSharePreview} disabled={memberTaskCards.length === 0}>
                      <Icon name="eye" size={13} /> Preview
                    </button>
                    <button className="btn btn-ghost btn-sm" onClick={handleExportTeamTasksPdf} disabled={exportingPdf || memberTaskCards.length === 0}>
                      <Icon name="export" size={13} /> {exportingPdf ? 'এক্সপোর্ট হচ্ছে…' : 'Export PDF'}
                    </button>
                    <button className="btn btn-ghost btn-sm" style={{ color: '#25D366' }} onClick={handleShareTeamTasksWhatsApp} disabled={sharingPdf || memberTaskCards.length === 0}>
                      <Icon name="whatsapp" size={13} color="#25D366" /> {sharingPdf ? 'শেয়ার হচ্ছে…' : 'Share to WhatsApp'}
                    </button>
                  </div>
      </div>
    )}
    </div>
  );

  return (
    <>
      <main className="content">
            <div className="page-header-row">
              <div>
                <h1 className="page-title">Task List</h1>
                <p className="page-sub">সব অ্যাক্টিভ প্রজেক্টের প্রতিটি টাস্ক এখান থেকে পরিচালনা ও গুছিয়ে রাখুন।</p>
              </div>
              <div className="header-actions">
                <button className="btn btn-ghost btn-sm" onClick={handleReload} disabled={reloading}>
                  <Icon name="reload" size={13} /> {reloading ? 'রিলোড হচ্ছে…' : 'রিলোড'}
                </button>
                <Link className="btn btn-ghost btn-sm" href="/board"><Icon name="layers" size={13} /> বোর্ড ভিউ</Link>
                {!(mainTab === 'list' && listScope === 'hired') && <button className="btn btn-ghost btn-sm" onClick={() => setShowImport(true)} title="Paste tasks written by ChatGPT or Claude"><Icon name="import" size={13} /> Import from AI</button>}
                <button className="btn btn-ghost btn-sm" disabled title="শীঘ্রই আসছে"><Icon name="export" size={13} /> এক্সপোর্ট</button>
                <button className="btn btn-ghost btn-sm" disabled title="শীঘ্রই আসছে"><Icon name="bookmark" size={13} /> Saved Views</button>
                {!(mainTab === 'list' && listScope === 'hired') && (
                  <button className="btn btn-accent" onClick={() => openCreateTask()}>
                    <Icon name="plus" /> টাস্ক তৈরি
                  </button>
                )}
              </div>
            </div>

            {mainTab !== 'list' && viewCard}

            {error && (
              <div style={{ marginBottom: 16, padding: '12px 16px', borderRadius: 'var(--radius-md)', background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: 13 }}>
                {error}
              </div>
            )}

            {mainTab === 'list' && listScope === 'hired' && profile?.is_admin && <HiredTasks projects={projectOptions} userId={user?.id ?? null} onBack={() => setListScope('team')} />}

            {mainTab === 'list' && listScope !== 'hired' && (
            <>
            {/* KPI summary */}
            <div className="kpi-grid">
              <div className="kpi-card"><div className="kpi-top"><div className="kpi-icon"><Icon name="list" /></div></div><div className="kpi-value tabular" style={{ color: 'var(--accent)' }}>{loading ? '—' : kpis.total}</div><div className="kpi-label">Total Tasks</div><div className="kpi-deco"><Icon name="list" size={56} /></div></div>
              <div className="kpi-card"><div className="kpi-top"><div className="kpi-icon"><Icon name="check" /></div></div><div className="kpi-value tabular" style={{ color: 'var(--accent)' }}>{loading ? '—' : kpis.mine}</div><div className="kpi-label">My Tasks</div><div className="kpi-deco"><Icon name="check" size={56} /></div></div>
              <div className="kpi-card"><div className="kpi-top"><div className="kpi-icon" style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}><Icon name="clock" /></div></div><div className="kpi-value tabular" style={{ color: 'var(--warning)' }}>{loading ? '—' : kpis.dueToday}</div><div className="kpi-label">Due Today</div><div className="kpi-deco" style={{ color: 'var(--warning)' }}><Icon name="clock" size={56} /></div></div>
              <div className="kpi-card"><div className="kpi-top"><div className="kpi-icon" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}><Icon name="alert" /></div></div><div className="kpi-value tabular" style={{ color: 'var(--danger)' }}>{loading ? '—' : kpis.overdue}</div><div className="kpi-label">Overdue</div><div className="kpi-deco" style={{ color: 'var(--danger)' }}><Icon name="alert" size={56} /></div></div>
              <div className="kpi-card"><div className="kpi-top"><div className="kpi-icon"><Icon name="eye" /></div></div><div className="kpi-value tabular" style={{ color: 'var(--accent)' }}>{loading ? '—' : kpis.review}</div><div className="kpi-label">Waiting for Review</div><div className="kpi-deco"><Icon name="eye" size={56} /></div></div>
              <div className="kpi-card"><div className="kpi-top"><div className="kpi-icon" style={{ background: 'var(--positive-soft)', color: 'var(--positive)' }}><Icon name="check-circle" /></div></div><div className="kpi-value tabular" style={{ color: 'var(--positive)' }}>{loading ? '—' : kpis.completedThisWeek}</div><div className="kpi-label">Completed This Week</div><div className="kpi-deco" style={{ color: 'var(--positive)' }}><Icon name="check-circle" size={56} /></div></div>
            </div>

            {/* smart views */}
            <nav className="views-row" aria-label="Smart Views">
              {SMART_VIEWS.map((v) => (
                <button key={v.key} className={`view-pill${activeView === v.key ? ' active' : ''}`} onClick={() => setActiveView(v.key)}>
                  {v.label}
                </button>
              ))}
              <div className="view-sep"></div>
              <button className={`view-pill${activeView === 'favorites' ? ' active' : ''}`} onClick={() => setActiveView('favorites')}>
                ★ Favorites
              </button>
            </nav>

            {/* toolbar */}
            <div className="toolbar">
              <div className="toolbar-search">
                <Icon name="search" size={13} />
                <input type="text" placeholder="টাস্ক খুঁজুন..." value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <label className={`filter-chip${assignedDateFilter ? ' applied' : ''}`} title="যেদিনের টাস্ক হিসেবে অ্যাসাইন করা হয়েছে">
                <Icon name="calendar" size={12} /> Assigned
                <input
                  type="date"
                  value={assignedDateFilter}
                  onChange={(e) => setAssignedDateFilter(e.target.value)}
                  style={{ border: 'none', background: 'transparent', font: 'inherit', color: 'inherit', padding: 0, outline: 'none', width: 108 }}
                />
                {assignedDateFilter && (
                  <button
                    type="button"
                    aria-label="অ্যাসাইনড-ডেট ফিল্টার সরান"
                    onClick={(e) => { e.preventDefault(); setAssignedDateFilter(''); }}
                    style={{ display: 'flex', background: 'none', border: 'none', padding: 0, color: 'inherit' }}
                  >
                    <Icon name="close" size={10} />
                  </button>
                )}
              </label>
              <button className={`filter-chip${assignedDateFilter === todayISO() ? ' applied' : ''}`} onClick={() => setAssignedDateFilter(todayISO())}>Today</button>
              <label className={`filter-chip${dueDateFilter ? ' applied' : ''}`} title="ডেডলাইন অনুযায়ী ফিল্টার">
                <Icon name="calendar" size={12} /> Due
                <input
                  type="date"
                  value={dueDateFilter}
                  onChange={(e) => setDueDateFilter(e.target.value)}
                  style={{ border: 'none', background: 'transparent', font: 'inherit', color: 'inherit', padding: 0, outline: 'none', width: 108 }}
                />
                {dueDateFilter && (
                  <button
                    type="button"
                    aria-label="ডিউ-ডেট ফিল্টার সরান"
                    onClick={(e) => { e.preventDefault(); setDueDateFilter(''); }}
                    style={{ display: 'flex', background: 'none', border: 'none', padding: 0, color: 'inherit' }}
                  >
                    <Icon name="close" size={10} />
                  </button>
                )}
              </label>
              <div className="tf-wrap">
                <button
                  type="button"
                  className={`filter-chip tf-btn${advOpen || filterMenuOpen ? ' applied' : ''}`}
                  aria-label="Filters"
                  aria-expanded={filterMenuOpen}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    setFilterMenuPos({ top: r.bottom + 8, left: Math.max(12, Math.min(r.right - 240, window.innerWidth - 252)) });
                    setFilterMenuOpen((o) => !o);
                  }}
                >
                  <Icon name="sliders" size={15} />
                </button>
                {filterMenuOpen && (
                  <>
                    <div className="tf-backdrop" onClick={() => setFilterMenuOpen(false)} />
                    <div className="tf-menu" role="menu" style={filterMenuPos ?? undefined}>
                      <button type="button" role="menuitem" className="tf-item" onClick={() => { setAdvOpen((o) => !o); setFilterMenuOpen(false); }}>
                        <Icon name="sliders" size={14} /> {advOpen ? 'Hide advanced filters' : 'Advanced filters'}
                      </button>
                      <button type="button" role="menuitem" className="tf-item" disabled title="শীঘ্রই আসছে"><Icon name="filter" size={14} /> Quick filter <em>soon</em></button>
                      <button type="button" role="menuitem" className="tf-item" disabled title="শীঘ্রই আসছে"><Icon name="sort" size={14} /> Sort <em>soon</em></button>
                      <button type="button" role="menuitem" className="tf-item" disabled title="শীঘ্রই আসছে"><Icon name="layers" size={14} /> Group by <em>soon</em></button>
                      <div className="tf-sep" />
                      <button
                        type="button"
                        role="menuitem"
                        className="tf-item danger"
                        onClick={() => {
                          setSearch('');
                          setActiveView('all');
                          setDueDateFilter('');
                          setAssignedDateFilter('');
                          setFilterMenuOpen(false);
                        }}
                      >
                        <Icon name="close" size={14} /> Clear filters
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* advanced filters (placeholder — schema-তে labels/sprint নেই) */}
            <div className={`adv-panel${advOpen ? ' open' : ''}`}>
              <div className="adv-grid">
                {['Project', 'Assignee', 'Priority', 'Status', 'Workflow Stage', 'Sprint', 'Labels', 'Due Date', 'Created By', 'Client', 'Estimated Time', 'Review Status', 'Blocked', 'Recently Updated'].map((label) => (
                  <button key={label} className="adv-chip" disabled title="শীঘ্রই আসছে">{label}</button>
                ))}
              </div>
            </div>

            {viewCard}

            {/* per-person card list */}
            {loading ? (
              <div className="table-scroll">
                <div style={{ padding: 40, textAlign: 'center', fontSize: 13, color: 'var(--ink-faint)' }}>লোড হচ্ছে…</div>
              </div>
            ) : memberTaskCards.length === 0 ? (
              <div className="empty-state show">
                <div className="empty-icon"><Icon name="search" /></div>
                <div className="empty-title">কোনো টাস্ক পাওয়া যায়নি</div>
                <div className="empty-sub">এই ভিউতে এখনো কোনো টাস্ক যোগ হয়নি, অথবা আপনার ফিল্টারে কোনো ফলাফল মিলছে না।</div>
                <button className="btn btn-accent btn-sm" onClick={() => openCreateTask()}>
                  <Icon name="plus" size={13} /> প্রথম টাস্ক তৈরি করুন
                </button>
              </div>
            ) : (
              <div className="person-card-grid">
                {memberTaskCards.map((m) => (
                  <div className="person-card" key={m.profile.id}>
                    <div className="person-card-head">
                      <Avatar person={m.profile} size={34} />
                      <div className="person-card-name-wrap">
                        <div className="person-card-name">{m.profile.full_name}</div>
                        <div className="person-card-sub">{m.activeCount === 0 ? 'No active To-Dos' : `${m.activeCount} active To-Do${m.activeCount > 1 ? 's' : ''}`}</div>
                      </div>
                      <span className="person-card-count tabular">{m.activeCount}</span>
                      <button
                        type="button"
                        className="person-card-assign"
                        onClick={() => openCreateTask(m.profile.id)}
                        title={`Assign a task to ${m.profile.full_name}`}
                        aria-label={`Assign a task to ${m.profile.full_name}`}
                      >
                        <Icon name="plus" size={14} />
                      </button>
                    </div>

                    {m.personTasks.length > 0 && (
                      <div className={`person-progress-wrap seg ${m.avgProgress <= 33 ? 'lvl-low' : m.avgProgress <= 66 ? 'lvl-mid' : m.avgProgress < 80 ? 'lvl-good' : 'lvl-high'}`}>
                        <div className="sg-top">
                          <div className="sg-pct tabular">{m.avgProgress}<small>%</small></div>
                          <div className="sg-text">
                            <span className="person-progress-label">Overall progress</span>
                            <span className="pp-count tabular">{m.personTasks.filter((t) => t.status === 'done').length} of {m.personTasks.length} tasks done</span>
                          </div>
                        </div>
                        <div className="sg-bar" role="img" aria-label={`Overall progress ${m.avgProgress}%`}>
                          {Array.from({ length: 10 }, (_, i) => (
                            <i key={i} className={i < Math.round(m.avgProgress / 10) ? (m.avgProgress === 100 ? 'on full' : 'on') : ''} />
                          ))}
                        </div>
                      </div>
                    )}

                    {m.personTasks.length === 0 ? (
                      <div className="person-card-empty">
                        <div className="person-card-empty-icon"><Icon name="check" size={16} /></div>
                        <div className="person-card-empty-title">All clear</div>
                      </div>
                    ) : m.shown.length === 0 ? (
                      <p style={{ fontSize: 12, color: 'var(--ink-faint)', padding: '8px 2px' }}>এই ফিল্টারে কিছু নেই।</p>
                    ) : (
                      <div className="person-task-list">
                        {m.shown.map((task) => {
                          const checklist = checklistByTask.get(task.id) ?? [];
                          const doneCount = checklist.filter((c) => c.is_done).length;
                          const isDone = task.status === 'done';
                          const prio = PRIORITY_EN[task.priority] ?? PRIORITY_EN.normal;
                          return (
                            <div className="person-task-item" key={task.id}>
                              <div className="ptk">
                                {profile?.is_admin ? (
                                  <button type="button" className={`ptk-check ptk-check-btn${isDone ? ' done' : task.status === 'in_progress' ? ' doing' : ''}${!isDone && checklist.length > 0 && doneCount === checklist.length ? ' ready' : ''}`} onClick={() => void toggleTaskDone(task)} aria-pressed={isDone} aria-label={isDone ? `Reopen ${task.title}` : `Mark ${task.title} as done`} title={isDone ? 'Reopen this task' : 'Mark as done'}>
                                    <Icon name="tick" size={11} color={isDone ? '#fff' : 'currentColor'} />
                                  </button>
                                ) : (
                                  <span className={`ptk-check${isDone ? ' done' : task.status === 'in_progress' ? ' doing' : ''}`} aria-hidden="true">
                                    {isDone && <Icon name="tick" size={11} color="#fff" />}
                                  </span>
                                )}
                                <div className="ptk-body">
                                  <div className="ptk-top">
                                    <div className={`ptk-title${isDone ? ' done' : ''}`}>{task.title}</div>
                                    <button className="person-task-action" onClick={() => openEditTask(task)} aria-label="এডিট করুন">
                                      <Icon name="edit" size={13} />
                                    </button>
                                    <button className="person-task-action danger" onClick={() => handleDeleteSingleTask(task.id)} aria-label="ডিলিট করুন">
                                      <Icon name="trash" size={13} />
                                    </button>
                                  </div>
                                  <div className="ptk-meta">
                                    {task.projects?.name && <b className="ptk-project">{task.projects.name}</b>}
                                    <span className={`ptk-prio ${prio.cls}`}><i />{prio.label}</span>
                                    {checklist.length > 0 && (
                                      <span className="ptk-count tabular"><Icon name="checklist" size={13} />{doneCount}/{checklist.length}</span>
                                    )}
                                    {task.estimated_hours ? <span className="ptk-count tabular">{task.estimated_hours}h</span> : null}
                                    {task.due_date && <span className="ptk-due tabular">Due {task.due_date.slice(8, 10)}/{task.due_date.slice(5, 7)}/{task.due_date.slice(0, 4)}</span>}
                                    {profile?.is_admin && !isDone && checklist.length > 0 && doneCount === checklist.length && <span className="ptk-ready">All ticked · mark it done</span>}
                                  </div>
                                  {task.description && <RichText text={task.description} className="person-task-desc" />}
                                  {checklist.length > 0 && (
                                    <div className="ptk-checklist">
                                      {checklist.map((item) => (
                                        <button key={item.id} className={`ptk-item${item.is_done ? ' done' : ''}`} onClick={() => toggleChecklistItemCard(task.id, item)}>
                                          <span className="icb">{item.is_done && <Icon name="tick" size={9} color="#fff" />}</span>
                                          {item.label}
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* PDF এক্সপোর্টের জন্য হিডেন প্রিন্ট-স্টাইল ডকুমেন্ট — স্ক্রিনে দেখা যায় না
                (viewport-এর বাইরে বসানো), শুধু html2canvas দিয়ে ক্যাপচার করার জন্য।
                থিম (dark mode) নির্বিশেষে সবসময় লাইট/হার্ডকোডেড রঙে রেন্ডার হয়। */}
            <div
              ref={teamExportRef}
              className={shareLayout === 'table' ? 'ht-sheet' : undefined}
              style={{ position: 'fixed', top: 0, left: -99999, width: shareLayout === 'table' ? 794 : 600, maxWidth: 'none', background: '#ffffff', padding: 18, boxSizing: 'content-box', fontFamily: SHEET_FONT, color: '#14141A' }}
            >
              {shareLayout === 'table' ? exportTableContent : exportDocContent}
            </div>

            {sharePreviewOpen && (
              <div className="sp-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) closeSharePreview(); }}>
                <div className="sp-box" style={{ maxWidth: 836 }} role="dialog" aria-modal="true" aria-label="Share preview">
                  <div className="sp-head">
                    <div className="sp-head-text">
                      <div className="sp-title">Share preview</div>
                      <div className="sp-sub">Sharing sends this sheet as a PDF</div>
                    </div>
                    <button type="button" className="sp-close" onClick={closeSharePreview} aria-label="Close"><Icon name="close" size={16} /></button>
                  </div>
                  <div className="sp-layout-row">
                  {hiredData && (
                    <div className="sp-layout" role="group" aria-label="Who is on the sheet">
                      <button type="button" className={shareScope === 'team' ? 'active' : ''} onClick={() => changeShareScope('team')}>Team only</button>
                      <button type="button" className={shareScope === 'both' ? 'active' : ''} onClick={() => changeShareScope('both')}>Team + Hired</button>
                    </div>
                  )}
                  <div className="sp-layout" role="group" aria-label="Preview style">
                    <button type="button" className={shareLayout === 'cards' ? 'active' : ''} onClick={() => changeShareLayout('cards')}>Cards</button>
                    <button type="button" className={shareLayout === 'table' ? 'active' : ''} onClick={() => changeShareLayout('table')}>Table</button>
                  </div>
                  </div>
                  <div className="sp-body">
                    <div className={`sp-sheet${shareLayout === 'table' ? ' ht-sheet' : ''}`} style={shareLayout === 'table' ? { fontFamily: SHEET_FONT, width: 794, maxWidth: 'none', padding: 18 } : { fontFamily: SHEET_FONT, width: '100%', maxWidth: 'none' }}>
                      {shareLayout === 'table' ? exportTableContent : exportDocContent}
                    </div>
                  </div>
                  <div className="sp-foot">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={handleExportTeamTasksPdf} disabled={exportingPdf}>
                      <Icon name="export" size={13} /> {exportingPdf ? 'এক্সপোর্ট হচ্ছে…' : 'Download PDF'}
                    </button>
                    <button type="button" className="btn btn-accent btn-sm" onClick={handleShareTeamTasksWhatsApp} disabled={sharingPdf || sharePreparing}>
                      <Icon name="whatsapp" size={13} color="#fff" /> {sharePreparing ? 'Preparing PDF…' : sharingPdf ? 'শেয়ার হচ্ছে…' : 'Share PDF'}
                    </button>
                  </div>
                </div>
              </div>
            )}
            </>
            )}

            {mainTab === 'weekly-tasks' && (
              <div>
                <div className="week-grid">
                  {weekDays.map((d, i) => {
                    const dateISO = isoDate(d);
                    const dayTasks = (tasksByDate.get(dateISO) ?? []).filter((t) => t.status !== 'done');
                    const isToday = dateISO === today;
                    return (
                      <div className={`week-day-col${isToday ? ' is-today' : ''}`} key={dateISO}>
                        <div className="week-day-head">
                          <span className="week-day-label">{DAY_LABELS[i]}</span>
                          <span className="week-day-num">{d.getDate()}</span>
                          <span className="week-day-count tabular">{dayTasks.length} tasks</span>
                        </div>
                        <div className="week-day-body">
                          {dayTasks.length === 0 ? (
                            <div className="week-empty">No tasks planned</div>
                          ) : (
                            dayTasks.map((t) => {
                              const priority = PRIORITY_META[t.priority];
                              return (
                                <button className="week-task-card" key={t.id} onClick={() => openTaskFromWeek(t.id)}>
                                  <span className="week-task-title">{t.title}</span>
                                  {t.profiles && <Avatar person={t.profiles} size={18} />}
                                  <span className={`priority-pill ${priority.cls}`} style={{ fontSize: 9.5, padding: '1px 6px' }}>{priority.label}</span>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {noDueDateCount > 0 && (
                  <div className="week-footnote">
                    <Icon name="calendar" size={13} /> {noDueDateCount} task{noDueDateCount > 1 ? 's' : ''} {noDueDateCount > 1 ? 'have' : 'has'} no due date and appear in List view.
                  </div>
                )}
              </div>
            )}

            {mainTab === 'weekly-plan' && planPreviewOpen && (
              <>
                {/* hidden light copy that is captured as the picture / PDF (never follows the dark theme) */}
                <div ref={planExportRef} style={{ position: 'fixed', top: 0, left: -99999, width: 1100, background: '#ffffff', padding: 32, fontFamily: SHEET_FONT, color: '#14141A' }}>
                  {planSheetContent}
                </div>
                <div className="sp-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) setPlanPreviewOpen(false); }}>
                  <div className="sp-box" style={{ maxWidth: 1240 }} role="dialog" aria-modal="true" aria-label="Weekly plan preview">
                    <div className="sp-head">
                      <div className="sp-head-text">
                        <div className="sp-title">Weekly plan preview</div>
                        <div className="sp-sub">Share it as a PDF or a picture</div>
                      </div>
                      <button type="button" className="sp-close" onClick={() => setPlanPreviewOpen(false)} aria-label="Close"><Icon name="close" size={16} /></button>
                    </div>
                    <div className="sp-body">
                      <div className="sp-sheet" style={{ fontFamily: SHEET_FONT, width: 1100, maxWidth: 'none', margin: '0 auto' }}>{planSheetContent}</div>
                    </div>
                    {planNote && <div className="sp-note">{planNote}</div>}
                    <div className="sp-foot">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handlePlanFile('pdf')} disabled={!!planBusy}>
                        <Icon name="export" size={13} /> {planBusy === 'pdf' ? 'Saving…' : 'Download PDF'}
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handlePlanFile('image')} disabled={!!planBusy}>
                        <Icon name="image" size={13} /> {planBusy === 'image' ? 'Saving…' : 'Download image'}
                      </button>
                      <button type="button" className="btn btn-accent btn-sm" onClick={() => void handlePlanShare()} disabled={!!planBusy || planPreparing}>
                        <Icon name="whatsapp" size={13} color="#fff" /> {planPreparing ? 'Preparing…' : planBusy === 'share' ? 'Sharing…' : 'Share'}
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}

            {mainTab === 'weekly-plan' && (
              <div>
                <div className="page-header-row" style={{ marginBottom: 18 }}>
                  <div>
                    <h1 className="page-title" style={{ fontSize: 20 }}>Weekly Plan</h1>
                    <p className="page-sub">টিমের শেয়ার্ড ফোকাস আর এই সপ্তাহের অ্যাক্টিভিটি।</p>
                  </div>
                  <div className="header-actions">
                    <button className="btn btn-ghost" onClick={openPlanPreview}>
                      <Icon name="eye" /> Preview
                    </button>
                    <button className="btn btn-accent" onClick={() => openAddPlanModal(weekStartISO)}>
                      <Icon name="plus" /> Add plan item
                    </button>
                  </div>
                </div>

                <div className="week-nav">
                  <button className="week-nav-btn" onClick={() => setWeekOffset((w) => w - 1)} aria-label="আগের সপ্তাহ">
                    <Icon name="chevron-left" size={16} />
                  </button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setWeekOffset(0)}>এই সপ্তাহ</button>
                  <span className="week-range">{formatWeekRange(weekDays[0], weekDays[6])}</span>
                  <button className="week-nav-btn" onClick={() => setWeekOffset((w) => w + 1)} aria-label="পরের সপ্তাহ">
                    <Icon name="chevron-right" size={16} />
                  </button>
                </div>

                <div className="week-grid">
                  {weekDays.map((d, i) => {
                    const dateISO = isoDate(d);
                    const dayPlans = planItems.filter((p) => p.plan_date === dateISO);
                    const isToday = dateISO === today;
                    const isAdding = addingPlanDate === dateISO;
                    return (
                      <div className={`week-day-col${isToday ? ' is-today' : ''}`} key={dateISO}>
                        <div className="week-day-head">
                          <span className="week-day-label">{DAY_LABELS[i]}</span>
                          <span className="week-day-num">{d.getDate()}</span>
                          <span className="week-day-count tabular">{dayPlans.length} plans</span>
                        </div>
                        <div className="week-day-body">
                          {planLoading ? (
                            <div className="week-empty">লোড হচ্ছে…</div>
                          ) : dayPlans.length === 0 && !isAdding ? (
                            <div className="week-empty">No plans yet</div>
                          ) : (
                            dayPlans.map((p, idx) => {
                              const checklist = planChecklistByPlan.get(p.id) ?? [];
                              const doneCount = checklist.filter((c) => c.is_done).length;
                              return (
                                <div className="plan-item" key={p.id}>
                                  <span className="plan-item-badge tabular">{idx + 1}.</span>
                                  <div className="plan-item-body">
                                    <span className="plan-item-title">{p.title}</span>
                                    {p.details && <span className="plan-item-details"><RichText text={p.details} /></span>}
                                    {checklist.length > 0 && (
                                      <>
                                        <span className="plan-item-checklist-count tabular">{doneCount}/{checklist.length} done</span>
                                        <div className="plan-item-checklist">
                                          {checklist.map((item) => (
                                            <button key={item.id} className={`person-checklist-item${item.is_done ? ' done' : ''}`} onClick={() => togglePlanChecklistItem(p.id, item)}>
                                              <span className="icb">{item.is_done && <Icon name="tick" size={7} color="#fff" />}</span>
                                              {item.label}
                                            </button>
                                          ))}
                                        </div>
                                      </>
                                    )}
                                  </div>
                                  <div className="plan-item-actions">
                                    <button className="plan-item-edit" onClick={() => openEditPlanModal(p)} aria-label="এডিট করুন">
                                      <Icon name="edit" size={12} />
                                    </button>
                                    <button className="plan-item-delete" onClick={() => handleDeletePlanItem(p.id)} aria-label="মুছুন">
                                      <Icon name="trash" size={12} />
                                    </button>
                                  </div>
                                </div>
                              );
                            })
                          )}

                          {isAdding ? (
                            <div className="plan-add-input-row">
                              <input
                                className="field-input"
                                style={{ marginBottom: 0 }}
                                autoFocus
                                value={planDraft}
                                onChange={(e) => setPlanDraft(e.target.value)}
                                placeholder="প্ল্যান লিখুন..."
                                onKeyDown={async (e) => {
                                  if (e.key === 'Enter') {
                                    await handleAddPlanItem(dateISO, planDraft);
                                    setPlanDraft('');
                                    setAddingPlanDate(null);
                                  } else if (e.key === 'Escape') {
                                    setAddingPlanDate(null);
                                    setPlanDraft('');
                                  }
                                }}
                                onBlur={() => {
                                  if (!planDraft.trim()) setAddingPlanDate(null);
                                }}
                              />
                            </div>
                          ) : (
                            <button className="plan-add-btn" onClick={() => { setAddingPlanDate(dateISO); setPlanDraft(''); }} disabled={planSaving}>
                              <Icon name="plus" size={12} /> Add
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </main>
      {/* create task modal */}
      {showImport && (
        <div className="is-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !importing) closeImport(); }}>
          <div className="is-box" role="dialog" aria-modal="true" aria-label="Import tasks from AI">
            <div className="is-head">
              <span className="is-head-icon"><Icon name="spark" size={20} /></span>
              <div className="is-head-text">
                <div className="is-title">Import tasks from AI</div>
                <div className="is-sub">Paste what ChatGPT or Claude wrote. We sort the tasks by member and project for you.</div>
              </div>
              <button type="button" className="is-close" onClick={closeImport} disabled={importing} aria-label="Close"><Icon name="close" size={16} /></button>
            </div>

            <div className="is-main">
              <div className="is-left">
                <div className="is-step">
                  <div className="is-step-head"><span className="is-step-no">1</span><label className="is-label" htmlFor="is-project">Default project</label></div>
                  <select id="is-project" className="is-select" value={importProjectId} onChange={(e) => setImportProjectId(e.target.value)}>
                    <option value="">No project</option>
                    {projectOptions.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                  <div className="is-hint">For tasks with no project of their own. You can change it per task, or write a &ldquo;Project:&rdquo; line in the text.</div>
                </div>

                <div className="is-step is-step-grow">
                  <div className="is-step-head">
                    <span className="is-step-no">2</span>
                    <label className="is-label" htmlFor="is-text">Paste the text</label>
                    <button type="button" className={`is-copy${importPromptCopied ? ' done' : ''}`} onClick={copyImportPrompt}>
                      <Icon name={importPromptCopied ? 'tick' : 'copy'} size={13} />
                      {importPromptCopied ? 'Prompt copied' : 'Copy prompt'}
                    </button>
                  </div>
                  <textarea
                    id="is-text"
                    className="is-text"
                    value={importText}
                    onChange={(e) => { setImportText(e.target.value); setImportMemberFor({}); setImportSkip({}); setImportProjectFor({}); }}
                    placeholder={'Member Name: Kawsar Habib\nTask Title: Design the hero section\nDescription: Make the hero for the new landing page.\nTo-do:\n- Wireframe the layout\n- Pick the images'}
                  />
                </div>
              </div>

              <div className="is-right">
                <div className="is-right-head">
                  <span className="is-right-title">Preview</span>
                  {importRows.length > 0 && <span className="is-ready tabular"><b>{importReady.length}</b> of {importRows.length} ready</span>}
                </div>
                {importRows.length === 0 ? (
                  <div className="is-empty">
                    <span className="is-empty-icon"><Icon name="checklist" size={22} /></span>
                    <div className="is-empty-title">{importText.trim() ? 'No tasks found yet' : 'Your tasks will show up here'}</div>
                    <div className="is-empty-text">{importText.trim() ? 'Each task needs a "Member Name:" line and a "Task Title:" line.' : 'Paste the text on the left to see who gets what.'}</div>
                  </div>
                ) : (
                  <div className="is-groups">
                    {Object.values(
                      importRows.reduce<Record<string, typeof importRows>>((acc, r) => {
                        const key = r.memberId || `name:${r.memberName}`;
                        (acc[key] ??= []).push(r);
                        return acc;
                      }, {})
                    ).map((group) => {
                      const first = group[0];
                      const member = assigneeOptions.find((x) => x.id === first.memberId) ?? null;
                      return (
                        <div key={first.memberId || `name:${first.memberName}`} className={`is-group${member ? '' : ' missing'}`}>
                          <div className="is-group-head">
                            {member ? <Avatar person={member} size={30} /> : <span className="is-noavatar" aria-hidden="true">?</span>}
                            <div className="is-group-name">{member ? member.full_name : first.memberName || 'No name'}</div>
                            {member ? (
                              <span className="is-group-count tabular">{group.length} task{group.length === 1 ? '' : 's'}</span>
                            ) : (
                              <select
                                className="is-group-select"
                                value=""
                                onChange={(e) => {
                                  const id = e.target.value;
                                  setImportMemberFor((prev) => {
                                    const next = { ...prev };
                                    for (const g of group) next[g.index] = id;
                                    return next;
                                  });
                                }}
                                aria-label={`Choose the member for ${first.memberName}`}
                              >
                                <option value="">Choose member…</option>
                                {assigneeOptions.map((x) => (
                                  <option key={x.id} value={x.id}>{x.full_name}</option>
                                ))}
                              </select>
                            )}
                          </div>
                          {group.map((r) => (
                            <label key={r.index} className={`is-task${importSkip[r.index] ? ' skipped' : ''}`}>
                              <input type="checkbox" className="is-check" checked={!importSkip[r.index]} onChange={(e) => setImportSkip((prev) => ({ ...prev, [r.index]: !e.target.checked }))} />
                              <span className="is-task-main">
                                <span className="is-task-title">{r.title}</span>
                                <span className="is-task-chips">
                                  {r.priority && <span className={`is-chip p-${r.priority}`}>{r.priority}</span>}
                                  {r.todos.length > 0 && <span className="is-chip">{r.todos.length} to-do{r.todos.length > 1 ? 's' : ''}</span>}
                                  {r.hours ? <span className="is-chip">{r.hours}h</span> : null}
                                  {r.dueDate ? <span className="is-chip">Due {r.dueDate}</span> : null}
                                  {!r.priority && r.todos.length === 0 && !r.hours && !r.dueDate && <span className="is-chip quiet">No extras</span>}
                                </span>
                              </span>
                              <select
                                className="is-task-project"
                                value={r.projectId}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => setImportProjectFor((prev) => ({ ...prev, [r.index]: e.target.value }))}
                                aria-label={`Project for ${r.title}`}
                              >
                                <option value="">No project</option>
                                {projectOptions.map((p) => (
                                  <option key={p.id} value={p.id}>{p.name}</option>
                                ))}
                              </select>
                            </label>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="is-foot">
              <span className="is-foot-note">{importRows.length > 0 && importReady.length < importRows.length ? 'Tasks without a member, or unticked, are skipped.' : ''}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={closeImport} disabled={importing}>Cancel</button>
              <button type="button" className="btn btn-accent btn-sm" onClick={handleImportCreate} disabled={importing || importReady.length === 0}>
                {importing ? 'Creating…' : `Create ${importReady.length} task${importReady.length === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {showCreate && (
        <div
          className="modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCreate(false);
          }}
        >
          <div className="modal-box modal-box-lg">
            <div className="modal-title">নতুন টাস্ক তৈরি করুন</div>
            <form onSubmit={handleCreateTask}>
              <label className="field-label">টাস্কের নাম</label>
              <input
                className="field-input"
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="যেমন: হোমপেজ ওয়্যারফ্রেম বানানো"
                autoFocus
                required
              />

              <label className="field-label">Description</label>
              <RichTextField value={newDescription} onChange={setNewDescription} textareaClassName="field-input" placeholder="একটা বিবরণ যোগ করুন (ঐচ্ছিক)..." minHeight={64} />

              <label className="field-label">To-do list</label>
              <div className="todo-draft-box">
                {newChecklist.map((item, i) => (
                  <div className="todo-draft-row" key={i}>
                    <input
                      className="field-input"
                      style={{ marginBottom: 0 }}
                      type="text"
                      value={item}
                      onChange={(e) => updateNewChecklistItem(i, e.target.value)}
                      placeholder={`Checklist item ${i + 1}`}
                    />
                    <button type="button" className="todo-draft-remove" onClick={() => removeNewChecklistRow(i)} aria-label="বাদ দিন">
                      <Icon name="close" size={12} />
                    </button>
                  </div>
                ))}
                <button type="button" className="btn btn-ghost btn-sm" onClick={addNewChecklistRow}>
                  <Icon name="plus" size={13} /> Add item
                </button>
              </div>

              <label className="field-label">প্রজেক্ট</label>
              <select className="field-input" value={newProjectId} onChange={(e) => { setNewProjectId(e.target.value); setNewMilestone(null); }}>
                <option value="">কোনো প্রজেক্ট নেই</option>
                {projectOptions.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>

              <MilestoneSelect
                projectId={newProjectId}
                value={newMilestone?.id ?? ''}
                onChange={(_, m) => {
                  setNewMilestone(m);
                  if (m) setNewDueDate((d) => clampDay(d || newAssignedDate, m, todayISO()));
                }}
              />

              <label className="field-label">Assign to {newAssigneeIds.length > 0 ? `— ${newAssigneeIds.length} selected` : ''}</label>
              <div className="assignee-check-grid">
                {assigneeOptions.map((a) => {
                  const checked = newAssigneeIds.includes(a.id);
                  return (
                    <button type="button" key={a.id} className={`assignee-check-item${checked ? ' checked' : ''}`} onClick={() => toggleNewAssignee(a.id)}>
                      <span className={`cb${checked ? ' checked' : ''}`}>{checked && <Icon name="tick" size={9} color="#fff" />}</span>
                      <Avatar person={a} size={20} />
                      {a.full_name}
                    </button>
                  );
                })}
              </div>
              {newAssigneeIds.length === 0 && <p style={{ fontSize: 11.5, color: 'var(--ink-faint)', margin: '2px 0 14px' }}>কাউকে না বাছলে টাস্কটা অনির্ধারিত থাকবে।</p>}

              <label className="field-label">প্রায়োরিটি</label>
              <select className="field-input" value={newPriority} onChange={(e) => setNewPriority(e.target.value as TaskPriority)}>
                {(Object.keys(PRIORITY_META) as TaskPriority[]).map((p) => (
                  <option key={p} value={p}>{PRIORITY_META[p].label}</option>
                ))}
              </select>

              <label className="field-label">Assigned Date <span style={{ color: 'var(--danger)' }}>*</span></label>
              <input
                className="field-input"
                type="date"
                required
                value={newAssignedDate}
                onChange={(e) => setNewAssignedDate(e.target.value)}
              />
              <p style={{ fontSize: 11.5, color: 'var(--ink-faint)', margin: '2px 0 14px' }}>কোন দিনের টাস্ক হিসেবে এটা তালিকায় দেখাবে — ডেডলাইনের থেকে আলাদা হতে পারে।</p>

              <label className="field-label">ডেডলাইন (ঐচ্ছিক)</label>
              <input className="field-input" type="date" value={newDueDate} min={newMilestone?.start_date ?? undefined} max={newMilestone?.due_date ?? undefined} required={!!newMilestone} onChange={(e) => setNewDueDate(e.target.value)} />

              <label className="field-label">Estimated hours (optional)</label>
              <input className="field-input" type="number" inputMode="decimal" min="0" step="0.5" placeholder="e.g. 4" value={newEstimate} onChange={(e) => setNewEstimate(e.target.value)} />

              <div className="modal-foot">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowCreate(false)}>বাতিল</button>
                <button type="submit" className="btn btn-accent btn-sm" disabled={creating || !newTitle.trim()}>
                  {creating ? 'তৈরি হচ্ছে…' : newAssigneeIds.length > 1 ? `Assign to ${newAssigneeIds.length} selected` : 'টাস্ক তৈরি করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* edit task modal — List কার্ডের Edit বাটন + Weekly Tasks থেকে এলে খোলে;
          পুরনো table-এর expand-row-এ থাকা comments/attachments/checklist/activity
          এখানেই থাকে, কোনো ফাংশনালিটি হারায়নি */}
      {editingTask && (
        <div
          className="modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditTaskId(null);
          }}
        >
          <div className="modal-box modal-box-lg">
            <div className="modal-title">টাস্ক এডিট করুন</div>
            <form onSubmit={handleEditTaskSubmit}>
              <label className="field-label">টাস্কের নাম</label>
              <input
                className="field-input"
                type="text"
                value={editForm.title}
                onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))}
                autoFocus
                required
              />

              <div className="edit-field-row">
                <div>
                  <label className="field-label">প্রজেক্ট</label>
                  <select className="field-input" value={editForm.projectId} onChange={(e) => { setEditForm((f) => ({ ...f, projectId: e.target.value })); setEditMilestone(undefined); }}>
                    <option value="">কোনো প্রজেক্ট নেই</option>
                    {projectOptions.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">অ্যাসাইনি</label>
                  <select className="field-input" value={editForm.assigneeId} onChange={(e) => setEditForm((f) => ({ ...f, assigneeId: e.target.value }))}>
                    <option value="">অনির্ধারিত</option>
                    {assigneeOptions.map((a) => (
                      <option key={a.id} value={a.id}>{a.full_name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="edit-field-row">
                <div>
                  <label className="field-label">প্রায়োরিটি</label>
                  <select className="field-input" value={editForm.priority} onChange={(e) => setEditForm((f) => ({ ...f, priority: e.target.value as TaskPriority }))}>
                    {(Object.keys(PRIORITY_META) as TaskPriority[]).map((p) => (
                      <option key={p} value={p}>{PRIORITY_META[p].label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">স্ট্যাটাস</label>
                  <select className="field-input" value={editForm.status} onChange={(e) => setEditForm((f) => ({ ...f, status: e.target.value as TaskStatus }))}>
                    {(Object.keys(STATUS_META) as TaskStatus[]).map((s) => (
                      <option key={s} value={s}>{STATUS_META[s].label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <MilestoneSelect
                key={editTaskId ?? ''}
                projectId={editForm.projectId}
                loadTaskId={editTaskId}
                value={editMilestone?.id ?? ''}
                onChange={(_, m) => {
                  setEditMilestone(m);
                  if (m) setEditForm((f) => ({ ...f, dueDate: clampDay(f.dueDate || todayISO(), m, todayISO()) }));
                }}
              />

              <label className="field-label">Assigned Date <span style={{ color: 'var(--danger)' }}>*</span></label>
              <input
                className="field-input"
                type="date"
                required
                value={editForm.assignedDate}
                onChange={(e) => setEditForm((f) => ({ ...f, assignedDate: e.target.value }))}
              />

              <label className="field-label">ডেডলাইন (ঐচ্ছিক)</label>
              <input className="field-input" type="date" value={editForm.dueDate} min={editMilestone?.start_date ?? undefined} max={editMilestone?.due_date ?? undefined} required={!!editMilestone} onChange={(e) => setEditForm((f) => ({ ...f, dueDate: e.target.value }))} />

              <label className="field-label">Estimated hours (optional)</label>
              <input className="field-input" type="number" inputMode="decimal" min="0" step="0.5" placeholder="e.g. 4" value={editForm.estimate} onChange={(e) => setEditForm((f) => ({ ...f, estimate: e.target.value }))} />

              <label className="field-label">Description</label>
              <RichTextField value={editForm.description} onChange={(v) => setEditForm((f) => ({ ...f, description: v }))} textareaClassName="field-input" placeholder="একটা বিবরণ যোগ করুন..." minHeight={64} />

              {(() => {
                const detail = expandData[editingTask.id];
                return (
                  <div className="expand-grid" style={{ marginTop: 6 }}>
                    <div>
                      <div className="expand-label">
                        Checklist{detail && detail.checklist.length > 0 ? ` · ${detail.checklist.filter((c) => c.is_done).length}/${detail.checklist.length}` : ''}
                      </div>
                      {!detail || detail.loading ? (
                        <p style={{ fontSize: 12, color: 'var(--ink-faint)' }}>লোড হচ্ছে…</p>
                      ) : (
                        <>
                          {detail.checklist.length === 0 ? (
                            <p style={{ fontSize: 12, color: 'var(--ink-faint)' }}>কোনো চেকলিস্ট আইটেম নেই।</p>
                          ) : (
                            detail.checklist.map((item) => (
                              editingChecklistItem === item.id ? (
                                <div className="comment-form" key={item.id} style={{ marginTop: 0, marginBottom: 4 }}>
                                  <input
                                    type="text"
                                    autoFocus
                                    value={editChecklistValue}
                                    onChange={(e) => setEditChecklistValue(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') { e.preventDefault(); updateChecklistItemLabel(editingTask.id, item, editChecklistValue); }
                                      if (e.key === 'Escape') { e.preventDefault(); setEditingChecklistItem(null); }
                                    }}
                                  />
                                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => updateChecklistItemLabel(editingTask.id, item, editChecklistValue)}>সেভ</button>
                                </div>
                              ) : (
                                <div className="checklist-item-row" key={item.id}>
                                  <button type="button" className={`checklist-item${item.is_done ? ' done' : ''}`} onClick={() => toggleChecklistItem(editingTask.id, item)}>
                                    <span className="icb">{item.is_done && <Icon name="tick" size={8} color="#fff" />}</span>
                                    {item.label}
                                  </button>
                                  <button
                                    type="button"
                                    className="checklist-item-edit-btn"
                                    aria-label="এডিট করুন"
                                    onClick={() => { setEditingChecklistItem(item.id); setEditChecklistValue(item.label); }}
                                  >
                                    <Icon name="edit" size={11} />
                                  </button>
                                </div>
                              )
                            ))
                          )}
                          <div className="comment-form">
                            <input
                              type="text"
                              placeholder="নতুন আইটেম যোগ করুন..."
                              value={newChecklistItem[editingTask.id] ?? ''}
                              onChange={(e) => setNewChecklistItem((prev) => ({ ...prev, [editingTask.id]: e.target.value }))}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') { e.preventDefault(); addChecklistItem(editingTask.id); }
                              }}
                            />
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => addChecklistItem(editingTask.id)}>যোগ করুন</button>
                          </div>
                        </>
                      )}
                    </div>

                    <div>
                      <div className="expand-label">Attachments</div>
                      {!detail || detail.loading ? (
                        <p style={{ fontSize: 12, color: 'var(--ink-faint)' }}>লোড হচ্ছে…</p>
                      ) : detail.attachments.length === 0 ? (
                        <div className="design-preview-card" style={{ opacity: 0.6 }}>
                          <div className="dp-row">
                            <div className="dp-thumb"><Icon name="figma" size={14} /></div>
                            <div className="dp-meta">কোনো ফাইল আপলোড হয়নি</div>
                          </div>
                        </div>
                      ) : (
                        detail.attachments.map((a) => (
                          <div className="design-preview-card" key={a.id}>
                            <div className="dp-row">
                              <div className="dp-thumb"><Icon name="figma" size={14} /></div>
                              <div className="dp-meta">
                                {a.file_name} {a.file_type ? `· ${a.file_type}` : ''}
                                <br />
                                <a href={a.drive_url} target="_blank" rel="noopener noreferrer">Drive-এ দেখুন</a>
                              </div>
                            </div>
                          </div>
                        ))
                      )}

                      <div className="expand-label">Comments{detail && detail.comments.length > 0 ? ` · ${detail.comments.length}` : ''}</div>
                      {!detail || detail.loading ? (
                        <p style={{ fontSize: 12, color: 'var(--ink-faint)' }}>লোড হচ্ছে…</p>
                      ) : (
                        <>
                          {detail.comments.length === 0 && <p style={{ fontSize: 12, color: 'var(--ink-faint)' }}>এখনো কোনো কমেন্ট নেই।</p>}
                          {detail.comments.map((c) => (
                            <div className="expand-comment" key={c.id}>
                              <Avatar person={c.profiles} size={20} />
                              <div className="expand-comment-bubble">
                                <b>{c.profiles?.full_name ?? 'কেউ একজন'}:</b> {c.body}
                              </div>
                            </div>
                          ))}
                          <div className="comment-form">
                            <input
                              type="text"
                              placeholder="কমেন্ট লিখুন..."
                              value={newComment[editingTask.id] ?? ''}
                              onChange={(e) => setNewComment((prev) => ({ ...prev, [editingTask.id]: e.target.value }))}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') { e.preventDefault(); submitComment(editingTask.id); }
                              }}
                            />
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => submitComment(editingTask.id)}>পাঠান</button>
                          </div>
                        </>
                      )}

                      <div className="expand-label" style={{ marginTop: 14 }}>Activity Timeline</div>
                      {!detail || detail.loading ? (
                        <p style={{ fontSize: 12, color: 'var(--ink-faint)' }}>লোড হচ্ছে…</p>
                      ) : detail.activity.length === 0 ? (
                        <p style={{ fontSize: 12, color: 'var(--ink-faint)' }}>এখনো কোনো অ্যাক্টিভিটি নেই।</p>
                      ) : (
                        <div style={{ fontSize: 11, color: 'var(--ink-soft)', lineHeight: 2 }}>
                          {detail.activity.map((a) => (
                            <div key={a.id}>
                              {a.profiles?.full_name ?? 'কেউ একজন'} — {a.detail} · {relativeTimeBn(a.created_at)}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              <div className="modal-foot">
                <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }} onClick={() => { handleDeleteSingleTask(editingTask.id); setEditTaskId(null); }}>
                  <Icon name="trash" size={13} /> ডিলিট
                </button>
                <div style={{ flex: 1 }}></div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditTaskId(null)}>বাতিল</button>
                <button type="submit" className="btn btn-accent btn-sm" disabled={editSaving || !editForm.title.trim()}>
                  {editSaving ? 'সেভ হচ্ছে…' : 'সেভ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* add plan item modal */}
      {showAddPlanModal && (
        <div
          className="modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAddPlanModal(false);
          }}
        >
          <div className="modal-box modal-box-lg">
            <div className="modal-title">{editingPlanId ? 'প্ল্যান আইটেম এডিট করুন' : 'নতুন প্ল্যান আইটেম'}</div>
            <form onSubmit={handleSavePlanItem}>
              <label className="field-label">Plan date</label>
              <select className="field-input" value={modalPlanDate} onChange={(e) => setModalPlanDate(e.target.value)}>
                {weekDays.map((d, i) => (
                  <option key={isoDate(d)} value={isoDate(d)}>
                    {DAY_LABELS[i]} · {d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}
                  </option>
                ))}
              </select>

              <label className="field-label">Plan title</label>
              <input
                className="field-input"
                type="text"
                value={modalPlanTitle}
                onChange={(e) => setModalPlanTitle(e.target.value)}
                placeholder="যেমন: Client review call — 3pm"
                autoFocus
                required
              />

              <label className="field-label">Description</label>
              <RichTextField value={modalPlanDetails} onChange={setModalPlanDetails} textareaClassName="field-input" placeholder="বিস্তারিত লিখুন (ঐচ্ছিক)..." minHeight={70} />

              <label className="field-label">To-do list</label>
              <div className="todo-draft-box">
                {modalPlanChecklist.map((item, i) => (
                  <div className="todo-draft-row" key={i}>
                    <input
                      className="field-input"
                      style={{ marginBottom: 0 }}
                      type="text"
                      value={item}
                      onChange={(e) => updateModalPlanChecklistItem(i, e.target.value)}
                      placeholder={`Checklist item ${i + 1}`}
                    />
                    <button type="button" className="todo-draft-remove" onClick={() => removeModalPlanChecklistRow(i)} aria-label="বাদ দিন">
                      <Icon name="close" size={12} />
                    </button>
                  </div>
                ))}
                <button type="button" className="btn btn-ghost btn-sm" onClick={addModalPlanChecklistRow}>
                  <Icon name="plus" size={13} /> Add item
                </button>
              </div>

              <div className="modal-foot">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowAddPlanModal(false)}>বাতিল</button>
                <button type="submit" className="btn btn-accent btn-sm" disabled={planSaving || !modalPlanTitle.trim()}>
                  {planSaving ? 'সেভ হচ্ছে…' : editingPlanId ? 'সেভ করুন' : 'যোগ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
