import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { cors, json, uuid } from '../_shared/razorpay.ts';
import { createCashfreeLive, getCashfreeLiveStatus, isCashfreeLiveReleasable } from '../_shared/cashfreeLive.ts';

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const authorization = request.headers.get('Authorization');
  if (!authorization) return json({ error: 'Cart authentication is required.' }, 401);
  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const clientId = Deno.env.get('CASHFREE_LIVE_CLIENT_ID');
  const clientSecret = Deno.env.get('CASHFREE_LIVE_CLIENT_SECRET');
  if (!url || !anon || !serviceKey || !clientId || !clientSecret) {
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
    const credentials = { clientId, clientSecret };
    if (body.action === 'create') {
      if (Deno.env.get('CASHFREE_LIVE_ENABLED') !== 'true') {
        return json({ error: 'Online payments are not enabled yet.' }, 503);
      }
      const { data: order, error } = await admin.rpc('prepare_cashfree_live_checkout', {
        target_cart_id: body.cartId, owner_id: auth.user.id, request_id: body.requestKey,
      });
      if (error) return json({ error: error.message }, 400);
      if (!order || !Number.isSafeInteger(order.total_paise) || order.total_paise < 100
        || typeof order.reference !== 'string' || typeof order.expires_at !== 'string') throw new Error('Invalid prepared checkout.');
      if (order.status === 'paid') return json({ error: `Order ${order.reference} is already paid. Do not pay again.` }, 409);
      if (order.status !== 'creating_link' && order.status !== 'link_created') {
        return json({ error: `Order ${order.reference} needs review. Contact Luvia; do not pay again.` }, 409);
      }
      if (new Date(order.expires_at).getTime() <= Date.now()) {
        return json({ error: 'Checkout expired. Contact Luvia before trying another payment.' }, 409);
      }
      let paymentSessionId: string;
      if (order.status === 'creating_link') {
        if (order.provider_claimed_at) return json({ error: 'Checkout needs review. Contact Luvia before paying again.' }, 409);
        const { data: claimed, error: claimError } = await admin.rpc('claim_cashfree_live_checkout', { p_order_id: order.id });
        if (claimError || !claimed?.cashfree_order_id) throw new Error('Unable to claim checkout.');
        const phone = typeof order.customer_contact === 'string' && order.customer_contact.startsWith('+91')
          ? order.customer_contact.slice(3) : '';
        const returnUrl = `https://luviacreations.com/?checkout=confirmation&checkoutRequest=${body.requestKey}`;
        paymentSessionId = await createCashfreeLive(credentials, claimed.cashfree_order_id, order.total_paise,
          auth.user.id, phone, returnUrl, order.expires_at);
        const { error: saveError } = await admin.rpc('register_cashfree_live_session', {
          p_order_id: order.id, p_session_id: paymentSessionId,
        });
        if (saveError) throw new Error('Unable to register checkout session.');
      } else {
        const { data: recovery, error: recoveryError } = await client.rpc('get_live_checkout_recovery', { target_cart_id: body.cartId });
        if (recoveryError || recovery?.requestKey !== body.requestKey || recovery?.provider !== 'cashfree' || recovery?.cartMatches !== true) {
          return json({ error: 'Your earlier payment needs verification. Contact Luvia before paying again.' }, 409);
        }
        if (!order.cashfree_order_id) throw new Error('Missing Cashfree order.');
        const provider = await getCashfreeLiveStatus(credentials, order.cashfree_order_id, order.total_paise);
        if (!provider.resumable) {
          return json({ error: 'Your earlier payment needs verification. Contact Luvia before paying again.' }, 409);
        }
        const { data: session, error: sessionError } = await admin.from('cashfree_live_sessions')
          .select('payment_session_id').eq('order_id', order.id).maybeSingle();
        if (sessionError || typeof session?.payment_session_id !== 'string') throw new Error('Unable to restore checkout session.');
        paymentSessionId = session.payment_session_id;
      }
      return json({ paymentSessionId, reference: order.reference, amount: order.total_paise, testMode: false });
    }

    const { data: order, error } = await admin.from('payment_orders')
      .select('id,reference,status,total_paise,currency,cashfree_order_id,expires_at')
      .eq('request_key', body.requestKey).eq('cart_id', body.cartId).eq('customer_user_id', auth.user.id)
      .eq('is_live_checkout', true).eq('checkout_provider', 'cashfree').maybeSingle();
    if (error) throw new Error('Unable to read checkout status.');
    if (!order) return json({ error: 'Checkout not found.' }, 404);
    if (order.status === 'paid') return json({ status: 'paid', reference: order.reference, resumable: false, testMode: false });
    if (!order.cashfree_order_id) return json({ status: order.status, reference: order.reference, resumable: false, testMode: false });
    if ((order.status === 'expired' || order.status === 'link_created') && typeof order.expires_at === 'string'
      && new Date(order.expires_at).getTime() <= Date.now()
      && await isCashfreeLiveReleasable(credentials, order.cashfree_order_id, order.total_paise, order.expires_at)) {
      const { data: released, error: releaseError } = await admin.rpc('release_cashfree_live_checkout', { p_order_id: order.id });
      if (releaseError) throw new Error('Unable to release expired checkout.');
      if (released === true) return json({ status: 'cancelled', reference: order.reference, resumable: false, testMode: false });
    }
    const provider = await getCashfreeLiveStatus(credentials, order.cashfree_order_id, order.total_paise);
    if (provider.state !== 'PAID' || !provider.paymentId) {
      const expiresAt = typeof order.expires_at === 'string' ? new Date(order.expires_at).getTime() : 0;
      const open = order.status === 'link_created' && expiresAt > Date.now();
      const resumeAfter = open && provider.resumeAfter && new Date(provider.resumeAfter).getTime() < expiresAt
        ? provider.resumeAfter : undefined;
      return json({ status: order.status, reference: order.reference,
        resumable: open && provider.resumable, ...(resumeAfter ? { resumeAfter } : {}), testMode: false });
    }
    const { data: settled, error: settleError } = await admin.rpc('settle_provider_live_checkout', {
      p_order_id: order.id, p_provider: 'cashfree', payment_id: provider.paymentId,
      amount_paise: order.total_paise, payment_currency: order.currency,
    });
    if (settleError || (settled?.status !== 'paid' && settled?.status !== 'review_required')) throw new Error('Unable to settle checkout.');
    return json({ status: settled.status, reference: order.reference, resumable: false, testMode: false });
  } catch (error) {
    console.error('Cashfree live checkout failed:', error instanceof Error ? error.message : 'Provider error');
    return json({ error: 'Unable to confirm your payment. Contact Luvia before paying again.' }, 503);
  }
});
