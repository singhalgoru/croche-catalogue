import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createCheckoutOrder, verifyCheckoutPayment, readCheckoutRecovery, saveCheckoutRecovery, fetchLiveCheckoutRecovery,
  createCashfreeLiveCheckout, checkCashfreeLiveCheckout, createCCAvenueLiveCheckout, checkCCAvenueLiveCheckout,
  fetchGatewayLiveAvailability, saveGatewayLiveAvailability } from './checkout';
const { invoke, rpc, single } = vi.hoisted(() => ({ invoke: vi.fn(), rpc: vi.fn(), single: vi.fn() }));
vi.mock('../lib/supabaseConfig', () => ({ loadSupabase: async () => ({
  functions: { invoke }, rpc, from: () => ({ select: () => ({ eq: () => ({ single }) }) }),
}) }));
const valid = { order_id: 'order_test', amount: 100, currency: 'INR',
  key_id: 'rzp_test_fixture', test_mode: true, reference: 'TEST-123' };
const body = { cartId: 'cart', requestKey: 'key', customerName: 'Buyer', customerPhone: '9999999999' };
beforeEach(() => { vi.clearAllMocks(); sessionStorage.clear(); });
afterEach(() => vi.restoreAllMocks());
it('validates gateway locks and saves them through the admin RPC', async () => {
  const availability = { razorpay: true, cashfree: false, easebuzz: false, payu: false, ccavenue: false, phonepe: false };
  single.mockResolvedValueOnce({ data: { gateway_live_availability: availability }, error: null });
  expect(await fetchGatewayLiveAvailability()).toEqual(availability);
  single.mockResolvedValueOnce({ data: { gateway_live_availability: { ...availability, cashfree: 'false' } }, error: null });
  await expect(fetchGatewayLiveAvailability()).rejects.toThrow('Invalid gateway availability');
  rpc.mockResolvedValueOnce({ data: true, error: null });
  await saveGatewayLiveAvailability('cashfree', false);
  expect(rpc).toHaveBeenLastCalledWith('update_gateway_live_availability', { p_provider: 'cashfree', p_available: false });
  rpc.mockResolvedValueOnce({ data: false, error: null });
  await expect(saveGatewayLiveAvailability('cashfree', true)).rejects.toThrow('Invalid gateway availability save confirmation');
});

