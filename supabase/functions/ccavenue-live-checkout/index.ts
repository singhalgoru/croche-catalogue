import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { ccavenueAmountToPaise, encryptCCAvenueRequest, requestCCAvenueOrderStatus } from '../_shared/ccavenueLive.ts';
import { cors, json, uuid } from '../_shared/razorpay.ts';

const checkoutUrl = 'https://secure.ccavenue.com/transaction/transaction.do?command=initiateTransaction';

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const authorization = request.headers.get('Authorization');
  if (!authorization) return json({ error: 'Cart authentication is required.' }, 401);
  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const merchantId = Deno.env.get('CCAVENUE_LIVE_MERCHANT_ID');
  const accessCode = Deno.env.get('CCAVENUE_LIVE_ACCESS_CODE');
  const workingKey = Deno.env.get('CCAVENUE_LIVE_WORKING_KEY');
  if (!url || !anon || !serviceKey || !merchantId || !/^\d+$/.test(merchantId) || !accessCode || !workingKey) {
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
    if (body.action === 'create') {
      if (Deno.env.get('CCAVENUE_LIVE_ENABLED') !== 'true') return json({ error: 'Online payments are not enabled yet.' }, 503);
      const { data: order, error } = await admin.rpc('prepare_ccavenue_live_checkout', {
        target_cart_id: body.cartId, owner_id: auth.user.id, request_id: body.requestKey,
      });
      if (error) return json({ error: error.message }, 400);
      if (!order || !Number.isSafeInteger(order.total_paise) || order.total_paise < 100 || order.total_paise > 100000000
        || typeof order.reference !== 'string' || typeof order.expires_at !== 'string'
        || typeof order.customer_name !== 'string' || typeof order.customer_contact !== 'string'
        || typeof order.customer_email !== 'string' || order.currency !== 'INR') {
        throw new Error('Invalid prepared checkout.');
      }
      if (order.status === 'paid') return json({ error: `Order ${order.reference} is already paid. Do not pay again.` }, 409);
      const expiresAt = Date.parse(order.expires_at);
      if (order.status !== 'creating_link' || order.provider_claimed_at || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
        return json({ error: `Order ${order.reference} needs verification. Contact Luvia before paying again.` }, 409);
      }
      const phone = order.customer_contact.startsWith('+91') ? order.customer_contact.slice(3) : '';
      if (!/^[6-9][0-9]{9}$/.test(phone) || !/^[A-Za-z]+(?: [A-Za-z]+)*$/.test(order.customer_name.trim())
        || order.customer_name.length > 60 || order.customer_email.length > 70
        || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.customer_email)) {
        return json({ error: 'Valid customer name, email and phone are required for CCAvenue.' }, 400);
      }
      const { data: claimed, error: claimError } = await admin.rpc('claim_ccavenue_live_checkout', { p_order_id: order.id });
      if (claimError || typeof claimed?.ccavenue_order_id !== 'string') throw new Error('Unable to claim checkout.');
      const callbackUrl = new URL('/functions/v1/ccavenue-live-return', url).href;
      const parameters = new URLSearchParams({
        merchant_id: merchantId,
        order_id: claimed.ccavenue_order_id,
        currency: 'INR',
        amount: (order.total_paise / 100).toFixed(2),
        redirect_url: callbackUrl,
        cancel_url: callbackUrl,
        language: 'EN',
        billing_name: order.customer_name.trim(),
        billing_tel: phone,
        billing_email: order.customer_email,
        merchant_param1: body.requestKey,
      });
      const encRequest = encryptCCAvenueRequest(parameters.toString(), workingKey);
      const { error: registerError } = await admin.rpc('register_ccavenue_live_checkout', { p_order_id: order.id });
      if (registerError) throw new Error('Unable to register checkout.');
      return json({
        url: checkoutUrl,
        fields: { encRequest, access_code: accessCode },
        reference: order.reference,
        amount: order.total_paise,
        testMode: false,
      });
    }

    const { data: order, error } = await admin.from('payment_orders')
      .select('id,reference,status,total_paise,currency,ccavenue_order_id')
      .eq('request_key', body.requestKey).eq('cart_id', body.cartId).eq('customer_user_id', auth.user.id)
      .eq('is_live_checkout', true).eq('checkout_provider', 'ccavenue').maybeSingle();
    if (error) throw new Error('Unable to read checkout status.');
    if (!order) return json({ error: 'Checkout not found.' }, 404);
    if (order.status === 'paid') return json({ status: 'paid', reference: order.reference, testMode: false });
    if (!order.ccavenue_order_id) return json({ status: order.status, reference: order.reference, testMode: false });
    if (order.currency !== 'INR') throw new Error('Invalid checkout currency.');
    const provider = await requestCCAvenueOrderStatus({ accessCode, workingKey }, order.ccavenue_order_id);
    const amount = ccavenueAmountToPaise(provider.amount);
    if (provider.order_no !== order.ccavenue_order_id || provider.currency !== order.currency
      || amount !== order.total_paise || typeof provider.order_status !== 'string') {
      throw new Error('CCAvenue transaction details do not match the order.');
    }
    if (provider.order_status !== 'Success') {
      if (['Failure', 'Aborted', 'Invalid'].includes(provider.order_status)) {
        const { data: released, error: releaseError } = await admin.rpc('release_ccavenue_live_checkout', {
          p_order_id: order.id, p_final_status: provider.order_status,
        });
        if (releaseError) throw new Error('Unable to release a confirmed unsuccessful checkout.');
        if (released === true) return json({ status: 'cancelled', reference: order.reference, testMode: false });
      }
      return json({ status: order.status, reference: order.reference, testMode: false });
    }
    if (typeof provider.reference_no !== 'string' || !/^\d{1,30}$/.test(provider.reference_no)) {
      throw new Error('Invalid CCAvenue payment reference.');
    }
    const { data: settled, error: settleError } = await admin.rpc('settle_provider_live_checkout', {
      p_order_id: order.id, p_provider: 'ccavenue', payment_id: provider.reference_no,
      amount_paise: order.total_paise, payment_currency: order.currency,
    });
    if (settleError || (settled?.status !== 'paid' && settled?.status !== 'review_required')) {
      throw new Error('Unable to settle checkout.');
    }
    return json({ status: settled.status, reference: order.reference, testMode: false });
  } catch (error) {
    console.error('CCAvenue live checkout failed:', error instanceof Error ? error.message : 'Provider error');
    return json({ error: 'Unable to confirm your payment. Contact Luvia before paying again.' }, 503);
  }
});
