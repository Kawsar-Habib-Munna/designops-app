-- ============================================
-- DesignOps — Supabase Database Schema
-- Run this in: Supabase Dashboard → SQL Editor → New Query
-- ============================================

-- 1. PROFILES (team members — extends Supabase's built-in auth.users)
create table profiles (
  id uuid references auth.users on delete cascade primary key,
  full_name text not null,
  role text default 'Designer',        -- e.g. UX Designer, PM, Founder
  avatar_color text default '#5B4FE8',
  created_at timestamptz default now()
);

-- 2. CLIENTS
create table clients (
  id uuid default gen_random_uuid() primary key,
  company_name text not null,
  industry text,
  website text,
  primary_contact text,
  contact_email text,
  contact_phone text,
  status text default 'lead',          -- lead | discussion | active | retainer | completed
  priority text default 'standard',    -- standard | vip
  account_manager_id uuid references profiles(id),
  notes text,
  created_at timestamptz default now()
);

-- 3. PROJECTS
create table projects (
  id uuid default gen_random_uuid() primary key,
  name text not null,
  client_id uuid references clients(id) on delete set null,
  status text default 'active',        -- active | review | completed | on_hold
  progress int default 0,              -- 0-100, can be computed or manual
  budget numeric,
  start_date date,
  due_date date,
  project_manager_id uuid references profiles(id),
  created_at timestamptz default now()
);

-- 4. TASKS
create table tasks (
  id uuid default gen_random_uuid() primary key,
  title text not null,
  description text,
  project_id uuid references projects(id) on delete cascade,
  assignee_id uuid references profiles(id),
  priority text default 'normal',      -- low | normal | high | urgent
  status text default 'todo',          -- todo | in_progress | review | done
  workflow_stage text default 'backlog', -- backlog | ready | wireframing | ui_design | ux_review | client_review | revision | handoff | completed
  is_blocked boolean default false,
  due_date date,            -- deadline, ঐচ্ছিক, টাস্ক ভেদে ভিন্ন হতে পারে
  assigned_date date not null default current_date, -- কোন দিনের টাস্ক হিসেবে দেখানো হবে ("আজকের টাস্ক" ইত্যাদি), due_date থেকে আলাদা
  due_time time,
  estimated_hours numeric,
  logged_hours numeric default 0,
  progress int default 0,
  created_by uuid references profiles(id),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 5. CHECKLIST ITEMS (subtasks inside a task)
create table checklist_items (
  id uuid default gen_random_uuid() primary key,
  task_id uuid references tasks(id) on delete cascade,
  label text not null,
  is_done boolean default false,
  position int default 0
);

-- 6. COMMENTS
create table comments (
  id uuid default gen_random_uuid() primary key,
  task_id uuid references tasks(id) on delete cascade,
  author_id uuid references profiles(id),
  body text not null,
  created_at timestamptz default now()
);

-- 7. ATTACHMENTS (Drive-link based, per our earlier decision)
create table attachments (
  id uuid default gen_random_uuid() primary key,
  task_id uuid references tasks(id) on delete cascade,
  client_id uuid references clients(id) on delete cascade,
  file_name text not null,
  file_type text,                      -- figma | pdf | image | zip | other
  drive_url text not null,
  uploaded_by uuid references profiles(id),
  uploaded_at timestamptz default now()
);

-- 8. ACTIVITY LOG (powers every "Recent Activity" feed)
create table activity_log (
  id uuid default gen_random_uuid() primary key,
  actor_id uuid references profiles(id),
  action text not null,                 -- task_created | task_completed | file_uploaded | comment_added | review_requested | status_changed
  entity_type text,                     -- task | project | client
  entity_id uuid,
  detail text,
  created_at timestamptz default now()
);

-- 9. MEETINGS
create table meetings (
  id uuid default gen_random_uuid() primary key,
  client_id uuid references clients(id) on delete cascade,
  title text not null,
  meeting_date date,
  meeting_time text,
  attendees text,
  notes text,
  created_at timestamptz default now()
);

-- ============================================
-- INDEXES (speeds up the queries your screens actually run)
-- ============================================
create index idx_tasks_project on tasks(project_id);
create index idx_tasks_assignee on tasks(assignee_id);
create index idx_tasks_status on tasks(status);
create index idx_projects_client on projects(client_id);
create index idx_comments_task on comments(task_id);
create index idx_attachments_task on attachments(task_id);
create index idx_activity_created on activity_log(created_at desc);

-- ============================================
-- ROW LEVEL SECURITY (RLS)
-- Since this is an internal 9-person tool: every logged-in team member
-- can read everything, and can write to things they'd plausibly touch.
-- ============================================
alter table profiles enable row level security;
alter table clients enable row level security;
alter table projects enable row level security;
alter table tasks enable row level security;
alter table checklist_items enable row level security;
alter table comments enable row level security;
alter table attachments enable row level security;
alter table activity_log enable row level security;
alter table meetings enable row level security;

-- Simple team-wide policy: any authenticated user can read/write.
-- (Good enough for an internal tool. Tighten later if you add clients-as-users.)
create policy "team can read profiles" on profiles for select using (auth.role() = 'authenticated');
create policy "users can update own profile" on profiles for update using (auth.uid() = id);
create policy "team can read clients" on clients for select using (auth.role() = 'authenticated');
create policy "team can write clients" on clients for insert with check (auth.role() = 'authenticated');
create policy "team can update clients" on clients for update using (auth.role() = 'authenticated');

create policy "team can read projects" on projects for select using (auth.role() = 'authenticated');
create policy "team can write projects" on projects for insert with check (auth.role() = 'authenticated');
create policy "team can update projects" on projects for update using (auth.role() = 'authenticated');

create policy "team can read tasks" on tasks for select using (auth.role() = 'authenticated');
create policy "team can write tasks" on tasks for insert with check (auth.role() = 'authenticated');
create policy "team can update tasks" on tasks for update using (auth.role() = 'authenticated');
create policy "team can delete tasks" on tasks for delete using (auth.role() = 'authenticated');

create policy "team can read checklist" on checklist_items for select using (auth.role() = 'authenticated');
create policy "team can write checklist" on checklist_items for all using (auth.role() = 'authenticated');

create policy "team can read comments" on comments for select using (auth.role() = 'authenticated');
create policy "team can write comments" on comments for insert with check (auth.role() = 'authenticated');

create policy "team can read attachments" on attachments for select using (auth.role() = 'authenticated');
create policy "team can write attachments" on attachments for insert with check (auth.role() = 'authenticated');

create policy "team can read activity" on activity_log for select using (auth.role() = 'authenticated');
create policy "team can write activity" on activity_log for insert with check (auth.role() = 'authenticated');

create policy "team can read meetings" on meetings for select using (auth.role() = 'authenticated');
create policy "team can write meetings" on meetings for all using (auth.role() = 'authenticated');

-- ============================================
-- AUTO-CREATE PROFILE ON SIGNUP
-- When someone signs up via Supabase Auth, auto-create their profile row.
-- ============================================
create function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.email));
  return new;
end;
$$ language plpgsql security definer;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ============================================
-- AUTO-UPDATE "updated_at" ON TASKS
-- ============================================
create function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger tasks_updated_at
  before update on tasks
  for each row execute procedure public.set_updated_at();

-- ============================================
-- REALTIME
-- Task List পেজের লাইভ আপডেট (postgres_changes সাবস্ক্রিপশন) কাজ করার জন্য
-- tasks টেবিলকে supabase_realtime publication-এ যোগ করা দরকার।
-- ============================================
alter publication supabase_realtime add table tasks;

-- ============================================
-- PROJECT DETAILS পেজের জন্য এক্সট্রা কলাম/টেবিল
-- (fresh install ও আগে থেকে schema রান করা — দুই ক্ষেত্রেই নিরাপদে চলবে)
-- ============================================
alter table projects add column if not exists description text;
alter table projects add column if not exists category text;

create table if not exists milestones (
  id uuid default gen_random_uuid() primary key,
  project_id uuid references projects(id) on delete cascade,
  title text not null,
  due_date date,
  completed_at date,
  progress int default 0,
  position int default 0,
  created_at timestamptz default now()
);

alter table milestones enable row level security;

create policy "team can read milestones" on milestones for select using (auth.role() = 'authenticated');
create policy "team can write milestones" on milestones for all using (auth.role() = 'authenticated');

create index idx_milestones_project on milestones(project_id);

-- profiles টেবিলে আগে শুধু read পলিসি ছিল, update পলিসি ছিল না — তাই প্রোফাইল
-- পেজ থেকে নাম/রোল পরিবর্তন RLS-এ চুপচাপ ব্লক হয়ে যাচ্ছিল (এরর ছাড়াই ০ রো আপডেট)।
drop policy if exists "users can update own profile" on profiles;
create policy "users can update own profile" on profiles for update using (auth.uid() = id);

-- ============================================
-- CALENDAR পেজের জন্য meetings টেবিল আপগ্রেড
-- আগে meeting_time একটা ফ্রি-টেক্সট ফিল্ড ছিল আর কোনো duration/link কলাম ছিল না,
-- তাই সময়-ভিত্তিক ক্যালেন্ডার গ্রিডে বসানো/ড্র্যাগ করা সম্ভব ছিল না।
-- নোট: এই টেবিলে এর আগে কোনো তৈরি করার UI ছিল না, তাই ধরে নেওয়া হচ্ছে টেবিল খালি —
-- যদি meeting_time কলামে আগে থেকে কোনো non-time টেক্সট ডেটা থাকে, নিচের
-- "alter column ... type time" লাইনটা এরর দেবে; সেক্ষেত্রে আগে সেই রো-গুলো
-- ঠিক করে/মুছে নিতে হবে।
-- ============================================
alter table meetings alter column meeting_time type time using nullif(meeting_time, '')::time;
alter table meetings add column if not exists duration_minutes int default 60;
alter table meetings add column if not exists meeting_link text;

-- ঐচ্ছিক সময়সীমা — ক্যালেন্ডারে টাস্ক ডেডলাইনের জন্য শুধু তারিখ না, নির্দিষ্ট সময়ও
-- (যেমন "বিকাল ৫টা") দেওয়ার অপশন। null রাখলে সারাদিনের ডেডলাইন হিসেবেই থাকবে।
alter table tasks add column if not exists due_time time;

