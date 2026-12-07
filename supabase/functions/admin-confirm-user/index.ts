import { createClient } from 'npm:@supabase/supabase-js@2';

const ALLOWED_ORIGINS = new Set([
  'https://athar.eng-abdullah.work',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (ALLOWED_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(req: Request, body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(req), 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: getCorsHeaders(req) });
  }
  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'METHOD_NOT_ALLOWED' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse(req, { error: 'SERVER_MISCONFIGURED' }, 500);
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return jsonResponse(req, { error: 'UNAUTHORIZED', message: 'Missing authorization token.' }, 401);
  }

  const supabaseUser = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userErr } = await supabaseUser.auth.getUser(token);
  if (userErr || !userData?.user) {
    return jsonResponse(req, { error: 'UNAUTHORIZED', message: 'Invalid or expired session.' }, 401);
  }
  const callerId = userData.user.id;

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const [{ data: callerProfile }, { data: callerRole }] = await Promise.all([
    supabaseAdmin.from('profiles').select('account_status').eq('id', callerId).maybeSingle(),
    supabaseAdmin
      .from('user_roles')
      .select('role')
      .eq('user_id', callerId)
      .eq('role', 'super_admin')
      .maybeSingle(),
  ]);

  if (!callerRole || callerProfile?.account_status !== 'active') {
    return jsonResponse(
      req,
      { error: 'FORBIDDEN', message: 'Super Admin authorization required.' },
      403,
    );
  }

  let payload: { userId?: string; reason?: string };
  try {
    payload = await req.json();
  } catch {
    return jsonResponse(req, { error: 'INVALID_JSON', message: 'Invalid request body.' }, 400);
  }

  const targetUserId = (payload.userId ?? '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetUserId)) {
    return jsonResponse(req, { error: 'INVALID_USER_ID', message: 'Valid target userId UUID is required.' }, 400);
  }

  const { data: updated, error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(
    targetUserId,
    { email_confirm: true },
  );

  if (updateErr || !updated?.user) {
    return jsonResponse(
      req,
      { error: 'CONFIRM_FAILED', message: updateErr?.message ?? 'Unable to confirm user.' },
      400,
    );
  }

  await supabaseAdmin.from('admin_audit_events').insert({
    actor_id: callerId,
    target_user_id: targetUserId,
    action_type: 'user_email_confirmed_by_admin',
    metadata: {
      email: updated.user.email,
      reason: payload.reason?.trim() || 'Authorized administrative email confirmation',
    },
  });

  return jsonResponse(req, {
    ok: true,
    userId: updated.user.id,
    email: updated.user.email,
    emailConfirmedAt: updated.user.email_confirmed_at,
  });
});
