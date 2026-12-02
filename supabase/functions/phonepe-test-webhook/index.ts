import { getPhonePeTestStatus, validPhonePeTestId } from '../_shared/phonepeTest.ts';
import { markSandboxWebhook, readSandboxAttempt } from '../_shared/gatewaySandboxAttempts.ts';
import { readSandboxWebhook, validPhonePeWebhook, webhookJson } from '../_shared/sandboxWebhook.ts';

Deno.serve(async request => {
  if (request.method !== 'POST') return webhookJson({ error: 'Method not allowed.' }, 405);
  if (Deno.env.get('PHONEPE_TEST_WEBHOOK_ENABLED') !== 'true') return webhookJson({ error: 'Sandbox webhook is disabled.' }, 503);
  const username = Deno.env.get('PHONEPE_TEST_WEBHOOK_USERNAME');
  const password = Deno.env.get('PHONEPE_TEST_WEBHOOK_PASSWORD');
  const clientId = Deno.env.get('PHONEPE_TEST_CLIENT_ID');
  const clientSecret = Deno.env.get('PHONEPE_TEST_CLIENT_SECRET');
  const clientVersion = Deno.env.get('PHONEPE_TEST_CLIENT_VERSION');
  if (!username || !password || !clientId || !clientSecret || !clientVersion) {
    return webhookJson({ error: 'Sandbox webhook is not configured.' }, 503);
  }
  if (!validPhonePeWebhook(request.headers.get('authorization'), username, password)) {
    return webhookJson({ error: 'Invalid webhook authorization.' }, 401);
  }
  let raw: string | null;
  try { raw = await readSandboxWebhook(request); } catch { return webhookJson({ error: 'Unable to read webhook.' }, 400); }
  if (raw === null) return webhookJson({ error: 'Webhook body is too large.' }, 413);
  let body: { event?: unknown; payload?: { merchantOrderId?: unknown; amount?: unknown; state?: unknown } };
  try { body = JSON.parse(raw); } catch { return webhookJson({ error: 'Invalid webhook body.' }, 400); }
  if (!body || (body.event !== 'checkout.order.completed' && body.event !== 'checkout.order.failed')) {
    return webhookJson({ received: true, ignored: true });
  }
  const id = body.payload?.merchantOrderId;
  if (!validPhonePeTestId(id) || body.payload?.amount !== 1000
    || body.payload?.state !== (body.event === 'checkout.order.completed' ? 'COMPLETED' : 'FAILED')) {
    return webhookJson({ error: 'Invalid sandbox order.' }, 400);
  }
  try {
    const attempt = await readSandboxAttempt('phonepe', id);
    if (!attempt) return webhookJson({ received: true, ignored: true });
    const state = await getPhonePeTestStatus({ clientId, clientSecret, clientVersion }, id);
    if (body.event === 'checkout.order.completed' && state !== 'COMPLETED') {
      return webhookJson({ error: 'Sandbox payment is not confirmed; retry.' }, 503);
    }
    await markSandboxWebhook('phonepe', id);
    return webhookJson({ received: true });
  } catch (error) {
    console.error('PhonePe sandbox webhook failed:', error instanceof Error ? error.message : 'Webhook error');
    return webhookJson({ error: 'Unable to verify sandbox webhook; retry.' }, 503);
  }
});
