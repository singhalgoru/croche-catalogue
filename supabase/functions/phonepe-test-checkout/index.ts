import { cors, json } from '../_shared/razorpay.ts';
import { requireSandboxAdmin } from '../_shared/adminSandbox.ts';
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
    const denial = await requireSandboxAdmin(request);
    if (denial) return denial;
    const clientId = Deno.env.get('PHONEPE_TEST_CLIENT_ID');
    const clientSecret = Deno.env.get('PHONEPE_TEST_CLIENT_SECRET');
    const clientVersion = Deno.env.get('PHONEPE_TEST_CLIENT_VERSION');
    if (Deno.env.get('PHONEPE_TEST_ENABLED') !== 'true' || !clientId || !clientSecret || !clientVersion) {
      return json({ error: 'PhonePe sandbox is not enabled or configured.' }, 503);
    }
    const credentials = { clientId, clientSecret, clientVersion };
    if (body.action === 'create') {
      return json({ redirectUrl: await createPhonePeTest(credentials, body.merchantOrderId), testMode: true });
    }
    return json({ status: await getPhonePeTestStatus(credentials, body.merchantOrderId), testMode: true });
  } catch (error) {
    console.error('PhonePe sandbox request failed:', error instanceof Error ? error.message : 'Provider error');
    return json({ error: 'PhonePe sandbox is unavailable. Check the test status before starting another test.' }, 503);
  }
});
