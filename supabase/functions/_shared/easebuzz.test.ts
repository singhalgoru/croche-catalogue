// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { easebuzzInitiateHash, easebuzzReverseHash, initiateEasebuzzPayment,
  retrieveEasebuzzTransaction, validEasebuzzReverseHash } from './easebuzz';

const credentials = { merchantKey: 'key', salt: 'salt', environment: 'test' as const };
const fields = { key: 'key', txnid: 'tx123', amount: '10.00', productinfo: 'Order',
  firstname: 'Name', email: 'buyer@example.com', status: 'success' };
const callback = 'https://project.supabase.co/functions/v1/easebuzz-test-return';
const payment = { txnid: 'tx123', amount: 10, productinfo: 'Order', firstname: 'Name',
  email: 'buyer@example.com', phone: '9876543210', surl: callback, furl: callback };
afterEach(() => vi.unstubAllGlobals());

it('uses the documented request and reverse hash sequences', () => {
  expect(easebuzzInitiateHash(fields, 'salt')).toBe('bc145a54c6369f5b74c826f48fc04edea2d2f4ac6ad51106cb346ff9d18714bce0815683d9f17c9e61eef13bc6b40ac3a21a065aae10ffdaa559fa160977e60a');
  const hash = '8f0ed36448f427099ae254841d145d692a13b0c86452238998fac3d5b1b4a30169a29ae8e68c51e84f78a6a31281790acc98c0cb5284be1d71bf5e0958ca2765';
  expect(easebuzzReverseHash(fields, 'salt')).toBe(hash);
  expect(validEasebuzzReverseHash(fields, hash, 'salt')).toBe(true);
  expect(validEasebuzzReverseHash({ ...fields, amount: '11.00' }, hash, 'salt')).toBe(false);
  expect(validEasebuzzReverseHash(fields, 'bad', 'salt')).toBe(false);
});

it('initiates through the sandbox endpoint and rejects an untrusted callback', async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 1, data: 'access-key' })));
  vi.stubGlobal('fetch', fetchMock);
  expect(await initiateEasebuzzPayment(credentials, payment)).toEqual({ accessKey: 'access-key' });
  expect(fetchMock.mock.calls[0][0]).toBe('https://testpay.easebuzz.in/payment/initiateLink');
  const params = new URLSearchParams(fetchMock.mock.calls[0][1].body);
  expect(params.get('hash')).toBe(easebuzzInitiateHash(fields, 'salt'));
  expect(params.get('surl')).toBe(callback);
  await expect(initiateEasebuzzPayment(credentials, { ...payment, surl: 'https://evil.example/' })).rejects.toThrow('callback');
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('uses the live endpoint only with a live callback', async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 1, data: 'access-key' })));
  vi.stubGlobal('fetch', fetchMock);
  const liveCredentials = { ...credentials, environment: 'prod' as const };
  const liveCallback = 'https://project.supabase.co/functions/v1/easebuzz-live-return';
  const livePayment = { ...payment, surl: liveCallback, furl: liveCallback };
  await expect(initiateEasebuzzPayment(liveCredentials, payment)).rejects.toThrow('callback');
  await expect(initiateEasebuzzPayment(credentials, livePayment)).rejects.toThrow('callback');
  expect(await initiateEasebuzzPayment(liveCredentials, livePayment)).toEqual({ accessKey: 'access-key' });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toBe('https://pay.easebuzz.in/payment/initiateLink');
});

it('requires a matching transaction and payment details from the provider', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  const transaction = { txnid: 'tx123', key: 'key', status: 'success', amount: '10.00', easepayid: 'payment1' };
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ status: true, msg: [transaction] })));
  expect(await retrieveEasebuzzTransaction(credentials, 'tx123')).toEqual({
    status: 'success', easebuzzId: 'payment1', amount: 10, success: true,
  });
  expect(fetchMock.mock.calls[0][0]).toBe('https://testdashboard.easebuzz.in/transaction/v2.1/retrieve');
  for (const bad of [{ ...transaction, txnid: 'other' }, { ...transaction, amount: '' },
    { ...transaction, amount: '10.001' }, { ...transaction, key: 'other' },
    { ...transaction, easepayid: null }, { ...transaction, easepayid: 'invalid id' }, { status: 1 }]) {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ status: true, msg: [bad] })));
    await expect(retrieveEasebuzzTransaction(credentials, 'tx123')).rejects.toThrow('Invalid Easebuzz transaction');
  }
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ status: true, msg: [transaction, transaction] })));
  await expect(retrieveEasebuzzTransaction(credentials, 'tx123')).rejects.toThrow('Invalid Easebuzz transaction');
});
