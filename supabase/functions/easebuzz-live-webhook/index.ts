import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { retrieveEasebuzzTransaction } from '../_shared/easebuzz.ts';
import { easebuzzAmountMatches, readEasebuzzNotification } from '../_shared/easebuzzNotification.ts';
import { webhookJson } from '../_shared/sandboxWebhook.ts';

Deno.serve(async request => {
  if (request.method !== 'POST') return webhookJson({ error: 'Method not allowed.' }, 405);
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const merchantKey = Deno.env.get('EASEBUZZ_LIVE_MERCHANT_KEY');
  const salt = Deno.env.get('EASEBUZZ_LIVE_SALT');
  if (!url || !serviceKey || !merchantKey || !salt) return webhookJson({ error: 'Webhook is not configured.' }, 503);
  let event: Record<string, string> | null;
  try { event = await readEasebuzzNotification(request, merchantKey, salt); }
  catch { return webhookJson({ error: 'Unable to read webhook.' }, 400); }
  if (!event) return webhookJson({ error: 'Invalid webhook signature or body.' }, 401);
  if (!/^EB[0-9a-f]{23}$/.test(event.txnid)) return webhookJson({ received: true, ignored: true });
  try {
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: order, error } = await admin.from('payment_orders')
      .select('id,total_paise,currency').eq('easebuzz_txnid', event.txnid)
      .eq('is_live_checkout', true).eq('checkout_provider', 'easebuzz').maybeSingle();
    if (error) throw new Error('Unable to read checkout.');
    if (!order) return webhookJson({ received: true, ignored: true });
    if (order.currency !== 'INR' || !/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(event.amount)
      || !easebuzzAmountMatches(Number(event.amount), order.total_paise)) {
      return webhookJson({ error: 'Checkout amount does not match.' }, 400);
    }
    const provider = await retrieveEasebuzzTransaction({ merchantKey, salt, environment: 'prod' }, event.txnid);
    if (!easebuzzAmountMatches(provider.amount, order.total_paise)) throw new Error('Provider amount does not match.');
    if (!provider.success || !provider.easebuzzId) {
      if (event.status.toLowerCase() === 'success') return webhookJson({ error: 'Payment is not confirmed; retry.' }, 503);
      return webhookJson({ received: true });
    }
    const { data: result, error: settleError } = await admin.rpc('settle_provider_live_checkout', {
      p_order_id: order.id, p_provider: 'easebuzz', payment_id: provider.easebuzzId,
      amount_paise: order.total_paise, payment_currency: order.currency,
    });
    if (settleError || (result?.status !== 'paid' && result?.status !== 'review_required')) throw new Error('Unable to settle checkout.');
    return webhookJson({ received: true });
  } catch (error) {
    console.error('Easebuzz live webhook failed:', error instanceof Error ? error.message : 'Provider error');
    return webhookJson({ error: 'Unable to verify payment; retry.' }, 503);
  }
});
