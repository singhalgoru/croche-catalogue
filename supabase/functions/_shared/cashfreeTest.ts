const baseUrl = 'https://sandbox.cashfree.com/pg';
const returnUrl = 'https://luviacreations.com/?cashfree_test_return=1#admin';
const amount = 10;

export interface CashfreeTestCredentials {
  clientId: string;
  clientSecret: string;
}

export function validCashfreeTestId(value: unknown): value is string {
  return typeof value === 'string' && /^CF_TEST_[0-9a-f]{32}$/i.test(value);
}

async function cashfreeRequest(credentials: CashfreeTestCredentials, path: string, init: RequestInit): Promise<Record<string, unknown>> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json', Accept: 'application/json', 'x-api-version': '2025-01-01',
      'x-client-id': credentials.clientId, 'x-client-secret': credentials.clientSecret,
    },
    redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Cashfree sandbox returned HTTP ${response.status}.`);
  let result: unknown;
  try { result = await response.json(); } catch { throw new Error('Invalid Cashfree sandbox JSON response.'); }
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('Invalid Cashfree sandbox response.');
  return result as Record<string, unknown>;
}

function validateOrder(order: Record<string, unknown>, id: string): void {
  if (order.order_id !== id || order.order_currency !== 'INR' || order.order_amount !== amount) {
    throw new Error('Cashfree sandbox order does not match the test.');
  }
}

export async function createCashfreeTest(credentials: CashfreeTestCredentials, orderId: string): Promise<string> {
  if (!validCashfreeTestId(orderId)) throw new Error('Invalid test order ID.');
  const order = await cashfreeRequest(credentials, '/orders', {
    method: 'POST',
    body: JSON.stringify({
      order_id: orderId, order_amount: amount, order_currency: 'INR',
      customer_details: { customer_id: 'luvia_sandbox_test', customer_phone: '9999999999' },
      order_meta: { return_url: returnUrl },
    }),
  });
  validateOrder(order, orderId);
  if (order.order_status !== 'ACTIVE' || typeof order.payment_session_id !== 'string'
    || !/^session_[A-Za-z0-9_-]+$/.test(order.payment_session_id)) {
    throw new Error('Invalid Cashfree sandbox checkout response.');
  }
  return order.payment_session_id;
}

export async function getCashfreeTestStatus(
  credentials: CashfreeTestCredentials, orderId: string,
): Promise<'ACTIVE' | 'PAID' | 'EXPIRED' | 'TERMINATED' | 'TERMINATION_REQUESTED'> {
  if (!validCashfreeTestId(orderId)) throw new Error('Invalid test order ID.');
  const order = await cashfreeRequest(credentials, `/orders/${orderId}`, { method: 'GET' });
  validateOrder(order, orderId);
  if (order.order_status !== 'ACTIVE' && order.order_status !== 'PAID' && order.order_status !== 'EXPIRED'
    && order.order_status !== 'TERMINATED' && order.order_status !== 'TERMINATION_REQUESTED') {
    throw new Error('Invalid Cashfree sandbox status response.');
  }
  return order.order_status;
}
