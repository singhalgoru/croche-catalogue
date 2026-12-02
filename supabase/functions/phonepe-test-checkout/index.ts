import { cors, json } from '../_shared/razorpay.ts';
import { requireSandboxAdmin } from '../_shared/adminSandbox.ts';
import { readSandboxAttempt, saveSandboxAttempt } from '../_shared/gatewaySandboxAttempts.ts';
import { createPhonePeTest, getPhonePeTestStatus, validPhonePeTestId } from '../_shared/phonepeTest.ts';

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const raw = await request.text();
  if (raw.length > 1024) return json({ error: 'Request body is too large.' }, 413);
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); } catch { return json({ error: 'Invalid request body.' }, 400); }
  if (!body || (body.action !== 'create' && body.action !== 'status') || !validPhonePeTestId(body.merchantOrderId)) {
    return json({ error: 'A valid sandbox action and order ID are required.' }, 400);
  }
  try {
    const owner = await requireSandboxAdmin(request);
    if (owner instanceof Response) return owner;
    const clientId = Deno.env.get('PHONEPE_TEST_CLIENT_ID');
    const clientSecret = Deno.env.get('PHONEPE_TEST_CLIENT_SECRET');
    const clientVersion = Deno.env.get('PHONEPE_TEST_CLIENT_VERSION');
    if (Deno.env.get('PHONEPE_TEST_ENABLED') !== 'true' || !clientId || !clientSecret || !clientVersion) {
      return json({ error: 'PhonePe sandbox is not enabled or configured.' }, 503);
    }
    const credentials = { clientId, clientSecret, clientVersion };
    if (body.action === 'create') {
      await saveSandboxAttempt('phonepe', body.merchantOrderId, owner);
      return json({ redirectUrl: await createPhonePeTest(credentials, body.merchantOrderId), testMode: true });
    }
    const attempt = await readSandboxAttempt('phonepe', body.merchantOrderId, owner);
    if (!attempt) return json({ error: 'Sandbox attempt not found.' }, 404);
    return json({ status: await getPhonePeTestStatus(credentials, body.merchantOrderId),
      webhookVerified: attempt.webhook_verified, testMode: true });
  } catch (error) {
    console.error('PhonePe sandbox request failed:', error instanceof Error ? error.message : 'Provider error');
    return json({ error: 'PhonePe sandbox is unavailable. Check the test status before starting another test.' }, 503);
  }
});
