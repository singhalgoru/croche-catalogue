import { retrieveEasebuzzTransaction } from '../_shared/easebuzz.ts';
import { easebuzzAmountMatches, readEasebuzzNotification } from '../_shared/easebuzzNotification.ts';
import { markSandboxWebhook, readSandboxAttempt } from '../_shared/gatewaySandboxAttempts.ts';
import { webhookJson } from '../_shared/sandboxWebhook.ts';

Deno.serve(async request => {
  if (request.method !== 'POST') return webhookJson({ error: 'Method not allowed.' }, 405);
  const merchantKey = Deno.env.get('EASEBUZZ_TEST_MERCHANT_KEY');
  const salt = Deno.env.get('EASEBUZZ_TEST_SALT');
  if (Deno.env.get('EASEBUZZ_TEST_ENABLED') !== 'true' || !merchantKey || !salt) {
    return webhookJson({ error: 'Sandbox webhook is not enabled or configured.' }, 503);
  }
  let event: Record<string, string> | null;
  try { event = await readEasebuzzNotification(request, merchantKey, salt); }
  catch { return webhookJson({ error: 'Unable to read webhook.' }, 400); }
  if (!event) return webhookJson({ error: 'Invalid webhook signature or body.' }, 401);
  if (!/^EB[0-9a-f]{23}$/.test(event.txnid)) return webhookJson({ received: true, ignored: true });
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(event.amount)
    || !easebuzzAmountMatches(Number(event.amount), 1000)) {
    return webhookJson({ error: 'Sandbox amount does not match.' }, 400);
  }
  try {
    const id = `EB_TEST_${event.txnid.slice(2)}`;
    if (!await readSandboxAttempt('easebuzz', id)) return webhookJson({ received: true, ignored: true });
    const transaction = await retrieveEasebuzzTransaction({ merchantKey, salt, environment: 'test' }, event.txnid);
    if (!easebuzzAmountMatches(transaction.amount, 1000)) throw new Error('Sandbox provider amount does not match.');
    if (event.status.toLowerCase() !== 'success') return webhookJson({ received: true });
    if (!transaction.success || !transaction.easebuzzId) return webhookJson({ error: 'Sandbox payment is not confirmed; retry.' }, 503);
    await markSandboxWebhook('easebuzz', id);
    return webhookJson({ received: true });
  } catch (error) {
    console.error('Easebuzz sandbox webhook failed:', error instanceof Error ? error.message : 'Webhook error');
    return webhookJson({ error: 'Unable to verify sandbox webhook; retry.' }, 503);
  }
});
