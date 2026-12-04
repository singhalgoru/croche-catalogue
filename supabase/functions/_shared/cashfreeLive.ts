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

export const CASHFREE_RESUME_GRACE_MS = 10 * 60 * 1000;
const maxResumableAttempts = 3;
const closedUnpaidStatuses = new Set(['FAILED', 'USER_DROPPED', 'CANCELLED', 'VOID', 'NOT_ATTEMPTED']);

// Late bank/NPCI confirmations can turn a dropped UPI attempt into SUCCESS, so only
// closed unpaid attempts that have settled for a grace period may be resumed.
function resumeAvailableAt(payments: unknown[], limit = maxResumableAttempts): number | null {
  if (payments.length === 0) return 0;
  if (payments.length > limit) return null;
  let latest = 0;
  for (const item of payments) {
    if (!item || typeof item !== 'object') return null;
    const payment = item as Record<string, unknown>;
    if (typeof payment.payment_status !== 'string' || !closedUnpaidStatuses.has(payment.payment_status)) return null;
    const times = [payment.payment_time, payment.payment_completion_time]
      .filter((value): value is string => typeof value === 'string').map(value => Date.parse(value));
    if (times.length === 0 || times.some(time => !Number.isFinite(time))) return null;
    latest = Math.max(latest, ...times);
  }
  return latest + CASHFREE_RESUME_GRACE_MS;
}

export async function getCashfreeLiveStatus(
  credentials: CashfreeLiveCredentials, id: string, amountPaise: number, now = Date.now(),
): Promise<{ state: string; paymentId: string | null; resumable: boolean; resumeAfter?: string }> {
  validateOrder(id, amountPaise);
  const order = object(await request(credentials, `/orders/${id}`, { method: 'GET' }));
  const state = parseCashfreeOrder(order, id, amountPaise);
  if (state !== 'PAID' && state !== 'ACTIVE') return { state, paymentId: null, resumable: false };
  const payments = await request(credentials, `/orders/${id}/payments`, { method: 'GET' });
  if (!Array.isArray(payments)) throw new Error('Invalid Cashfree payment details.');
  if (state === 'ACTIVE') {
    const availableAt = resumeAvailableAt(payments);
    if (availableAt === null) return { state, paymentId: null, resumable: false };
    if (availableAt <= now) return { state, paymentId: null, resumable: true };
    return { state, paymentId: null, resumable: false, resumeAfter: new Date(availableAt).toISOString() };
  }
  return { state, paymentId: parseCashfreeCapturedPayment(payments, id, amountPaise), resumable: false };
}

// An expired checkout may be released for a fresh payment only when Cashfree has closed
// the order and every attempt ended unpaid at least one grace period ago.
export async function isCashfreeLiveReleasable(
  credentials: CashfreeLiveCredentials, id: string, amountPaise: number, expiresAt: string, now = Date.now(),
): Promise<boolean> {
  validateOrder(id, amountPaise);
  const expiry = Date.parse(expiresAt);
  if (!Number.isFinite(expiry) || expiry + CASHFREE_RESUME_GRACE_MS > now) return false;
  const order = object(await request(credentials, `/orders/${id}`, { method: 'GET' }));
  const state = parseCashfreeOrder(order, id, amountPaise);
  if (state !== 'EXPIRED' && state !== 'TERMINATED') return false;
  const payments = await request(credentials, `/orders/${id}/payments`, { method: 'GET' });
  if (!Array.isArray(payments)) throw new Error('Invalid Cashfree payment details.');
  const availableAt = resumeAvailableAt(payments, Number.MAX_SAFE_INTEGER);
  return availableAt !== null && availableAt <= now;
}
