import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { verifyPayUResponseHash } from '../_shared/payu.ts';
import { fetchVerifiedPayUTestPayment, payuAmountPaise, payuTestConfig, payuTestProductInfo } from '../_shared/payuTestCheckout.ts';
import { uuid } from '../_shared/razorpay.ts';

const json = (body: object, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});
const maxBytes = 65536;

async function readBody(request: Request): Promise<string | null> {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

Deno.serve(async request => {
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded') {
    return json({ error: 'Invalid content type.' }, 415);
  }
  if (Deno.env.get('PAYU_TEST_ENABLED') !== 'true') return json({ error: 'PayU sandbox is not enabled.' }, 503);
  let raw: string | null;
  try { raw = await readBody(request); } catch { return json({ error: 'Unable to read webhook.' }, 400); }
  if (raw === null) return json({ error: 'Webhook body is too large.' }, 413);
  const form = new URLSearchParams(raw);
  for (const name of form.keys()) {
    if (form.getAll(name).length !== 1) return json({ error: 'Duplicate webhook field.' }, 400);
  }
  const required = ['key', 'txnid', 'amount', 'productinfo', 'firstname', 'email', 'status', 'hash'];
  if (required.some(name => !form.get(name))) return json({ error: 'Webhook fields are missing.' }, 400);
  const fields = {
    key: form.get('key')!, txnid: form.get('txnid')!, amount: form.get('amount')!,
    productinfo: form.get('productinfo')!, firstname: form.get('firstname')!, email: form.get('email')!,
    status: form.get('status')!, hash: form.get('hash')!,
    udf1: form.get('udf1') || '', udf2: form.get('udf2') || '', udf3: form.get('udf3') || '',
    udf4: form.get('udf4') || '', udf5: form.get('udf5') || '',
    ...(form.get('additionalCharges') ? { additionalCharges: form.get('additionalCharges')! } : {}),
    ...(form.get('splitInfo') ? { splitInfo: form.get('splitInfo')! } : {}),
  };
  if (!/^[A-Za-z0-9]{1,25}$/.test(fields.txnid)
    || Object.values(fields).some(value => value.includes('|'))) return json({ error: 'Invalid webhook fields.' }, 400);

  try {
    const { key, salt, url, service } = payuTestConfig();
    if (fields.key !== key || !await verifyPayUResponseHash(fields, salt)) {
      return json({ error: 'Invalid webhook hash.' }, 401);
    }
    if (fields.status !== 'success') return json({ received: true, ignored: true });
    const amount = payuAmountPaise(fields.amount);
    const paymentId = form.get('mihpayid');
    if (amount === null || amount < 100 || !paymentId || !/^[1-9]\d{0,39}$/.test(paymentId)
      || fields.productinfo !== payuTestProductInfo
      || [fields.udf1, fields.udf2, fields.udf3, fields.udf4, fields.udf5].some(Boolean)) {
      return json({ error: 'Invalid test payment details.' }, 400);
    }
    const admin = createClient(url, service, { auth: { persistSession: false } });
    const { data: checkout, error } = await admin.from('payu_test_checkouts')
      .select('order_id,transaction_id,email,payment_id,payment_orders!inner(id,created_by,total_paise,customer_name,is_test_checkout,status)')
      .eq('transaction_id', fields.txnid).maybeSingle();
    if (error) throw new Error('Unable to read PayU test checkout.');
    const order = Array.isArray(checkout?.payment_orders) ? checkout.payment_orders[0] : checkout?.payment_orders;
    if (!checkout || !order || !uuid(checkout.order_id) || checkout.transaction_id !== fields.txnid
      || order.id !== checkout.order_id || !uuid(order.created_by) || order.is_test_checkout !== true
      || order.status !== 'checkout_claimed' || order.total_paise !== amount
      || checkout.email !== fields.email || order.customer_name !== fields.firstname) {
      console.error('PayU test webhook does not match a saved test checkout.');
      return json({ error: 'Test checkout could not be matched.' }, 500);
    }
    if (checkout.payment_id) {
      if (checkout.payment_id !== paymentId) return json({ error: 'Conflicting test payment.' }, 409);
      return json({ received: true });
    }
    const verifiedId = await fetchVerifiedPayUTestPayment(key, salt, fields.txnid, amount);
    if (!verifiedId || verifiedId !== paymentId) return json({ error: 'Test payment is not confirmed; retry.' }, 503);
    const { error: saveError } = await admin.rpc('verify_payu_test_checkout', {
      target_order_id: checkout.order_id, owner_id: order.created_by, provider_payment_id: verifiedId, amount_paise: amount,
    });
    if (saveError) throw new Error('Unable to record PayU test webhook.');
    return json({ received: true });
  } catch (error) {
    console.error('PayU test webhook failed:', error instanceof Error ? error.message : 'Webhook error');
    return json({ error: 'Unable to reconcile test payment; retry.' }, 503);
  }
});
