// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { createPhonePeTest, getPhonePeTestStatus } from './phonepeTest';

const credentials = { clientId: 'test-client', clientSecret: 'test-secret', clientVersion: '1' };
const id = 'LUVIA_TEST_' + 'a'.repeat(32);
const auth = { access_token: 'test-token', token_type: 'O-Bearer' };
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
afterEach(() => vi.unstubAllGlobals());

it('uses only sandbox endpoints, credentials and a fixed synthetic amount', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(ok(auth)).mockResolvedValueOnce(ok({
    state: 'PENDING', redirectUrl: 'https://mercury-uat.phonepe.com/transact/uat_v2?token=sample',
  }));
  vi.stubGlobal('fetch', fetchMock);
  expect(await createPhonePeTest(credentials, id)).toContain('mercury-uat.phonepe.com');
  const [authUrl, authOptions] = fetchMock.mock.calls[0];
  const [payUrl, payOptions] = fetchMock.mock.calls[1];
  expect(authUrl).toBe('https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token');
  expect(authOptions.body.get('client_version')).toBe('1');
  expect(authOptions.body.get('grant_type')).toBe('client_credentials');
  expect(payUrl).toBe('https://api-preprod.phonepe.com/apis/pg-sandbox/checkout/v2/pay');
  expect(payOptions.headers.Authorization).toBe('O-Bearer test-token');
  expect(JSON.parse(payOptions.body)).toEqual({
    merchantOrderId: id, amount: 1000, expireAfter: 1200,
    paymentFlow: { type: 'PG_CHECKOUT', merchantUrls: { redirectUrl: 'https://luviacreations.com/?phonepe_test_return=1#admin' } },
  });
  expect(authOptions.redirect).toBe('error');
  expect(payOptions.redirect).toBe('error');
});

it('rejects live or untrusted checkout URLs and malformed order IDs', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(ok(auth)).mockResolvedValueOnce(ok({
    state: 'PENDING', redirectUrl: 'https://mercury.phonepe.com/transact',
  }));
  vi.stubGlobal('fetch', fetchMock);
  await expect(createPhonePeTest(credentials, id)).rejects.toThrow('Invalid PhonePe sandbox checkout response');
  await expect(createPhonePeTest(credentials, '../orders')).rejects.toThrow('Invalid test order ID');
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('verifies completed status against the expected amount and completed payment details', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(ok(auth)).mockResolvedValueOnce(ok({
    state: 'COMPLETED', amount: 1000, paymentDetails: [{ state: 'COMPLETED', amount: 1000, transactionId: 'TEST' }],
  })).mockResolvedValueOnce(ok(auth)).mockResolvedValueOnce(ok({
    state: 'COMPLETED', amount: 1000, paymentDetails: [{ state: 'PENDING', amount: 1000, transactionId: 'TEST' }],
  }));
  vi.stubGlobal('fetch', fetchMock);
  expect(await getPhonePeTestStatus(credentials, id)).toBe('COMPLETED');
  expect(fetchMock.mock.calls[1][0]).toBe(`https://api-preprod.phonepe.com/apis/pg-sandbox/checkout/v2/order/${id}/status?details=true`);
  await expect(getPhonePeTestStatus(credentials, id)).rejects.toThrow('payment details are not confirmed');
});

it('rejects a mismatched amount or order identity', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(ok(auth)).mockResolvedValueOnce(ok({ state: 'PENDING', amount: 100 }))
    .mockResolvedValueOnce(ok(auth)).mockResolvedValueOnce(ok({ state: 'PENDING', amount: 1000, merchantOrderId: 'other' }));
  vi.stubGlobal('fetch', fetchMock);
  await expect(getPhonePeTestStatus(credentials, id)).rejects.toThrow('Invalid PhonePe sandbox status');
  await expect(getPhonePeTestStatus(credentials, id)).rejects.toThrow('Invalid PhonePe sandbox status');
});
