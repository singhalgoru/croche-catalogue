import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { readEasebuzzNotification } from '../_shared/easebuzzNotification.ts';
import { uuid } from '../_shared/razorpay.ts';

function redirect(requestKey?: string): Response {
  const url = new URL('https://luviacreations.com/');
  url.searchParams.set('checkout', 'confirmation');
  if (requestKey) url.searchParams.set('checkoutRequest', requestKey);
  return new Response(null, { status: 303, headers: {
    Location: url.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
  } });
}

Deno.serve(async request => {
  if (request.method !== 'POST') return new Response('Method not allowed.', { status: 405 });
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const merchantKey = Deno.env.get('EASEBUZZ_LIVE_MERCHANT_KEY');
  const salt = Deno.env.get('EASEBUZZ_LIVE_SALT');
  if (!url || !serviceKey || !merchantKey || !salt) {
    console.error('Easebuzz live return is not configured.');
    return redirect();
  }
  try {
    const event = await readEasebuzzNotification(request, merchantKey, salt);
    if (!event || !/^EB[0-9a-f]{23}$/.test(event.txnid)) return redirect();
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: order, error } = await admin.from('payment_orders').select('request_key')
      .eq('easebuzz_txnid', event.txnid).eq('is_live_checkout', true)
      .eq('checkout_provider', 'easebuzz').maybeSingle();
    if (error) throw new Error('Unable to read checkout.');
    return redirect(uuid(order?.request_key) ? order.request_key : undefined);
  } catch (error) {
    console.error('Easebuzz live return failed:', error instanceof Error ? error.message : 'Provider error');
    return redirect();
  }
});