it('accepts minimum 100 paise and rejects malformed, live or below-minimum responses', async () => {
  invoke.mockResolvedValue({ data: valid, error: null });
  expect(await createCheckoutOrder(body)).toEqual(valid);
  for (const malformed of [{ ...valid, amount: 99 }, { ...valid, amount: 100.5 },
    { ...valid, key_id: 'rzp_live_fixture' }, { ...valid, test_mode: false },
    { ...valid, currency: 'USD' }, { ...valid, order_id: 'invalid' }, null]) {
    invoke.mockResolvedValue({ data: malformed, error: null });
    await expect(createCheckoutOrder(body)).rejects.toThrow('invalid test order');
  }
});
it('requires explicit verification success for the exact test payment', async () => {
  const payment = { razorpay_order_id: 'order_test', razorpay_payment_id: 'pay_test', razorpay_signature: 'fixture' };
  invoke.mockResolvedValue({ data: { success: true, test_mode: true, payment_id: 'pay_test' }, error: null });
  expect(await verifyCheckoutPayment(payment)).toBe('pay_test');
  invoke.mockResolvedValue({ data: { success: true, test_mode: true, payment_id: 'pay_other' }, error: null });
  await expect(verifyCheckoutPayment(payment)).rejects.toThrow('do not pay again');
});
it('routes live orders separately and rejects test credentials in live responses', async () => {
  const live = { ...valid, key_id: 'rzp_live_fixture', test_mode: false, reference: 'LUV-LIVE' };
  invoke.mockResolvedValue({ data: live, error: null });
  expect(await createCheckoutOrder(body, true)).toEqual(live);
  expect(invoke).toHaveBeenCalledWith('create-live-order', { body });
  invoke.mockResolvedValue({ data: valid, error: null });
  await expect(createCheckoutOrder(body, true)).rejects.toThrow();
  const payment = { razorpay_order_id: 'order_live', razorpay_payment_id: 'pay_live', razorpay_signature: 'fixture' };
  invoke.mockResolvedValue({ data: { success: true, test_mode: false, payment_id: 'pay_live', reference: 'LUV-LIVE' }, error: null });
  expect(await verifyCheckoutPayment(payment, true)).toBe('LUV-LIVE');
  expect(invoke).toHaveBeenCalledWith('verify-live-payment', { body: payment });
});
it('surfaces the backend error message', async () => {
  invoke.mockResolvedValue({ data: null, error: { message: 'Function failed',
    context: new Response(JSON.stringify({ error: 'Cart item unavailable.' })) } });
  await expect(createCheckoutOrder(body)).rejects.toThrow('Cart item unavailable.');
});
it('requires a valid live Cashfree session and checks payment status separately', async () => {
  invoke.mockResolvedValueOnce({ data: { testMode: false, paymentSessionId: 'session_fixture', reference: 'LUV-123', amount: 50000 }, error: null });
  expect(await createCashfreeLiveCheckout('cart', 'key')).toEqual({ paymentSessionId: 'session_fixture', reference: 'LUV-123', amount: 50000 });
  expect(invoke).toHaveBeenCalledWith('cashfree-live-checkout', { body: { action: 'create', cartId: 'cart', requestKey: 'key' } });
  invoke.mockResolvedValueOnce({ data: { testMode: true, paymentSessionId: 'session_fixture', reference: 'LUV-123', amount: 50000 }, error: null });
  await expect(createCashfreeLiveCheckout('cart', 'key')).rejects.toThrow('before paying again');
  invoke.mockResolvedValueOnce({ data: { testMode: false, status: 'paid', reference: 'LUV-123', resumable: false }, error: null });
  expect(await checkCashfreeLiveCheckout('cart', 'key')).toEqual({ status: 'paid', reference: 'LUV-123', resumable: false });
  expect(invoke).toHaveBeenLastCalledWith('cashfree-live-checkout', { body: { action: 'status', cartId: 'cart', requestKey: 'key' } });
  invoke.mockResolvedValueOnce({ data: { testMode: false, status: 'unexpected', reference: 'LUV-123' }, error: null });
  await expect(checkCashfreeLiveCheckout('cart', 'key')).rejects.toThrow('before paying again');
  invoke.mockResolvedValueOnce({ data: { testMode: false, status: 'paid', reference: 'LUV-123', resumable: true }, error: null });
  await expect(checkCashfreeLiveCheckout('cart', 'key')).rejects.toThrow('before paying again');
});
it('accepts only production CCAvenue checkout forms and checks status using the live function', async () => {
  const liveCheckout = {
    testMode: false,
    url: 'https://secure.ccavenue.com/transaction/transaction.do?command=initiateTransaction',
    fields: { encRequest: 'ab'.repeat(16), access_code: 'public-form-code' },
    reference: 'LUV-123',
    amount: 50000,
  };
  invoke.mockResolvedValueOnce({ data: liveCheckout, error: null });
  expect(await createCCAvenueLiveCheckout('cart', 'key')).toEqual({
    url: liveCheckout.url, fields: liveCheckout.fields, reference: 'LUV-123', amount: 50000,
  });
  expect(invoke).toHaveBeenLastCalledWith('ccavenue-live-checkout', {
    body: { action: 'create', cartId: 'cart', requestKey: 'key' },
  });
  invoke.mockResolvedValueOnce({ data: { testMode: false, status: 'paid', reference: 'LUV-123' }, error: null });
  expect(await checkCCAvenueLiveCheckout('cart', 'key')).toEqual({ status: 'paid', reference: 'LUV-123' });
  expect(invoke).toHaveBeenLastCalledWith('ccavenue-live-checkout', {
    body: { action: 'status', cartId: 'cart', requestKey: 'key' },
  });
  for (const invalid of [
    { ...liveCheckout, testMode: true },
    { ...liveCheckout, url: 'https://evil.example/checkout' },
    { ...liveCheckout, fields: { ...liveCheckout.fields, encRequest: 'not-hex' } },
    { ...liveCheckout, amount: 99 },
  ]) {
    invoke.mockResolvedValueOnce({ data: invalid, error: null });
    await expect(createCCAvenueLiveCheckout('cart', 'key')).rejects.toThrow('before paying again');
  }
  invoke.mockResolvedValueOnce({ data: { testMode: true, status: 'paid', reference: 'LUV-123' }, error: null });
  await expect(checkCCAvenueLiveCheckout('cart', 'key')).rejects.toThrow('before paying again');
});
it('restores a live checkout from server state and rejects malformed recovery responses', async () => {
  rpc.mockResolvedValueOnce({ data: { requestKey: 'saved-request', status: 'link_created', reference: 'LUV-123', cartMatches: true }, error: null });
  expect(await fetchLiveCheckoutRecovery('cart')).toEqual({ requestKey: 'saved-request', status: 'link_created', reference: 'LUV-123', cartMatches: true, provider: 'razorpay' });
  rpc.mockResolvedValueOnce({ data: { requestKey: 'saved-request', status: 'link_created', reference: 'LUV-123', cartMatches: true, provider: 'cashfree' }, error: null });
  expect((await fetchLiveCheckoutRecovery('cart'))?.provider).toBe('cashfree');
  rpc.mockResolvedValueOnce({ data: { requestKey: 'saved-request', status: 'link_created', reference: 'LUV-123', cartMatches: true, provider: 'unknown' }, error: null });
  await expect(fetchLiveCheckoutRecovery('cart')).rejects.toThrow('Invalid checkout recovery response.');
  rpc.mockResolvedValueOnce({ data: { requestKey: 'saved-request', status: 'link_created' }, error: null });
  await expect(fetchLiveCheckoutRecovery('cart')).rejects.toThrow('Invalid checkout recovery response.');
});
it('round-trips request and payment recovery without silently ignoring corruption', () => {
  const recovery = { request: { fingerprint: 'cart-items', key: 'key' },
    pending: { razorpay_order_id: 'order_test', razorpay_payment_id: 'pay_test', razorpay_signature: 'fixture' },
    verified: false };
  saveCheckoutRecovery('cart', recovery);
  expect(readCheckoutRecovery('cart')).toEqual(recovery);
  sessionStorage.setItem('luvia-checkout-cart', '{"verified":false,"request":{},"pending":null}');
  expect(() => readCheckoutRecovery('cart')).toThrow('Invalid checkout request');
});
