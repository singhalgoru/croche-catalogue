import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { cors, json, uuid } from '../_shared/razorpay.ts';
import { initiateEasebuzzPayment, retrieveEasebuzzTransaction } from '../_shared/easebuzz.ts';
import { easebuzzAmountMatches } from '../_shared/easebuzzNotification.ts';

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const authorization = request.headers.get('Authorization');
  if (!authorization) return json({ error: 'Cart authentication is required.' }, 401);
  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const merchantKey = Deno.env.get('EASEBUZZ_LIVE_MERCHANT_KEY');
  const salt = Deno.env.get('EASEBUZZ_LIVE_SALT');
  if (!url || !anon || !serviceKey || !merchantKey || !salt) {
    return json({ error: 'Payment verification is unavailable. Do not pay again.' }, 503);
  }
  const raw = await request.text();
  if (raw.length > 8192) return json({ error: 'Request body is too large.' }, 413);
  let body: { action?: unknown; cartId?: unknown; requestKey?: unknown };
  try { body = JSON.parse(raw); } catch { return json({ error: 'Invalid request body.' }, 400); }
  if (!body || (body.action !== 'create' && body.action !== 'status') || !uuid(body.cartId) || !uuid(body.requestKey)) {
    return json({ error: 'A valid checkout and cart are required.' }, 400);
  }
  const client = createClient(url, anon, {
    global: { headers: { Authorization: authorization } }, auth: { persistSession: false },
  });
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError || !auth.user) return json({ error: 'Your cart session expired. Please sign in again.' }, 401);
  try {
    const { error: suspensionError } = await client.rpc('check_account_suspension');
    if (suspensionError) return json({ error: suspensionError.message }, 403);
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const credentials = { merchantKey, salt, environment: 'prod' as const };
    if (body.action === 'create') {
      if (Deno.env.get('EASEBUZZ_LIVE_ENABLED') !== 'true') return json({ error: 'Online payments are not enabled yet.' }, 503);
      const { data: order, error } = await admin.rpc('prepare_easebuzz_live_checkout', {
        target_cart_id: body.cartId, owner_id: auth.user.id, request_id: body.requestKey,
      });
      if (error) return json({ error: error.message }, 400);
      if (!order || !Number.isSafeInteger(order.total_paise) || order.total_paise < 100 || order.total_paise > 100000000
        || typeof order.reference !== 'string' || typeof order.expires_at !== 'string'
        || typeof order.customer_name !== 'string' || typeof order.customer_email !== 'string'
        || typeof order.customer_contact !== 'string') throw new Error('Invalid prepared checkout.');
      if (order.status === 'paid') return json({ error: `Order ${order.reference} is already paid. Do not pay again.` }, 409);
      const expiresAt = Date.parse(order.expires_at);
      if (order.status !== 'creating_link' || order.provider_claimed_at || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
        return json({ error: `Order ${order.reference} needs verification. Contact Luvia before paying again.` }, 409);
      }
      const phone = order.customer_contact.startsWith('+91') ? order.customer_contact.slice(3) : '';
      if (!/^[6-9][0-9]{9}$/.test(phone) || !order.customer_name.trim() || !order.customer_email.trim()
        || [order.customer_name, order.customer_email].some(value => value.includes('|'))) {
        return json({ error: 'Valid customer name, email and phone are required for Easebuzz.' }, 400);
      }
      const { data: claimed, error: claimError } = await admin.rpc('claim_easebuzz_live_checkout', { p_order_id: order.id });
      if (claimError || typeof claimed?.easebuzz_txnid !== 'string') throw new Error('Unable to claim checkout.');
      const callbackUrl = new URL('/functions/v1/easebuzz-live-return', url).href;
      const result = await initiateEasebuzzPayment(credentials, {
        txnid: claimed.easebuzz_txnid, amount: order.total_paise / 100, productinfo: `Luvia order ${order.reference}`,
        firstname: order.customer_name, email: order.customer_email, phone, surl: callbackUrl, furl: callbackUrl,
      });
      const { error: registerError } = await admin.rpc('register_easebuzz_live_checkout', { p_order_id: order.id });
      if (registerError) throw new Error('Unable to register checkout.');
      return json({ accessKey: result.accessKey, reference: order.reference, amount: order.total_paise, testMode: false });
    }

    const { data: order, error } = await admin.from('payment_orders')
      .select('id,reference,status,total_paise,currency,easebuzz_txnid')
      .eq('request_key', body.requestKey).eq('cart_id', body.cartId).eq('customer_user_id', auth.user.id)
      .eq('is_live_checkout', true).eq('checkout_provider', 'easebuzz').maybeSingle();
    if (error) throw new Error('Unable to read checkout status.');
    if (!order) return json({ error: 'Checkout not found.' }, 404);
    if (order.status === 'paid') return json({ status: 'paid', reference: order.reference, testMode: false });
    if (!order.easebuzz_txnid) return json({ status: order.status, reference: order.reference, testMode: false });
    if (order.currency !== 'INR') throw new Error('Invalid checkout currency.');
    const provider = await retrieveEasebuzzTransaction(credentials, order.easebuzz_txnid);
    if (!easebuzzAmountMatches(provider.amount, order.total_paise)) throw new Error('Provider amount does not match.');
    if (!provider.success || !provider.easebuzzId) return json({ status: order.status, reference: order.reference, testMode: false });
    const { data: settled, error: settleError } = await admin.rpc('settle_provider_live_checkout', {
      p_order_id: order.id, p_provider: 'easebuzz', payment_id: provider.easebuzzId,
      amount_paise: order.total_paise, payment_currency: order.currency,
    });
    if (settleError || (settled?.status !== 'paid' && settled?.status !== 'review_required')) throw new Error('Unable to settle checkout.');
    return json({ status: settled.status, reference: order.reference, testMode: false });
  } catch (error) {
    console.error('Easebuzz live checkout failed:', error instanceof Error ? error.message : 'Provider error');
    return json({ error: 'Unable to confirm your payment. Contact Luvia before paying again.' }, 503);
  }
});
