import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { getCashfreeLiveStatus } from '../_shared/cashfreeLive.ts';
import { readSandboxWebhook, validCashfreeWebhook, webhookJson } from '../_shared/sandboxWebhook.ts';

Deno.serve(async request => {
  if (request.method !== 'POST') return webhookJson({ error: 'Method not allowed.' }, 405);
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const clientId = Deno.env.get('CASHFREE_LIVE_CLIENT_ID');
  const clientSecret = Deno.env.get('CASHFREE_LIVE_CLIENT_SECRET');
  if (!url || !serviceKey || !clientId || !clientSecret) return webhookJson({ error: 'Webhook is not configured.' }, 503);
  let raw: string | null;
  try { raw = await readSandboxWebhook(request); } catch { return webhookJson({ error: 'Unable to read webhook.' }, 400); }
  if (raw === null) return webhookJson({ error: 'Webhook body is too large.' }, 413);
  if (!validCashfreeWebhook(request.headers.get('x-webhook-signature'), request.headers.get('x-webhook-timestamp'), raw, clientSecret)) {
    return webhookJson({ error: 'Invalid webhook signature.' }, 401);
  }
  let body: { type?: unknown; data?: { order?: { order_id?: unknown; order_amount?: unknown; order_currency?: unknown } } };
  try { body = JSON.parse(raw); } catch { return webhookJson({ error: 'Invalid webhook body.' }, 400); }
  if (!body || !['PAYMENT_SUCCESS_WEBHOOK', 'PAYMENT_FAILED_WEBHOOK', 'PAYMENT_USER_DROPPED_WEBHOOK'].includes(String(body.type))) {
    return webhookJson({ received: true, ignored: true });
  }
  const eventOrder = body.data?.order;
  if (typeof eventOrder?.order_id !== 'string') {
    return webhookJson({ error: 'Invalid checkout event.' }, 400);
  }
  if (!/^LUVIA_[0-9a-f]{32}$/.test(eventOrder.order_id)) return webhookJson({ received: true, ignored: true });
  if (typeof eventOrder.order_amount !== 'number' || eventOrder.order_currency !== 'INR') {
    return webhookJson({ error: 'Invalid checkout event.' }, 400);
  }
  try {
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: order, error } = await admin.from('payment_orders')
      .select('id,total_paise,currency').eq('cashfree_order_id', eventOrder.order_id)
      .eq('is_live_checkout', true).eq('checkout_provider', 'cashfree').maybeSingle();
    if (error) throw new Error('Unable to read checkout.');
    if (!order) return webhookJson({ received: true, ignored: true });
    if (eventOrder.order_amount !== order.total_paise / 100 || order.currency !== 'INR') {
      return webhookJson({ error: 'Checkout amount does not match.' }, 400);
    }
    const provider = await getCashfreeLiveStatus({ clientId, clientSecret }, eventOrder.order_id, order.total_paise);
    if (provider.state !== 'PAID' || !provider.paymentId) {
      if (body.type === 'PAYMENT_SUCCESS_WEBHOOK') return webhookJson({ error: 'Payment is not confirmed; retry.' }, 503);
      return webhookJson({ received: true });
    }
    const { data: result, error: settleError } = await admin.rpc('settle_provider_live_checkout', {
      p_order_id: order.id, p_provider: 'cashfree', payment_id: provider.paymentId,
      amount_paise: order.total_paise, payment_currency: order.currency,
    });
    if (settleError || (result?.status !== 'paid' && result?.status !== 'review_required')) throw new Error('Unable to settle checkout.');
    return webhookJson({ received: true });
  } catch (error) {
    console.error('Cashfree live webhook failed:', error instanceof Error ? error.message : 'Provider error');
    return webhookJson({ error: 'Unable to verify payment; retry.' }, 503);
  }
});
