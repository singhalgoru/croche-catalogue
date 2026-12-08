import { cors, json } from '../_shared/razorpay.ts';
import { requireSandboxAdmin } from '../_shared/adminSandbox.ts';
import { readSandboxAttempt, saveSandboxAttempt } from '../_shared/gatewaySandboxAttempts.ts';
import { initiateEasebuzzPayment, retrieveEasebuzzTransaction } from '../_shared/easebuzz.ts';

function validTestId(value: unknown): value is string {
  return typeof value === 'string' && /^EB_TEST_[0-9a-f]{23}$/.test(value);
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const raw = await request.text();
  if (raw.length > 1024) return json({ error: 'Request body is too large.' }, 413);
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); } catch { return json({ error: 'Invalid request body.' }, 400); }
  if (!body || (body.action !== 'create' && body.action !== 'status') || !validTestId(body.orderId)) {
    return json({ error: 'A valid sandbox action and order ID are required.' }, 400);
  }
  try {
    const owner = await requireSandboxAdmin(request);
    if (owner instanceof Response) return owner;
    const merchantKey = Deno.env.get('EASEBUZZ_TEST_MERCHANT_KEY');
    const salt = Deno.env.get('EASEBUZZ_TEST_SALT');
    if (Deno.env.get('EASEBUZZ_TEST_ENABLED') !== 'true' || !merchantKey || !salt) {
      return json({ error: 'Easebuzz sandbox is not enabled or configured.' }, 503);
    }
    const credentials = { merchantKey, salt, environment: 'test' as const };
    if (body.action === 'create') {
      const supabaseUrl = Deno.env.get('SUPABASE_URL');
      if (!supabaseUrl) throw new Error('Supabase callback URL is not configured.');
      const callbackUrl = new URL('/functions/v1/easebuzz-test-return', supabaseUrl).href;
      await saveSandboxAttempt('easebuzz', body.orderId, owner);
      const txnid = body.orderId.replace('EB_TEST_', 'EB');
      const result = await initiateEasebuzzPayment(credentials, {
        txnid, amount: 10, productinfo: 'Luvia Easebuzz sandbox test',
        firstname: 'Luvia Test', email: 'sandbox@luviacreations.com', phone: '9876543210',
        surl: callbackUrl,
        furl: callbackUrl,
      });
      return json({ accessKey: result.accessKey, txnid, testMode: true });
    }
    const attempt = await readSandboxAttempt('easebuzz', body.orderId, owner);
    if (!attempt) return json({ error: 'Sandbox attempt not found.' }, 404);
    const txnid = body.orderId.replace('EB_TEST_', 'EB');
    const transaction = await retrieveEasebuzzTransaction(credentials, txnid);
    if (transaction.amount !== 10) throw new Error('Easebuzz sandbox amount does not match.');
    return json({ status: transaction.status || 'UNKNOWN', success: transaction.success,
      easebuzzId: transaction.easebuzzId, webhookVerified: attempt.webhook_verified, testMode: true });
  } catch (error) {
    console.error('Easebuzz sandbox request failed:', error instanceof Error ? error.message : 'Provider error');
    return json({ error: 'Easebuzz sandbox is unavailable. Check the test status before starting another test.' }, 503);
  }
});
