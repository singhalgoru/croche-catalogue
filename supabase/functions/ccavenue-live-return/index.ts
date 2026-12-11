import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { decryptCCAvenueResponse } from '../_shared/ccavenueCrypto.ts';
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
  const workingKey = Deno.env.get('CCAVENUE_LIVE_WORKING_KEY');
  if (!url || !serviceKey || !workingKey) {
    console.error('CCAvenue live return is not configured.');
    return redirect();
  }
  try {
    const raw = await request.text();
    if (raw.length > 16384) throw new Error('CCAvenue response is too large.');
    const form = new URLSearchParams(raw);
    const encryptedResponses = form.getAll('encResp');
    if (encryptedResponses.length !== 1) throw new Error('Missing encrypted CCAvenue response.');
    const response = new URLSearchParams(decryptCCAvenueResponse(encryptedResponses[0], workingKey));
    const orderIds = response.getAll('order_id');
    if (orderIds.length !== 1 || !/^L[A-Fa-f0-9]{29}$/.test(orderIds[0])) throw new Error('Invalid CCAvenue order number.');
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: order, error } = await admin.from('payment_orders').select('request_key')
      .eq('ccavenue_order_id', orderIds[0]).eq('is_live_checkout', true)
      .eq('checkout_provider', 'ccavenue').maybeSingle();
    if (error) throw new Error('Unable to read CCAvenue checkout.');
    return redirect(uuid(order?.request_key) ? order.request_key : undefined);
  } catch (error) {
    console.error('CCAvenue live return failed:', error instanceof Error ? error.message : 'Provider error');
    return redirect();
  }
});