-- ============================================
-- এডমিন রোল
-- শুধু is_admin=true প্রোফাইলরাই টিম মেম্বার যোগ/রিমুভ করতে বা অন্য কাউকে এডমিন
-- বানাতে পারবে (দেখুন app/api/team/*)। যে অ্যাকাউন্টটা সবার আগে তৈরি হয়
-- (profiles টেবিল তখনো খালি থাকে) সে স্বয়ংক্রিয়ভাবে এডমিন হয়ে যায়, যাতে
-- কাউকে ম্যানুয়ালি SQL চালিয়ে নিজেকে এডমিন বানাতে না হয়।
-- ============================================
alter table profiles add column if not exists is_admin boolean default false;

create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, full_name, is_admin)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', new.email),
    (select count(*) from public.profiles) = 0
  );
  return new;
end;
$$ language plpgsql security definer;

-- is_admin কলাম শুধু service_role (Admin API রুট) দিয়েই বদলানো যাবে — নাহলে
-- "users can update own profile" পলিসির আওতায় (auth.uid() = id) যেকোনো লগইন
-- করা ইউজার ব্রাউজার থেকে সরাসরি নিজেকেই এডমিন বানিয়ে ফেলতে পারত।
create or replace function public.protect_admin_flag()
returns trigger as $$
begin
  if new.is_admin is distinct from old.is_admin and auth.role() <> 'service_role' then
    raise exception 'is_admin শুধু service_role (admin API) দিয়ে পরিবর্তন করা যায়।';
  end if;
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists protect_admin_flag_trigger on profiles;
create trigger protect_admin_flag_trigger
  before update on profiles
  for each row execute procedure public.protect_admin_flag();

-- মেম্বার রিমুভ করলে (auth.users থেকে ডিলিট) তার করা টাস্ক/কমেন্ট/অ্যাক্টিভিটি
-- যেন FK ভায়োলেশন এরর ছাড়াই "আনঅ্যাসাইনড" (NULL) হয়ে যায় — আগে এই ফরেন কী-গুলোর
-- কোনো ON DELETE অ্যাকশন সেট করা ছিল না (ডিফল্ট NO ACTION)।
alter table tasks drop constraint if exists tasks_assignee_id_fkey;
alter table tasks add constraint tasks_assignee_id_fkey foreign key (assignee_id) references profiles(id) on delete set null;

alter table tasks drop constraint if exists tasks_created_by_fkey;
alter table tasks add constraint tasks_created_by_fkey foreign key (created_by) references profiles(id) on delete set null;

alter table projects drop constraint if exists projects_project_manager_id_fkey;
alter table projects add constraint projects_project_manager_id_fkey foreign key (project_manager_id) references profiles(id) on delete set null;

alter table clients drop constraint if exists clients_account_manager_id_fkey;
alter table clients add constraint clients_account_manager_id_fkey foreign key (account_manager_id) references profiles(id) on delete set null;

alter table comments drop constraint if exists comments_author_id_fkey;
alter table comments add constraint comments_author_id_fkey foreign key (author_id) references profiles(id) on delete set null;

alter table attachments drop constraint if exists attachments_uploaded_by_fkey;
alter table attachments add constraint attachments_uploaded_by_fkey foreign key (uploaded_by) references profiles(id) on delete set null;

alter table activity_log drop constraint if exists activity_log_actor_id_fkey;
alter table activity_log add constraint activity_log_actor_id_fkey foreign key (actor_id) references profiles(id) on delete set null;

-- ============================================
-- FILES পেজ
-- attachments টেবিলে আগে শুধু read/insert পলিসি ছিল — ফাইল রিমুভ করার কোনো
-- উপায় ছিল না (delete পলিসি ছাড়া RLS চুপচাপ ব্লক করে দেয়)।
-- ============================================
drop policy if exists "team can write attachments" on attachments;
create policy "team can write attachments" on attachments for all using (auth.role() = 'authenticated');

-- আসল কাস্টম ফোল্ডার (আগে "Folders" শুধু প্রজেক্ট-ভিত্তিক অটো-গ্রুপিং ছিল,
-- ম্যানুয়ালি ফোল্ডার তৈরি করার কোনো উপায় ছিল না) — এক লেভেল নেস্টিং সাপোর্ট করে
-- (parent_id), মকআপের "New Folder" মোডালের "কোথায় রাখবেন" অপশনের সাথে মিলিয়ে।
create table if not exists folders (
  id uuid default gen_random_uuid() primary key,
  name text not null,
  parent_id uuid references folders(id) on delete cascade,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz default now()
);

alter table folders enable row level security;
create policy "team can read folders" on folders for select using (auth.role() = 'authenticated');
create policy "team can write folders" on folders for all using (auth.role() = 'authenticated');

create index if not exists idx_folders_parent on folders(parent_id);

alter table attachments add column if not exists folder_id uuid references folders(id) on delete set null;

-- ফোল্ডার তৈরির সময় ঐচ্ছিকভাবে কোন প্রজেক্টের সাথে সম্পর্কিত তা ট্যাগ করা যায়
alter table folders add column if not exists project_id uuid references projects(id) on delete set null;

-- ============================================
-- DISCUSSIONS & VOTING পেজ
-- টিম আলোচনা (থ্রেড + রিপ্লাই + রিঅ্যাকশন) এবং ভোট (অপশন + রেসপন্স) —
-- বাকি টেবিলগুলোর মতোই: ৯ জনের ইন্টারনাল টুল, যেকোনো authenticated ইউজার
-- পড়তে/লিখতে পারবে।
-- ============================================
create table if not exists discussions (
  id uuid default gen_random_uuid() primary key,
  title text not null,
  description text,
  category text,
  tags text,
  project_id uuid references projects(id) on delete set null,
  author_id uuid references profiles(id) on delete set null,
  status text default 'open',          -- open | resolved | closed
  is_pinned boolean default false,
  is_draft boolean default false,
  is_archived boolean default false,
  created_at timestamptz default now()
);

create table if not exists discussion_mentions (
  discussion_id uuid references discussions(id) on delete cascade,
  profile_id uuid references profiles(id) on delete cascade,
  primary key (discussion_id, profile_id)
);

create table if not exists discussion_attachments (
  id uuid default gen_random_uuid() primary key,
  discussion_id uuid references discussions(id) on delete cascade,
  file_name text not null,
  file_type text,
  url text not null,
  created_at timestamptz default now()
);

create table if not exists discussion_replies (
  id uuid default gen_random_uuid() primary key,
  discussion_id uuid references discussions(id) on delete cascade,
  author_id uuid references profiles(id) on delete set null,
  body text not null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists reply_attachments (
  id uuid default gen_random_uuid() primary key,
  reply_id uuid references discussion_replies(id) on delete cascade,
  file_name text not null,
  file_type text,
  url text not null
);

create table if not exists reply_reactions (
  id uuid default gen_random_uuid() primary key,
  reply_id uuid references discussion_replies(id) on delete cascade,
  profile_id uuid references profiles(id) on delete cascade,
  emoji text not null,
  created_at timestamptz default now(),
  unique (reply_id, profile_id, emoji)
);

create table if not exists votes (
  id uuid default gen_random_uuid() primary key,
  title text not null,
  description text,
  project_id uuid references projects(id) on delete set null,
  author_id uuid references profiles(id) on delete set null,
  allow_multiple boolean default false,
  is_anonymous boolean default false,
  ends_at timestamptz,
  status text default 'open',          -- open | closed
  is_pinned boolean default false,
  is_draft boolean default false,
  is_archived boolean default false,
  created_at timestamptz default now()
);

create table if not exists vote_options (
  id uuid default gen_random_uuid() primary key,
  vote_id uuid references votes(id) on delete cascade,
  label text not null,
  position int default 0
);

create table if not exists vote_responses (
  id uuid default gen_random_uuid() primary key,
  vote_id uuid references votes(id) on delete cascade,
  option_id uuid references vote_options(id) on delete cascade,
  voter_id uuid references profiles(id) on delete cascade,
  created_at timestamptz default now(),
  unique (vote_id, voter_id, option_id)
);

alter table discussions enable row level security;
alter table discussion_mentions enable row level security;
alter table discussion_attachments enable row level security;
alter table discussion_replies enable row level security;
alter table reply_attachments enable row level security;
alter table reply_reactions enable row level security;
alter table votes enable row level security;
alter table vote_options enable row level security;
alter table vote_responses enable row level security;

create policy "team can read discussions" on discussions for select using (auth.role() = 'authenticated');
create policy "team can write discussions" on discussions for all using (auth.role() = 'authenticated');

create policy "team can read discussion_mentions" on discussion_mentions for select using (auth.role() = 'authenticated');
create policy "team can write discussion_mentions" on discussion_mentions for all using (auth.role() = 'authenticated');

create policy "team can read discussion_attachments" on discussion_attachments for select using (auth.role() = 'authenticated');
create policy "team can write discussion_attachments" on discussion_attachments for all using (auth.role() = 'authenticated');

create policy "team can read discussion_replies" on discussion_replies for select using (auth.role() = 'authenticated');
create policy "team can write discussion_replies" on discussion_replies for all using (auth.role() = 'authenticated');

create policy "team can read reply_attachments" on reply_attachments for select using (auth.role() = 'authenticated');
create policy "team can write reply_attachments" on reply_attachments for all using (auth.role() = 'authenticated');

create policy "team can read reply_reactions" on reply_reactions for select using (auth.role() = 'authenticated');
create policy "team can write reply_reactions" on reply_reactions for all using (auth.role() = 'authenticated');

create policy "team can read votes" on votes for select using (auth.role() = 'authenticated');
create policy "team can write votes" on votes for all using (auth.role() = 'authenticated');

create policy "team can read vote_options" on vote_options for select using (auth.role() = 'authenticated');
create policy "team can write vote_options" on vote_options for all using (auth.role() = 'authenticated');

create policy "team can read vote_responses" on vote_responses for select using (auth.role() = 'authenticated');
create policy "team can write vote_responses" on vote_responses for all using (auth.role() = 'authenticated');

create index if not exists idx_discussions_project on discussions(project_id);
create index if not exists idx_discussion_replies_discussion on discussion_replies(discussion_id);
create index if not exists idx_reply_reactions_reply on reply_reactions(reply_id);
create index if not exists idx_vote_options_vote on vote_options(vote_id);
create index if not exists idx_vote_responses_vote on vote_responses(vote_id);
create index if not exists idx_vote_responses_voter on vote_responses(voter_id);

-- ============================================
-- ভোটেও এখন ডিসকাশনের মতোই অ্যাটাচমেন্ট (ফাইল আপলোড / Drive লিংক) যোগ করা যায়
-- ============================================
create table if not exists vote_attachments (
  id uuid default gen_random_uuid() primary key,
  vote_id uuid references votes(id) on delete cascade,
  file_name text not null,
  file_type text,
  url text not null,
  created_at timestamptz default now()
);

alter table vote_attachments enable row level security;
create policy "team can read vote_attachments" on vote_attachments for select using (auth.role() = 'authenticated');
create policy "team can write vote_attachments" on vote_attachments for all using (auth.role() = 'authenticated');

create index if not exists idx_vote_attachments_vote on vote_attachments(vote_id);

-- ============================================
-- NOTIFICATIONS পেজ
-- in-app নোটিফিকেশন ফিড — recipient_id নিজের নোটিফিকেশনই দেখতে/আপডেট/ডিলিট
-- করতে পারবে (এটা ব্যক্তিগত ডেটা, তাই বাকি টেবিলগুলোর মতো broad "team can
-- read all" পলিসি না দিয়ে recipient_id = auth.uid() দিয়ে রেস্ট্রিক্ট করা
-- হয়েছে)। insert broad রাখা হয়েছে যেহেতু কেউ অন্য কারো জন্য নোটিফিকেশন
-- তৈরি করে (যেমন টাস্ক অ্যাসাইন করলে assignee-র জন্য)।
-- ============================================
create table if not exists notifications (
  id uuid default gen_random_uuid() primary key,
  recipient_id uuid references profiles(id) on delete cascade,
  actor_id uuid references profiles(id) on delete set null,
  type text not null,                  -- task_assigned | discussion_created | discussion_mention | discussion_reply | vote_created
  title text not null,
  subtitle text,
  meta text,
  entity_type text,
  entity_id uuid,
  link text,
  is_read boolean default false,
  created_at timestamptz default now()
);

alter table notifications enable row level security;
create policy "recipient can read own notifications" on notifications for select using (recipient_id = auth.uid());
create policy "team can insert notifications" on notifications for insert with check (auth.role() = 'authenticated');
create policy "recipient can update own notifications" on notifications for update using (recipient_id = auth.uid());
create policy "recipient can delete own notifications" on notifications for delete using (recipient_id = auth.uid());

create index if not exists idx_notifications_recipient on notifications(recipient_id, created_at desc);

-- ইমেইল/হোয়াটসঅ্যাপ নোটিফিকেশনের জন্য প্রোফাইলে দরকারি কলাম — শুধু
-- Discussions ও Votes-এর জন্যই এই দুই চ্যানেল সেট করা আছে (এই দুইটাই একমাত্র
-- ইভেন্ট যা আসলে বাইরের চ্যানেলে পাঠানো হয়), বাকি সব ইন-অ্যাপ ফিডেই সীমাবদ্ধ।
alter table profiles add column if not exists whatsapp_number text;
alter table profiles add column if not exists notify_email_discussions boolean default true;
alter table profiles add column if not exists notify_email_votes boolean default true;
alter table profiles add column if not exists notify_whatsapp_discussions boolean default false;
alter table profiles add column if not exists notify_whatsapp_votes boolean default false;

-- বেল আইকনের আনরিড কাউন্ট লাইভ আপডেট হওয়ার জন্য (নতুন নোটিফিকেশন এলে রিফ্রেশ
-- ছাড়াই ব্যাজ বদলাবে) — tasks টেবিলের মতোই realtime publication-এ যোগ করা।
alter publication supabase_realtime add table notifications;

-- ============================================
-- প্রোফাইল ছবি (avatar_url) — ProfileMenu থেকে আপলোড করা ছবি Google Drive-এ
-- (files/discussions যেভাবে করে সেই একই resumable upload দিয়ে) সেভ হয়ে এই
-- কলামে drive_url রাখা হয় — attachments টেবিলের মতো, শুধু profile-এর নিজস্ব
-- একটা মাত্র ছবির জন্য আলাদা টেবিল না বানিয়ে সরাসরি কলাম হিসেবে রাখা হয়েছে
-- যেহেতু এক ইউজারের একটাই প্রোফাইল ছবি থাকে।
-- ============================================
alter table profiles add column if not exists avatar_url text;

-- ============================================
-- সোশ্যাল লিংক (Behance/LinkedIn) — পাবলিক ল্যান্ডিং পেজের Team কার্ডে
-- দেখানো হয়, প্রতিটা মেম্বার নিজে ProfileMenu থেকে নিজের লিংক বসাতে পারবে।
-- খালি থাকলে সংশ্লিষ্ট বাটনটা লুকানো থাকে (fake/অকার্যকর বাটন দেখানো হয় না)।
-- ============================================
alter table profiles add column if not exists behance_url text;
alter table profiles add column if not exists linkedin_url text;

-- ============================================
-- পোর্টফোলিও কেস স্টাডি — পাবলিক ল্যান্ডিং পেজের Work সেকশনে দেখানো প্রজেক্টগুলো
-- আগে কোডে হার্ডকোড করা ছিল, এখন app-এর ভেতরের /portfolio পেজ থেকে টিম নিজেই
-- কেস স্টাডি (wireframe/prototype/final UI ছবি + Figma prototype লিংক) যোগ/
-- এডিট/ডিলিট করতে পারবে। published=true না হলে পাবলিক সাইটে দেখা যাবে না
-- (draft হিসেবে রাখা যাবে)।
-- ============================================
create table if not exists case_studies (
  id uuid default gen_random_uuid() primary key,
  slug text not null unique,
  title text not null,
  client_name text,
  category text,
  summary text,
  tags text[] default '{}',
  cover_image text,
  figma_prototype_url text,
  order_index int default 0,
  published boolean default false,
  created_by uuid references profiles(id),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- প্রতিটা কেস স্টাডির wireframe/prototype/final_ui সেকশনের একাধিক ছবি —
-- attachments টেবিলের মতোই Drive-hosted লিংক, শুধু case_study_id দিয়ে গ্রুপ করা।
create table if not exists case_study_images (
  id uuid default gen_random_uuid() primary key,
  case_study_id uuid references case_studies(id) on delete cascade,
  section text not null check (section in ('wireframe', 'prototype', 'final_ui')),
  image_url text not null,
  caption text,
  order_index int default 0,
  created_at timestamptz default now()
);

create index if not exists idx_case_study_images_case_study on case_study_images(case_study_id);

alter table case_studies enable row level security;
alter table case_study_images enable row level security;

drop policy if exists "team can read case studies" on case_studies;
drop policy if exists "team can write case studies" on case_studies;
drop policy if exists "team can update case studies" on case_studies;
drop policy if exists "team can delete case studies" on case_studies;
create policy "team can read case studies" on case_studies for select using (auth.role() = 'authenticated');
create policy "team can write case studies" on case_studies for insert with check (auth.role() = 'authenticated');
create policy "team can update case studies" on case_studies for update using (auth.role() = 'authenticated');
create policy "team can delete case studies" on case_studies for delete using (auth.role() = 'authenticated');

drop policy if exists "team can read case study images" on case_study_images;
drop policy if exists "team can write case study images" on case_study_images;
drop policy if exists "team can delete case study images" on case_study_images;
create policy "team can read case study images" on case_study_images for select using (auth.role() = 'authenticated');
create policy "team can write case study images" on case_study_images for insert with check (auth.role() = 'authenticated');
create policy "team can delete case study images" on case_study_images for delete using (auth.role() = 'authenticated');

drop trigger if exists case_studies_updated_at on case_studies;
create trigger case_studies_updated_at
  before update on case_studies
  for each row execute procedure public.set_updated_at();

-- ============================================
-- কেস স্টাডি — ফুল case study কাঠামো (Overview থেকে Team পর্যন্ত ১৬টা সেকশন)
-- আগের case_study_images টেবিল মাত্র ৩টা সেকশন (wireframe/prototype/final_ui)
-- আর শুধু ছবি সাপোর্ট করত। এখনো কোনো real ডেটা এতে সেভ হয়নি (আপলোড বাগের
-- কারণে) — তাই এটা বাদ দিয়ে দুইটা নতুন, বেশি ফ্লেক্সিবল টেবিল দিয়ে বদলানো হলো:
--   case_study_sections → প্রতিটা সেকশনের লেখা (content) — এক কেস স্টাডিতে
--     প্রতিটা section_key-এর জন্য সর্বোচ্চ একটা রো (upsert করে সেভ হয়)।
--   case_study_media → প্রতিটা সেকশনের একাধিক মিডিয়া — ছবি/ভিডিও (Drive-এ
--     আপলোড হয়) অথবা লিংক (বাইরের যেকোনো URL, যেমন Figma/YouTube)।
-- ============================================
drop table if exists case_study_images;

create table if not exists case_study_sections (
  id uuid default gen_random_uuid() primary key,
  case_study_id uuid references case_studies(id) on delete cascade,
  section_key text not null check (section_key in (
    'overview', 'problem_solution', 'user_persona', 'empathy_map', 'competitive_analysis',
    'moscow', 'kano', 'ia_sitemap', 'user_flow', 'wireframe', 'screens_brief', 'mockups',
    'prototype', 'usability_testing', 'ai_help', 'team'
  )),
  content text,
  updated_at timestamptz default now(),
  unique (case_study_id, section_key)
);

create table if not exists case_study_media (
  id uuid default gen_random_uuid() primary key,
  case_study_id uuid references case_studies(id) on delete cascade,
  section_key text not null check (section_key in (
    'overview', 'problem_solution', 'user_persona', 'empathy_map', 'competitive_analysis',
    'moscow', 'kano', 'ia_sitemap', 'user_flow', 'wireframe', 'screens_brief', 'mockups',
    'prototype', 'usability_testing', 'ai_help', 'team'
  )),
  media_type text not null check (media_type in ('image', 'video', 'link')),
  url text not null,
  caption text,
  order_index int default 0,
  created_at timestamptz default now()
);

create index if not exists idx_case_study_sections_cs on case_study_sections(case_study_id);
create index if not exists idx_case_study_media_cs on case_study_media(case_study_id);

alter table case_study_sections enable row level security;
alter table case_study_media enable row level security;

drop policy if exists "team can read case study sections" on case_study_sections;
drop policy if exists "team can write case study sections" on case_study_sections;
drop policy if exists "team can update case study sections" on case_study_sections;
create policy "team can read case study sections" on case_study_sections for select using (auth.role() = 'authenticated');
create policy "team can write case study sections" on case_study_sections for insert with check (auth.role() = 'authenticated');
create policy "team can update case study sections" on case_study_sections for update using (auth.role() = 'authenticated');

drop policy if exists "team can read case study media" on case_study_media;
drop policy if exists "team can write case study media" on case_study_media;
drop policy if exists "team can delete case study media" on case_study_media;
create policy "team can read case study media" on case_study_media for select using (auth.role() = 'authenticated');
create policy "team can write case study media" on case_study_media for insert with check (auth.role() = 'authenticated');
create policy "team can delete case study media" on case_study_media for delete using (auth.role() = 'authenticated');

-- ============================================
-- TO-DO — Tasks পেজ থেকে আলাদা: এটা প্রজেক্ট/ওয়ার্কফ্লো-এর সাথে বাঁধা না,
-- শুধু "কে কী করবে" ছোট personal/team to-do। শুধু এডমিনরাই নতুন to-do
-- তৈরি/অ্যাসাইন/রিঅ্যাসাইন/ডিলিট করতে পারবে (UI-তে গেট করা), যেকোনো মেম্বার
-- নিজের নামে থাকা to-do complete/incomplete টগল করতে পারবে। "Overdue"
-- আলাদা status না — due_date পার হয়ে গেলে আর status='pending' থাকলে সেটাই
-- overdue (কোনো cron/ব্যাকগ্রাউন্ড জব লাগে না)।
-- ============================================
create table if not exists todos (
  id uuid default gen_random_uuid() primary key,
  title text not null,
  description text,
  assignee_id uuid references profiles(id) on delete cascade,
  created_by uuid references profiles(id),
  priority text not null default 'medium' check (priority in ('high', 'medium', 'low')),
  due_date date,
  due_time time,
  project_id uuid references projects(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'completed')),
  completed_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index if not exists idx_todos_assignee on todos(assignee_id);
create index if not exists idx_todos_status on todos(status);

alter table todos enable row level security;

drop policy if exists "team can read todos" on todos;
drop policy if exists "team can write todos" on todos;
drop policy if exists "team can update todos" on todos;
drop policy if exists "team can delete todos" on todos;
create policy "team can read todos" on todos for select using (auth.role() = 'authenticated');
create policy "team can write todos" on todos for insert with check (auth.role() = 'authenticated');
create policy "team can update todos" on todos for update using (auth.role() = 'authenticated');
create policy "team can delete todos" on todos for delete using (auth.role() = 'authenticated');

drop trigger if exists todos_updated_at on todos;
create trigger todos_updated_at
  before update on todos
  for each row execute procedure public.set_updated_at();

-- ============================================
-- CLIENT PORTAL — ফেজ ১: অ্যাকাউন্ট টাইপ ও RLS সিকিউরিটি ফাউন্ডেশন
-- এতদিন প্রতিটা টেবিলের RLS পলিসি ছিল auth.role() = 'authenticated' —
-- মানে যেকোনো লগইন করা ইউজার (টিম মেম্বার হোক বা না হোক) সব প্রজেক্ট/টাস্ক/
-- টিম-মেম্বার/ইন্টারনাল ডেটা পড়তে পারত। এখন ক্লায়েন্ট পোর্টাল অ্যাকাউন্ট
-- (একই Supabase Auth প্রজেক্টে, আলাদা auth সিস্টেম না) যোগ হওয়ার আগে এটা
-- আবশ্যিকভাবে ঠিক করতে হবে — নাহলে যেকোনো ক্লায়েন্ট লগইন করেই ভেতরের সব
-- ডেটা দেখতে পারত। এই মাইগ্রেশন শুধু সিকিউরিটি ফাউন্ডেশন — এখনো কোনো নতুন
-- ক্লায়েন্ট-ফেসিং স্ক্রিন/ফিচার যোগ হয়নি।
-- ============================================

-- profiles-এ account_type — 'team' | 'client'। বিদ্যমান সব রো এখন 'team'
-- (তারা সবাই আসল টিম মেম্বার), যেটাই সঠিক।
alter table profiles add column if not exists account_type text not null default 'team' check (account_type in ('team', 'client'));

-- ক্লায়েন্ট পোর্টাল অ্যাকাউন্টকে auth.users-এর সাথে লিংক করতে clients
-- টেবিলে user_id — এখনো শুধু এই একটা কলামই যোগ হলো, বাকি অনবোর্ডিং ফিল্ড
-- (full_name, phone, company_size ইত্যাদি) পরে Screen 3/4 বানানোর সময় যোগ
-- হবে, এখন স্কোপ শুধু সিকিউরিটির জন্য যা লাগে তার মধ্যেই রাখা হয়েছে।
alter table clients add column if not exists user_id uuid references auth.users(id) on delete cascade;
create unique index if not exists idx_clients_user_id on clients(user_id) where user_id is not null;

-- RLS পলিসিতে বারবার ব্যবহারের জন্য হেল্পার ফাংশন — security definer দিয়ে
-- বানানো (function owner-এর পারমিশনে রান হয়), তাই profiles-এর নিজের RLS-এর
-- সাথে infinite recursion হয় না।
create or replace function public.is_team_member()
returns boolean
language sql
security definer
stable
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and account_type = 'team'
  );
$$;

-- নতুন সাইনআপে profiles রো অটো-তৈরি হওয়ার trigger আপডেট — signup metadata-তে
-- account_type='client' পাঠানো হলে profiles-এ কিছুই insert হবে না। ফলে
-- ক্লায়েন্ট অ্যাকাউন্ট Team Workload, টাস্ক অ্যাসাইনি ড্রপডাউন, avatar
-- stack — কোথাও দেখা যাবে না, বিদ্যমান কোনো পেজে কোনো কোড পরিবর্তন ছাড়াই।
-- অ্যাডমিন-তৈরি টিম মেম্বার (/api/team/create-member) আগের মতোই কাজ করবে,
-- যেহেতু সেখানে account_type পাঠানো হয় না (ডিফল্ট 'team')।
create or replace function public.handle_new_user()
returns trigger as $$
begin
  if coalesce(new.raw_user_meta_data->>'account_type', 'team') = 'client' then
    return new;
  end if;
  insert into public.profiles (id, full_name, account_type)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.email), 'team');
  return new;
end;
$$ language plpgsql security definer;

-- ============================================
-- বিদ্যমান সব internal টেবিলের RLS auth.role()='authenticated' থেকে
-- is_team_member()-এ পরিবর্তন।
-- ============================================

drop policy if exists "team can read profiles" on profiles;
create policy "team can read profiles" on profiles for select using (public.is_team_member());

drop policy if exists "team can read clients" on clients;
drop policy if exists "team can write clients" on clients;
drop policy if exists "team can update clients" on clients;
drop policy if exists "client can read own record" on clients;
drop policy if exists "client can create own record" on clients;
drop policy if exists "client can update own record" on clients;
create policy "team can read clients" on clients for select using (public.is_team_member());
create policy "team can write clients" on clients for insert with check (public.is_team_member());
create policy "team can update clients" on clients for update using (public.is_team_member());
-- ক্লায়েন্ট নিজের রেকর্ড পড়তে/বানাতে/আপডেট করতে পারবে (ভবিষ্যতের
-- রেজিস্ট্রেশন স্ক্রিনের জন্য দরকার)
create policy "client can read own record" on clients for select using (user_id = auth.uid());
create policy "client can create own record" on clients for insert with check (user_id = auth.uid());
create policy "client can update own record" on clients for update using (user_id = auth.uid());

drop policy if exists "team can read projects" on projects;
drop policy if exists "team can write projects" on projects;
drop policy if exists "team can update projects" on projects;
drop policy if exists "client can read own projects" on projects;
create policy "team can read projects" on projects for select using (public.is_team_member());
create policy "team can write projects" on projects for insert with check (public.is_team_member());
create policy "team can update projects" on projects for update using (public.is_team_member());
-- ক্লায়েন্ট শুধু নিজের প্রজেক্ট(গুলো) দেখতে পারবে, বাকি কারো না
create policy "client can read own projects" on projects for select using (
  exists (select 1 from clients where clients.id = projects.client_id and clients.user_id = auth.uid())
);

drop policy if exists "team can read tasks" on tasks;
drop policy if exists "team can write tasks" on tasks;
drop policy if exists "team can update tasks" on tasks;
drop policy if exists "team can delete tasks" on tasks;
create policy "team can read tasks" on tasks for select using (public.is_team_member());
create policy "team can write tasks" on tasks for insert with check (public.is_team_member());
create policy "team can update tasks" on tasks for update using (public.is_team_member());
create policy "team can delete tasks" on tasks for delete using (public.is_team_member());

drop policy if exists "team can read checklist" on checklist_items;
drop policy if exists "team can write checklist" on checklist_items;
create policy "team can read checklist" on checklist_items for select using (public.is_team_member());
create policy "team can write checklist" on checklist_items for all using (public.is_team_member());

drop policy if exists "team can read comments" on comments;
drop policy if exists "team can write comments" on comments;
create policy "team can read comments" on comments for select using (public.is_team_member());
create policy "team can write comments" on comments for insert with check (public.is_team_member());

drop policy if exists "team can read attachments" on attachments;
drop policy if exists "team can write attachments" on attachments;
create policy "team can read attachments" on attachments for select using (public.is_team_member());
create policy "team can write attachments" on attachments for all using (public.is_team_member());

drop policy if exists "team can read activity" on activity_log;
drop policy if exists "team can write activity" on activity_log;
create policy "team can read activity" on activity_log for select using (public.is_team_member());
create policy "team can write activity" on activity_log for insert with check (public.is_team_member());

drop policy if exists "team can read meetings" on meetings;
drop policy if exists "team can write meetings" on meetings;
create policy "team can read meetings" on meetings for select using (public.is_team_member());
create policy "team can write meetings" on meetings for all using (public.is_team_member());

drop policy if exists "team can read milestones" on milestones;
drop policy if exists "team can write milestones" on milestones;
create policy "team can read milestones" on milestones for select using (public.is_team_member());
create policy "team can write milestones" on milestones for all using (public.is_team_member());

drop policy if exists "team can read folders" on folders;
drop policy if exists "team can write folders" on folders;
create policy "team can read folders" on folders for select using (public.is_team_member());
create policy "team can write folders" on folders for all using (public.is_team_member());

drop policy if exists "team can read discussions" on discussions;
drop policy if exists "team can write discussions" on discussions;
create policy "team can read discussions" on discussions for select using (public.is_team_member());
create policy "team can write discussions" on discussions for all using (public.is_team_member());

drop policy if exists "team can read discussion_mentions" on discussion_mentions;
drop policy if exists "team can write discussion_mentions" on discussion_mentions;
create policy "team can read discussion_mentions" on discussion_mentions for select using (public.is_team_member());
create policy "team can write discussion_mentions" on discussion_mentions for all using (public.is_team_member());

drop policy if exists "team can read discussion_attachments" on discussion_attachments;
drop policy if exists "team can write discussion_attachments" on discussion_attachments;
create policy "team can read discussion_attachments" on discussion_attachments for select using (public.is_team_member());
create policy "team can write discussion_attachments" on discussion_attachments for all using (public.is_team_member());

drop policy if exists "team can read discussion_replies" on discussion_replies;
drop policy if exists "team can write discussion_replies" on discussion_replies;
create policy "team can read discussion_replies" on discussion_replies for select using (public.is_team_member());
create policy "team can write discussion_replies" on discussion_replies for all using (public.is_team_member());

drop policy if exists "team can read reply_attachments" on reply_attachments;
drop policy if exists "team can write reply_attachments" on reply_attachments;
create policy "team can read reply_attachments" on reply_attachments for select using (public.is_team_member());
create policy "team can write reply_attachments" on reply_attachments for all using (public.is_team_member());

drop policy if exists "team can read reply_reactions" on reply_reactions;
drop policy if exists "team can write reply_reactions" on reply_reactions;
create policy "team can read reply_reactions" on reply_reactions for select using (public.is_team_member());
create policy "team can write reply_reactions" on reply_reactions for all using (public.is_team_member());

drop policy if exists "team can read votes" on votes;
drop policy if exists "team can write votes" on votes;
create policy "team can read votes" on votes for select using (public.is_team_member());
create policy "team can write votes" on votes for all using (public.is_team_member());

drop policy if exists "team can read vote_options" on vote_options;
drop policy if exists "team can write vote_options" on vote_options;
create policy "team can read vote_options" on vote_options for select using (public.is_team_member());
create policy "team can write vote_options" on vote_options for all using (public.is_team_member());

drop policy if exists "team can read vote_responses" on vote_responses;
drop policy if exists "team can write vote_responses" on vote_responses;
create policy "team can read vote_responses" on vote_responses for select using (public.is_team_member());
create policy "team can write vote_responses" on vote_responses for all using (public.is_team_member());

drop policy if exists "team can read vote_attachments" on vote_attachments;
drop policy if exists "team can write vote_attachments" on vote_attachments;
create policy "team can read vote_attachments" on vote_attachments for select using (public.is_team_member());
create policy "team can write vote_attachments" on vote_attachments for all using (public.is_team_member());

drop policy if exists "team can read case studies" on case_studies;
drop policy if exists "team can write case studies" on case_studies;
drop policy if exists "team can update case studies" on case_studies;
drop policy if exists "team can delete case studies" on case_studies;
create policy "team can read case studies" on case_studies for select using (public.is_team_member());
create policy "team can write case studies" on case_studies for insert with check (public.is_team_member());
create policy "team can update case studies" on case_studies for update using (public.is_team_member());
create policy "team can delete case studies" on case_studies for delete using (public.is_team_member());

drop policy if exists "team can read case study sections" on case_study_sections;
drop policy if exists "team can write case study sections" on case_study_sections;
drop policy if exists "team can update case study sections" on case_study_sections;
create policy "team can read case study sections" on case_study_sections for select using (public.is_team_member());
create policy "team can write case study sections" on case_study_sections for insert with check (public.is_team_member());
create policy "team can update case study sections" on case_study_sections for update using (public.is_team_member());

drop policy if exists "team can read case study media" on case_study_media;
drop policy if exists "team can write case study media" on case_study_media;
drop policy if exists "team can delete case study media" on case_study_media;
create policy "team can read case study media" on case_study_media for select using (public.is_team_member());
create policy "team can write case study media" on case_study_media for insert with check (public.is_team_member());
create policy "team can delete case study media" on case_study_media for delete using (public.is_team_member());

drop policy if exists "team can read todos" on todos;
drop policy if exists "team can write todos" on todos;
drop policy if exists "team can update todos" on todos;
drop policy if exists "team can delete todos" on todos;
create policy "team can read todos" on todos for select using (public.is_team_member());
create policy "team can write todos" on todos for insert with check (public.is_team_member());
create policy "team can update todos" on todos for update using (public.is_team_member());
create policy "team can delete todos" on todos for delete using (public.is_team_member());

-- CLIENT PORTAL — ফেজ ২: onboarding ডেটা মডেল (Screen 4 — client_requirements,
-- client_files) + clients টেবিলে অনবোর্ডিং-এর বাকি কলাম। clients.user_id ও
-- is_team_member()/RLS foundation আগেই ফেজ ১-এ যোগ হয়েছে।

alter table clients add column if not exists designation text;
alter table clients add column if not exists company_size text;

create table if not exists client_requirements (
  id uuid default gen_random_uuid() primary key,
  client_id uuid not null references clients(id) on delete cascade,
  project_name text,
  project_type text,
  project_description text,
  goals text,
  target_audience text,
  required_features text,
  expected_timeline text,
  budget_range text,
  reference_notes text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create unique index if not exists idx_client_requirements_client_id on client_requirements(client_id);

create table if not exists client_files (
  id uuid default gen_random_uuid() primary key,
  client_id uuid not null references clients(id) on delete cascade,
  project_id uuid references projects(id) on delete set null,
  name text not null,
  file_type text,
  size_bytes bigint,
  drive_url text not null,
  category text not null default 'other', -- requirements | sow | invoice | receipt | design | deliverable | other
  uploaded_by text not null default 'client', -- client | team
  created_at timestamptz default now()
);
create index if not exists idx_client_files_client_id on client_files(client_id);

alter table client_requirements enable row level security;
alter table client_files enable row level security;

drop policy if exists "team can read client_requirements" on client_requirements;
drop policy if exists "client can read own requirements" on client_requirements;
drop policy if exists "client can write own requirements" on client_requirements;
drop policy if exists "client can update own requirements" on client_requirements;
create policy "team can read client_requirements" on client_requirements for select using (public.is_team_member());
create policy "client can read own requirements" on client_requirements for select using (
  exists (select 1 from clients where clients.id = client_requirements.client_id and clients.user_id = auth.uid())
);
create policy "client can write own requirements" on client_requirements for insert with check (
  exists (select 1 from clients where clients.id = client_requirements.client_id and clients.user_id = auth.uid())
);
create policy "client can update own requirements" on client_requirements for update using (
  exists (select 1 from clients where clients.id = client_requirements.client_id and clients.user_id = auth.uid())
);

drop policy if exists "team can read client_files" on client_files;
drop policy if exists "team can write client_files" on client_files;
drop policy if exists "team can delete client_files" on client_files;
drop policy if exists "client can read own files" on client_files;
drop policy if exists "client can write own files" on client_files;
create policy "team can read client_files" on client_files for select using (public.is_team_member());
create policy "team can write client_files" on client_files for insert with check (public.is_team_member());
create policy "team can delete client_files" on client_files for delete using (public.is_team_member());
create policy "client can read own files" on client_files for select using (
  exists (select 1 from clients where clients.id = client_files.client_id and clients.user_id = auth.uid())
);
create policy "client can write own files" on client_files for insert with check (
  exists (select 1 from clients where clients.id = client_files.client_id and clients.user_id = auth.uid())
);

-- CLIENT PORTAL — ফেজ ৩: ক্লায়েন্টরা নিজের activity_log এন্ট্রি লিখতে পারবে
-- (শুধু entity_type='client', নিজের client_id-এর জন্য) — Screen 7 (Admin Client
-- Details)-এর Activity টাইমলাইনে onboarding submit-এর মতো ঘটনা দেখানোর জন্য।
drop policy if exists "client can write own activity" on activity_log;
create policy "client can write own activity" on activity_log for insert with check (
  entity_type = 'client' and exists (select 1 from clients where clients.id = activity_log.entity_id and clients.user_id = auth.uid())
);

-- CLIENT PORTAL — ফেজ ৪: Screens 9-13 (Client Project Dashboard, SOW,
-- SOW Signature, Payment Request, Payment Confirmation)।
--
-- milestones টেবিল আগে থেকেই আছে (admin /projects/[id]-এ ব্যবহার করে) — Screen 9-এর
-- "client-safe milestones" এটাই read-only দেখাবে, নতুন কোনো টেবিল লাগেনি।
drop policy if exists "client can read own project milestones" on milestones;
create policy "client can read own project milestones" on milestones for select using (
  exists (select 1 from projects join clients on clients.id = projects.client_id where projects.id = milestones.project_id and clients.user_id = auth.uid())
);

-- SOW: version-per-row (project_id, version) — "Create New Version" নতুন রো ইনসার্ট
-- করে, পুরনো ভার্সনগুলো v1/v2/v3 হিসেবে দেখা যাবে। ক্লায়েন্ট শুধু read করতে পারে,
-- সাইন করা হয় নিচের sign_sow() ফাংশন দিয়ে (RPC) — সরাসরি UPDATE পলিসি না দিয়ে,
-- যাতে ক্লায়েন্ট sign করা ছাড়া scope/deliverables/terms বদলাতে না পারে।
create table if not exists sows (
  id uuid default gen_random_uuid() primary key,
  project_id uuid not null references projects(id) on delete cascade,
  version int not null default 1,
  scope text,
  objectives text,
  deliverables text,
  timeline text,
  payment_terms text,
  revision_policy text,
  client_responsibilities text,
  terms text,
  document_url text, -- ঐচ্ছিক: টাইপ করার বদলে সরাসরি PDF/DOC আপলোড (Drive পাইপলাইন রিইউজ)
  status text not null default 'draft', -- draft | sent | signed
  notify_client boolean not null default true,
  created_by uuid references profiles(id),
  created_at timestamptz default now(),
  sent_at timestamptz,
  signed_at timestamptz,
  signed_by_name text,
  signature_text text
);
create unique index if not exists idx_sows_project_version on sows(project_id, version);
create index if not exists idx_sows_project on sows(project_id);

alter table sows enable row level security;
drop policy if exists "team can read sows" on sows;
drop policy if exists "team can write sows" on sows;
drop policy if exists "team can update sows" on sows;
drop policy if exists "client can read own project sows" on sows;
create policy "team can read sows" on sows for select using (public.is_team_member());
create policy "team can write sows" on sows for insert with check (public.is_team_member());
create policy "team can update sows" on sows for update using (public.is_team_member());
create policy "client can read own project sows" on sows for select using (
  exists (select 1 from projects join clients on clients.id = projects.client_id where projects.id = sows.project_id and clients.user_id = auth.uid())
);

create or replace function public.sign_sow(p_sow_id uuid, p_full_name text, p_signature text)
returns void
language plpgsql
security definer
as $$
declare
  v_project_id uuid;
  v_client_user_id uuid;
begin
  select sows.project_id into v_project_id from sows where sows.id = p_sow_id;
  if v_project_id is null then
    raise exception 'SOW not found';
  end if;

  select clients.user_id into v_client_user_id
  from projects join clients on clients.id = projects.client_id
  where projects.id = v_project_id;

  if v_client_user_id is null or v_client_user_id != auth.uid() then
    raise exception 'Not authorized to sign this SOW';
  end if;

  update sows
  set status = 'signed', signed_at = now(), signed_by_name = p_full_name, signature_text = p_signature
  where id = p_sow_id and status = 'sent';

  if not found then
    raise exception 'This SOW is not awaiting signature';
  end if;
end;
$$;
grant execute on function public.sign_sow(uuid, text, text) to authenticated;

-- INVOICES (Screen 12 — Payment Request) ও PAYMENTS (Screen 13 — Payment
-- Confirmation)। কোনো পেমেন্ট গেটওয়ে ইন্টিগ্রেট করা নেই বলে ম্যানুয়াল ফ্লো:
-- ক্লায়েন্ট নিজের transaction id/method জমা দেয় (submit_payment RPC), এডমিন
-- ব্যাংক/মোবাইল-ওয়ালেট স্টেটমেন্টের সাথে মিলিয়ে "Confirm Payment" চাপে।
create table if not exists invoices (
  id uuid default gen_random_uuid() primary key,
  project_id uuid not null references projects(id) on delete cascade,
  client_id uuid not null references clients(id) on delete cascade,
  payment_type text not null default 'milestone', -- deposit | milestone | final | additional
  amount numeric not null,
  currency text not null default 'BDT',
  description text,
  due_date date,
  payment_method text,
  status text not null default 'pending', -- pending | processing | paid | failed | cancelled | refunded
  notify_client boolean not null default true,
  created_by uuid references profiles(id),
  created_at timestamptz default now()
);
create index if not exists idx_invoices_project on invoices(project_id);
create index if not exists idx_invoices_client on invoices(client_id);

create table if not exists payments (
  id uuid default gen_random_uuid() primary key,
  invoice_id uuid not null references invoices(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  client_id uuid not null references clients(id) on delete cascade,
  amount numeric,
  payment_method text,
  transaction_id text,
  payment_date date,
  notes text,
  submitted_by text not null default 'client', -- client | team
  confirmed_by uuid references profiles(id),
  confirmed_at timestamptz,
  created_at timestamptz default now()
);
create index if not exists idx_payments_invoice on payments(invoice_id);

alter table invoices enable row level security;
alter table payments enable row level security;

drop policy if exists "team can read invoices" on invoices;
drop policy if exists "team can write invoices" on invoices;
drop policy if exists "team can update invoices" on invoices;
drop policy if exists "client can read own invoices" on invoices;
create policy "team can read invoices" on invoices for select using (public.is_team_member());
create policy "team can write invoices" on invoices for insert with check (public.is_team_member());
create policy "team can update invoices" on invoices for update using (public.is_team_member());
create policy "client can read own invoices" on invoices for select using (
  exists (select 1 from clients where clients.id = invoices.client_id and clients.user_id = auth.uid())
);

drop policy if exists "team can read payments" on payments;
drop policy if exists "team can write payments" on payments;
drop policy if exists "team can update payments" on payments;
drop policy if exists "client can read own payments" on payments;
create policy "team can read payments" on payments for select using (public.is_team_member());
create policy "team can write payments" on payments for insert with check (public.is_team_member());
create policy "team can update payments" on payments for update using (public.is_team_member());
create policy "client can read own payments" on payments for select using (
  exists (select 1 from clients where clients.id = payments.client_id and clients.user_id = auth.uid())
);

create or replace function public.submit_payment(
  p_invoice_id uuid, p_amount numeric, p_method text, p_transaction_id text, p_payment_date date, p_notes text
)
returns uuid
language plpgsql
security definer
as $$
declare
  v_project_id uuid;
  v_client_id uuid;
  v_client_user_id uuid;
  v_payment_id uuid;
begin
  select invoices.project_id, invoices.client_id into v_project_id, v_client_id from invoices where invoices.id = p_invoice_id;
  if v_client_id is null then
    raise exception 'Invoice not found';
  end if;

  select clients.user_id into v_client_user_id from clients where clients.id = v_client_id;
  if v_client_user_id is null or v_client_user_id != auth.uid() then
    raise exception 'Not authorized';
  end if;

  insert into payments (invoice_id, project_id, client_id, amount, payment_method, transaction_id, payment_date, notes, submitted_by)
  values (p_invoice_id, v_project_id, v_client_id, p_amount, p_method, p_transaction_id, p_payment_date, p_notes, 'client')
  returning id into v_payment_id;

  update invoices set status = 'processing' where id = p_invoice_id and status = 'pending';

  return v_payment_id;
end;
$$;
grant execute on function public.submit_payment(uuid, numeric, text, text, date, text) to authenticated;

-- ক্লায়েন্ট নিজের প্রজেক্টের PM/অ্যাকাউন্ট ম্যানেজারের নাম-ছবি দেখতে পারবে (Screen 9-এর
-- "Project Manager / Client Contact") — পুরো টিম লিস্ট না, শুধু এই দুইজন।
drop policy if exists "client can read own project team contacts" on profiles;
create policy "client can read own project team contacts" on profiles for select using (
  exists (
    select 1 from projects join clients on clients.id = projects.client_id
    where clients.user_id = auth.uid() and projects.project_manager_id = profiles.id
  )
  or exists (
    select 1 from clients where clients.user_id = auth.uid() and clients.account_manager_id = profiles.id
  )
);

-- CLIENT PORTAL — ফেজ ৫: Screens 14-24 (Payment History/Receipt, Progress,
-- Feedback, Messages, Files, Approvals, Change Requests, Updates, Final
-- Delivery, Completion)।

-- Screen 15 রিসিট নাম্বার — payment confirm করার সময় সেট হয়।
alter table payments add column if not exists receipt_number text;

-- Screen 16 — প্রতিটা milestone-এর ছোট বিবরণ (আগে শুধু title ছিল)।
alter table milestones add column if not exists description text;

-- Screen 19 — admin কোনো ফাইল ক্লায়েন্ট থেকে লুকিয়ে রাখতে পারবে (Share/Hide)।
alter table client_files add column if not exists hidden_from_client boolean not null default false;
drop policy if exists "client can read own files" on client_files;
create policy "client can read own files" on client_files for select using (
  not hidden_from_client and exists (select 1 from clients where clients.id = client_files.client_id and clients.user_id = auth.uid())
);
drop policy if exists "team can update client_files" on client_files;
create policy "team can update client_files" on client_files for update using (public.is_team_member());

-- Screen 23/24 — ফাইনাল ডেলিভারি/প্রজেক্ট কমপ্লিশনের জন্য প্রজেক্ট-লেভেল স্টেট।
alter table projects add column if not exists final_delivery_status text; -- null | ready | approved | changes_requested
alter table projects add column if not exists final_delivery_notes text;
alter table projects add column if not exists completed_at timestamptz;

-- Screen 17 — FEEDBACK
create table if not exists client_feedback (
  id uuid default gen_random_uuid() primary key,
  project_id uuid not null references projects(id) on delete cascade,
  client_id uuid not null references clients(id) on delete cascade,
  title text not null,
  description text,
  attachment_url text,
  status text not null default 'new', -- new | in_progress | resolved | rejected
  assigned_to uuid references profiles(id),
  converted_task_id uuid references tasks(id) on delete set null,
  created_at timestamptz default now(),
  resolved_at timestamptz
);
create index if not exists idx_client_feedback_project on client_feedback(project_id);
alter table client_feedback enable row level security;
drop policy if exists "team can read client_feedback" on client_feedback;
drop policy if exists "team can update client_feedback" on client_feedback;
drop policy if exists "client can read own feedback" on client_feedback;
drop policy if exists "client can write own feedback" on client_feedback;
create policy "team can read client_feedback" on client_feedback for select using (public.is_team_member());
create policy "team can update client_feedback" on client_feedback for update using (public.is_team_member());
create policy "client can read own feedback" on client_feedback for select using (
  exists (select 1 from clients where clients.id = client_feedback.client_id and clients.user_id = auth.uid())
);
create policy "client can write own feedback" on client_feedback for insert with check (
  exists (select 1 from clients where clients.id = client_feedback.client_id and clients.user_id = auth.uid())
);

-- Screen 18 — MESSAGES (ইন্টারনাল টিম চ্যাট/discussions থেকে আলাদা)
create table if not exists client_messages (
  id uuid default gen_random_uuid() primary key,
  project_id uuid not null references projects(id) on delete cascade,
  client_id uuid not null references clients(id) on delete cascade,
  sender text not null, -- client | team
  sender_id uuid references profiles(id),
  message text,
  attachment_url text,
  created_at timestamptz default now(),
  read_at timestamptz
);
create index if not exists idx_client_messages_project on client_messages(project_id, created_at);
alter table client_messages enable row level security;
drop policy if exists "team can read client_messages" on client_messages;
drop policy if exists "team can write client_messages" on client_messages;
drop policy if exists "team can update client_messages" on client_messages;
drop policy if exists "client can read own messages" on client_messages;
drop policy if exists "client can write own messages" on client_messages;
drop policy if exists "client can update own messages" on client_messages;
create policy "team can read client_messages" on client_messages for select using (public.is_team_member());
create policy "team can write client_messages" on client_messages for insert with check (public.is_team_member() and sender = 'team');
create policy "team can update client_messages" on client_messages for update using (public.is_team_member());
create policy "client can read own messages" on client_messages for select using (
  exists (select 1 from clients where clients.id = client_messages.client_id and clients.user_id = auth.uid())
);
create policy "client can write own messages" on client_messages for insert with check (
  sender = 'client' and exists (select 1 from clients where clients.id = client_messages.client_id and clients.user_id = auth.uid())
);
create policy "client can update own messages" on client_messages for update using (
  exists (select 1 from clients where clients.id = client_messages.client_id and clients.user_id = auth.uid())
);

-- CLIENT PORTAL — ফেজ ১৬: Screen 18 (Messages) রিডিজাইন। real sender_id দিয়ে
-- conversation গ্রুপিং (নতুন কোনো ডুপ্লিকেট conversation/thread টেবিল লাগেনি —
-- একই project-এর একটাই real থ্রেড, sender অনুযায়ী client-side গ্রুপ করা হয়,
-- "Starred" localStorage-এ, ডিভাইস-লোকাল — কোনো fake server-side sync দাবি করা
-- হচ্ছে না)। attachment এখন real filename/size/type সহ (আগে শুধু URL ছিল)।
alter table client_messages add column if not exists attachment_name text;
alter table client_messages add column if not exists attachment_size bigint;
alter table client_messages add column if not exists attachment_type text;

-- ক্লায়েন্ট এখন যেকোনো real sender-এর প্রোফাইল (নাম/role/avatar) দেখতে পারবে যে
-- তাকে অন্তত একটা মেসেজ পাঠিয়েছে (আগে শুধু project_manager-এর প্রোফাইল দেখা যেত,
-- অন্য টিম মেম্বার রিপ্লাই করলে নাম না পেয়ে জেনেরিক ফলব্যাকে পড়ে যেত)।
drop policy if exists "client can read message sender profiles" on profiles;
create policy "client can read message sender profiles" on profiles for select using (
  exists (
    select 1 from client_messages join clients on clients.id = client_messages.client_id
    where client_messages.sender_id = profiles.id and clients.user_id = auth.uid()
  )
);

-- Screen 20 — APPROVALS
create table if not exists client_approvals (
  id uuid default gen_random_uuid() primary key,
  project_id uuid not null references projects(id) on delete cascade,
  client_id uuid not null references clients(id) on delete cascade,
  item text not null,
  status text not null default 'awaiting', -- awaiting | approved | changes_requested
  comment text,
  attachment_url text,
  created_by uuid references profiles(id),
  created_at timestamptz default now(),
  responded_at timestamptz
);
create index if not exists idx_client_approvals_project on client_approvals(project_id);
alter table client_approvals enable row level security;
drop policy if exists "team can read client_approvals" on client_approvals;
drop policy if exists "team can write client_approvals" on client_approvals;
drop policy if exists "client can read own approvals" on client_approvals;
drop policy if exists "client can respond own approvals" on client_approvals;
create policy "team can read client_approvals" on client_approvals for select using (public.is_team_member());
create policy "team can write client_approvals" on client_approvals for insert with check (public.is_team_member());
create policy "client can read own approvals" on client_approvals for select using (
  exists (select 1 from clients where clients.id = client_approvals.client_id and clients.user_id = auth.uid())
);
create policy "client can respond own approvals" on client_approvals for update using (
  exists (select 1 from clients where clients.id = client_approvals.client_id and clients.user_id = auth.uid())
);

-- Screen 21 — CHANGE REQUESTS (ক্লায়েন্ট তৈরি করে, শুধু টিম রিভিউ/আপডেট করতে পারে)
create table if not exists change_requests (
  id uuid default gen_random_uuid() primary key,
  project_id uuid not null references projects(id) on delete cascade,
  client_id uuid not null references clients(id) on delete cascade,
  title text not null,
  description text,
  reason text,
  attachment_url text,
  status text not null default 'pending', -- pending | under_review | approved | rejected
  additional_cost numeric,
  additional_time text,
  admin_notes text,
  converted_task_id uuid references tasks(id) on delete set null,
  created_at timestamptz default now(),
  resolved_at timestamptz
);
create index if not exists idx_change_requests_project on change_requests(project_id);
alter table change_requests enable row level security;
drop policy if exists "team can read change_requests" on change_requests;
drop policy if exists "team can update change_requests" on change_requests;
drop policy if exists "client can read own change_requests" on change_requests;
drop policy if exists "client can write own change_requests" on change_requests;
create policy "team can read change_requests" on change_requests for select using (public.is_team_member());
create policy "team can update change_requests" on change_requests for update using (public.is_team_member());
create policy "client can read own change_requests" on change_requests for select using (
  exists (select 1 from clients where clients.id = change_requests.client_id and clients.user_id = auth.uid())
);
create policy "client can write own change_requests" on change_requests for insert with check (
  exists (select 1 from clients where clients.id = change_requests.client_id and clients.user_id = auth.uid())
);

-- Screen 22 — PROJECT UPDATES (টিম পাবলিশ করে, ক্লায়েন্ট শুধু পড়ে)
create table if not exists project_updates (
  id uuid default gen_random_uuid() primary key,
  project_id uuid not null references projects(id) on delete cascade,
  client_id uuid not null references clients(id) on delete cascade,
  title text not null,
  description text,
  attachment_url text,
  notify_client boolean not null default true,
  author_id uuid references profiles(id),
  created_at timestamptz default now()
);
create index if not exists idx_project_updates_project on project_updates(project_id, created_at);
alter table project_updates enable row level security;
drop policy if exists "team can read project_updates" on project_updates;
drop policy if exists "team can write project_updates" on project_updates;
drop policy if exists "client can read own updates" on project_updates;
create policy "team can read project_updates" on project_updates for select using (public.is_team_member());
create policy "team can write project_updates" on project_updates for insert with check (public.is_team_member());
create policy "client can read own updates" on project_updates for select using (
  exists (select 1 from clients where clients.id = project_updates.client_id and clients.user_id = auth.uid())
);

-- CLIENT PORTAL — ফেজ ৬: Screen 4 (Onboarding) রিডিজাইনে নতুন যোগ হওয়া ফিল্ড।
alter table clients add column if not exists preferred_contact_method text;
alter table clients add column if not exists country text;
alter table clients add column if not exists timezone text;
alter table client_requirements add column if not exists competitors text;
alter table client_requirements add column if not exists existing_assets text;
alter table client_requirements add column if not exists priority text default 'normal';

-- CLIENT PORTAL — ফেজ ৭: Screen 5 (Empty Dashboard) রিডিজাইন। এডমিন client-এর
-- কাছে অতিরিক্ত তথ্য চাইলে (Screen 7-এর নতুন "Request Information" অ্যাকশন) সেটা
-- এখানে সেভ হয়, ড্যাশবোর্ডে "Action Required" স্টেট হিসেবে দেখা যায়।
alter table clients add column if not exists admin_request text;
alter table clients add column if not exists admin_request_at timestamptz;

-- Screen 5-এর Recent Activity টাইমলাইনের জন্য — ক্লায়েন্ট নিজের entity_type='client'
-- অ্যাক্টিভিটি পড়তে পারবে (আগে শুধু insert পলিসি ছিল, select ছিল না)।
drop policy if exists "client can read own activity" on activity_log;
create policy "client can read own activity" on activity_log for select using (
  entity_type = 'client' and exists (select 1 from clients where clients.id = activity_log.entity_id and clients.user_id = auth.uid())
);

-- CLIENT PORTAL — ফেজ ৮: Screen 6 (Admin Client List) রিডিজাইন। "Archive Client"
-- আলাদা boolean হিসেবে রাখা হয়েছে (clients.status ওভাররাইট না করে) যাতে আর্কাইভ
-- করার আগের আসল স্টেজ (active/discussion/completed ইত্যাদি) হারিয়ে না যায় —
-- "Unarchive" করলে ঠিক আগের স্টেটাসেই ফিরে যায়।
alter table clients add column if not exists is_archived boolean not null default false;

-- CLIENT PORTAL — ফেজ ৯: Screen 7 (Admin Client Details) রিডিজাইন। "Internal Notes"-এর
-- জন্য নতুন টেবিল — ক্লায়েন্টের একক notes ফিল্ড ওভাররাইট না করে (সেটা এখনো Edit
-- Client মোডালে আছে), একাধিক timestamped/authored নোট রাখার জন্য (comments
-- টেবিলের মতোই প্যাটার্ন, শুধু টিমের জন্য — ক্লায়েন্ট এটা কখনো দেখে না)।
create table if not exists client_notes (
  id uuid default gen_random_uuid() primary key,
  client_id uuid not null references clients(id) on delete cascade,
  author_id uuid references profiles(id) on delete set null,
  body text not null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index if not exists idx_client_notes_client on client_notes(client_id, created_at desc);

alter table client_notes enable row level security;
drop policy if exists "team can read client_notes" on client_notes;
drop policy if exists "team can write client_notes" on client_notes;
drop policy if exists "team can update client_notes" on client_notes;
drop policy if exists "team can delete client_notes" on client_notes;
create policy "team can read client_notes" on client_notes for select using (public.is_team_member());
create policy "team can write client_notes" on client_notes for insert with check (public.is_team_member());
create policy "team can update client_notes" on client_notes for update using (public.is_team_member());
create policy "team can delete client_notes" on client_notes for delete using (public.is_team_member());

-- CLIENT PORTAL — ফেজ ১০: Screen 8 (Create Project) রিডিজাইন।
-- scope_note/deliverables_note ছোট formatted-text কলাম হিসেবে রাখা হয়েছে —
-- structured scope/deliverables টেবিল বানানো হয়নি যেহেতু SOW টেবিল (Screen 10-11)-ই
-- আসল structured scope/deliverables/payment_terms রাখে; এখানে শুধু agency-র
-- initial planning নোট, যেটা পরে SOW বানানোর সময় রেফারেন্স হিসেবে কাজে লাগবে।
alter table projects add column if not exists scope_note text;
alter table projects add column if not exists deliverables_note text;
alter table projects add column if not exists payment_structure text; -- full | deposit_final | milestones | custom

-- client_visible=false দিয়ে প্রজেক্ট client portal-এ লুকানো থাকে (Screen 5/9
-- কোনো কোড পরিবর্তন ছাড়াই এই RLS পলিসিতেই real-এ কাজ করে — hidden প্রজেক্ট
-- client-এর কাছে row-ই আসে না, তাই Screen 5 dashboard redirect করে না, Screen 9
-- সরাসরি URL দিয়েও অ্যাক্সেস করা যায় না)।
alter table projects add column if not exists client_visible boolean not null default true;
drop policy if exists "client can read own projects" on projects;
create policy "client can read own projects" on projects for select using (
  client_visible = true and exists (select 1 from clients where clients.id = projects.client_id and clients.user_id = auth.uid())
);

-- CLIENT PORTAL — ফেজ ১১: Screen 10 (SOW) রিডিজাইন। বিদ্যমান sows টেবিলের
-- scope/objectives/deliverables/timeline/payment_terms/revision_policy/
-- client_responsibilities/terms কলামগুলো অক্ষত রেখে (Screen 11-এ sign_sow()
-- এখনো ওগুলোই ব্যবহার করে) নিচের নতুন কলাম যোগ করা হলো — এগুলো commercial
-- টার্মের "স্ন্যাপশট" (প্রজেক্টের সাথে live-bound না, তাই সাইন করার পরে project
-- বদলালেও সাইন করা SOW অপরিবর্তিত থাকে) + admin-অনলি metadata।
alter table sows add column if not exists sow_number text;
alter table sows add column if not exists valid_until date;
alter table sows add column if not exists project_value numeric;
alter table sows add column if not exists currency text default 'BDT';
alter table sows add column if not exists payment_structure text;
alter table sows add column if not exists agency_responsibilities text;
alter table sows add column if not exists communication_terms text;
alter table sows add column if not exists viewed_at timestamptz;
alter table sows add column if not exists superseded_by uuid references sows(id) on delete set null;
-- status ভ্যালু বাড়লো: draft | sent | signed | superseded | cancelled
-- (কলামটা আগে থেকেই plain text, নতুন constraint লাগেনি)।

-- আগের RLS পলিসিতে status ফিল্টার ছিল না — মানে client সরাসরি Supabase কল করলে
-- draft SOW-ও পড়তে পারত (শুধু UI-তে লুকানো ছিল, real সিকিউরিটি না)। এখন draft
-- বাদে সবকিছু (sent/signed/superseded/cancelled) client পড়তে পারবে, draft
-- কখনোই RLS লেভেলেই বাইরে যাবে না।
drop policy if exists "client can read own project sows" on sows;
create policy "client can read own project sows" on sows for select using (
  status != 'draft' and exists (select 1 from projects join clients on clients.id = projects.client_id where projects.id = sows.project_id and clients.user_id = auth.uid())
);

-- Sent→Viewed ট্র্যাকিং real করার জন্য — sign_sow()-এর ঠিক একই security-definer
-- প্যাটার্ন (ক্লায়েন্টকে সরাসরি sows UPDATE পলিসি না দিয়ে, শুধু viewed_at-টাই
-- নিজের প্রজেক্টের জন্য সেট করতে দেওয়া হয়)।
create or replace function public.mark_sow_viewed(p_sow_id uuid)
returns void
language plpgsql
security definer
as $$
declare
  v_project_id uuid;
  v_client_user_id uuid;
begin
  select sows.project_id into v_project_id from sows where sows.id = p_sow_id;
  if v_project_id is null then
    raise exception 'SOW not found';
  end if;

  select clients.user_id into v_client_user_id
  from projects join clients on clients.id = projects.client_id
  where projects.id = v_project_id;

  if v_client_user_id is null or v_client_user_id != auth.uid() then
    raise exception 'Not authorized to view this SOW';
  end if;

  update sows set viewed_at = now() where id = p_sow_id and viewed_at is null;
end;
$$;
grant execute on function public.mark_sow_viewed(uuid) to authenticated;

-- CLIENT PORTAL — ফেজ ১২: Screen 11 (SOW Signature) রিডিজাইন। sows-কে একটা
-- আলাদা "sow_signatures" audit টেবিল না বানিয়ে (একটা SOW ভার্সন একবারই সাইন
-- হয় — 1:1 সম্পর্ক, আলাদা টেবিল শুধু ডুপ্লিকেশন হতো) নিজের কলামেই signature
-- method/image/confirmation রেকর্ড রাখা হলো।
alter table sows add column if not exists signature_method text; -- typed | drawn | uploaded
alter table sows add column if not exists signature_image_url text;
alter table sows add column if not exists confirmation_statements text;

-- sign_sow()-এর পুরনো ৩-প্যারামিটার সিগনেচার নতুনটার সাথে coexist করত (Postgres
-- ওভারলোড আলাদা ফাংশন হিসেবে গণ্য করে), তাই আগেরটা explicit drop করে reuse করা
-- হলো — এখন version-mismatch protection (client যে ভার্সন দেখেছে ঠিক সেটাই
-- সাইন হচ্ছে কিনা) + signature method/image/confirmation সবই এক কলে যায়।
drop function if exists public.sign_sow(uuid, text, text);

create or replace function public.sign_sow(
  p_sow_id uuid,
  p_full_name text,
  p_signature text,
  p_signature_method text default 'typed',
  p_signature_image_url text default null,
  p_confirmation_statements text default null,
  p_expected_version int default null
)
returns void
language plpgsql
security definer
as $$
declare
  v_project_id uuid;
  v_client_user_id uuid;
  v_current_version int;
begin
  select sows.project_id, sows.version into v_project_id, v_current_version from sows where sows.id = p_sow_id;
  if v_project_id is null then
    raise exception 'SOW not found';
  end if;

  select clients.user_id into v_client_user_id
  from projects join clients on clients.id = projects.client_id
  where projects.id = v_project_id;

  if v_client_user_id is null or v_client_user_id != auth.uid() then
    raise exception 'Not authorized to sign this SOW';
  end if;

  if p_expected_version is not null and p_expected_version != v_current_version then
    raise exception 'VERSION_MISMATCH';
  end if;

  update sows
  set status = 'signed',
      signed_at = now(),
      signed_by_name = p_full_name,
      signature_text = p_signature,
      signature_method = p_signature_method,
      signature_image_url = p_signature_image_url,
      confirmation_statements = p_confirmation_statements
  where id = p_sow_id and status = 'sent';

  if not found then
    raise exception 'This SOW is not awaiting signature';
  end if;
end;
$$;
grant execute on function public.sign_sow(uuid, text, text, text, text, text, int) to authenticated;

-- CLIENT PORTAL — ফেজ ১৩: SOW এডিটর সরলীকরণ (নতুন মকআপ অনুযায়ী)। এডমিন এখন
-- SOW-এর নিজস্ব Start Date/Expected Delivery সেট করে (প্রজেক্টের start_date/
-- due_date থেকে আলাদা হতে পারে) — timeline টেক্সটে এমবেড করার বদলে real date
-- কলামে রাখা হলো যাতে ফর্ম রিলোড করলে ঠিকভাবে পার্স হয়।
alter table sows add column if not exists start_date date;
alter table sows add column if not exists delivery_date date;

-- CLIENT PORTAL — ফেজ ১৪: Screen 12 (Payment Request) রিডিজাইন। বিদ্যমান invoices
-- টেবিলই রিইউজ (নতুন কোনো ডুপ্লিকেট ফাইন্যান্সিয়াল টেবিল না) — SOW-এর ঠিক same
-- draft/sent প্যাটার্ন: draft ক্লায়েন্টের কাছে RLS-এই অদৃশ্য, request_number
-- sow_number-এর মতোই অটো-জেনারেটেড, sent_at/viewed_at real ট্র্যাকিং
-- (mark_invoice_viewed RPC, mark_sow_viewed-এর security-definer প্যাটার্ন রিইউজ)।
-- internal_note client-এর কাছে RLS দিয়ে না, বরং ক্লায়েন্ট-সাইড কোয়েরি কখনো এই
-- কলাম select করে না (এই কোডবেসে সবখানে কলাম-লেভেল সুরক্ষা এভাবেই হয়, দেখুন
-- clients.admin_request-এর মতো ক্ষেত্রে যেখানে column-level RLS/view কোথাও নেই)।
alter table invoices add column if not exists request_number text;
alter table invoices add column if not exists sow_id uuid references sows(id) on delete set null;
alter table invoices add column if not exists milestone_id uuid references milestones(id) on delete set null;
alter table invoices add column if not exists percentage numeric;
alter table invoices add column if not exists client_instructions text;
alter table invoices add column if not exists internal_note text;
alter table invoices add column if not exists document_url text;
alter table invoices add column if not exists sent_at timestamptz;
alter table invoices add column if not exists viewed_at timestamptz;
alter table invoices add column if not exists cancelled_at timestamptz;
-- status ভ্যালুতে 'draft' যোগ হলো: draft | pending | processing | paid | failed |
-- cancelled | refunded (কলাম আগে থেকেই plain text, নতুন constraint লাগেনি)।
-- "Sent"/"Viewed"/"Overdue" আলাদা স্ট্যাটাস ভ্যালু না — SOW-এর isExpired প্যাটার্নের
-- মতোই sent_at/viewed_at/due_date থেকে UI-তে derive করা হয়।

drop policy if exists "client can read own invoices" on invoices;
create policy "client can read own invoices" on invoices for select using (
  status != 'draft' and exists (select 1 from clients where clients.id = invoices.client_id and clients.user_id = auth.uid())
);

create or replace function public.mark_invoice_viewed(p_invoice_id uuid)
returns void
language plpgsql
security definer
as $$
declare
  v_client_user_id uuid;
begin
  select clients.user_id into v_client_user_id
  from invoices join clients on clients.id = invoices.client_id
  where invoices.id = p_invoice_id;

  if v_client_user_id is null or v_client_user_id != auth.uid() then
    raise exception 'Not authorized to view this payment request';
  end if;

  update invoices set viewed_at = now() where id = p_invoice_id and viewed_at is null;
end;
$$;
grant execute on function public.mark_invoice_viewed(uuid) to authenticated;

-- CLIENT PORTAL — ফেজ ১৫: Screen 13 (Payment Confirmation)। বিদ্যমান payments
-- টেবিলই "payment transaction" রেকর্ড — নতুন কোনো ডুপ্লিকেট টেবিল লাগেনি। প্রতিটা
-- সাবমিশন একটা নতুন রো (correction/resubmit হলে পুরনো রো অপরিবর্তিত থাকে, audit
-- history রক্ষিত) — payments.status ভেরিফিকেশন সাব-স্টেট ট্র্যাক করে, invoices.status
-- রিকোয়েস্ট-লেভেল lifecycle ট্র্যাক করে (spec-এর "Request vs Transaction" আলাদা
-- রাখার নীতি অনুযায়ী)।
--
-- Partial payment এই আর্কিটেকচারে সাপোর্টেড না (কোথাও partial-paid ট্র্যাকিং কলাম
-- নেই) — তাই ক্লায়েন্ট-সাইডে "Amount Paid" ইচ্ছাকৃতভাবে read-only থাকবে, amount
-- mismatch/partial-paid state ফ্যাব্রিকেট করা হয়নি (spec নিজেই এই ছাড় দিয়েছে)।
alter table payments add column if not exists status text not null default 'submitted';
-- submitted | correction_requested | unable_to_verify | confirmed
alter table payments add column if not exists proof_url text;
alter table payments add column if not exists sender_name text;
alter table payments add column if not exists correction_reason text;
alter table payments add column if not exists correction_requested_at timestamptz;
alter table payments add column if not exists correction_requested_by uuid references profiles(id);

-- ফেজ ১৫-এর আগে confirm করা পুরনো payments রো-গুলো default 'submitted' পেয়ে
-- যেত — সেগুলোকে ঠিক করে 'confirmed'-এ আনা হলো।
update payments set status = 'confirmed' where confirmed_at is not null and status = 'submitted';

-- submit_payment()-এ proof_url/sender_name যোগ + real duplicate-submission guard
-- (আগে শুধু invoices UPDATE-এ status='pending' চেক হতো, payments INSERT
-- unconditionally হয়ে যেত — এখন insert-এর আগেই invoice-এর বর্তমান status চেক হয়)।
drop function if exists public.submit_payment(uuid, numeric, text, text, date, text);

create or replace function public.submit_payment(
  p_invoice_id uuid,
  p_amount numeric,
  p_method text,
  p_transaction_id text,
  p_payment_date date,
  p_notes text,
  p_proof_url text default null,
  p_sender_name text default null
)
returns uuid
language plpgsql
security definer
as $$
declare
  v_project_id uuid;
  v_client_id uuid;
  v_client_user_id uuid;
  v_status text;
  v_payment_id uuid;
begin
  select invoices.project_id, invoices.client_id, invoices.status into v_project_id, v_client_id, v_status from invoices where invoices.id = p_invoice_id;
  if v_client_id is null then
    raise exception 'Invoice not found';
  end if;

  select clients.user_id into v_client_user_id from clients where clients.id = v_client_id;
  if v_client_user_id is null or v_client_user_id != auth.uid() then
    raise exception 'Not authorized';
  end if;

  if v_status != 'pending' then
    raise exception 'This payment request is not currently accepting confirmation.';
  end if;

  insert into payments (invoice_id, project_id, client_id, amount, payment_method, transaction_id, payment_date, notes, submitted_by, status, proof_url, sender_name)
  values (p_invoice_id, v_project_id, v_client_id, p_amount, p_method, p_transaction_id, p_payment_date, p_notes, 'client', 'submitted', p_proof_url, p_sender_name)
  returning id into v_payment_id;

  update invoices set status = 'processing' where id = p_invoice_id;

  return v_payment_id;
end;
$$;
grant execute on function public.submit_payment(uuid, numeric, text, text, date, text, text, text) to authenticated;

-- CLIENT PORTAL — ফেজ ১৭: Screen 19 (Files) রিডিজাইন। client_files-এই real
-- uploaded_by_id যোগ হলো (Messages-এ sender_id-এর ঠিক same প্যাটার্ন) — এখন
-- "Shared By" কলামে real আপলোডকারী টিম মেম্বারের নাম/role/avatar দেখানো যাবে,
-- আগের মতো জেনেরিক "Team" না। "Folders" real category কলাম থেকেই আসে (নতুন
-- কোনো folders টেবিল বানানো হয়নি) — শুধু যে category-তে আসলেই ফাইল আছে সেটাই
-- একটা "folder" হিসেবে দেখায়।
alter table client_files add column if not exists uploaded_by_id uuid references profiles(id);

-- ক্লায়েন্ট এখন যেকোনো real uploader-এর প্রোফাইল (নাম/role/avatar) দেখতে পারবে
-- যে তাকে অন্তত একটা ফাইল শেয়ার করেছে (Messages-এর sender-profile পলিসির
-- সাথে সামঞ্জস্যপূর্ণ)।
drop policy if exists "client can read file uploader profiles" on profiles;
create policy "client can read file uploader profiles" on profiles for select using (
  exists (
    select 1 from client_files join clients on clients.id = client_files.client_id
    where client_files.uploaded_by_id = profiles.id and clients.user_id = auth.uid()
  )
);

-- SOW Module rebuild — ফেজ ১৮: Agency (agency-side) সিগনেচার। আগে "Agency"
-- sig-block-এ একটা হার্ডকোডেড "Confirmed" ব্যাজ দেখাত (SOW sent হলেই, কোনো
-- real signature action ছাড়াই) — যেটা client-এর real সিগনেচার ব্লকের পাশে
-- বসে থাকায় বিভ্রান্তিকর ছিল। এখন client-এর মতোই real capture (Type/Draw/
-- Upload) — admin টিম মেম্বার "Sign as Agency" চাপলে এই কলামগুলো real ডেটা
-- দিয়ে ভরে। কোনো নতুন RLS পলিসি লাগেনি — sows-এ team-এর আগে থেকেই পূর্ণ
-- read/write আছে ("team can update sows"), আর client-এর "client can read own
-- project sows" পলিসি পুরো রো (select *) রিটার্ন করে বলে নতুন কলামগুলোও এমনিতেই
-- দেখা যাবে।
alter table sows add column if not exists agency_signed_by uuid references profiles(id);
alter table sows add column if not exists agency_signed_at timestamptz;
alter table sows add column if not exists agency_signer_name text;
alter table sows add column if not exists agency_signature_method text; -- typed | drawn | uploaded
alter table sows add column if not exists agency_signature_image_url text;

-- SOW Module rebuild — ফেজ ১৯: Documents/Attachments (SOW-11)। sows.document_url
-- একটাই ফাইল ধরে রাখতে পারত (MSA)। এখন multi-file real সাপোর্টের জন্য আলাদা
-- sow_documents টেবিল — প্রতিটা SOW ভার্সনে একাধিক real Drive ফাইল অ্যাটাচ করা
-- যাবে (reference material, additional contracts, ইত্যাদি), sows.document_url
-- আগের মতোই MSA-এর জন্য থেকে যায়।
create table if not exists sow_documents (
  id uuid default gen_random_uuid() primary key,
  sow_id uuid not null references sows(id) on delete cascade,
  file_name text not null,
  file_url text not null,
  file_size bigint,
  file_type text,
  uploaded_by uuid references profiles(id),
  uploaded_at timestamptz default now()
);
create index if not exists idx_sow_documents_sow on sow_documents(sow_id);

alter table sow_documents enable row level security;
drop policy if exists "team can read sow_documents" on sow_documents;
drop policy if exists "team can write sow_documents" on sow_documents;
drop policy if exists "team can delete sow_documents" on sow_documents;
drop policy if exists "client can read own project sow_documents" on sow_documents;
create policy "team can read sow_documents" on sow_documents for select using (public.is_team_member());
create policy "team can write sow_documents" on sow_documents for insert with check (public.is_team_member());
create policy "team can delete sow_documents" on sow_documents for delete using (public.is_team_member());
create policy "client can read own project sow_documents" on sow_documents for select using (
  exists (
    select 1 from sows join projects on projects.id = sows.project_id join clients on clients.id = projects.client_id
    where sows.id = sow_documents.sow_id and sows.status != 'draft' and clients.user_id = auth.uid()
  )
);

-- ============================================
-- BUDGET & QUOTE GENERATOR — ফেজ ২০ (Phase 1: foundation)
--
-- নতুন ইন্টারনাল টুল: যেকোনো টিম মেম্বার এক মিনিটের মধ্যে ক্লায়েন্টকে
-- consistent, approved প্রাইসিং সহ প্রফেশনাল কোট দিতে পারবে। বিদ্যমান
-- profiles.is_admin-ই এখানে Admin/Member পার্মিশন — নতুন কোনো role টেবিল
-- বানানো হয়নি। is_team_member()-এর প্যাটার্নেই একটা নতুন is_admin() SQL
-- ফাংশন যোগ হলো, কারণ এখন প্রথমবারের মতো সত্যিকারের "শুধু admin লিখতে
-- পারবে, বাকি team member শুধু পড়তে পারবে" এর দরকার হচ্ছে (আগে কোনো টেবিলেই
-- RLS-লেভেলে admin-vs-member আলাদা করা হয়নি, শুধু UI-তে লুকানো হতো অথবা
-- /api/team/* এর মতো service-role API route ব্যবহার হতো)।
create or replace function public.is_admin()
returns boolean
language sql
security definer
stable
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and is_admin = true
  );
$$;

-- Quote number রেস-কন্ডিশন-মুক্ত করতে real sequence + security-definer
-- ফাংশন — SOW/Payment নাম্বারের মতো ক্লায়েন্ট-সাইড count() থেকে হিসাব করা
-- না (যেটাতে থিওরিটিক্যালি দুইজন একসাথে সেভ করলে ডুপ্লিকেট নাম্বার হতে
-- পারত)। বছর অনুযায়ী রিসেট হয় না, সবসময় বাড়তেই থাকে — কিন্তু কখনো collide
-- করবে না, যেটাই এখানে আসল প্রায়োরিটি।
create sequence if not exists budget_quote_number_seq;
create or replace function public.generate_budget_quote_number()
returns text
language plpgsql
security definer
as $$
declare
  v_num bigint;
begin
  v_num := nextval('budget_quote_number_seq');
  return 'QT-' || to_char(now(), 'YYYY') || '-' || lpad(v_num::text, 4, '0');
end;
$$;

create table if not exists budget_categories (
  id uuid default gen_random_uuid() primary key,
  name text not null,
  slug text not null unique,
  created_at timestamptz default now()
);

create table if not exists budget_services (
  id uuid default gen_random_uuid() primary key,
  category_id uuid references budget_categories(id),
  name text not null,
  slug text not null unique,
  brief text,
  keywords text,
  starter_min numeric check (starter_min is null or starter_min >= 0),
  starter_max numeric check (starter_max is null or starter_max >= 0),
  standard_min numeric check (standard_min is null or standard_min >= 0),
  standard_max numeric check (standard_max is null or standard_max >= 0),
  advanced_min numeric check (advanced_min is null or advanced_min >= 0),
  advanced_max numeric check (advanced_max is null or advanced_max >= 0),
  currency text not null default 'BDT' check (currency in ('BDT', 'INR', 'USD', 'GBP')),
  status text not null default 'active' check (status in ('active', 'archived')),
  created_by uuid references profiles(id),
  updated_by uuid references profiles(id),
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  constraint budget_services_starter_range check (starter_min is null or starter_max is null or starter_min <= starter_max),
  constraint budget_services_standard_range check (standard_min is null or standard_max is null or standard_min <= standard_max),
  constraint budget_services_advanced_range check (advanced_min is null or advanced_max is null or advanced_min <= advanced_max)
);
create index if not exists idx_budget_services_category on budget_services(category_id);

create table if not exists budget_quotes (
  id uuid default gen_random_uuid() primary key,
  quote_number text not null unique default public.generate_budget_quote_number(),
  client_name text,
  company_name text,
  project_name text,
  service_id uuid references budget_services(id),
  -- historical snapshot — sql/schema.sql-এর ফেজ ২০ ডিজাইন নোট: পুরনো quote
  -- কখনোই বর্তমান budget_services প্রাইসের সাথে join করে দেখানো হবে না,
  -- তৈরির সময়কার দাম এখানেই স্থায়ীভাবে থেকে যায়।
  service_name_snapshot text not null,
  service_brief_snapshot text,
  starter_min_snapshot numeric,
  starter_max_snapshot numeric,
  standard_min_snapshot numeric,
  standard_max_snapshot numeric,
  advanced_min_snapshot numeric,
  advanced_max_snapshot numeric,
  currency_snapshot text not null,
  selected_packages text[] not null default '{starter,standard,advanced}',
  discount numeric,
  custom_note text,
  estimated_timeline text,
  valid_until date,
  generated_message text,
  message_style text not null default 'professional',
  created_by uuid references profiles(id) not null,
  created_at timestamptz default now()
);
create index if not exists idx_budget_quotes_created_by on budget_quotes(created_by);
create index if not exists idx_budget_quotes_service on budget_quotes(service_id);

create table if not exists budget_message_templates (
  id uuid default gen_random_uuid() primary key,
  type text not null unique check (type in ('professional', 'friendly', 'short', 'whatsapp')),
  name text not null,
  template text not null,
  active boolean not null default true,
  updated_at timestamptz default now()
);

-- singleton row (id সবসময় true) — টিম-লেভেল ব্র্যান্ডিং/ডিফল্ট সেটিংস
create table if not exists budget_settings (
  id boolean primary key default true check (id),
  team_name text not null default 'FLOW 53',
  website text,
  contact_email text,
  contact_phone text,
  default_currency text not null default 'BDT' check (default_currency in ('BDT', 'INR', 'USD', 'GBP')),
  logo_url text,
  brand_accent text not null default '#5B4FE8',
  card_footer text,
  default_validity_days integer not null default 14,
  default_message_style text not null default 'professional',
  show_starter_default boolean not null default true,
  show_standard_default boolean not null default true,
  show_advanced_default boolean not null default true,
  updated_at timestamptz default now(),
  updated_by uuid references profiles(id)
);
insert into budget_settings (id) values (true) on conflict do nothing;

alter table budget_categories enable row level security;
alter table budget_services enable row level security;
alter table budget_quotes enable row level security;
alter table budget_message_templates enable row level security;
alter table budget_settings enable row level security;

drop policy if exists "team can read budget_categories" on budget_categories;
drop policy if exists "admin can write budget_categories" on budget_categories;
drop policy if exists "admin can update budget_categories" on budget_categories;
create policy "team can read budget_categories" on budget_categories for select using (public.is_team_member());
create policy "admin can write budget_categories" on budget_categories for insert with check (public.is_admin());
create policy "admin can update budget_categories" on budget_categories for update using (public.is_admin());

drop policy if exists "team can read budget_services" on budget_services;
drop policy if exists "admin can write budget_services" on budget_services;
drop policy if exists "admin can update budget_services" on budget_services;
create policy "team can read budget_services" on budget_services for select using (public.is_team_member());
create policy "admin can write budget_services" on budget_services for insert with check (public.is_admin());
create policy "admin can update budget_services" on budget_services for update using (public.is_admin());

drop policy if exists "team can read budget_quotes" on budget_quotes;
drop policy if exists "team can create budget_quotes" on budget_quotes;
create policy "team can read budget_quotes" on budget_quotes for select using (public.is_team_member());
create policy "team can create budget_quotes" on budget_quotes for insert with check (public.is_team_member() and created_by = auth.uid());
-- ইচ্ছাকৃতভাবে কোনো update/delete পলিসি নেই — quote একবার সেভ হলে immutable
-- audit রেকর্ড থাকে (তাই স্ন্যাপশট কলামগুলো), Duplicate Quote ফিচার সবসময়
-- নতুন রো বানাবে, পুরনোটা এডিট করবে না।

drop policy if exists "team can read budget_message_templates" on budget_message_templates;
drop policy if exists "admin can write budget_message_templates" on budget_message_templates;
create policy "team can read budget_message_templates" on budget_message_templates for select using (public.is_team_member());
create policy "admin can write budget_message_templates" on budget_message_templates for update using (public.is_admin());

drop policy if exists "team can read budget_settings" on budget_settings;
drop policy if exists "admin can write budget_settings" on budget_settings;
create policy "team can read budget_settings" on budget_settings for select using (public.is_team_member());
create policy "admin can write budget_settings" on budget_settings for update using (public.is_admin());

-- ============================================
-- BUDGET & QUOTE GENERATOR — ফেজ ২১ (Phase 2: real seed data)
-- ইউজারের শেয়ার করা আসল প্রাইসিং শিট থেকে ৭টা ক্যাটাগরি + ১৪টা সার্ভিস।
-- idempotent (slug-এ conflict হলে কিছুই করবে না) — একাধিকবার রান করলেও
-- ডুপ্লিকেট হবে না।
insert into budget_categories (name, slug) values
  ('Website', 'website'),
  ('Landing Page', 'landing-page'),
  ('Dashboard', 'dashboard'),
  ('Web App', 'web-app'),
  ('Mobile App', 'mobile-app'),
  ('E-commerce', 'ecommerce'),
  ('SaaS', 'saas')
on conflict (slug) do nothing;

insert into budget_services (category_id, name, slug, brief, keywords, starter_min, starter_max, standard_min, standard_max, advanced_min, advanced_max, currency)
select c.id, v.name, v.slug, v.brief, v.keywords, v.starter_min, v.starter_max, v.standard_min, v.standard_max, v.advanced_min, v.advanced_max, 'BDT'
from (values
  ('website', 'Single Page UI Design', 'single-page-ui-design', 'One individual page such as About, Contact, Services, Pricing, Profile, etc.', 'single page, one page, about page, contact page', 5000, 7000, 7000, 10000, 10000, 15000),
  ('landing-page', 'Landing Page UI/UX', 'landing-page-ui-ux', 'Conversion-focused landing page with hero, features, benefits, CTA, testimonials, FAQ and other sections.', 'landing page, conversion, marketing page', 8000, 12000, 12000, 18000, 18000, 30000),
  ('website', 'Small Website — 3–5 Pages', 'small-website-3-5-pages', 'Small business, portfolio, agency or service website with essential pages and consistent visual design.', 'small website, portfolio site, agency website', 20000, 30000, 30000, 45000, 45000, 65000),
  ('website', 'Business Website — 6–10 Pages', 'business-website-6-10-pages', 'Larger company website with multiple services, content pages, forms and responsive layouts.', 'business website, company website, corporate site', 40000, 55000, 55000, 80000, 80000, 120000),
  ('ecommerce', 'E-commerce Website UI/UX', 'ecommerce-website-ui-ux', 'Online store including homepage, product listing, product details, cart, checkout and account-related flows.', 'ecommerce, online shop, online store, shopping cart', 35000, 50000, 50000, 80000, 80000, 130000),
  ('dashboard', 'Dashboard UI/UX', 'dashboard-ui-ux', 'Admin, analytics or management dashboard with navigation, cards, charts, tables, filters and common states.', 'dashboard, admin panel, analytics, management system', 25000, 35000, 35000, 55000, 55000, 90000),
  ('web-app', 'Small Web App — 5–10 Screens', 'small-web-app-5-10-screens', 'Focused web application with login, dashboard, profile, forms, settings and basic user workflows.', 'small web app, small application', 35000, 50000, 50000, 75000, 75000, 100000),
  ('web-app', 'Medium Web App — 10–20 Screens', 'medium-web-app-10-20-screens', 'Multi-feature product with dashboards, forms, tables, account management and multiple user flows.', 'medium web app, mid size application', 65000, 85000, 85000, 120000, 120000, 170000),
  ('web-app', 'Large Web App — 20–30+ Screens', 'large-web-app-20-30-screens', 'Larger digital platform with multiple modules, permissions, complex workflows and extensive UI states.', 'large web app, enterprise application, platform', 100000, 130000, 130000, 180000, 180000, 250000),
  ('mobile-app', 'Mobile App — 5–10 Screens', 'mobile-app-5-10-screens', 'Small mobile application covering onboarding/login and the primary user journey.', 'mobile app, small app, ios, android', 25000, 35000, 35000, 50000, 50000, 70000),
  ('mobile-app', 'Mobile App — 10–20 Screens', 'mobile-app-10-20-screens', 'Complete mobile experience with multiple features, flows, navigation, states and reusable components.', 'mobile app, medium app, ios, android', 45000, 60000, 60000, 90000, 90000, 130000),
  ('mobile-app', 'Large Mobile App — 20–30+ Screens', 'large-mobile-app-20-30-screens', 'Larger mobile product with multiple modules, roles, complex flows and extensive interaction design.', 'large mobile app, enterprise mobile, ios, android', 75000, 100000, 100000, 140000, 140000, 200000),
  ('saas', 'SaaS Product UI/UX', 'saas-product-ui-ux', 'End-to-end SaaS product with dashboards, account management, settings, subscriptions and workflows.', 'saas, software as a service, subscription product', 80000, 120000, 120000, 180000, 180000, 300000),
  ('saas', 'Complex Digital Product', 'complex-digital-product', 'Marketplace, FinTech, ERP, CRM or multi-role platform requiring extensive UX planning and complex workflows.', 'complex product, marketplace, fintech, erp, crm', 120000, 160000, 160000, 250000, 250000, 400000)
) as v(category_slug, name, slug, brief, keywords, starter_min, starter_max, standard_min, standard_max, advanced_min, advanced_max)
join budget_categories c on c.slug = v.category_slug
on conflict (slug) do nothing;

-- ============================================
-- BUDGET & QUOTE GENERATOR — ফেজ ২২ (Phase 3/4: message templates seed)
-- lib/budgetMessage.ts-এর DEFAULT_MESSAGE_TEMPLATES-এর সাথে হুবহু মিল রেখে —
-- অ্যাডমিন পরে Settings (Phase 7)-এ এসে এডিট করতে পারবে, কিন্তু এখনই কোট
-- জেনারেট করার সময় real টেমপ্লেট থেকে মেসেজ বানাতে হবে।
insert into budget_message_templates (type, name, template, active) values
  ('professional', 'Professional', $t${{greeting_line}}

Thank you for sharing your requirements with us.

Based on your requirements, we recommend our {{service_name}} service.

{{service_brief}}

Estimated Budget
{{price_block}}

The final quotation may vary depending on the number of pages/screens, functionality, user flows, responsive requirements and overall project complexity.

Once we review the complete requirements, we can provide a fixed quotation and estimated timeline.

Best regards,
{{team_name}}$t$, true),
  ('friendly', 'Friendly', $t${{greeting_line}}

Thanks so much for reaching out about your project!

Based on what you're looking for, our {{service_name}} package would be a great fit.

{{service_brief}}

Here's a quick look at the investment:
{{price_block}}

Keep in mind these are estimated ranges — once we go over the full details together, we'll lock in an exact price and timeline.

Talk soon,
{{team_name}}$t$, true),
  ('short', 'Short', $t${{greeting_line}}

For {{service_name}}, our estimated pricing is:
{{price_block}}

Happy to share more details or hop on a quick call — just let us know!

{{team_name}}$t$, true),
  ('whatsapp', 'WhatsApp', $t${{greeting_line}}

For *{{service_name}}*, here's our estimated pricing:

{{price_block}}

Let me know if you'd like more details!
— {{team_name}}$t$, true)
on conflict (type) do nothing;

-- ============================================
-- BUDGET & QUOTE GENERATOR — ফেজ ২৩ (currency conversion)
--
-- সব সার্ভিস BDT-তে প্রাইস করা থাকে (স্পেক §11-এর নিয়ম মেনে — "do NOT
-- silently perform live currency conversion... never pretend a converted
-- price is exact without a defined exchange-rate source")। তাই কোনো লাইভ
-- FX API না — এডমিন Settings-এ রেট সেট করে (admin can write budget_settings
-- পলিসি আগে থেকেই আছে, নতুন কিছু লাগেনি), আর প্রতিটা quote সেভ হওয়ার সময়
-- যে রেট ব্যবহার হয়েছে সেটাও সেভ থাকে (exchange_rate_used) — যাতে পরে
-- এডমিন রেট বদলালেও পুরনো quote-এর কনভার্টেড দাম কখনো চুপচাপ বদলে না যায়
-- (ঠিক প্রাইস স্ন্যাপশটের মতোই একই নীতি)।
alter table budget_settings add column if not exists exchange_rate_usd numeric;
alter table budget_settings add column if not exists exchange_rate_gbp numeric;
alter table budget_settings add column if not exists exchange_rate_inr numeric;

alter table budget_quotes add column if not exists exchange_rate_used numeric;

-- ============================================
-- PROJECTS — Edit/Delete from the /projects list card menu।
-- এতদিন কোনো "team can delete projects" পলিসি ছিলই না (RLS-এ delete পলিসি
-- না থাকলে ডিফল্ট deny), তাই কেউই প্রজেক্ট ডিলিট করতে পারত না — এখন প্রথমবার
-- যোগ হলো। প্রজেক্ট ডিলিট করলে on delete cascade-এর কারণে tasks/milestones/
-- sows/invoices/payments/client_feedback/client_messages/client_approvals/
-- change_requests/project_updates সব স্থায়ীভাবে মুছে যায় — এত বড় ব্লাস্ট
-- রেডিয়াসের কাজ তাই শুধু is_admin() (Budget মডিউলে যোগ হওয়া হেল্পার)
-- প্রোফাইলদের জন্য, বাকি যেকোনো team member-এর মতোই সবাই Edit করতে পারবে
-- (আগে থেকেই থাকা "team can update projects" পলিসি অপরিবর্তিত)।
drop policy if exists "admin can delete projects" on projects;
create policy "admin can delete projects" on projects for delete using (public.is_admin());

-- ============================================
-- WEEKLY PLAN — /tasks পাতার নতুন "Weekly Plan" ট্যাব। কোনো নির্দিষ্ট
-- প্রজেক্ট/টাস্কের সাথে বাঁধা না — টিমের শেয়ার্ড "এই সপ্তাহে আমরা এটায়
-- ফোকাস করছি" ধরনের ছোট নোট, নির্দিষ্ট একটা তারিখে (plan_date) বসে। যেকোনো
-- team member add/delete করতে পারবে (এডমিন-অনলি না — এটা সবার শেয়ার্ড
-- প্ল্যানিং বোর্ড, কারো একার প্রজেক্ট না)।
create table if not exists weekly_plan_items (
  id uuid default gen_random_uuid() primary key,
  plan_date date not null,
  title text not null,
  created_by uuid references profiles(id),
  created_at timestamptz default now()
);
create index if not exists idx_weekly_plan_items_date on weekly_plan_items(plan_date);

alter table weekly_plan_items enable row level security;
drop policy if exists "team can read weekly_plan_items" on weekly_plan_items;
drop policy if exists "team can write weekly_plan_items" on weekly_plan_items;
drop policy if exists "team can delete weekly_plan_items" on weekly_plan_items;
create policy "team can read weekly_plan_items" on weekly_plan_items for select using (public.is_team_member());
create policy "team can write weekly_plan_items" on weekly_plan_items for insert with check (public.is_team_member());

-- মকআপে Add Weekly Plan মোডালে Plan date/Plan title-এর পাশাপাশি Details
-- (longer text) ফিল্ডও ছিল, আর প্রতি দিনের কার্ডে সেটা টাইটেলের নিচে ছোট
-- ধূসর টেক্সট হিসেবে দেখা যায় — তাই আলাদা কলাম যোগ হলো।
alter table weekly_plan_items add column if not exists details text;
create policy "team can delete weekly_plan_items" on weekly_plan_items for delete using (public.is_team_member());

-- এডিট ফিচার যোগ হওয়ায় update পলিসিও লাগবে (আগে শুধু insert/select/delete ছিল)
drop policy if exists "team can update weekly_plan_items" on weekly_plan_items;
create policy "team can update weekly_plan_items" on weekly_plan_items for update using (public.is_team_member());

-- প্ল্যান আইটেমের নিজস্ব to-do checklist (tasks-এর checklist_items-এর মতোই প্যাটার্ন)
create table if not exists weekly_plan_checklist_items (
  id uuid default gen_random_uuid() primary key,
  plan_item_id uuid references weekly_plan_items(id) on delete cascade,
  label text not null,
  is_done boolean default false,
  position int default 0
);
create index if not exists idx_weekly_plan_checklist_items_plan on weekly_plan_checklist_items(plan_item_id);

alter table weekly_plan_checklist_items enable row level security;
drop policy if exists "team can read weekly_plan_checklist_items" on weekly_plan_checklist_items;
drop policy if exists "team can write weekly_plan_checklist_items" on weekly_plan_checklist_items;
create policy "team can read weekly_plan_checklist_items" on weekly_plan_checklist_items for select using (public.is_team_member());
create policy "team can write weekly_plan_checklist_items" on weekly_plan_checklist_items for all using (public.is_team_member());

-- ============================================
-- SHARED TEAM WHITEBOARD — ডেটা Supabase-এ না, Google Drive-এ থাকে (একটা
-- flow53-whiteboard-state.json ফাইলে, app/api/whiteboard/route.ts দেখুন) —
-- অ্যাপের বাকি "আসল ফাইল" কন্টেন্টের (avatar/attachment/logo) মতোই। এই
-- টেবিলটা আগে চেষ্টা করা হয়েছিল, এখন আর ব্যবহার হয় না — drop করে দেওয়া হলো।
drop table if exists whiteboard_state;

-- Dashboard-এর Activity Feed-এ ডিলিট অপশন যোগ হওয়ায় — audit-trail ধরনের ডেটা
-- বলে শুধু এডমিনরাই মুছতে পারবে (আগে কোনো delete পলিসিই ছিল না)।
drop policy if exists "admin can delete activity" on activity_log;
create policy "admin can delete activity" on activity_log for delete using (public.is_admin());

-- SOW ভার্সন ড্রপডাউনে ডিলিট অপশন যোগ হওয়ায় — sows-এ আগে কোনো delete পলিসিই
-- ছিল না (ডিফল্ট-ডিনাই)। draft/cancelled(voided)/superseded ভার্সন হার্ড-ডিলিট
-- করা যাবে — এগুলো কখনো client-কে অ্যাক্টিভ অবস্থায় পাঠানো হয়নি বা ইতিমধ্যে
-- void/replace হয়ে গেছে। sent/viewed/signed ভার্সনে delete বাটন দেখানো হয় না —
-- client-এর কাছে লিংক থাকতে পারে বা সেটা লিগ্যাল সাইন করা রেকর্ড, ওখানে "Void
-- SOW"-ই সঠিক অ্যাকশন। এই পলিসিটা UI-এর একই শর্ত DB লেভেলে এনফোর্স করে।
drop policy if exists "team can delete draft sows" on sows;
create policy "team can delete draft sows" on sows for delete using (
  public.is_team_member() and status in ('draft', 'cancelled', 'superseded')
);

-- ভোট টাই হলে (একাধিক অপশনে সমান %) স্পষ্ট বিজয়ী থাকে না — একটা "স্পিন" (lottery
-- style) টাই-ব্রেকার দিয়ে ভোটের author/admin ফাইনাল ডিসিশন লক করে রাখতে পারবেন।
-- আলাদা RLS পলিসি লাগছে না — "team can write votes" (for all) আগে থেকেই এই
-- কলামগুলোর UPDATE কভার করে।
alter table votes add column if not exists winner_option_id uuid references vote_options(id) on delete set null;
alter table votes add column if not exists decided_at timestamptz;
alter table votes add column if not exists decided_by uuid references profiles(id) on delete set null;

-- Web Push (OS/browser-level) নোটিফিকেশন — টিম মেম্বারদের জন্য, বিদ্যমান
-- notifications/dispatch পাইপলাইনের তৃতীয় চ্যানেল (in-app feed + email/WhatsApp-এর
-- পাশে)। একজন ইউজারের একাধিক subscription থাকতে পারে (একাধিক ডিভাইস/ব্রাউজার)।
create table if not exists push_subscriptions (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references profiles(id) on delete cascade not null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz default now()
);
alter table push_subscriptions enable row level security;
drop policy if exists "user can manage own push_subscriptions" on push_subscriptions;
create policy "user can manage own push_subscriptions" on push_subscriptions for all using (user_id = auth.uid());

alter table profiles add column if not exists notify_push_enabled boolean default false;

-- Landing page Projects carousel (Figma 533:505 onward) shows a category pill per
-- case study (e.g. "E-Commerce", "Fintech") that the previous card-grid design didn't have.
alter table case_studies add column if not exists category text;

-- Admin dashboard-এ "Delete Client" অপশন যোগ হওয়ায় — clients-এ আগে কোনো delete
-- পলিসিই ছিল না (ডিফল্ট-ডিনাই), শুধু select/insert/update। on delete cascade
-- থাকায় client মুছলে তার files/invoices/payments/messages/feedback/approvals/
-- change_requests/notes সব একসাথে হারিয়ে যায় (projects শুধু client_id null হয়ে
-- টিকে থাকে) — এই ব্লাস্ট রেডিয়াসের জন্য is_team_member() না, শুধু is_admin()
-- (activity_log delete পলিসির মতোই)।
drop policy if exists "admin can delete clients" on clients;
create policy "admin can delete clients" on clients for delete using (public.is_admin());

-- পাবলিক ল্যান্ডিং পেজের নতুন /about পেজের Team সেকশনে প্রতিটা কো-ফাউন্ডার/
-- টিম মেম্বারের ছোট বায়ো আর Facebook/Instagram লিংক দরকার (Behance/LinkedIn
-- আগে থেকেই আছে) — ProfileMenu থেকে প্রতিটা মেম্বার নিজে নিজের তথ্য আপডেট করে।
alter table profiles add column if not exists bio text;
alter table profiles add column if not exists facebook_url text;
alter table profiles add column if not exists instagram_url text;

-- Tasks পেজে "assigned date" যোগ — due_date (ডেডলাইন, ঐচ্ছিক, টাস্ক ভেদে ভিন্ন
-- হতে পারে) থেকে আলাদা একটা কলাম, যেটা দিয়ে বোঝা যায় টাস্কটা কোন দিনের
-- কাজ-তালিকায় দেখানো হবে ("আজকের টাস্ক" পিল, টুলবারের Assigned-date ফিল্টার,
-- Team Tasks কার্ড — এই সবগুলোই এখন due_date না, assigned_date চেক করে)।
-- "not null default current_date" থাকায় আগে থেকে বিদ্যমান সব রো স্বয়ংক্রিয়ভাবে
-- আজকের তারিখে ব্যাকফিল হয়ে যাবে।
alter table tasks add column if not exists assigned_date date not null default current_date;
create index if not exists idx_tasks_assigned_date on tasks(assigned_date);

-- পাবলিক ল্যান্ডিং পেজের Testimonials সেকশন আগে ৪টা হার্ডকোড placeholder ছিল —
-- case_studies-এর মতোই এখন /portfolio অ্যাডমিন পেজ থেকে টিম নিজেই add/edit/
-- delete/reorder/publish করতে পারে। পাবলিক-রিড পলিসি লাগে না — হোমপেজ
-- getSupabaseAdmin() (service role) দিয়ে fetch করে, case_studies-এর মতোই।
create table if not exists testimonials (
  id uuid default gen_random_uuid() primary key,
  name text not null,
  role text not null,
  quote text not null,
  rating text not null default '5.0',
  avatar_url text,
  order_index int default 0,
  published boolean default false,
  created_by uuid references profiles(id),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table testimonials enable row level security;
drop policy if exists "team can read testimonials" on testimonials;
create policy "team can read testimonials" on testimonials for select using (public.is_team_member());
drop policy if exists "team can write testimonials" on testimonials;
create policy "team can write testimonials" on testimonials for insert with check (public.is_team_member());
drop policy if exists "team can update testimonials" on testimonials;
create policy "team can update testimonials" on testimonials for update using (public.is_team_member());
drop policy if exists "team can delete testimonials" on testimonials;
create policy "team can delete testimonials" on testimonials for delete using (public.is_team_member());
drop trigger if exists set_testimonials_updated_at on testimonials;
create trigger set_testimonials_updated_at before update on testimonials for each row execute procedure public.set_updated_at();

-- পাবলিক সাইটের ফুটার/FAQ-তে দেখানো যোগাযোগের তথ্য (ফোন/ইমেইল/ঠিকানা) আর
-- "Book A Call"/"Start A Project" বাটনগুলোর WhatsApp নাম্বার আগে
-- LandingFooter.tsx/app/page.tsx/LandingNav.tsx-এ আলাদা আলাদা হার্ডকোড করা
-- ছিল - এখন /portfolio থেকে এডিটযোগ্য। case_studies/testimonials-এর মতো
-- তালিকা না, একটামাত্র রো (id সবসময় 1) - lib/siteSettings.ts এটাই পড়ে।
create table if not exists site_settings (
  id int primary key default 1,
  contact_phone text,
  book_call_phone text,
  contact_email text,
  contact_email_secondary text,
  contact_address_line1 text,
  contact_address_line2 text,
  social_behance text,
  social_dribbble text,
  social_linkedin text,
  social_facebook text,
  social_instagram text,
  social_x text,
  updated_by uuid references profiles(id),
  updated_at timestamptz default now(),
  constraint site_settings_singleton check (id = 1)
);
-- site_settings টেবিলটা আগে (সোশ্যাল কলামগুলো ছাড়া) একবার তৈরি হয়ে থাকলে উপরের
-- create table if not exists কোনো নতুন কলাম যোগ করবে না - তাই এই add column
-- if not exists গুলো আলাদা করে, নতুন/পুরোনো দুই অবস্থাতেই নিরাপদে চলার জন্য।
alter table site_settings add column if not exists social_behance text;
alter table site_settings add column if not exists social_dribbble text;
alter table site_settings add column if not exists social_linkedin text;
alter table site_settings add column if not exists social_facebook text;
alter table site_settings add column if not exists social_instagram text;
alter table site_settings add column if not exists social_x text;
insert into site_settings (id, contact_phone, book_call_phone, contact_email, contact_email_secondary, contact_address_line1, contact_address_line2)
values (1, '8801996925819', '8801804409235', 'info@flow53design.com', 'flow53design@gmail.com', 'Dhaka', 'Bangladesh')
on conflict (id) do nothing;
alter table site_settings enable row level security;
drop policy if exists "team can read site settings" on site_settings;
create policy "team can read site settings" on site_settings for select using (public.is_team_member());
drop policy if exists "team can update site settings" on site_settings;
create policy "team can update site settings" on site_settings for update using (public.is_team_member());
drop trigger if exists set_site_settings_updated_at on site_settings;
create trigger set_site_settings_updated_at before update on site_settings for each row execute procedure public.set_updated_at();

-- /about পেজের Team গ্রিডে কে কততম স্লটে দেখাবে সেটা এখন /portfolio-এর "Team
-- Order" সেকশন থেকে অ্যাডমিন ঠিক করতে পারবে (case_studies/testimonials-এর
-- order_index-এর মতোই up/down সোয়াপ)। আগে fetchTeam() শুধু created_at দিয়ে
-- সাজাত, কোনো ম্যানুয়াল কন্ট্রোল ছিল না। নতুন কলামে ডিফল্ট 0 হলে প্রথমবার
-- created_at অনুযায়ী ক্রমিক নম্বর বসানো হয় যাতে শুরুর অবস্থাটাই একটা sensible
-- (বিদ্যমান আচরণের সাথে মেলা) অর্ডার হয় - যে রো-গুলোর order_index ইতিমধ্যে
-- অ্যাডমিন বদলে ফেলেছে (আর তাই আর 0 না) সেগুলো এই আপডেট ছুঁয়ে দেখে না, তাই এই
-- স্ক্রিপ্ট বারবার চালানো নিরাপদ।
alter table profiles add column if not exists order_index int default 0;
update profiles set order_index = sub.rn - 1
from (select id, row_number() over (order by created_at) as rn from profiles) sub
where profiles.id = sub.id and profiles.order_index = 0;

-- ---------------------------------------------------------------------------
-- Project currency — the creator picks it when the project is created (create-project page / projects page);
-- the SOW starts from it, and invoices take their currency from the signed SOW. ISO 4217 code.
-- Run once in the Supabase SQL editor. Existing projects stay on BDT (the old behaviour).
-- ---------------------------------------------------------------------------
alter table projects add column if not exists currency text not null default 'BDT';

-- ---------------------------------------------------------------------------
-- Client requirements: let the team fill in / correct a client's requirements (client dashboard + create-project pages,
-- "Edit" / "Add details"). Until now only the client could write this table. Run once in the Supabase SQL editor.
-- ---------------------------------------------------------------------------
drop policy if exists "team can write client_requirements" on client_requirements;
drop policy if exists "team can update client_requirements" on client_requirements;
create policy "team can write client_requirements" on client_requirements for insert with check (public.is_team_member());
create policy "team can update client_requirements" on client_requirements for update using (public.is_team_member()) with check (public.is_team_member());

-- CLIENT PORTAL — clients organise their own files: custom folders.
-- A folder belongs to one client; a file may sit in one folder (client_files.folder_id).
-- Deleting a folder does not delete its files, they just fall back to their normal category (on delete set null).
create table if not exists client_folders (
  id uuid default gen_random_uuid() primary key,
  client_id uuid not null references clients(id) on delete cascade,
  name text not null,
  created_at timestamptz default now()
);
create index if not exists idx_client_folders_client_id on client_folders(client_id);
alter table client_folders enable row level security;
-- Ownership check as a function (security definer), so the folder rules do not depend on how the clients table itself is protected.
create or replace function public.owns_client(p_client_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from clients where id = p_client_id and user_id = auth.uid());
$$;
grant execute on function public.owns_client(uuid) to authenticated;
grant select, insert, update, delete on client_folders to authenticated;
drop policy if exists "client can read own folders" on client_folders;
drop policy if exists "client can create own folders" on client_folders;
drop policy if exists "client can rename own folders" on client_folders;
drop policy if exists "client can delete own folders" on client_folders;
drop policy if exists "team can read client_folders" on client_folders;
create policy "client can read own folders" on client_folders for select using (public.owns_client(client_id));
create policy "client can create own folders" on client_folders for insert with check (public.owns_client(client_id));
create policy "client can rename own folders" on client_folders for update using (public.owns_client(client_id)) with check (public.owns_client(client_id));
create policy "client can delete own folders" on client_folders for delete using (public.owns_client(client_id));
create policy "team can read client_folders" on client_folders for select using (public.is_team_member());

alter table client_files add column if not exists folder_id uuid references client_folders(id) on delete set null;

-- Moving a file between folders: a function that checks ownership of both the file and the folder, so clients never
-- need a general UPDATE right on client_files.
create or replace function public.move_client_file(p_file_id uuid, p_folder_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from client_files f join clients c on c.id = f.client_id
    where f.id = p_file_id and c.user_id = auth.uid()
  ) then
    raise exception 'File not found';
  end if;
  if p_folder_id is not null and not exists (
    select 1 from client_folders fo join clients c on c.id = fo.client_id
    where fo.id = p_folder_id and c.user_id = auth.uid()
  ) then
    raise exception 'Folder not found';
  end if;
  update client_files set folder_id = p_folder_id where id = p_file_id;
end;
$$;
grant execute on function public.move_client_file(uuid, uuid) to authenticated;

-- CLIENT PORTAL — a client may delete the links they saved themselves (never files, never anything the team added).
drop policy if exists "client can delete own links" on client_files;
create policy "client can delete own links" on client_files for delete using (
  file_type = 'link'
  and uploaded_by = 'client'
  and exists (select 1 from clients where clients.id = client_files.client_id and clients.user_id = auth.uid())
);

-- FILES — "visible until": the team can set a date after which a file or link is no longer visible to the client.
-- Hidden files (hidden_from_client) and expired files are both filtered out by the client's read policy.
alter table client_files add column if not exists expires_at timestamptz;
drop policy if exists "client can read own files" on client_files;
create policy "client can read own files" on client_files for select using (
  not hidden_from_client
  and (expires_at is null or expires_at > now())
  and exists (select 1 from clients where clients.id = client_files.client_id and clients.user_id = auth.uid())
);


-- ক্লায়েন্টের প্রোফাইল ছবি: Google দিয়ে লগইন করলে সেই অ্যাকাউন্টের ছবি clients.avatar_url-এ সেভ হয়,
-- যাতে টিমও (প্রজেক্ট ডিটেইলসের Client Details কার্ডে) দেখতে পায়। ক্লায়েন্ট নিজের রো আপডেট করতে পারে
-- ("client can update own record" পলিসি), তাই আলাদা পলিসি লাগে না।
alter table clients add column if not exists avatar_url text;


-- প্রজেক্ট ডিটেইলসের Notes: শুধু টিমের জন্য (ক্লায়েন্ট দেখতে পায় না)। প্রতিটা নোট একটা প্রজেক্টের।
-- লেখক নিজের নোট এডিট/ডিলিট করতে পারে; অ্যাডমিন সবটা পারে।
create table if not exists project_notes (
  id uuid default gen_random_uuid() primary key,
  project_id uuid not null references projects(id) on delete cascade,
  author_id uuid references profiles(id) on delete set null,
  body text not null,
  pinned boolean not null default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index if not exists idx_project_notes_project on project_notes(project_id, created_at desc);
alter table project_notes enable row level security;
drop policy if exists "team can read project_notes" on project_notes;
create policy "team can read project_notes" on project_notes for select using (public.is_team_member());
drop policy if exists "team can add project_notes" on project_notes;
create policy "team can add project_notes" on project_notes for insert with check (public.is_team_member() and author_id = auth.uid());
drop policy if exists "author or admin can update project_notes" on project_notes;
create policy "author or admin can update project_notes" on project_notes for update
  using (public.is_team_member() and (author_id = auth.uid() or exists (select 1 from profiles p where p.id = auth.uid() and p.is_admin)));
drop policy if exists "author or admin can delete project_notes" on project_notes;
create policy "author or admin can delete project_notes" on project_notes for delete
  using (public.is_team_member() and (author_id = auth.uid() or exists (select 1 from profiles p where p.id = auth.uid() and p.is_admin)));

-- ============================================================
-- AI Prompt library (team): prompts saved per AI tool and purpose
-- ============================================================
create table if not exists ai_prompts (
  id uuid default gen_random_uuid() primary key,
  title text not null,
  body text not null,
  ai_tool text not null default 'ChatGPT',
  category text not null default 'General',
  pinned boolean not null default false,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index if not exists idx_ai_prompts_tool on ai_prompts(ai_tool, created_at desc);
alter table ai_prompts enable row level security;
drop policy if exists "team can read ai_prompts" on ai_prompts;
create policy "team can read ai_prompts" on ai_prompts for select using (public.is_team_member());
drop policy if exists "team can add ai_prompts" on ai_prompts;
create policy "team can add ai_prompts" on ai_prompts for insert with check (public.is_team_member() and created_by = auth.uid());
drop policy if exists "team can update ai_prompts" on ai_prompts;
create policy "team can update ai_prompts" on ai_prompts for update using (public.is_team_member());
drop policy if exists "author or admin can delete ai_prompts" on ai_prompts;
create policy "author or admin can delete ai_prompts" on ai_prompts for delete
  using (public.is_team_member() and (created_by = auth.uid() or exists (select 1 from profiles p where p.id = auth.uid() and p.is_admin)));

-- ===== Accounts: expenses (the Accounts page, /accounts) =====
create table if not exists expenses (
  id uuid default gen_random_uuid() primary key,
  expense_date date not null default current_date,
  amount numeric not null check (amount >= 0),
  currency text not null default 'BDT',
  category text not null,
  vendor text,
  description text,
  project_id uuid references projects(id) on delete set null,
  receipt_url text,
  created_by uuid references profiles(id),
  created_at timestamptz default now()
);
alter table expenses enable row level security;
drop policy if exists "team manages expenses" on expenses;
create policy "team manages expenses" on expenses for all using (public.is_team_member()) with check (public.is_team_member());


-- ===== Accounts, second tier: exchange rates, budgets, recurring expenses, audit log =====
create table if not exists fx_rates (
  currency text primary key,
  rate_to_base numeric not null check (rate_to_base > 0),
  updated_at timestamptz default now()
);
create table if not exists budgets (
  id uuid default gen_random_uuid() primary key,
  category text not null unique,
  monthly_amount numeric not null check (monthly_amount >= 0)
);
create table if not exists recurring_expenses (
  id uuid default gen_random_uuid() primary key,
  name text not null,
  category text not null,
  vendor text,
  amount numeric not null check (amount >= 0),
  currency text not null default 'BDT',
  project_id uuid references projects(id) on delete set null,
  day_of_month int not null default 1 check (day_of_month between 1 and 28),
  active boolean not null default true,
  last_posted_month text,
  created_at timestamptz default now()
);
create table if not exists accounts_audit (
  id uuid default gen_random_uuid() primary key,
  at timestamptz default now(),
  actor_id uuid references profiles(id),
  action text not null,
  entity text,
  entity_id text,
  detail text
);
alter table fx_rates enable row level security;
alter table budgets enable row level security;
alter table recurring_expenses enable row level security;
alter table accounts_audit enable row level security;
drop policy if exists "team manages fx_rates" on fx_rates;
create policy "team manages fx_rates" on fx_rates for all using (public.is_team_member()) with check (public.is_team_member());
drop policy if exists "team manages budgets" on budgets;
create policy "team manages budgets" on budgets for all using (public.is_team_member()) with check (public.is_team_member());
drop policy if exists "team manages recurring_expenses" on recurring_expenses;
create policy "team manages recurring_expenses" on recurring_expenses for all using (public.is_team_member()) with check (public.is_team_member());
drop policy if exists "team manages accounts_audit" on accounts_audit;
create policy "team manages accounts_audit" on accounts_audit for all using (public.is_team_member()) with check (public.is_team_member());


-- ===== Accounts: admins only (replaces the earlier team-wide policies on the five accounts tables) =====
create or replace function public.accounts_is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false)
$$;
drop policy if exists "team manages expenses" on expenses;
drop policy if exists "admins manage expenses" on expenses;
create policy "admins manage expenses" on expenses for all using (public.accounts_is_admin()) with check (public.accounts_is_admin());
drop policy if exists "team manages fx_rates" on fx_rates;
drop policy if exists "admins manage fx_rates" on fx_rates;
create policy "admins manage fx_rates" on fx_rates for all using (public.accounts_is_admin()) with check (public.accounts_is_admin());
drop policy if exists "team manages budgets" on budgets;
drop policy if exists "admins manage budgets" on budgets;
create policy "admins manage budgets" on budgets for all using (public.accounts_is_admin()) with check (public.accounts_is_admin());
drop policy if exists "team manages recurring_expenses" on recurring_expenses;
drop policy if exists "admins manage recurring_expenses" on recurring_expenses;
create policy "admins manage recurring_expenses" on recurring_expenses for all using (public.accounts_is_admin()) with check (public.accounts_is_admin());
drop policy if exists "team manages accounts_audit" on accounts_audit;
drop policy if exists "admins manage accounts_audit" on accounts_audit;
create policy "admins manage accounts_audit" on accounts_audit for all using (public.accounts_is_admin()) with check (public.accounts_is_admin());


-- ===== Accounts: team payroll (admins only) =====
create table if not exists staff_salaries (
  id uuid default gen_random_uuid() primary key,
  name text not null,
  role text,
  base_salary numeric not null default 0 check (base_salary >= 0),
  currency text not null default 'BDT',
  active boolean not null default true,
  created_at timestamptz default now()
);
alter table staff_salaries add column if not exists profile_id uuid unique references profiles(id) on delete cascade;
create table if not exists payslips (
  id uuid default gen_random_uuid() primary key,
  staff_id uuid not null references staff_salaries(id) on delete cascade,
  month text not null,
  base numeric not null default 0,
  bonus numeric not null default 0 check (bonus >= 0),
  deduction numeric not null default 0 check (deduction >= 0),
  status text not null default 'pending' check (status in ('pending', 'paid')),
  paid_on date,
  expense_id uuid,
  created_at timestamptz default now(),
  unique (staff_id, month)
);
alter table staff_salaries enable row level security;
alter table payslips enable row level security;
drop policy if exists "admins manage staff_salaries" on staff_salaries;
create policy "admins manage staff_salaries" on staff_salaries for all using (public.accounts_is_admin()) with check (public.accounts_is_admin());
drop policy if exists "admins manage payslips" on payslips;
create policy "admins manage payslips" on payslips for all using (public.accounts_is_admin()) with check (public.accounts_is_admin());


-- ===== Accounts: Allah / Agency fund accounts (admins only) =====
create table if not exists fund_ledger (
  id uuid default gen_random_uuid() primary key,
  fund text not null check (fund in ('allah', 'agency')),
  entry_date date not null default current_date,
  month text,
  kind text not null check (kind in ('deposit', 'withdrawal')),
  source text not null default 'manual' check (source in ('distribution', 'manual')),
  amount numeric not null check (amount >= 0),
  note text,
  created_at timestamptz default now()
);
create unique index if not exists fund_ledger_one_share_per_month on fund_ledger (fund, month) where source = 'distribution';
alter table fund_ledger enable row level security;
drop policy if exists "admins manage fund_ledger" on fund_ledger;
create policy "admins manage fund_ledger" on fund_ledger for all using (public.accounts_is_admin()) with check (public.accounts_is_admin());


-- ===== Accounts: how each team member receives their pay =====
alter table staff_salaries add column if not exists pay_method text;
alter table staff_salaries add column if not exists pay_account_name text;
alter table staff_salaries add column if not exists pay_account_no text;
alter table staff_salaries add column if not exists pay_bank text;


-- ===== Accounts: international payout details (sort code, SWIFT / BIC, country) =====
alter table staff_salaries add column if not exists pay_code text;
alter table staff_salaries add column if not exists pay_country text;


-- ===== Accounts: accountant role and approvals =====
-- Accountant role + approvals: an admin picks the accountant (Settings), everyone on the team can view, the admin and the accountant can edit,
-- and what the accountant adds or changes stays "pending" until an admin approves it.
alter table profiles add column if not exists is_accountant boolean not null default false;
create or replace function public.accounts_is_accountant() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_accountant from public.profiles where id = auth.uid()), false)
$$;
create or replace function public.accounts_can_edit() returns boolean language sql stable security definer set search_path = public as $$
  select public.accounts_is_admin() or public.accounts_is_accountant()
$$;
create or replace function public.accounts_protect_accountant_flag() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.is_accountant is distinct from old.is_accountant and auth.role() <> 'service_role' and not public.accounts_is_admin() then
    raise exception 'Only an admin can choose the accountant.';
  end if;
  return new;
end $$;
drop trigger if exists accounts_protect_accountant_flag_trigger on profiles;
create trigger accounts_protect_accountant_flag_trigger before update on profiles for each row execute procedure public.accounts_protect_accountant_flag();
create or replace function public.set_accountant(p_profile uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.accounts_is_admin() then raise exception 'Only an admin can choose the accountant.'; end if;
  update public.profiles set is_accountant = false where is_accountant;
  if p_profile is not null then update public.profiles set is_accountant = true where id = p_profile; end if;
end $$;
alter table expenses add column if not exists approval text not null default 'approved' check (approval in ('pending', 'approved', 'rejected'));
alter table expenses add column if not exists approved_by uuid references profiles(id);
alter table expenses add column if not exists approved_at timestamptz;
alter table payslips add column if not exists approval text not null default 'approved' check (approval in ('pending', 'approved', 'rejected'));
alter table payslips add column if not exists approved_by uuid references profiles(id);
alter table payslips add column if not exists approved_at timestamptz;
alter table fund_ledger add column if not exists approval text not null default 'approved' check (approval in ('pending', 'approved', 'rejected'));
alter table fund_ledger add column if not exists approved_by uuid references profiles(id);
alter table fund_ledger add column if not exists approved_at timestamptz;
alter table staff_salaries add column if not exists approval text not null default 'approved' check (approval in ('pending', 'approved', 'rejected'));
alter table staff_salaries add column if not exists approved_by uuid references profiles(id);
alter table staff_salaries add column if not exists approved_at timestamptz;
create or replace function public.accounts_guard_approval() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.accounts_is_admin() then
    if new.approval = 'approved' and (tg_op = 'INSERT' or old.approval is distinct from 'approved') then
      new.approved_by := auth.uid();
      new.approved_at := now();
    end if;
    return new;
  end if;
  new.approval := 'pending';
  new.approved_by := null;
  new.approved_at := null;
  return new;
end $$;
drop trigger if exists accounts_guard_expenses on expenses;
create trigger accounts_guard_expenses before insert or update on expenses for each row execute procedure public.accounts_guard_approval();
drop trigger if exists accounts_guard_payslips on payslips;
create trigger accounts_guard_payslips before insert or update on payslips for each row execute procedure public.accounts_guard_approval();
drop trigger if exists accounts_guard_fund_ledger on fund_ledger;
create trigger accounts_guard_fund_ledger before insert or update on fund_ledger for each row execute procedure public.accounts_guard_approval();
drop trigger if exists accounts_guard_staff_salaries on staff_salaries;
create trigger accounts_guard_staff_salaries before insert or update on staff_salaries for each row execute procedure public.accounts_guard_approval();
drop policy if exists "admins manage expenses" on expenses;
drop policy if exists "team manages expenses" on expenses;
drop policy if exists "accounts view expenses" on expenses;
drop policy if exists "accounts insert expenses" on expenses;
drop policy if exists "accounts update expenses" on expenses;
drop policy if exists "accounts delete expenses" on expenses;
create policy "accounts view expenses" on expenses for select using (public.is_team_member());
create policy "accounts insert expenses" on expenses for insert with check (public.accounts_can_edit());
create policy "accounts update expenses" on expenses for update using (public.accounts_can_edit()) with check (public.accounts_can_edit());
create policy "accounts delete expenses" on expenses for delete using (public.accounts_is_admin() or (public.accounts_can_edit() and approval <> 'approved'));
drop policy if exists "admins manage payslips" on payslips;
drop policy if exists "team manages payslips" on payslips;
drop policy if exists "accounts view payslips" on payslips;
drop policy if exists "accounts insert payslips" on payslips;
drop policy if exists "accounts update payslips" on payslips;
drop policy if exists "accounts delete payslips" on payslips;
create policy "accounts view payslips" on payslips for select using (public.is_team_member());
create policy "accounts insert payslips" on payslips for insert with check (public.accounts_can_edit());
create policy "accounts update payslips" on payslips for update using (public.accounts_can_edit()) with check (public.accounts_can_edit());
create policy "accounts delete payslips" on payslips for delete using (public.accounts_is_admin() or (public.accounts_can_edit() and approval <> 'approved'));
drop policy if exists "admins manage fund_ledger" on fund_ledger;
drop policy if exists "team manages fund_ledger" on fund_ledger;
drop policy if exists "accounts view fund_ledger" on fund_ledger;
drop policy if exists "accounts insert fund_ledger" on fund_ledger;
drop policy if exists "accounts update fund_ledger" on fund_ledger;
drop policy if exists "accounts delete fund_ledger" on fund_ledger;
create policy "accounts view fund_ledger" on fund_ledger for select using (public.is_team_member());
create policy "accounts insert fund_ledger" on fund_ledger for insert with check (public.accounts_can_edit());
create policy "accounts update fund_ledger" on fund_ledger for update using (public.accounts_can_edit()) with check (public.accounts_can_edit());
create policy "accounts delete fund_ledger" on fund_ledger for delete using (public.accounts_is_admin() or (public.accounts_can_edit() and approval <> 'approved'));
drop policy if exists "admins manage staff_salaries" on staff_salaries;
drop policy if exists "team manages staff_salaries" on staff_salaries;
drop policy if exists "accounts view staff_salaries" on staff_salaries;
drop policy if exists "accounts insert staff_salaries" on staff_salaries;
drop policy if exists "accounts update staff_salaries" on staff_salaries;
drop policy if exists "accounts delete staff_salaries" on staff_salaries;
create policy "accounts view staff_salaries" on staff_salaries for select using (public.is_team_member());
create policy "accounts insert staff_salaries" on staff_salaries for insert with check (public.accounts_can_edit());
create policy "accounts update staff_salaries" on staff_salaries for update using (public.accounts_can_edit()) with check (public.accounts_can_edit());
create policy "accounts delete staff_salaries" on staff_salaries for delete using (public.accounts_is_admin() or (public.accounts_can_edit() and approval <> 'approved'));
drop policy if exists "admins manage fx_rates" on fx_rates;
drop policy if exists "team manages fx_rates" on fx_rates;
drop policy if exists "accounts view fx_rates" on fx_rates;
drop policy if exists "accounts insert fx_rates" on fx_rates;
drop policy if exists "accounts update fx_rates" on fx_rates;
drop policy if exists "accounts delete fx_rates" on fx_rates;
create policy "accounts view fx_rates" on fx_rates for select using (public.is_team_member());
create policy "accounts insert fx_rates" on fx_rates for insert with check (public.accounts_can_edit());
create policy "accounts update fx_rates" on fx_rates for update using (public.accounts_can_edit()) with check (public.accounts_can_edit());
create policy "accounts delete fx_rates" on fx_rates for delete using (public.accounts_can_edit());
drop policy if exists "admins manage budgets" on budgets;
drop policy if exists "team manages budgets" on budgets;
drop policy if exists "accounts view budgets" on budgets;
drop policy if exists "accounts insert budgets" on budgets;
drop policy if exists "accounts update budgets" on budgets;
drop policy if exists "accounts delete budgets" on budgets;
create policy "accounts view budgets" on budgets for select using (public.is_team_member());
create policy "accounts insert budgets" on budgets for insert with check (public.accounts_can_edit());
create policy "accounts update budgets" on budgets for update using (public.accounts_can_edit()) with check (public.accounts_can_edit());
create policy "accounts delete budgets" on budgets for delete using (public.accounts_can_edit());
drop policy if exists "admins manage recurring_expenses" on recurring_expenses;
drop policy if exists "team manages recurring_expenses" on recurring_expenses;
drop policy if exists "accounts view recurring_expenses" on recurring_expenses;
drop policy if exists "accounts insert recurring_expenses" on recurring_expenses;
drop policy if exists "accounts update recurring_expenses" on recurring_expenses;
drop policy if exists "accounts delete recurring_expenses" on recurring_expenses;
create policy "accounts view recurring_expenses" on recurring_expenses for select using (public.is_team_member());
create policy "accounts insert recurring_expenses" on recurring_expenses for insert with check (public.accounts_can_edit());
create policy "accounts update recurring_expenses" on recurring_expenses for update using (public.accounts_can_edit()) with check (public.accounts_can_edit());
create policy "accounts delete recurring_expenses" on recurring_expenses for delete using (public.accounts_can_edit());
drop policy if exists "admins manage accounts_audit" on accounts_audit;
drop policy if exists "team manages accounts_audit" on accounts_audit;
drop policy if exists "accounts view accounts_audit" on accounts_audit;
drop policy if exists "accounts insert accounts_audit" on accounts_audit;
drop policy if exists "accounts admin change accounts_audit" on accounts_audit;
create policy "accounts view accounts_audit" on accounts_audit for select using (public.is_team_member());
create policy "accounts insert accounts_audit" on accounts_audit for insert with check (public.accounts_can_edit());
create policy "accounts admin change accounts_audit" on accounts_audit for all using (public.accounts_is_admin()) with check (public.accounts_is_admin());


-- ===== Accounts: pay rounds (minimum amount, equal split, extra to the Agency fund) =====
-- Pay rounds: when the agency has at least the minimum (20,000) the money is split equally; the leftover goes to the Agency fund
create table if not exists pay_rounds (
  id uuid default gen_random_uuid() primary key,
  round_no int not null,
  from_date date not null,
  round_date date not null default current_date,
  pool numeric not null check (pool >= 0),
  parts int not null check (parts > 0),
  share numeric not null default 0,
  remainder numeric not null default 0,
  created_at timestamptz default now()
);
alter table pay_rounds add column if not exists approval text not null default 'approved' check (approval in ('pending', 'approved', 'rejected'));
alter table pay_rounds add column if not exists approved_by uuid references profiles(id);
alter table pay_rounds add column if not exists approved_at timestamptz;
alter table pay_rounds enable row level security;
drop trigger if exists accounts_guard_pay_rounds on pay_rounds;
create trigger accounts_guard_pay_rounds before insert or update on pay_rounds for each row execute procedure public.accounts_guard_approval();
drop policy if exists "accounts view pay_rounds" on pay_rounds;
drop policy if exists "accounts insert pay_rounds" on pay_rounds;
drop policy if exists "accounts update pay_rounds" on pay_rounds;
drop policy if exists "accounts delete pay_rounds" on pay_rounds;
create policy "accounts view pay_rounds" on pay_rounds for select using (public.is_team_member());
create policy "accounts insert pay_rounds" on pay_rounds for insert with check (public.accounts_can_edit());
create policy "accounts update pay_rounds" on pay_rounds for update using (public.accounts_can_edit()) with check (public.accounts_can_edit());
create policy "accounts delete pay_rounds" on pay_rounds for delete using (public.accounts_is_admin() or (public.accounts_can_edit() and approval <> 'approved'));
alter table fund_ledger add column if not exists round_id uuid references pay_rounds(id) on delete cascade;
alter table expenses add column if not exists round_id uuid references pay_rounds(id) on delete cascade;
alter table fund_ledger drop constraint if exists fund_ledger_source_check;
alter table fund_ledger add constraint fund_ledger_source_check check (source in ('distribution', 'manual', 'round'));
create unique index if not exists fund_ledger_one_share_per_round on fund_ledger (fund, round_id) where round_id is not null;

-- Homepage hero image strip (two rows under "Trusted By Partners"), managed from /portfolio > Hero Showcase.
create table if not exists hero_showcase (
  id uuid default gen_random_uuid() primary key,
  row_no int not null default 1 check (row_no in (1, 2)),
  width int not null default 284 check (width in (228, 284)),
  image_url text not null,
  order_index int not null default 0,
  published boolean not null default true,
  created_by uuid references profiles(id),
  created_at timestamptz default now()
);
alter table hero_showcase enable row level security;
drop policy if exists "team can read hero_showcase" on hero_showcase;
create policy "team can read hero_showcase" on hero_showcase for select using (public.is_team_member());
drop policy if exists "team can write hero_showcase" on hero_showcase;
create policy "team can write hero_showcase" on hero_showcase for insert with check (public.is_team_member());
drop policy if exists "team can update hero_showcase" on hero_showcase;
create policy "team can update hero_showcase" on hero_showcase for update using (public.is_team_member());
drop policy if exists "team can delete hero_showcase" on hero_showcase;
create policy "team can delete hero_showcase" on hero_showcase for delete using (public.is_team_member());

-- Advance payments to team members (paid now, taken back from the next payslips).
create table if not exists salary_advances (
  id uuid default gen_random_uuid() primary key,
  staff_id uuid not null references staff_salaries(id) on delete cascade,
  amount numeric not null check (amount > 0),
  repaid numeric not null default 0,
  advance_date date not null default current_date,
  note text,
  expense_id uuid references expenses(id) on delete set null,
  created_by uuid references profiles(id),
  created_at timestamptz default now()
);
alter table salary_advances enable row level security;
drop policy if exists "accounts view salary_advances" on salary_advances;
drop policy if exists "accounts insert salary_advances" on salary_advances;
drop policy if exists "accounts update salary_advances" on salary_advances;
drop policy if exists "accounts delete salary_advances" on salary_advances;
create policy "accounts view salary_advances" on salary_advances for select using (public.is_team_member());
create policy "accounts insert salary_advances" on salary_advances for insert with check (public.accounts_can_edit());
create policy "accounts update salary_advances" on salary_advances for update using (public.accounts_can_edit()) with check (public.accounts_can_edit());
create policy "accounts delete salary_advances" on salary_advances for delete using (public.accounts_can_edit());
alter table payslips add column if not exists advance_deducted numeric not null default 0;

-- Milestone progress. Safe to run again.
-- A milestone has a start date and an end date (due_date). Tasks and to-dos can be put under it. Its 100% is split
-- equally across the days that have work (a task belongs to the day of its due date), and each day earns its share
-- according to how far that day's work has got. The project's progress is the average of its milestones, weighted by
-- their number of days. All of it is kept up to date here, by triggers, however a task is changed.

alter table milestones add column if not exists start_date date;
alter table milestones add column if not exists auto_progress boolean not null default false; -- true: calculated from tasks
alter table tasks add column if not exists milestone_id uuid references milestones(id) on delete set null;
alter table tasks add column if not exists completed_at timestamptz;
alter table todos add column if not exists milestone_id uuid references milestones(id) on delete set null;
create index if not exists idx_tasks_milestone on tasks(milestone_id);
create index if not exists idx_todos_milestone on todos(milestone_id);

-- when a task was finished (used to mark late work)
create or replace function public.stamp_task_completed() returns trigger language plpgsql as $$
begin
  if new.status = 'done' then
    if new.completed_at is null then new.completed_at := now(); end if;
  else
    new.completed_at := null;
  end if;
  return new;
end $$;
drop trigger if exists tasks_stamp_completed on tasks;
create trigger tasks_stamp_completed before insert or update on tasks for each row execute procedure public.stamp_task_completed();

-- work can only sit under a milestone of its own project (moving it to another project takes it out)
create or replace function public.keep_milestone_in_project() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.milestone_id is not null and not exists (select 1 from milestones m where m.id = new.milestone_id and m.project_id is not distinct from new.project_id) then
    new.milestone_id := null;
  end if;
  return new;
end $$;
drop trigger if exists tasks_keep_milestone on tasks;
create trigger tasks_keep_milestone before insert or update on tasks for each row execute procedure public.keep_milestone_in_project();
drop trigger if exists todos_keep_milestone on todos;
create trigger todos_keep_milestone before insert or update on todos for each row execute procedure public.keep_milestone_in_project();

create or replace function public.recalc_milestone(mid uuid) returns void language plpgsql security definer set search_path = public as $$
declare
  m milestones%rowtype;
  n int;
  pct int;
begin
  if mid is null then return; end if;
  select * into m from milestones where id = mid;
  if not found then return; end if;

  with items as (
    -- a task: done = 100, otherwise its checklist, otherwise its saved number
    select t.due_date,
      case when t.status = 'done' then 100::numeric
           else coalesce(
             (select 100.0 * count(*) filter (where c.is_done) / nullif(count(*), 0) from checklist_items c where c.task_id = t.id),
             t.progress, 0)::numeric
      end as p
    from tasks t where t.milestone_id = mid
    union all
    select d.due_date, case when d.status = 'completed' then 100::numeric else 0::numeric end
    from todos d where d.milestone_id = mid
  ),
  placed as (
    -- the day the work counts on, kept inside the milestone's dates
    select greatest(coalesce(m.start_date, '-infinity'::date), least(coalesce(due_date, m.due_date, current_date), coalesce(m.due_date, 'infinity'::date))) as day, p
    from items
  ),
  per_day as (select day, avg(p) as p from placed group by day)
  select count(*), floor(avg(p) + 0.000001)::int into n, pct from per_day;

  if n > 0 then
    update milestones
       set progress = pct, auto_progress = true, completed_at = case when pct >= 100 then coalesce(completed_at, current_date) else null end
     where id = mid
       and (progress is distinct from pct or auto_progress is not true or (completed_at is not null) is distinct from (pct >= 100));
  elsif m.auto_progress then
    -- the last piece of work was removed
    update milestones set progress = 0, auto_progress = false, completed_at = null where id = mid;
  end if;
end $$;

create or replace function public.recalc_project_progress(pid uuid) returns void language plpgsql security definer set search_path = public as $$
declare
  n int;
  pct int;
begin
  if pid is null then return; end if;
  select count(*), floor(sum((case when completed_at is not null then 100 else coalesce(progress, 0) end) * w)::numeric / nullif(sum(w), 0) + 0.000001)::int
    into n, pct
    from (select completed_at, progress, greatest(coalesce(due_date - start_date + 1, 1), 1) as w from milestones where project_id = pid) x;
  if n > 0 then
    update projects set progress = pct where id = pid and status is distinct from 'completed' and progress is distinct from pct;
  end if;
end $$;

create or replace function public.sync_milestone_from_work() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'INSERT' then perform public.recalc_milestone(old.milestone_id); end if;
  if tg_op <> 'DELETE' then perform public.recalc_milestone(new.milestone_id); end if;
  return null;
end $$;
drop trigger if exists tasks_sync_milestone on tasks;
create trigger tasks_sync_milestone after insert or update or delete on tasks for each row execute procedure public.sync_milestone_from_work();
drop trigger if exists todos_sync_milestone on todos;
create trigger todos_sync_milestone after insert or update or delete on todos for each row execute procedure public.sync_milestone_from_work();

create or replace function public.sync_milestone_from_checklist() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'INSERT' then perform public.recalc_milestone((select milestone_id from tasks where id = old.task_id)); end if;
  if tg_op <> 'DELETE' then perform public.recalc_milestone((select milestone_id from tasks where id = new.task_id)); end if;
  return null;
end $$;
drop trigger if exists checklist_sync_milestone on checklist_items;
create trigger checklist_sync_milestone after insert or update or delete on checklist_items for each row execute procedure public.sync_milestone_from_checklist();

create or replace function public.sync_after_milestone_dates() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.recalc_milestone(new.id);
  return null;
end $$;
drop trigger if exists milestones_dates_changed on milestones;
create trigger milestones_dates_changed after update of start_date, due_date on milestones for each row execute procedure public.sync_after_milestone_dates();

create or replace function public.sync_project_from_milestone() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'INSERT' then perform public.recalc_project_progress(old.project_id); end if;
  if tg_op <> 'DELETE' then perform public.recalc_project_progress(new.project_id); end if;
  return null;
end $$;
drop trigger if exists milestones_sync_project on milestones;
create trigger milestones_sync_project after insert or delete or update of progress, completed_at, start_date, due_date, project_id on milestones for each row execute procedure public.sync_project_from_milestone();

-- existing data: finished tasks get a finish time, old milestones get a start date (the day after the one before it,
-- or the project's start), and every project's progress is worked out once
update tasks set completed_at = coalesce(updated_at, now()) where status = 'done' and completed_at is null;
with ordered as (
  select m.id, m.due_date, lag(m.due_date) over (partition by m.project_id order by m.due_date, m.position, m.created_at) as prev_end, p.start_date as project_start
  from milestones m join projects p on p.id = m.project_id
  where m.due_date is not null
)
update milestones m set start_date = least(coalesce(o.prev_end + 1, o.project_start, o.due_date), o.due_date)
from ordered o where m.id = o.id and m.start_date is null;
select public.recalc_project_progress(id) from projects where exists (select 1 from milestones where milestones.project_id = projects.id);

-- Hired tasks (people hired per project, name only, admin only; separate from team tasks and progress).
-- Hired tasks: people we hire for a project who never log in. Only a name is kept. Their tasks live in their own table, so
-- they can never count in a project, milestone or team progress, and only an admin can read or change them.
-- Safe to run again.

create or replace function public.hired_is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false)
$$;

create table if not exists hired_people (
  id uuid default gen_random_uuid() primary key,
  full_name text not null,
  note text,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz default now()
);
create unique index if not exists hired_people_name_key on hired_people (lower(full_name));

create table if not exists hired_tasks (
  id uuid default gen_random_uuid() primary key,
  person_id uuid not null references hired_people(id) on delete cascade,
  project_id uuid references projects(id) on delete set null,
  title text not null,
  description text,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'todo' check (status in ('todo', 'done')),
  due_date date,
  estimated_hours numeric,
  checklist jsonb not null default '[]'::jsonb, -- [{ "label": "...", "done": false }]
  completed_at timestamptz,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz default now()
);
create index if not exists idx_hired_tasks_person on hired_tasks(person_id);

alter table hired_people enable row level security;
alter table hired_tasks enable row level security;
drop policy if exists "admin manages hired_people" on hired_people;
create policy "admin manages hired_people" on hired_people for all using (public.hired_is_admin()) with check (public.hired_is_admin());
drop policy if exists "admin manages hired_tasks" on hired_tasks;
create policy "admin manages hired_tasks" on hired_tasks for all using (public.hired_is_admin()) with check (public.hired_is_admin());


-- ============================================================
-- Project planning (Control Center beta): see sql/pm_planning.sql
-- ============================================================
-- Project Planning (Control Center, phase 2): task start dates and task dependencies for the Gantt chart. Safe to run again.
-- Everything here is new (pm_ tables); the tasks table itself is not changed. A task's end is still its due date.
-- Read: any team member. Change: an admin, or the project's own manager.

create or replace function public.pm_can_edit_project(pid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false)
      or exists (select 1 from projects p where p.id = pid and p.project_manager_id = auth.uid())
$$;

create or replace function public.pm_can_edit_task(tid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from tasks t where t.id = tid and public.pm_can_edit_project(t.project_id))
$$;

-- the day a task is planned to start (without a row it is a one-day task on its due date)
create table if not exists pm_task_plan (
  task_id uuid primary key references tasks(id) on delete cascade,
  start_date date not null,
  updated_by uuid references profiles(id) on delete set null,
  updated_at timestamptz default now()
);

-- "task_id waits for depends_on_task_id": it may start the day after that one ends, plus lag_days
create table if not exists pm_task_dependencies (
  id uuid default gen_random_uuid() primary key,
  project_id uuid not null references projects(id) on delete cascade,
  task_id uuid not null references tasks(id) on delete cascade,
  depends_on_task_id uuid not null references tasks(id) on delete cascade,
  lag_days int not null default 0 check (lag_days >= 0 and lag_days <= 365),
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz default now(),
  constraint pm_dep_not_self check (task_id <> depends_on_task_id),
  constraint pm_dep_unique unique (task_id, depends_on_task_id)
);
create index if not exists idx_pm_dep_project on pm_task_dependencies(project_id);
create index if not exists idx_pm_dep_pred on pm_task_dependencies(depends_on_task_id);

-- both tasks must belong to the project, and a task may never end up waiting for itself, however indirectly
create or replace function public.pm_dep_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from tasks where id in (new.task_id, new.depends_on_task_id) and project_id = new.project_id) <> 2 then
    raise exception 'Both tasks must belong to this project';
  end if;
  if exists (
    with recursive up(id) as (
      select new.depends_on_task_id
      union
      select d.depends_on_task_id from pm_task_dependencies d join up on d.task_id = up.id
    )
    select 1 from up where id = new.task_id
  ) then
    raise exception 'This would make the tasks wait for each other in a loop';
  end if;
  return new;
end $$;
drop trigger if exists pm_dep_guard_trg on pm_task_dependencies;
create trigger pm_dep_guard_trg before insert or update of task_id, depends_on_task_id, project_id on pm_task_dependencies for each row execute procedure public.pm_dep_guard();

alter table pm_task_plan enable row level security;
alter table pm_task_dependencies enable row level security;
drop policy if exists "team reads pm_task_plan" on pm_task_plan;
create policy "team reads pm_task_plan" on pm_task_plan for select using (public.is_team_member());
drop policy if exists "editors insert pm_task_plan" on pm_task_plan;
create policy "editors insert pm_task_plan" on pm_task_plan for insert with check (public.pm_can_edit_task(task_id));
drop policy if exists "editors update pm_task_plan" on pm_task_plan;
create policy "editors update pm_task_plan" on pm_task_plan for update using (public.pm_can_edit_task(task_id)) with check (public.pm_can_edit_task(task_id));
drop policy if exists "editors delete pm_task_plan" on pm_task_plan;
create policy "editors delete pm_task_plan" on pm_task_plan for delete using (public.pm_can_edit_task(task_id));

drop policy if exists "team reads pm_task_dependencies" on pm_task_dependencies;
create policy "team reads pm_task_dependencies" on pm_task_dependencies for select using (public.is_team_member());
drop policy if exists "editors insert pm_task_dependencies" on pm_task_dependencies;
create policy "editors insert pm_task_dependencies" on pm_task_dependencies for insert with check (public.pm_can_edit_project(project_id));
drop policy if exists "editors update pm_task_dependencies" on pm_task_dependencies;
create policy "editors update pm_task_dependencies" on pm_task_dependencies for update using (public.pm_can_edit_project(project_id)) with check (public.pm_can_edit_project(project_id));
drop policy if exists "editors delete pm_task_dependencies" on pm_task_dependencies;
create policy "editors delete pm_task_dependencies" on pm_task_dependencies for delete using (public.pm_can_edit_project(project_id));


-- ============================================================
-- Time tracking (Control Center beta): see sql/pm_time.sql
-- ============================================================
-- Time tracking (Control Center, phase 3): who worked how long on which task, day by day. Safe to run again.
-- Everything here is new; the tasks table and its existing "logged hours" box are not changed.
-- Read: any team member. Add: a team member, for themselves. Change or delete: the person who logged it, or an admin.

create table if not exists pm_time_entries (
  id uuid default gen_random_uuid() primary key,
  task_id uuid not null references tasks(id) on delete cascade,
  project_id uuid references projects(id) on delete cascade,
  user_id uuid not null default auth.uid() references profiles(id) on delete cascade,
  work_date date not null default current_date,
  minutes int not null check (minutes >= 1 and minutes <= 1440),
  note text,
  created_at timestamptz default now()
);
create index if not exists idx_pm_time_user_date on pm_time_entries(user_id, work_date);
create index if not exists idx_pm_time_task on pm_time_entries(task_id);
create index if not exists idx_pm_time_project on pm_time_entries(project_id);

-- the project always comes from the task, so an entry can never point at the wrong project
create or replace function public.pm_time_set_project() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.project_id := (select project_id from tasks where id = new.task_id);
  return new;
end $$;
drop trigger if exists pm_time_set_project_trg on pm_time_entries;
create trigger pm_time_set_project_trg before insert or update of task_id, project_id on pm_time_entries for each row execute procedure public.pm_time_set_project();

alter table pm_time_entries enable row level security;
drop policy if exists "team reads pm_time_entries" on pm_time_entries;
create policy "team reads pm_time_entries" on pm_time_entries for select using (public.is_team_member());
drop policy if exists "members log own time" on pm_time_entries;
create policy "members log own time" on pm_time_entries for insert with check (public.is_team_member() and user_id = auth.uid());
drop policy if exists "owner or admin updates time" on pm_time_entries;
create policy "owner or admin updates time" on pm_time_entries for update
  using (user_id = auth.uid() or coalesce((select is_admin from profiles where id = auth.uid()), false))
  with check (user_id = auth.uid() or coalesce((select is_admin from profiles where id = auth.uid()), false));
drop policy if exists "owner or admin deletes time" on pm_time_entries;
create policy "owner or admin deletes time" on pm_time_entries for delete
  using (user_id = auth.uid() or coalesce((select is_admin from profiles where id = auth.uid()), false));


-- ============================================================
-- Risk register (Control Center beta): see sql/pm_risks.sql
-- ============================================================
-- Risk register (Control Center, phase 4): the things that could go wrong on a project, how likely and how bad, and who handles them.
-- Safe to run again. Everything here is new. Read: any team member. Add, change, delete: an admin or the project's own manager.

-- same helper as sql/pm_planning.sql (repeated so this file runs on its own)
create or replace function public.pm_can_edit_project(pid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false)
      or exists (select 1 from projects p where p.id = pid and p.project_manager_id = auth.uid())
$$;

create table if not exists pm_risks (
  id uuid default gen_random_uuid() primary key,
  project_id uuid not null references projects(id) on delete cascade,
  title text not null check (length(btrim(title)) > 0),
  description text,
  probability smallint not null default 3 check (probability between 1 and 5), -- 1 rare ... 5 almost certain
  impact smallint not null default 3 check (impact between 1 and 5),           -- 1 minor ... 5 severe
  score smallint generated always as (probability * impact) stored,
  status text not null default 'open' check (status in ('open', 'mitigating', 'occurred', 'closed')),
  owner_id uuid references profiles(id) on delete set null,
  mitigation text,
  due_date date,                                                                -- when the mitigation should be done
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index if not exists idx_pm_risks_project on pm_risks(project_id);
create index if not exists idx_pm_risks_status on pm_risks(status);

create or replace function public.pm_risks_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists pm_risks_touch_trg on pm_risks;
create trigger pm_risks_touch_trg before update on pm_risks for each row execute procedure public.pm_risks_touch();

alter table pm_risks enable row level security;
drop policy if exists "team reads pm_risks" on pm_risks;
create policy "team reads pm_risks" on pm_risks for select using (public.is_team_member());
drop policy if exists "editors insert pm_risks" on pm_risks;
create policy "editors insert pm_risks" on pm_risks for insert with check (public.pm_can_edit_project(project_id));
drop policy if exists "editors update pm_risks" on pm_risks;
create policy "editors update pm_risks" on pm_risks for update using (public.pm_can_edit_project(project_id)) with check (public.pm_can_edit_project(project_id));
drop policy if exists "editors delete pm_risks" on pm_risks;
create policy "editors delete pm_risks" on pm_risks for delete using (public.pm_can_edit_project(project_id));


-- ============================================================
-- Project templates (Control Center beta): see sql/pm_templates.sql
-- ============================================================
-- Project templates (Control Center, phase 5): a saved set of milestones and tasks with dates counted in days from a start day.
-- Safe to run again. Everything here is new. Read: any team member. Add, change, delete: admins only.
-- Applying a template to a project is done by the page, using the milestones and tasks tables as they are.

create table if not exists pm_templates (
  id uuid default gen_random_uuid() primary key,
  name text not null check (length(btrim(name)) > 0),
  description text,
  structure jsonb not null default '{"milestones":[],"tasks":[]}'::jsonb
    check (jsonb_typeof(structure) = 'object' and jsonb_typeof(structure->'milestones') = 'array' and jsonb_typeof(structure->'tasks') = 'array'),
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create or replace function public.pm_templates_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists pm_templates_touch_trg on pm_templates;
create trigger pm_templates_touch_trg before update on pm_templates for each row execute procedure public.pm_templates_touch();

alter table pm_templates enable row level security;
drop policy if exists "team reads pm_templates" on pm_templates;
create policy "team reads pm_templates" on pm_templates for select using (public.is_team_member());
drop policy if exists "admins insert pm_templates" on pm_templates;
create policy "admins insert pm_templates" on pm_templates for insert with check (coalesce((select is_admin from profiles where id = auth.uid()), false));
drop policy if exists "admins update pm_templates" on pm_templates;
create policy "admins update pm_templates" on pm_templates for update
  using (coalesce((select is_admin from profiles where id = auth.uid()), false))
  with check (coalesce((select is_admin from profiles where id = auth.uid()), false));
drop policy if exists "admins delete pm_templates" on pm_templates;
create policy "admins delete pm_templates" on pm_templates for delete using (coalesce((select is_admin from profiles where id = auth.uid()), false));


-- ============================================================
-- Phases (Control Center beta): see sql/pm_phases.sql
-- ============================================================
-- Phases (Control Center): a layer between a project and its milestones, so a big project reads
-- Project > Phase > Milestone > Task > Subtask. Safe to run again. Everything here is new; the milestones table is not changed:
-- which phase a milestone belongs to is kept in its own small table. A milestone with no phase simply sits outside any phase.
-- Read: any team member. Add, change, delete: an admin or the project's own manager.

-- same helper as sql/pm_planning.sql (repeated so this file runs on its own)
create or replace function public.pm_can_edit_project(pid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false)
      or exists (select 1 from projects p where p.id = pid and p.project_manager_id = auth.uid())
$$;

create table if not exists pm_phases (
  id uuid default gen_random_uuid() primary key,
  project_id uuid not null references projects(id) on delete cascade,
  title text not null check (length(btrim(title)) > 0),
  position int not null default 0,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz default now()
);
create index if not exists idx_pm_phases_project on pm_phases(project_id, position);

-- a milestone belongs to at most one phase, and only a phase of its own project
create table if not exists pm_milestone_phase (
  milestone_id uuid primary key references milestones(id) on delete cascade,
  phase_id uuid not null references pm_phases(id) on delete cascade
);
create index if not exists idx_pm_milestone_phase_phase on pm_milestone_phase(phase_id);

create or replace function public.pm_milestone_phase_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select project_id from milestones where id = new.milestone_id) is distinct from (select project_id from pm_phases where id = new.phase_id) then
    raise exception 'The milestone and the phase must belong to the same project';
  end if;
  return new;
end $$;
drop trigger if exists pm_milestone_phase_guard_trg on pm_milestone_phase;
create trigger pm_milestone_phase_guard_trg before insert or update on pm_milestone_phase for each row execute procedure public.pm_milestone_phase_guard();

alter table pm_phases enable row level security;
alter table pm_milestone_phase enable row level security;
drop policy if exists "team reads pm_phases" on pm_phases;
create policy "team reads pm_phases" on pm_phases for select using (public.is_team_member());
drop policy if exists "editors insert pm_phases" on pm_phases;
create policy "editors insert pm_phases" on pm_phases for insert with check (public.pm_can_edit_project(project_id));
drop policy if exists "editors update pm_phases" on pm_phases;
create policy "editors update pm_phases" on pm_phases for update using (public.pm_can_edit_project(project_id)) with check (public.pm_can_edit_project(project_id));
drop policy if exists "editors delete pm_phases" on pm_phases;
create policy "editors delete pm_phases" on pm_phases for delete using (public.pm_can_edit_project(project_id));

drop policy if exists "team reads pm_milestone_phase" on pm_milestone_phase;
create policy "team reads pm_milestone_phase" on pm_milestone_phase for select using (public.is_team_member());
drop policy if exists "editors insert pm_milestone_phase" on pm_milestone_phase;
create policy "editors insert pm_milestone_phase" on pm_milestone_phase for insert
  with check (exists (select 1 from pm_phases p where p.id = phase_id and public.pm_can_edit_project(p.project_id)));
drop policy if exists "editors update pm_milestone_phase" on pm_milestone_phase;
create policy "editors update pm_milestone_phase" on pm_milestone_phase for update
  using (exists (select 1 from pm_phases p where p.id = phase_id and public.pm_can_edit_project(p.project_id)))
  with check (exists (select 1 from pm_phases p where p.id = phase_id and public.pm_can_edit_project(p.project_id)));
drop policy if exists "editors delete pm_milestone_phase" on pm_milestone_phase;
create policy "editors delete pm_milestone_phase" on pm_milestone_phase for delete
  using (exists (select 1 from pm_phases p where p.id = phase_id and public.pm_can_edit_project(p.project_id)));
-- Board columns: the columns of the Kanban board (/board) become editable: rename, recolour, reorder, add, delete.
-- Safe to run again. A task keeps its stage in tasks.workflow_stage (plain text), so nothing about tasks changes: a column is just
-- a stage key plus the label, colour and place it is shown with. The board falls back to the built-in nine columns until this runs.
-- Read: any team member. Add, change, delete: admins only. "backlog" (the start) and "completed" (the end, marks tasks done)
-- are kept by the app: they can be renamed and recoloured but not deleted.

create table if not exists board_columns (
  key text primary key check (length(btrim(key)) > 0),
  label text not null check (length(btrim(label)) > 0),
  color text not null default '#8F86FF',
  position int not null default 0
);

alter table board_columns enable row level security;
drop policy if exists "team reads board_columns" on board_columns;
create policy "team reads board_columns" on board_columns for select using (public.is_team_member());
drop policy if exists "admins insert board_columns" on board_columns;
create policy "admins insert board_columns" on board_columns for insert with check (coalesce((select is_admin from profiles where id = auth.uid()), false));
drop policy if exists "admins update board_columns" on board_columns;
create policy "admins update board_columns" on board_columns for update
  using (coalesce((select is_admin from profiles where id = auth.uid()), false))
  with check (coalesce((select is_admin from profiles where id = auth.uid()), false));
drop policy if exists "admins delete board_columns" on board_columns;
create policy "admins delete board_columns" on board_columns for delete using (coalesce((select is_admin from profiles where id = auth.uid()), false));

-- the nine columns the board has today (left alone if you already changed them)
insert into board_columns (key, label, color, position) values
  ('backlog', 'Backlog', '#A3A3AE', 1),
  ('ready', 'Ready', '#4FC3F7', 2),
  ('wireframing', 'Wireframing', '#5B4FE8', 3),
  ('ui_design', 'UI Design', '#8F86FF', 4),
  ('ux_review', 'UX Review', '#F5A524', 5),
  ('client_review', 'Client Review', '#E5484D', 6),
  ('revision', 'Revision', '#FF8A65', 7),
  ('handoff', 'Ready for Handoff', '#3CCB7F', 8),
  ('completed', 'Completed', '#17A34A', 9)
on conflict (key) do nothing;
