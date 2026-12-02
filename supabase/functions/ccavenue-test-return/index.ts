import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { decryptCCAvenueResponse } from '../_shared/ccavenueTestCheckout.ts';

Deno.serve(async request => {
  if (request.method !== 'POST') return new Response('Method not allowed.', { status: 405 });
  const origin = Deno.env.get('CCAVENUE_TEST_RETURN_ORIGIN') || 'https://luviacreations.com';
  let destination: URL;
  try {
    const url = new URL(origin);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash
      || !(url.origin === 'https://luviacreations.com' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))) {
      return new Response('Invalid test return configuration.', { status: 500 });
    }
    destination = new URL('/?ccavenue_test_return=1#admin', url);
  } catch {
    return new Response('Invalid test return configuration.', { status: 500 });
  }
  try {
    const url = Deno.env.get('SUPABASE_URL');
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const key = Deno.env.get('CCAVENUE_TEST_WORKING_KEY');
    if (!url || !service || !key) throw new Error('Sandbox return is not configured.');
    const raw = await request.text();
    if (raw.length > 16384) throw new Error('Sandbox response is too large.');
    const form = new URLSearchParams(raw);
    if (form.getAll('encResp').length !== 1) throw new Error('Missing encrypted sandbox response.');
    const fields = new URLSearchParams(decryptCCAvenueResponse(form.get('encResp') ?? '', key));
    const read = (name: string) => {
      const values = fields.getAll(name);
      if (values.length !== 1) throw new Error('Invalid sandbox response fields.');
      return values[0];
    };
    const transactionId = read('order_id');
    const status = read('order_status');
    const amount = read('amount');
    const amountParts = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(amount);
    if (!/^T[0-9a-f]{32}$/.test(transactionId) || !['Success', 'Failure', 'Aborted', 'Invalid'].includes(status)
      || read('currency') !== 'INR' || !amountParts) {
      throw new Error('Sandbox response does not match expected fields.');
    }
    const admin = createClient(url, service, { auth: { persistSession: false } });
    const { data: checkout, error } = await admin.from('ccavenue_test_checkouts')
      .select('order_id,payment_orders!inner(total_paise,is_test_checkout)')
      .eq('transaction_id', transactionId).maybeSingle();
    if (error) throw new Error(`Unable to read sandbox checkout: ${error.message}`);
    const order = Array.isArray(checkout?.payment_orders) ? checkout.payment_orders[0] : checkout?.payment_orders;
    const amountPaise = Number(amountParts[1]) * 100 + Number((amountParts[2] ?? '').padEnd(2, '0'));
    if (!checkout || !order || order.is_test_checkout !== true || order.total_paise !== amountPaise) {
      throw new Error('Sandbox response does not match the test order.');
    }
    const { error: saveError } = await admin.from('ccavenue_test_checkouts')
      .update({ response_status: status }).eq('order_id', checkout.order_id).is('response_status', null);
    if (saveError) throw new Error(`Unable to save sandbox response: ${saveError.message}`);
  } catch (error) {
    console.error('CCAvenue sandbox return not recorded:', error instanceof Error ? error.message : 'Invalid response');
    destination.searchParams.set('ccavenue_test_response_error', '1');
  }
  return new Response(null, {
    status: 303,
    headers: { Location: destination.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
});
