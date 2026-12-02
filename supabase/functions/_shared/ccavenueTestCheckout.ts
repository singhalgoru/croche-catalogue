import { createHash, createCipheriv, createDecipheriv } from 'node:crypto';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { cors, json, uuid } from './razorpay.ts';

const checkoutUrl = 'https://test.ccavenue.com/transaction/transaction.do?command=initiateTransaction';
const iv = Uint8Array.from({ length: 16 }, (_, index) => index);

export function encryptCCAvenueRequest(value: string, workingKey: string): string {
  const key = createHash('md5').update(workingKey, 'utf8').digest();
  const cipher = createCipheriv('aes-128-cbc', key, iv);
  return cipher.update(value, 'utf8', 'hex') + cipher.final('hex');
}

export function decryptCCAvenueResponse(value: string, workingKey: string): string {
  if (!/^(?:[0-9a-f]{32})+$/i.test(value)) throw new Error('Invalid encrypted response.');
  const key = createHash('md5').update(workingKey, 'utf8').digest();
  const decipher = createDecipheriv('aes-128-cbc', key, iv);
  return decipher.update(value, 'hex', 'utf8') + decipher.final('utf8');
}

interface SavedCheckout {
  order_id: string;
  transaction_id: string;
  amount_paise: number;
  reference: string;
  customer_name: string;
  customer_phone: string;
  email: string;
}

function validSaved(value: unknown): value is SavedCheckout {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return uuid(row.order_id) && typeof row.transaction_id === 'string' && /^T[0-9a-f]{32}$/.test(row.transaction_id)
    && typeof row.amount_paise === 'number' && Number.isSafeInteger(row.amount_paise) && row.amount_paise >= 100
    && typeof row.reference === 'string' && typeof row.customer_name === 'string'
    && typeof row.customer_phone === 'string' && /^\+91[6-9]\d{9}$/.test(row.customer_phone)
    && typeof row.email === 'string';
}

export async function handleCCAvenueTestCheckout(request: Request, action: 'create' | 'recover'): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const authorization = request.headers.get('Authorization');
  if (!authorization) return json({ error: 'Admin authentication is required.' }, 401);
  const raw = await request.text();
  if (raw.length > 8192) return json({ error: 'Request body is too large.' }, 413);
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); } catch { return json({ error: 'Invalid request body.' }, 400); }
  if (!body || typeof body !== 'object' || !uuid(body.cartId) || (action === 'create' && !uuid(body.requestKey))) {
    return json({ error: 'A cart and checkout request key are required.' }, 400);
  }
  if (action === 'create' && (typeof body.customerName !== 'string' || !body.customerName.trim()
    || body.customerName.trim().length > 80 || typeof body.customerPhone !== 'string'
    || !/^[6-9]\d{9}$/.test(body.customerPhone) || typeof body.customerEmail !== 'string'
    || body.customerEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.customerEmail))) {
    return json({ error: 'A name, email and valid Indian mobile number are required.' }, 400);
  }
  try {
    const url = Deno.env.get('SUPABASE_URL');
    const anon = Deno.env.get('SUPABASE_ANON_KEY');
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !anon || !service) throw new Error('Supabase is not configured.');
    const client = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError || !auth.user?.email_confirmed_at || auth.user.is_anonymous) {
      return json({ error: 'A verified admin session is required.' }, 401);
    }
    const { data: permitted, error: permissionError } = await client.rpc('is_catalogue_admin');
    if (permissionError || permitted !== true) return json({ error: 'Recent admin authenticator verification is required.' }, 403);
    const { error: suspensionError } = await client.rpc('check_account_suspension');
    if (suspensionError) return json({ error: suspensionError.message }, 403);
    const admin = createClient(url, service, { auth: { persistSession: false } });
    if (action === 'recover') {
      const { data, error } = await admin.from('payment_orders')
        .select('request_key,reference,ccavenue_test_checkouts!inner(transaction_id,response_status)')
        .eq('cart_id', body.cartId).eq('created_by', auth.user.id).eq('is_test_checkout', true)
        .gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (error) throw new Error(`Unable to restore CCAvenue test checkout: ${error.message}`);
      if (!data) return json({ checkout: null });
      const details = Array.isArray(data.ccavenue_test_checkouts) ? data.ccavenue_test_checkouts[0] : data.ccavenue_test_checkouts;
      if (!uuid(data.request_key) || typeof data.reference !== 'string'
        || !details || typeof details.transaction_id !== 'string' || !/^T[0-9a-f]{32}$/.test(details.transaction_id)
        || (details.response_status !== null && !['Success', 'Failure', 'Aborted', 'Invalid'].includes(details.response_status))) {
        throw new Error('Invalid test checkout recovery record.');
      }
      return json({ checkout: { requestKey: data.request_key, reference: data.reference,
        transactionId: details.transaction_id, responseStatus: details.response_status } });
    }
    const merchant = Deno.env.get('CCAVENUE_TEST_MERCHANT_ID');
    const access = Deno.env.get('CCAVENUE_TEST_ACCESS_CODE');
    const key = Deno.env.get('CCAVENUE_TEST_WORKING_KEY');
    if (!merchant || !access || !key || Deno.env.get('CCAVENUE_TEST_ENABLED') !== 'true') {
      return json({ error: 'CCAvenue sandbox is not enabled or configured.' }, 503);
    }
    const { data, error } = await admin.rpc('prepare_ccavenue_test_checkout', {
      target_cart_id: body.cartId, owner_id: auth.user.id, request_id: body.requestKey,
      customer_name: (body.customerName as string).trim(), customer_phone: `+91${body.customerPhone}`,
      customer_email: (body.customerEmail as string).trim(),
    });
    if (error) return json({ error: error.message }, 400);
    if (!validSaved(data)) throw new Error('Invalid prepared CCAvenue test order.');
    const callback = `${url.replace(/\/$/, '')}/functions/v1/ccavenue-test-return`;
    const parameters = new URLSearchParams({
      merchant_id: merchant, order_id: data.transaction_id, currency: 'INR',
      amount: (data.amount_paise / 100).toFixed(2), redirect_url: callback, cancel_url: callback,
      language: 'EN', billing_name: data.customer_name, billing_tel: data.customer_phone.slice(3),
      billing_email: data.email,
    });
    return json({ url: checkoutUrl, fields: { encRequest: encryptCCAvenueRequest(parameters.toString(), key), access_code: access },
      reference: data.reference, transactionId: data.transaction_id });
  } catch (error) {
    console.error('CCAvenue test checkout failed:', error instanceof Error ? error.message : 'Provider error');
    return json({ error: 'CCAvenue test checkout is unavailable. Check the test status before retrying.' }, 503);
  }
}
