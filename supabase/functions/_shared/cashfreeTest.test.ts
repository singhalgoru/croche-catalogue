// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { createCashfreeTest, getCashfreeTestStatus } from './cashfreeTest';

const credentials = { clientId: 'test-client', clientSecret: 'test-secret' };
const id = 'CF_TEST_' + 'a'.repeat(32);
const order = { order_id: id, order_amount: 10, order_currency: 'INR', order_status: 'ACTIVE', payment_session_id: 'session_test_123' };
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
afterEach(() => vi.unstubAllGlobals());

it('creates a synthetic INR 10 order exclusively on the sandbox API', async () => {
  const fetchMock = vi.fn().mockResolvedValue(ok(order));
  vi.stubGlobal('fetch', fetchMock);
  expect(await createCashfreeTest(credentials, id)).toBe('session_test_123');
  const [url, options] = fetchMock.mock.calls[0];
  expect(url).toBe('https://sandbox.cashfree.com/pg/orders');
  expect(options.redirect).toBe('error');
  expect(options.headers['x-api-version']).toBe('2025-01-01');
  expect(options.headers['x-client-id']).toBe(credentials.clientId);
  expect(options.headers['x-client-secret']).toBe(credentials.clientSecret);
  expect(JSON.parse(options.body)).toEqual({
    order_id: id, order_amount: 10, order_currency: 'INR',
    customer_details: { customer_id: 'luvia_sandbox_test', customer_phone: '9999999999' },
    order_meta: { return_url: 'https://luviacreations.com/?cashfree_test_return=1#admin' },
  });
});

it('checks provider status and rejects mismatched orders or amounts', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(ok({ ...order, order_status: 'PAID' }))
    .mockResolvedValueOnce(ok({ ...order, order_amount: 1 }))
    .mockResolvedValueOnce(ok({ ...order, order_id: 'another-order' }));
  vi.stubGlobal('fetch', fetchMock);
  expect(await getCashfreeTestStatus(credentials, id)).toBe('PAID');
  expect(fetchMock.mock.calls[0][0]).toBe(`https://sandbox.cashfree.com/pg/orders/${id}`);
  await expect(getCashfreeTestStatus(credentials, id)).rejects.toThrow('does not match');
  await expect(getCashfreeTestStatus(credentials, id)).rejects.toThrow('does not match');
});

it('rejects invalid IDs, malformed payment sessions and non-active creation', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(ok({ ...order, payment_session_id: 'invalid' }))
    .mockResolvedValueOnce(ok({ ...order, order_status: 'PAID' }));
  vi.stubGlobal('fetch', fetchMock);
  await expect(createCashfreeTest(credentials, '../orders')).rejects.toThrow('Invalid test order ID');
  await expect(createCashfreeTest(credentials, id)).rejects.toThrow('Invalid Cashfree sandbox checkout response');
  await expect(createCashfreeTest(credentials, id)).rejects.toThrow('Invalid Cashfree sandbox checkout response');
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
