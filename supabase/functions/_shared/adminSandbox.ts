import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { json, uuid } from './razorpay.ts';

export async function requireSandboxAdmin(request: Request): Promise<Response | string> {
  const authorization = request.headers.get('Authorization');
  if (!authorization) return json({ error: 'Admin authentication is required.' }, 401);
  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !anon) throw new Error('Supabase is not configured.');
  const client = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError || !uuid(auth.user?.id) || !auth.user?.email_confirmed_at || auth.user.is_anonymous) {
    return json({ error: 'A verified admin session is required.' }, 401);
  }
  const { data: permitted, error: permissionError } = await client.rpc('is_catalogue_admin');
  if (permissionError || permitted !== true) return json({ error: 'Recent admin authenticator verification is required.' }, 403);
  const { error: suspensionError } = await client.rpc('check_account_suspension');
  if (suspensionError) return json({ error: suspensionError.message }, 403);
  return auth.user.id;
}
