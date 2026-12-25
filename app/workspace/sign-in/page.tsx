'use client';

// /workspace/sign-in: the login page for the task workspace (team members and hired people). Email + password only:
// the logins are made by an admin, so there is no sign-up here. Once signed in you land on /workspace.
import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import './sign-in.css';
import { supabase } from '@/lib/supabaseClient';
import { useSession } from '@/lib/useSession';

function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: d }} />;
}
const ICON = {
  mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-10 6L2 7"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M9.9 4.2A10.4 10.4 0 0 1 12 4c6.4 0 10 8 10 8a17 17 0 0 1-3 4.2"/><path d="M6.6 6.6C3.7 8.4 2 12 2 12s3.6 8 10 8a9.7 9.7 0 0 0 5.4-1.6"/><path d="M2 2l20 20"/><path d="M10.6 10.6a3 3 0 0 0 4.2 4.2"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  cal: '<rect width="18" height="17" x="3" y="5" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',
};

export default function WorkspaceSignIn() {
  const router = useRouter();
  const { user, loading } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // already signed in (or just signed in): go to the workspace
  useEffect(() => {
    if (!loading && user) router.replace('/workspace');
  }, [loading, user, router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (err) {
      setError(err.message === 'Invalid login credentials' ? 'Wrong email or password. Please try again.' : err.message);
      setBusy(false);
    }
    // on success the session listener fires and the effect above moves you to /workspace
  }

  return (
    <div className="wsi-root">
      <aside className="wsi-brand" aria-hidden="true">
        <div className="wsi-brand-in">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="wsi-mark" src="/nav-logo-mark.svg" alt="" />
          <h2>Everything you need to get your work done.</h2>
          <ul>
            <li><span><Icon d={ICON.check} size={15} /></span>See your own tasks and projects in one place</li>
            <li><span><Icon d={ICON.check} size={15} /></span>Tick tasks off as you finish them</li>
            <li><span><Icon d={ICON.check} size={15} /></span>Stay on top of every due date</li>
          </ul>
          <div className="wsi-mock">
            <div className="wsi-card">
              <b>Your next task</b>
              <div><span className="wsi-chip work">Working on it</span><span className="wsi-chip date"><Icon d={ICON.cal} size={13} />Tomorrow</span></div>
            </div>
            <div className="wsi-card back">
              <b>Task finished</b>
              <div><span className="wsi-chip done">Done</span></div>
            </div>
          </div>
        </div>
      </aside>

      <main className="wsi-main">
        <div className="wsi-box">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="wsi-logo" src="/nav-logo-mark.svg" alt="Flow53" />
          <h1>Welcome back</h1>
          <p className="wsi-sub">Sign in to see your tasks and projects.</p>

          <form onSubmit={submit} noValidate>
            <label className="wsi-field">
              <span>Email</span>
              <div className="wsi-input">
                <Icon d={ICON.mail} />
                <input type="email" required autoFocus autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
              </div>
            </label>
            <label className="wsi-field">
              <span>Password</span>
              <div className="wsi-input">
                <Icon d={ICON.lock} />
                <input type={show ? 'text' : 'password'} required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" />
                <button type="button" className="wsi-eye" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}>
                  <Icon d={show ? ICON.eyeOff : ICON.eye} />
                </button>
              </div>
            </label>

            {error && <div className="wsi-error" role="alert">{error}</div>}

            <button type="submit" className="wsi-submit" disabled={busy || !email.trim() || !password}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <p className="wsi-help">Don&apos;t have a login? Ask your admin to create one for you.</p>
        </div>
      </main>
    </div>
  );
}
