// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { ccavenueAmountToPaise, decryptCCAvenueResponse, encryptCCAvenueRequest, requestCCAvenueOrderStatus } from './ccavenueLive';

const credentials = { accessCode: 'access-code', workingKey: 'working-key' };
const orderId = 'L0123456789abcdef0123456789abc';

afterEach(() => vi.unstubAllGlobals());

it('round-trips encrypted payloads and only accepts valid CCAvenue amounts', () => {
  const payload = JSON.stringify({ order_no: orderId });
  expect(decryptCCAvenueResponse(encryptCCAvenueRequest(payload, credentials.workingKey), credentials.workingKey)).toBe(payload);
  expect(ccavenueAmountToPaise('123.4')).toBe(12340);
  expect(ccavenueAmountToPaise(0.01)).toBe(1);
  for (const amount of ['01.00', '1.001', '1e2', -1, null]) {
    expect(() => ccavenueAmountToPaise(amount)).toThrow('amount');
  }
});

it('sends the documented production status request and decrypts one matching response record', async () => {
  const fetchMock = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
    const form = new URLSearchParams(init.body as string);
    expect(form.get('command')).toBe('orderStatusTracker');
    expect(form.get('request_type')).toBe('JSON');
    expect(form.get('response_type')).toBe('JSON');
    expect(form.get('version')).toBe('1.2');
    expect(JSON.parse(decryptCCAvenueResponse(form.get('enc_request') ?? '', credentials.workingKey))).toEqual({ order_no: orderId });
    const result = JSON.stringify({ order_no: orderId, order_status: 'Success' });
    const response = new URLSearchParams({
      status: '0',
      enc_response: encryptCCAvenueRequest(result, credentials.workingKey),
    });
    return new Response(response.toString());
  });
  vi.stubGlobal('fetch', fetchMock);
  expect(await requestCCAvenueOrderStatus(credentials, orderId)).toEqual({ order_no: orderId, order_status: 'Success' });
  expect(fetchMock.mock.calls[0][0]).toBe('https://api.ccavenue.com/apis/servlet/DoWebTrans');
});

it('fails closed on malformed API replies and invalid order identifiers', async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response('status=1&enc_response=invalid'));
  vi.stubGlobal('fetch', fetchMock);
  await expect(requestCCAvenueOrderStatus(credentials, orderId)).rejects.toThrow('rejected');
  await expect(requestCCAvenueOrderStatus(credentials, 'T' + '1'.repeat(32))).rejects.toThrow('order number');
  fetchMock.mockResolvedValue(new Response('status=0&enc_response=invalid'));
  await expect(requestCCAvenueOrderStatus(credentials, orderId)).rejects.toThrow('decrypted');
});

it('reports known API rejection categories without exposing arbitrary provider responses', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockResolvedValue(new Response(new URLSearchParams({
    status: '1', enc_response: 'You are not allowed to perform this operation',
  }).toString()));
  await expect(requestCCAvenueOrderStatus(credentials, orderId)).rejects.toThrow('denied permission');
  fetchMock.mockResolvedValue(new Response(new URLSearchParams({
    status: '1', enc_response: 'command is mandatory.',
  }).toString()));
  await expect(requestCCAvenueOrderStatus(credentials, orderId)).rejects.toThrow('command parameter');
  fetchMock.mockResolvedValue(new Response(new URLSearchParams({
    status: '1', enc_response: 'unknown sensitive provider response',
  }).toString()));
  await expect(requestCCAvenueOrderStatus(credentials, orderId)).rejects.toThrow('rejected the request');
});
