import { parseCashfreeCapturedPayment, parseCashfreeOrder } from './cashfreeStatus.ts';

const api = 'https://api.cashfree.com/pg';

export interface CashfreeLiveCredentials { clientId: string; clientSecret: string }

async function request(credentials: CashfreeLiveCredentials, path: string, init: RequestInit): Promise<unknown> {
  const response = await fetch(`${api}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-api-version': '2025-01-01',
      'x-client-id': credentials.clientId, 'x-client-secret': credentials.clientSecret },
    redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Cashfree live API returned HTTP ${response.status}.`);
  return await response.json();
}

function validateOrder(id: string, amountPaise: number): void {
  if (!/^LUVIA_[0-9a-f]{32}$/.test(id) || !Number.isSafeInteger(amountPaise)
    || amountPaise < 100 || amountPaise > 100000000) throw new Error('Invalid Cashfree live order.');
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid Cashfree live API response.');
  return value as Record<string, unknown>;
}

export async function createCashfreeLive(
  credentials: CashfreeLiveCredentials, id: string, amountPaise: number,
  customerId: string, customerPhone: string, returnUrl: string, expiresAt: string,
): Promise<string> {
  validateOrder(id, amountPaise);
  if (!/^[A-Za-z0-9_-]{1,50}$/.test(customerId) || !/^[6-9][0-9]{9}$/.test(customerPhone)) {
    throw new Error('Invalid Cashfree customer details.');
  }
  const expiry = new Date(expiresAt);
  if (!Number.isFinite(expiry.getTime()) || expiry.getTime() < Date.now() + 5 * 60 * 1000
    || expiry.getTime() > Date.now() + 30 * 24 * 60 * 60 * 1000) throw new Error('Invalid Cashfree order expiry.');
  const redirect = new URL(returnUrl);
  if (redirect.protocol !== 'https:' || redirect.hostname !== 'luviacreations.com'
    || redirect.username || redirect.password || redirect.port) throw new Error('Invalid checkout return URL.');
  const order = object(await request(credentials, '/orders', {
    method: 'POST', body: JSON.stringify({ order_id: id, order_amount: amountPaise / 100, order_currency: 'INR',
      order_expiry_time: expiry.toISOString(),
      customer_details: { customer_id: customerId, customer_phone: customerPhone },
      order_meta: { return_url: redirect.toString() } }),
  }));
  if (parseCashfreeOrder(order, id, amountPaise) !== 'ACTIVE' || typeof order.payment_session_id !== 'string'
    || !/^session_[A-Za-z0-9_-]+$/.test(order.payment_session_id)) throw new Error('Invalid Cashfree live checkout response.');
  return order.payment_session_id;
}

export async function getCashfreeLiveStatus(credentials: CashfreeLiveCredentials, id: string, amountPaise: number) {
  validateOrder(id, amountPaise);
  const order = object(await request(credentials, `/orders/${id}`, { method: 'GET' }));
  const state = parseCashfreeOrder(order, id, amountPaise);
  if (state !== 'PAID' && state !== 'ACTIVE') return { state, paymentId: null, resumable: false };
  const payments = await request(credentials, `/orders/${id}/payments`, { method: 'GET' });
  if (!Array.isArray(payments)) throw new Error('Invalid Cashfree payment details.');
  if (state === 'ACTIVE') return { state, paymentId: null, resumable: payments.length === 0 };
  return { state, paymentId: parseCashfreeCapturedPayment(payments, id, amountPaise), resumable: false };
}
