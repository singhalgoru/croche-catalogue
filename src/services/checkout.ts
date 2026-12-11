import { loadSupabase } from '../lib/supabaseConfig';

export interface PaymentResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}
export interface CheckoutOrder {
  order_id: string;
  amount: number;
  currency: 'INR';
  key_id: string;
  test_mode: boolean;
  reference: string;
}
export interface CheckoutOptions {
  key: string;
  amount: number;
  currency: 'INR';
  order_id: string;
  name: string;
  description: string;
  prefill: { name: string; contact: string };
  handler: (response: PaymentResponse) => void;
  modal: { ondismiss: () => void };
}
export interface RazorpayInstance {
  open: () => void;
  on: (event: 'payment.failed', handler: (response: { error?: { description?: string } }) => void) => void;
}
export type RazorpayConstructor = new (options: CheckoutOptions) => RazorpayInstance;
declare global {
  interface Window { Razorpay?: RazorpayConstructor }
}

let scriptPromise: Promise<RazorpayConstructor> | null = null;
export function loadRazorpay(): Promise<RazorpayConstructor> {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    const timer = window.setTimeout(() => fail(), 15000);
    const fail = () => {
      window.clearTimeout(timer);
      script.remove();
      scriptPromise = null;
      reject(new Error('Unable to load Razorpay. Check your connection and retry.'));
    };
    script.onerror = fail;
    script.onload = () => {
      window.clearTimeout(timer);
      if (!window.Razorpay) { fail(); return; }
      resolve(window.Razorpay);
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

async function invoke(name: string, body: Record<string, string>): Promise<unknown> {
  const client = await loadSupabase();
  if (!client) throw new Error('Checkout requires an online cart.');
  const { data, error } = await client.functions.invoke(name, { body });
  if (error) {
    if (error.context instanceof Response) {
      const payload: unknown = await error.context.json();
      if (payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string') {
        throw new Error(payload.error);
      }
    }
    throw new Error(error.message || 'Unable to contact the payment service.');
  }
  return data;
}
export async function fetchLiveCheckoutEnabled(): Promise<boolean> {
  const client = await loadSupabase();
  if (!client) return false;
  const { data, error } = await client.from('checkout_settings').select('live_enabled').eq('id', true).single();
  if (error) throw new Error(`Unable to check online payment availability: ${error.message}`);
  if (!data || typeof data.live_enabled !== 'boolean') throw new Error('Invalid online payment availability.');
  return data.live_enabled;
}
export async function saveLiveCheckoutEnabled(enabled: boolean): Promise<void> {
  const client = await loadSupabase();
  if (!client) throw new Error('Saving payment settings requires an online connection.');
  const { data, error } = await client.rpc('update_live_checkout_enabled', { p_enabled: enabled });
  if (error) throw new Error(`Unable to save payment settings: ${error.message}`);
  if (data !== true) throw new Error('Invalid payment settings save confirmation.');
}
export interface LiveGatewaySettings { razorpay: boolean; cashfree: boolean; easebuzz: boolean; ccavenue: boolean }
export const paymentGateways = ['razorpay', 'cashfree', 'easebuzz', 'payu', 'ccavenue', 'phonepe'] as const;
export type PaymentGateway = typeof paymentGateways[number];
export type GatewayLiveAvailability = Record<PaymentGateway, boolean>;

function isGatewayLiveAvailability(value: unknown): value is GatewayLiveAvailability {
  return value !== null && typeof value === 'object'
    && paymentGateways.every(gateway => gateway in value && typeof Reflect.get(value, gateway) === 'boolean');
}

export async function fetchGatewayLiveAvailability(): Promise<GatewayLiveAvailability> {
  const client = await loadSupabase();
  if (!client) throw new Error('Payment gateway availability requires an online connection.');
  const { data, error } = await client.from('checkout_settings').select('gateway_live_availability').eq('id', true).single();
  if (error) throw new Error(`Unable to check gateway availability: ${error.message}`);
  const availability: unknown = data?.gateway_live_availability;
  if (!isGatewayLiveAvailability(availability)) {
    throw new Error('Invalid gateway availability.');
  }
  return availability;
}

export async function saveGatewayLiveAvailability(gateway: PaymentGateway, available: boolean): Promise<void> {
  const client = await loadSupabase();
  if (!client) throw new Error('Saving gateway availability requires an online connection.');
  const { data, error } = await client.rpc('update_gateway_live_availability', { p_provider: gateway, p_available: available });
  if (error) throw new Error(`Unable to save gateway availability: ${error.message}`);
  if (data !== true) throw new Error('Invalid gateway availability save confirmation.');
}

export const cashfreeLiveAvailable = import.meta.env.VITE_ENABLE_CASHFREE_LIVE_CHECKOUT === 'true';
export const easebuzzLiveAvailable = import.meta.env.VITE_ENABLE_EASEBUZZ_LIVE_CHECKOUT === 'true';
export const ccavenueLiveAvailable = import.meta.env.VITE_ENABLE_CCAVENUE_LIVE_CHECKOUT === 'true';
export async function fetchLiveGatewaySettings(): Promise<LiveGatewaySettings> {
  if (!cashfreeLiveAvailable && !easebuzzLiveAvailable && !ccavenueLiveAvailable) {
    return { razorpay: await fetchLiveCheckoutEnabled(), cashfree: false, easebuzz: false, ccavenue: false };
  }
  const client = await loadSupabase();
  if (!client) throw new Error('Checkout availability requires an online connection.');
  const columns = ['live_enabled',
    ...(cashfreeLiveAvailable ? ['cashfree_live_enabled'] : []),
    ...(easebuzzLiveAvailable ? ['easebuzz_live_enabled'] : []),
    ...(ccavenueLiveAvailable ? ['ccavenue_live_enabled'] : [])].join(',');
  const { data: result, error } = await client.from('checkout_settings').select(columns).eq('id', true).single();
  if (error) throw new Error(`Unable to check online payment availability: ${error.message}`);
  const data: unknown = result;
  if (!data || typeof data !== 'object' || !('live_enabled' in data) || typeof data.live_enabled !== 'boolean'
    || (cashfreeLiveAvailable && (!('cashfree_live_enabled' in data) || typeof data.cashfree_live_enabled !== 'boolean'))
    || (easebuzzLiveAvailable && (!('easebuzz_live_enabled' in data) || typeof data.easebuzz_live_enabled !== 'boolean'))
    || (ccavenueLiveAvailable && (!('ccavenue_live_enabled' in data) || typeof data.ccavenue_live_enabled !== 'boolean'))) {
    throw new Error('Invalid online payment availability.');
  }
  return { razorpay: data.live_enabled,
    cashfree: cashfreeLiveAvailable && Reflect.get(data, 'cashfree_live_enabled') === true,
    easebuzz: easebuzzLiveAvailable && Reflect.get(data, 'easebuzz_live_enabled') === true,
    ccavenue: ccavenueLiveAvailable && Reflect.get(data, 'ccavenue_live_enabled') === true };
}
export async function saveLiveGatewaySettings(settings: LiveGatewaySettings): Promise<void> {
  if (ccavenueLiveAvailable) {
    const client = await loadSupabase();
    if (!client) throw new Error('Saving payment settings requires an online connection.');
    const { data, error } = await client.rpc('update_live_gateway_settings_v3', {
      p_razorpay: settings.razorpay,
      p_cashfree: cashfreeLiveAvailable ? settings.cashfree : null,
      p_easebuzz: easebuzzLiveAvailable ? settings.easebuzz : null,
      p_ccavenue: settings.ccavenue,
    });
    if (error) throw new Error(`Unable to save payment settings: ${error.message}`);
    if (data !== true) throw new Error('Invalid payment settings save confirmation.');
    return;
  }
  if (easebuzzLiveAvailable) {
    const client = await loadSupabase();
    if (!client) throw new Error('Saving payment settings requires an online connection.');
    const { data, error } = await client.rpc('update_live_gateway_settings_v2', {
      p_razorpay: settings.razorpay, p_cashfree: cashfreeLiveAvailable ? settings.cashfree : null, p_easebuzz: settings.easebuzz,
    });
    if (error) throw new Error(`Unable to save payment settings: ${error.message}`);
    if (data !== true) throw new Error('Invalid payment settings save confirmation.');
    return;
  }
  if (!cashfreeLiveAvailable) return saveLiveCheckoutEnabled(settings.razorpay);
  const client = await loadSupabase();
  if (!client) throw new Error('Saving payment settings requires an online connection.');
  const { data, error } = await client.rpc('update_live_gateway_settings', {
    p_razorpay: settings.razorpay, p_cashfree: settings.cashfree,
  });
  if (error) throw new Error(`Unable to save payment settings: ${error.message}`);
  if (data !== true) throw new Error('Invalid payment settings save confirmation.');
}
export type LivePaymentProvider = 'razorpay' | 'cashfree' | 'easebuzz' | 'ccavenue';
export async function fetchLiveCheckoutStatus(requestId: string): Promise<{ status: string; reference: string; provider: LivePaymentProvider } | null> {
  const client = await loadSupabase();
  if (!client) throw new Error('Order status requires an online connection.');
  const { data, error } = await client.rpc('get_live_checkout_status', { request_id: requestId });
  if (error) throw new Error(`Unable to confirm your order: ${error.message}`);
  if (data === null) return null;
  if (!data || typeof data.status !== 'string' || typeof data.reference !== 'string'
    || (data.provider !== undefined && data.provider !== 'razorpay' && data.provider !== 'cashfree'
      && data.provider !== 'easebuzz' && data.provider !== 'ccavenue')) throw new Error('Invalid order status response.');
  return { ...data, provider: data.provider ?? 'razorpay' };
}
export interface LiveCheckoutRecoveryStatus {
  requestKey: string;
  status: 'creating_link' | 'link_created' | 'review_required' | 'paid' | 'expired';
  reference: string;
  cartMatches: boolean;
  provider: LivePaymentProvider;
}
export async function fetchLiveCheckoutRecovery(cartId: string): Promise<LiveCheckoutRecoveryStatus | null> {
  const client = await loadSupabase();
  if (!client) throw new Error('Checkout recovery requires an online connection.');
  const { data, error } = await client.rpc('get_live_checkout_recovery', { target_cart_id: cartId });
  if (error) throw new Error(`Unable to restore your earlier payment: ${error.message}`);
  if (data === null) return null;
  if (!data || typeof data.requestKey !== 'string' || !data.requestKey
    || !['creating_link', 'link_created', 'review_required', 'paid', 'expired'].includes(data.status)
    || typeof data.reference !== 'string' || !data.reference || typeof data.cartMatches !== 'boolean'
    || (data.provider !== undefined && data.provider !== 'razorpay' && data.provider !== 'cashfree'
      && data.provider !== 'easebuzz' && data.provider !== 'ccavenue')) {
    throw new Error('Invalid checkout recovery response.');
  }
  return { ...data, provider: data.provider ?? 'razorpay' };
}
export async function createEasebuzzLiveCheckout(cartId: string, requestKey: string, previousRequestKey?: string): Promise<{
  accessKey: string; reference: string; amount: number;
}> {
  const data = await invoke('easebuzz-live-checkout', { action: 'create', cartId, requestKey,
    ...(previousRequestKey ? { previousRequestKey } : {}) });
  if (!data || typeof data !== 'object' || !('testMode' in data) || data.testMode !== false
    || !('accessKey' in data) || typeof data.accessKey !== 'string' || !data.accessKey || data.accessKey.length > 1024
    || !('reference' in data) || typeof data.reference !== 'string' || !data.reference
    || !('amount' in data) || typeof data.amount !== 'number' || !Number.isSafeInteger(data.amount) || data.amount < 100) {
    throw new Error('The payment service returned an invalid live checkout. Contact Luvia before paying again.');
  }
  return { accessKey: data.accessKey, reference: data.reference, amount: data.amount };
}

export async function checkEasebuzzLiveCheckout(cartId: string, requestKey: string): Promise<{
  status: 'creating_link' | 'link_created' | 'link_failed' | 'paid' | 'expired' | 'cancelled' | 'review_required';
  reference: string;
  resumable: boolean;
}> {
  const data = await invoke('easebuzz-live-checkout', { action: 'status', cartId, requestKey });
  if (!data || typeof data !== 'object' || !('testMode' in data) || data.testMode !== false
    || !('reference' in data) || typeof data.reference !== 'string' || !data.reference
    || !('status' in data) || (data.status !== 'creating_link' && data.status !== 'link_created'
      && data.status !== 'link_failed' && data.status !== 'paid' && data.status !== 'expired'
      && data.status !== 'cancelled' && data.status !== 'review_required')
    || ('resumable' in data && typeof data.resumable !== 'boolean')) {
    throw new Error('Invalid payment status. Contact Luvia before paying again.');
  }
  return { status: data.status, reference: data.reference, resumable: 'resumable' in data && data.resumable === true };
}

export async function createCCAvenueLiveCheckout(cartId: string, requestKey: string): Promise<{
  url: string; fields: { encRequest: string; access_code: string }; reference: string; amount: number;
}> {
  const data = await invoke('ccavenue-live-checkout', { action: 'create', cartId, requestKey });
  if (!data || typeof data !== 'object' || !('testMode' in data) || data.testMode !== false
    || !('url' in data) || data.url !== 'https://secure.ccavenue.com/transaction/transaction.do?command=initiateTransaction'
    || !('reference' in data) || typeof data.reference !== 'string' || !data.reference
    || !('amount' in data) || typeof data.amount !== 'number' || !Number.isSafeInteger(data.amount) || data.amount < 100
    || !('fields' in data) || !data.fields || typeof data.fields !== 'object'
    || !('encRequest' in data.fields) || typeof data.fields.encRequest !== 'string'
    || !/^(?:[0-9a-f]{32})+$/i.test(data.fields.encRequest)
    || !('access_code' in data.fields) || typeof data.fields.access_code !== 'string' || !data.fields.access_code) {
    throw new Error('The payment service returned an invalid live checkout. Contact Luvia before paying again.');
  }
  return { url: data.url, fields: { encRequest: data.fields.encRequest, access_code: data.fields.access_code },
    reference: data.reference, amount: data.amount };
}

export async function checkCCAvenueLiveCheckout(cartId: string, requestKey: string): Promise<{
  status: 'creating_link' | 'link_created' | 'link_failed' | 'paid' | 'expired' | 'cancelled' | 'review_required';
  reference: string;
}> {
  const data = await invoke('ccavenue-live-checkout', { action: 'status', cartId, requestKey });
  if (!data || typeof data !== 'object' || !('testMode' in data) || data.testMode !== false
    || !('reference' in data) || typeof data.reference !== 'string' || !data.reference
    || !('status' in data) || (data.status !== 'creating_link' && data.status !== 'link_created'
      && data.status !== 'link_failed' && data.status !== 'paid' && data.status !== 'expired'
      && data.status !== 'cancelled' && data.status !== 'review_required')) {
    throw new Error('Invalid payment status. Contact Luvia before paying again.');
  }
  return { status: data.status, reference: data.reference };
}

export async function createCheckoutOrder(body: {
  cartId: string; requestKey: string; customerName: string; customerPhone: string; previousRequestKey?: string;
}, live = false): Promise<CheckoutOrder> {
  const data = await invoke(live ? 'create-live-order' : 'create-order', body);
  if (!data || typeof data !== 'object' || !('order_id' in data) || typeof data.order_id !== 'string'
    || !/^order_[A-Za-z0-9]+$/.test(data.order_id)
    || !('amount' in data) || typeof data.amount !== 'number' || !Number.isSafeInteger(data.amount) || data.amount < 100
    || !('currency' in data) || data.currency !== 'INR'
    || !('key_id' in data) || typeof data.key_id !== 'string' || !data.key_id.startsWith(live ? 'rzp_live_' : 'rzp_test_')
    || !('test_mode' in data) || data.test_mode !== !live
    || !('reference' in data) || typeof data.reference !== 'string') {
    throw new Error(live ? 'The payment service returned an invalid live order.' : 'The payment service returned an invalid test order.');
  }
  return {
    order_id: data.order_id, amount: data.amount, currency: data.currency,
    key_id: data.key_id, test_mode: data.test_mode, reference: data.reference,
  };
}

export async function createCashfreeLiveCheckout(cartId: string, requestKey: string): Promise<{
  paymentSessionId: string; reference: string; amount: number;
}> {
  const data = await invoke('cashfree-live-checkout', { action: 'create', cartId, requestKey });
  if (!data || typeof data !== 'object' || !('testMode' in data) || data.testMode !== false
    || !('paymentSessionId' in data) || typeof data.paymentSessionId !== 'string'
    || !/^session_[A-Za-z0-9_-]+$/.test(data.paymentSessionId)
    || !('reference' in data) || typeof data.reference !== 'string' || !data.reference
    || !('amount' in data) || typeof data.amount !== 'number' || !Number.isSafeInteger(data.amount) || data.amount < 100) {
    throw new Error('The payment service returned an invalid live checkout. Contact Luvia before paying again.');
  }
  return { paymentSessionId: data.paymentSessionId, reference: data.reference, amount: data.amount };
}

export async function checkCashfreeLiveCheckout(cartId: string, requestKey: string): Promise<{
  status: 'creating_link' | 'link_created' | 'link_failed' | 'paid' | 'expired' | 'cancelled' | 'review_required';
  reference: string; resumable: boolean; resumeAfter?: string;
}> {
  const data = await invoke('cashfree-live-checkout', { action: 'status', cartId, requestKey });
  if (!data || typeof data !== 'object' || !('testMode' in data) || data.testMode !== false
    || !('reference' in data) || typeof data.reference !== 'string' || !data.reference
    || !('resumable' in data) || typeof data.resumable !== 'boolean'
    || !('status' in data) || (data.status !== 'creating_link' && data.status !== 'link_created'
      && data.status !== 'link_failed' && data.status !== 'paid' && data.status !== 'expired'
      && data.status !== 'cancelled' && data.status !== 'review_required')) {
    throw new Error('Invalid payment status. Contact Luvia before paying again.');
  }
  if (data.resumable && data.status !== 'link_created') throw new Error('Invalid payment status. Contact Luvia before paying again.');
  const resumeAfter = 'resumeAfter' in data && typeof data.resumeAfter === 'string'
    && Number.isFinite(Date.parse(data.resumeAfter)) && !data.resumable && data.status === 'link_created'
    ? data.resumeAfter : undefined;
  return { status: data.status, reference: data.reference, resumable: data.resumable, ...(resumeAfter ? { resumeAfter } : {}) };
}

export async function verifyCheckoutPayment(payment: PaymentResponse, live = false): Promise<string> {
  const data = await invoke(live ? 'verify-live-payment' : 'verify-payment', { ...payment });
  if (!data || typeof data !== 'object' || !('success' in data) || data.success !== true
    || !('test_mode' in data) || data.test_mode !== !live
    || !('payment_id' in data) || data.payment_id !== payment.razorpay_payment_id) {
    throw new Error('Payment could not be verified. Retry verification; do not pay again.');
  }
  if (live) {
    if (!('reference' in data) || typeof data.reference !== 'string' || !data.reference) {
      throw new Error('Order confirmation is missing. Contact Luvia; do not pay again.');
    }
    return data.reference;
  }
  return payment.razorpay_payment_id;
}

export interface CheckoutRecovery {
  request: { fingerprint: string; key: string; previousRequestKey?: string } | null;
  pending: PaymentResponse | null;
  verified: boolean;
}
export function readCheckoutRecovery(cartId: string, live = false): CheckoutRecovery {
  const stored = sessionStorage.getItem(`luvia-checkout-${live ? 'live-' : ''}${cartId}`);
  if (!stored) return { request: null, pending: null, verified: false };
  const value: unknown = JSON.parse(stored);
  if (!value || typeof value !== 'object' || !('verified' in value) || typeof value.verified !== 'boolean'
    || !('request' in value) || !('pending' in value)) throw new Error('Invalid checkout recovery record.');
  const request = value.request;
  const pending = value.pending;
  let parsedRequest: CheckoutRecovery['request'] = null;
  let parsedPending: PaymentResponse | null = null;
  if (request !== null) {
    if (!request || typeof request !== 'object' || !('fingerprint' in request) || typeof request.fingerprint !== 'string'
      || !('key' in request) || typeof request.key !== 'string') throw new Error('Invalid checkout request record.');
    parsedRequest = { fingerprint: request.fingerprint, key: request.key };
    if ('previousRequestKey' in request) {
      if (typeof request.previousRequestKey !== 'string') throw new Error('Invalid previous checkout request record.');
      parsedRequest.previousRequestKey = request.previousRequestKey;
    }
  }
  if (pending !== null) {
    if (!pending || typeof pending !== 'object' || !('razorpay_order_id' in pending) || typeof pending.razorpay_order_id !== 'string'
      || !('razorpay_payment_id' in pending) || typeof pending.razorpay_payment_id !== 'string'
      || !('razorpay_signature' in pending) || typeof pending.razorpay_signature !== 'string') throw new Error('Invalid payment recovery record.');
    parsedPending = {
      razorpay_order_id: pending.razorpay_order_id, razorpay_payment_id: pending.razorpay_payment_id,
      razorpay_signature: pending.razorpay_signature,
    };
  }
  return { request: parsedRequest, pending: parsedPending, verified: value.verified };
}
export function saveCheckoutRecovery(cartId: string, value: CheckoutRecovery, live = false) {
  sessionStorage.setItem(`luvia-checkout-${live ? 'live-' : ''}${cartId}`, JSON.stringify(value));
}

export interface PayUTestRecovery { requestKey: string; reference: string; verified: boolean }

export interface CCAvenueTestRecovery { requestKey: string; reference: string; transactionId: string; responseStatus: string | null }
export async function recoverCCAvenueTestCheckout(cartId: string): Promise<CCAvenueTestRecovery | null> {
  const data = await invoke('recover-ccavenue-test-checkout', { cartId });
  if (!data || typeof data !== 'object' || !('checkout' in data)) throw new Error('Invalid test checkout recovery.');
  if (data.checkout === null) return null;
  const checkout = data.checkout;
  if (!checkout || typeof checkout !== 'object' || !('requestKey' in checkout) || typeof checkout.requestKey !== 'string'
    || !('reference' in checkout) || typeof checkout.reference !== 'string'
    || !('transactionId' in checkout) || typeof checkout.transactionId !== 'string'
    || !/^T[0-9a-f]{32}$/.test(checkout.transactionId) || !('responseStatus' in checkout)
    || (checkout.responseStatus !== null && (typeof checkout.responseStatus !== 'string'
      || !['Success', 'Failure', 'Aborted', 'Invalid'].includes(checkout.responseStatus)))) throw new Error('Invalid test checkout recovery.');
  return { requestKey: checkout.requestKey, reference: checkout.reference, transactionId: checkout.transactionId, responseStatus: checkout.responseStatus };
}

export async function createCCAvenueTestCheckout(body: {
  cartId: string; requestKey: string; customerName: string; customerPhone: string; customerEmail: string;
}): Promise<{ fields: { encRequest: string; access_code: string }; reference: string; transactionId: string }> {
  const data = await invoke('create-ccavenue-test-order', body);
  if (!data || typeof data !== 'object' || !('url' in data)
    || data.url !== 'https://test.ccavenue.com/transaction/transaction.do?command=initiateTransaction'
    || !('reference' in data) || typeof data.reference !== 'string'
    || !('transactionId' in data) || typeof data.transactionId !== 'string' || !/^T[0-9a-f]{32}$/.test(data.transactionId)
    || !('fields' in data) || !data.fields || typeof data.fields !== 'object'
    || !('encRequest' in data.fields) || typeof data.fields.encRequest !== 'string'
    || !/^(?:[0-9a-f]{32})+$/.test(data.fields.encRequest)
    || !('access_code' in data.fields) || typeof data.fields.access_code !== 'string' || !data.fields.access_code) {
    throw new Error('Invalid CCAvenue sandbox response.');
  }
  return { fields: { encRequest: data.fields.encRequest, access_code: data.fields.access_code },
    reference: data.reference, transactionId: data.transactionId };
}

export async function recoverPayUTestCheckout(cartId: string): Promise<PayUTestRecovery | null> {
  const data = await invoke('recover-payu-test-checkout', { cartId });
  if (!data || typeof data !== 'object' || !('checkout' in data)) throw new Error('Invalid test checkout recovery.');
  if (data.checkout === null) return null;
  const checkout = data.checkout;
  if (!checkout || typeof checkout !== 'object' || !('requestKey' in checkout) || typeof checkout.requestKey !== 'string'
    || !('reference' in checkout) || typeof checkout.reference !== 'string'
    || !('verified' in checkout) || typeof checkout.verified !== 'boolean') {
    throw new Error('Invalid test checkout recovery.');
  }
  return { requestKey: checkout.requestKey, reference: checkout.reference, verified: checkout.verified };
}

export async function createPayUTestCheckout(body: {
  cartId: string; requestKey: string; customerName: string; customerPhone: string; customerEmail: string;
}): Promise<{ fields: Record<string, string>; reference: string }> {
  const data = await invoke('create-payu-test-order', body);
  if (!data || typeof data !== 'object' || !('url' in data) || data.url !== 'https://test.payu.in/_payment'
    || !('reference' in data) || typeof data.reference !== 'string' || !('fields' in data)
    || !data.fields || typeof data.fields !== 'object') throw new Error('Invalid PayU test checkout response.');
  const fields: Record<string, string> = {};
  const entries = Object.entries(data.fields);
  for (const name of ['key', 'txnid', 'amount', 'productinfo', 'firstname', 'email', 'phone', 'surl', 'furl', 'hash']) {
    const value: unknown = entries.find(([key]) => key === name)?.[1];
    if (typeof value !== 'string') throw new Error('Invalid PayU test checkout fields.');
    fields[name] = value;
  }
  if (!/^[a-f0-9]{128}$/.test(fields.hash) || !/^[A-Za-z0-9]{1,25}$/.test(fields.txnid)) {
    throw new Error('Invalid PayU test checkout fields.');
  }
  return { fields, reference: data.reference };
}

export async function verifyPayUTestCheckout(cartId: string, requestKey: string): Promise<string> {
  const data = await invoke('verify-payu-test-payment', { cartId, requestKey });
  if (!data || typeof data !== 'object' || !('success' in data) || data.success !== true
    || !('test_mode' in data) || data.test_mode !== true
    || !('reference' in data) || typeof data.reference !== 'string') {
    throw new Error('Test payment could not be verified. Retry verification; do not pay again.');
  }
  return data.reference;
}
