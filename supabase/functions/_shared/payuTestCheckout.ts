import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { cors, json, uuid } from './razorpay.ts';
import { payuRequestHash, payuVerifyPaymentHash } from './payu.ts';

const paymentUrl = 'https://test.payu.in/_payment';
const verifyUrl = 'https://test.payu.in/merchant/postservice.php?form=2';
export const payuTestProductInfo = 'Luvia test checkout';

export function payuTestConfig() {
  const key = Deno.env.get('PAYU_TEST_KEY');
  const salt = Deno.env.get('PAYU_TEST_SALT');
  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!key || !salt || !url || !anon || !service) throw new Error('PayU test checkout is not configured.');
  return { key, salt, url, anon, service };
}

export function payuAmountPaise(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const match = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(String(value));
  if (!match) return null;
  const result = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(result) ? result : null;
}

export async function fetchVerifiedPayUTestPayment(
  key: string, salt: string, transactionId: string, amountPaise: number,
): Promise<string | null> {
  const params = new URLSearchParams({
    key, command: 'verify_payment', var1: transactionId,
    hash: await payuVerifyPaymentHash(key, transactionId, salt),
  });
  const response = await fetch(verifyUrl, { method: 'POST', body: params, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`PayU test verification returned HTTP ${response.status}.`);
  const result = await response.json();
  const payment = result?.transaction_details?.[transactionId];
  if (result?.status !== 1 || !payment || payment.status !== 'success'
    || (payment.unmappedstatus && payment.unmappedstatus !== 'captured')
    || payment.txnid !== transactionId || typeof payment.mihpayid !== 'string'
    || !/^[1-9]\d{0,39}$/.test(payment.mihpayid)
    || payuAmountPaise(payment.transaction_amount ?? payment.amt) !== amountPaise) return null;
  return payment.mihpayid;
}

interface SavedCheckout {
  order_id: string;
  transaction_id: string;
  amount_paise: number;
  reference: string;
  customer_name: string;
  customer_phone: string;
  email: string;
  verified: boolean;
}

function validSaved(value: unknown): value is SavedCheckout {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return uuid(row.order_id) && typeof row.transaction_id === 'string' && /^[A-Za-z0-9]{1,25}$/.test(row.transaction_id)
    && typeof row.amount_paise === 'number' && Number.isSafeInteger(row.amount_paise) && row.amount_paise >= 100
    && typeof row.reference === 'string' && typeof row.customer_name === 'string'
    && typeof row.customer_phone === 'string' && /^\+91[6-9]\d{9}$/.test(row.customer_phone)
    && typeof row.email === 'string' && typeof row.verified === 'boolean';
}

export async function handlePayUTestCheckout(request: Request, action: 'create' | 'verify' | 'recover'): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const authorization = request.headers.get('Authorization');
  if (!authorization) return json({ error: 'Cart authentication is required.' }, 401);
  const raw = await request.text();
  if (raw.length > 8192) return json({ error: 'Request body is too large.' }, 413);
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); } catch { return json({ error: 'Invalid request body.' }, 400); }
  if (!body || typeof body !== 'object' || !uuid(body.cartId) || (action !== 'recover' && !uuid(body.requestKey))) {
    return json({ error: 'A cart and checkout request key are required.' }, 400);
  }
  if (action === 'create' && (typeof body.customerName !== 'string' || !body.customerName.trim()
    || body.customerName.trim().length > 80 || body.customerName.includes('|')
    || typeof body.customerPhone !== 'string' || !/^[6-9]\d{9}$/.test(body.customerPhone)
    || typeof body.customerEmail !== 'string' || body.customerEmail.length > 254
    || !/^[^\s@|]+@[^\s@|]+\.[^\s@|]+$/.test(body.customerEmail))) {
    return json({ error: 'A name, email and valid Indian mobile number are required.' }, 400);
  }
  try {
    const { key, salt, url, anon, service } = payuTestConfig();
    const client = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError || !auth.user?.email_confirmed_at || auth.user.is_anonymous) {
      return json({ error: 'A verified admin session is required.' }, 401);
    }
    const { data: permitted, error: permissionError } = await client.rpc('is_catalogue_admin');
    if (permissionError || permitted !== true) return json({ error: 'Recent admin authenticator verification is required.' }, 403);
    if (Deno.env.get('PAYU_TEST_ENABLED') !== 'true') return json({ error: 'PayU sandbox is not enabled.' }, 503);
    const { error: suspensionError } = await client.rpc('check_account_suspension');
    if (suspensionError) return json({ error: suspensionError.message }, 403);
    const admin = createClient(url, service, { auth: { persistSession: false } });
    if (action === 'recover') {
      const { data, error } = await admin.from('payment_orders')
        .select('request_key,reference,payu_test_checkouts!inner(payment_id)')
        .eq('cart_id', body.cartId).eq('created_by', auth.user.id).eq('is_test_checkout', true)
        .gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (error) throw new Error(`Unable to restore test checkout: ${error.message}`);
      if (!data) return json({ checkout: null });
      const details = Array.isArray(data.payu_test_checkouts) ? data.payu_test_checkouts[0] : data.payu_test_checkouts;
      if (!uuid(data.request_key) || typeof data.reference !== 'string' || !details) {
        throw new Error('Invalid test checkout recovery record.');
      }
      return json({ checkout: { requestKey: data.request_key, reference: data.reference, verified: Boolean(details.payment_id) } });
    }
    if (action === 'create') {
      const { data, error } = await admin.rpc('prepare_payu_test_checkout', {
        target_cart_id: body.cartId, owner_id: auth.user.id, request_id: body.requestKey,
        customer_name: (body.customerName as string).trim(), customer_phone: `+91${body.customerPhone}`,
        customer_email: (body.customerEmail as string).trim(),
      });
      if (error) return json({ error: error.message }, 400);
      if (!validSaved(data)) throw new Error('Invalid prepared PayU test order.');
      if (data.verified) return json({ error: 'This test payment is already verified.' }, 409);
      const callback = `${url.replace(/\/$/, '')}/functions/v1/payu-test-return`;
      const fields = {
        key, txnid: data.transaction_id, amount: (data.amount_paise / 100).toFixed(2), productinfo: payuTestProductInfo,
        firstname: data.customer_name, email: data.email, phone: data.customer_phone.slice(3),
        surl: callback, furl: callback,
      };
      return json({ url: paymentUrl, fields: { ...fields, hash: await payuRequestHash(fields, salt) }, reference: data.reference });
    }

    const { data: order, error: orderError } = await admin.from('payment_orders')
      .select('id,total_paise,reference,status').eq('request_key', body.requestKey).eq('cart_id', body.cartId)
      .eq('created_by', auth.user.id).eq('is_test_checkout', true).maybeSingle();
    if (orderError) throw new Error(`Unable to read test order: ${orderError.message}`);
    if (!order || order.status !== 'checkout_claimed') return json({ error: 'PayU test checkout not found.' }, 404);
    const { data: checkout, error: readError } = await admin.from('payu_test_checkouts')
      .select('transaction_id,payment_id').eq('order_id', order.id).maybeSingle();
    if (readError) throw new Error(`Unable to read test checkout: ${readError.message}`);
    if (!checkout || typeof checkout.transaction_id !== 'string') return json({ error: 'PayU test checkout not found.' }, 404);
    if (checkout.payment_id) return json({ success: true, payment_id: checkout.payment_id, reference: order.reference, test_mode: true });

    const paymentId = await fetchVerifiedPayUTestPayment(key, salt, checkout.transaction_id, order.total_paise);
    if (!paymentId) {
      return json({ error: 'Test payment is not confirmed. Retry verification; do not pay again.' }, 409);
    }
    const { error: saveError } = await admin.rpc('verify_payu_test_checkout', {
      target_order_id: order.id, owner_id: auth.user.id, provider_payment_id: paymentId, amount_paise: order.total_paise,
    });
    if (saveError) throw new Error(`Unable to record test payment: ${saveError.message}`);
    return json({ success: true, payment_id: paymentId, reference: order.reference, test_mode: true });
  } catch (error) {
    console.error('PayU test checkout failed:', error instanceof Error ? error.message : 'Provider error');
    return json({ error: action === 'verify'
      ? 'Test payment verification is unavailable. Retry verification; do not pay again.'
      : 'Unable to create the PayU test checkout. Retry later.' }, 503);
  }
}
