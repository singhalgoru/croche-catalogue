import { cors, json } from '../_shared/razorpay.ts';
import { requireSandboxAdmin } from '../_shared/adminSandbox.ts';
import { readSandboxAttempt, saveSandboxAttempt } from '../_shared/gatewaySandboxAttempts.ts';
import { createCashfreeTest, getCashfreeTestStatus, validCashfreeTestId } from '../_shared/cashfreeTest.ts';

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const raw = await request.text();
  if (raw.length > 1024) return json({ error: 'Request body is too large.' }, 413);
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); } catch { return json({ error: 'Invalid request body.' }, 400); }
  if (!body || (body.action !== 'create' && body.action !== 'status') || !validCashfreeTestId(body.orderId)) {
    return json({ error: 'A valid sandbox action and order ID are required.' }, 400);
  }
  try {
    const owner = await requireSandboxAdmin(request);
    if (owner instanceof Response) return owner;
    const clientId = Deno.env.get('CASHFREE_TEST_CLIENT_ID');
    const clientSecret = Deno.env.get('CASHFREE_TEST_CLIENT_SECRET');
    if (Deno.env.get('CASHFREE_TEST_ENABLED') !== 'true' || !clientId || !clientSecret) {
      return json({ error: 'Cashfree sandbox is not enabled or configured.' }, 503);
    }
    const credentials = { clientId, clientSecret };
    if (body.action === 'create') {
      await saveSandboxAttempt('cashfree', body.orderId, owner);
      return json({ paymentSessionId: await createCashfreeTest(credentials, body.orderId), testMode: true });
    }
    const attempt = await readSandboxAttempt('cashfree', body.orderId, owner);
    if (!attempt) return json({ error: 'Sandbox attempt not found.' }, 404);
    return json({ status: await getCashfreeTestStatus(credentials, body.orderId),
      webhookVerified: attempt.webhook_verified, testMode: true });
  } catch (error) {
    console.error('Cashfree sandbox request failed:', error instanceof Error ? error.message : 'Provider error');
    return json({ error: 'Cashfree sandbox is unavailable. Check the test status before starting another test.' }, 503);
  }
});
