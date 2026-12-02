import { getCashfreeTestStatus, validCashfreeTestId } from '../_shared/cashfreeTest.ts';
import { markSandboxWebhook, readSandboxAttempt } from '../_shared/gatewaySandboxAttempts.ts';
import { readSandboxWebhook, validCashfreeWebhook, webhookJson } from '../_shared/sandboxWebhook.ts';

Deno.serve(async request => {
  if (request.method !== 'POST') return webhookJson({ error: 'Method not allowed.' }, 405);
  if (Deno.env.get('CASHFREE_TEST_WEBHOOK_ENABLED') !== 'true') return webhookJson({ error: 'Sandbox webhook is disabled.' }, 503);
  const clientId = Deno.env.get('CASHFREE_TEST_CLIENT_ID');
  const clientSecret = Deno.env.get('CASHFREE_TEST_CLIENT_SECRET');
  if (!clientId || !clientSecret) return webhookJson({ error: 'Sandbox webhook is not configured.' }, 503);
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
  const order = body.data?.order;
  if (!validCashfreeTestId(order?.order_id) || order.order_amount !== 10 || order.order_currency !== 'INR') {
    return webhookJson({ error: 'Invalid sandbox order.' }, 400);
  }
  try {
    const attempt = await readSandboxAttempt('cashfree', order.order_id);
    if (!attempt) return webhookJson({ received: true, ignored: true });
    const state = await getCashfreeTestStatus({ clientId, clientSecret }, order.order_id);
    if (body.type === 'PAYMENT_SUCCESS_WEBHOOK' && state !== 'PAID') {
      return webhookJson({ error: 'Sandbox payment is not confirmed; retry.' }, 503);
    }
    await markSandboxWebhook('cashfree', order.order_id);
    return webhookJson({ received: true });
  } catch (error) {
    console.error('Cashfree sandbox webhook failed:', error instanceof Error ? error.message : 'Webhook error');
    return webhookJson({ error: 'Unable to verify sandbox webhook; retry.' }, 503);
  }
});
