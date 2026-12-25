import { NextRequest } from 'next/server';
import { getSupabaseAdmin, getCallerProfile } from '@/lib/supabaseAdmin';

// Admin only: gives a hired person a login for the /workspace dashboard. The login is created with account_type 'hired',
// so it gets NO profiles row and is not a team account (see sql/workspace.sql). It can only see its own hired tasks.

export async function POST(request: NextRequest) {
  const token = request.headers.get('authorization')?.replace('Bearer ', '');
  if (!token) return Response.json({ error: 'You are not signed in.' }, { status: 401 });

  let supabaseAdmin;
  try {
    supabaseAdmin = getSupabaseAdmin();
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : 'Server is not configured.' }, { status: 500 });
  }

  const caller = await getCallerProfile(supabaseAdmin, token);
  if (!caller) return Response.json({ error: 'Could not verify your session. Sign in again.' }, { status: 401 });
  if (!caller.isAdmin) return Response.json({ error: 'Only admins can give a hired person a login.' }, { status: 403 });

  const body = await request.json();
  const personId = String(body.personId ?? '').trim();
  const email = String(body.email ?? '').trim();
  const password = String(body.password ?? '').trim();
  if (!personId || !email || !password) return Response.json({ error: 'Email and password are required.' }, { status: 400 });
  if (password.length < 8) return Response.json({ error: 'The password must be at least 8 characters.' }, { status: 400 });

  const { data: person, error: personError } = await supabaseAdmin.from('hired_people').select('id, full_name, user_id').eq('id', personId).single();
  if (personError || !person) return Response.json({ error: 'That hired person was not found. Run sql/workspace.sql first if you have not.' }, { status: 404 });
  if (person.user_id) return Response.json({ error: 'This person already has a login.' }, { status: 400 });

  const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: person.full_name, account_type: 'hired' },
  });
  if (createError || !created.user) return Response.json({ error: createError?.message ?? 'Could not create the login.' }, { status: 400 });

  const { error: linkError } = await supabaseAdmin.from('hired_people').update({ user_id: created.user.id }).eq('id', personId);
  if (linkError) {
    await supabaseAdmin.auth.admin.deleteUser(created.user.id);
    return Response.json({ error: `Could not link the login: ${linkError.message}` }, { status: 500 });
  }

  return Response.json({ id: created.user.id });
}
