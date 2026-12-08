// @vitest-environment node
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), permission: vi.fn(), fetch: vi.fn() }));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: (_url: string, _key: string, options?: { global?: unknown }) => ({
    auth: { getUser: mocks.getUser },
    rpc: options?.global ? mocks.permission : vi.fn(),
  }),
}));

let environment: Record<string, string>;
let handle: (request: Request) => Promise<Response>;
let bookingDate: string;
beforeAll(async () => {
  vi.stubGlobal('Deno', { env: { get: (name: string) => environment[name] }, serve: (fn: typeof handle) => { handle = fn; } });
  vi.stubGlobal('fetch', mocks.fetch);
  await import('./index');
});
afterAll(() => vi.unstubAllGlobals());
afterEach(() => vi.useRealTimers());
beforeEach(() => {
  vi.clearAllMocks();
  bookingDate = new Date().toISOString().slice(0, 10);
  environment = { SUPABASE_URL: 'https://example.test', SUPABASE_ANON_KEY: 'test',
    DTDC_RATE_API_ENABLED: 'true', DTDC_RATE_API_TOKEN: 'rate-token', DTDC_RATE_CUSTOMER_CODE: 'GL25225' };
  mocks.getUser.mockResolvedValue({ data: { user: { email_confirmed_at: '2026-01-01', is_anonymous: false } }, error: null });
  mocks.permission.mockResolvedValue({ data: true, error: null });
  mocks.fetch.mockResolvedValue(Response.json({ status: true, serviceCode: [{ serviceCode: 'P7X', totalAmount: '123.00' }] }));
});

const quoteRequest = (overrides: Record<string, unknown> = {}) => ({
  originPincode: '500032', destPincode: '400001', weight: 0.5, expectedBookingDate: bookingDate,
  invoiceValue: 1100, mode: 'AIR', pieces: 1, documentType: 'N', insured: 'N', ...overrides,
});
const request = (body: object, authorized = true) => new Request('https://example.test', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(authorized ? { Authorization: 'Bearer test' } : {}) },
  body: JSON.stringify(body),
});

it('requires a verified admin, explicit live enablement, token, and request confirmation', async () => {
  expect((await handle(request(quoteRequest(), false))).status).toBe(401);
  mocks.permission.mockResolvedValueOnce({ data: false, error: null });
  expect((await handle(request(quoteRequest()))).status).toBe(403);
  environment.DTDC_RATE_API_ENABLED = 'false';
  expect((await handle(request(quoteRequest()))).status).toBe(503);
  environment.DTDC_RATE_API_ENABLED = 'true';
  delete environment.DTDC_RATE_API_TOKEN;
  expect((await handle(request(quoteRequest()))).status).toBe(503);
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it('validates input and requires confirmation before contacting production', async () => {
  const response = await handle(request({ ...quoteRequest({ originPincode: '123' }), confirmed: true }));
  expect(response.status).toBe(400);
  expect(mocks.fetch).not.toHaveBeenCalled();
  expect((await handle(request({ ...quoteRequest(), confirmed: false }))).status).toBe(400);
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it('sends a confirmed quote to the production API with the configured customer code', async () => {
  const payload = quoteRequest({ insured: 'Y', insuredBy: 'OWNER', codAmount: 1000 });
  const response = await handle(request({ ...payload, confirmed: true }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ quote: { status: true, serviceCode: [{ serviceCode: 'P7X', totalAmount: '123.00' }] } });
  expect(mocks.fetch).toHaveBeenCalledWith('https://intranetapps.dtdc.in/dtdc-rateapi-0.0.1/dp/rate',
    expect.objectContaining({ method: 'POST', headers: { 'Content-Type': 'application/json', 'x-access-token': 'rate-token' } }));
  expect(JSON.parse(String(mocks.fetch.mock.calls[0][1].body))).toEqual({
    ...payload, pieces: '1', codAmount: '1000', customerCode: 'GL25225',
  });
});

it('reports DTDC failures without revealing the API token', async () => {
  mocks.fetch.mockResolvedValueOnce(new Response(JSON.stringify({ errorMessage: 'DESTINATION PINCODE IS NOT SERVICEABLE' }), { status: 404 }));
  const response = await handle(request({ ...quoteRequest(), confirmed: true }));
  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({ error: 'DESTINATION PINCODE IS NOT SERVICEABLE' });
});

it.each([undefined, null, '', 0])('sends string zero for prepaid COD input %s', async codAmount => {
  const payload = quoteRequest({ codAmount });
  const response = await handle(request({ ...payload, confirmed: true }));
  expect(response.status).toBe(200);
  expect(JSON.parse(String(mocks.fetch.mock.calls[0][1].body))).toEqual({
    ...payload, pieces: '1', codAmount: '0', customerCode: 'GL25225',
  });
});

it.each([-1, '0'])('rejects invalid COD input %s without contacting DTDC', async codAmount => {
  const response = await handle(request({ ...quoteRequest({ codAmount }), confirmed: true }));
  expect(response.status).toBe(400);
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it.each(['2026-12-08', '2026-12-09'])('matches the working cURL body with allowed date %s and string COD amount', async expectedBookingDate => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-08T00:00:00Z'));
  environment.DTDC_RATE_CUSTOMER_CODE = 'TEST-CUSTOMER';
  const payload = quoteRequest({
    originPincode: '110055', expectedBookingDate, codAmount: 1000,
  });
  const response = await handle(request({ ...payload, insuredBy: 'OWNER', confirmed: true }));
  expect(response.status).toBe(200);
  expect(mocks.fetch).toHaveBeenCalledWith('https://intranetapps.dtdc.in/dtdc-rateapi-0.0.1/dp/rate',
    expect.objectContaining({
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-access-token': 'rate-token' },
      body: JSON.stringify({ ...payload, pieces: '1', codAmount: '1000', customerCode: 'TEST-CUSTOMER' }),
    }));
});

it('rejects past booking dates without contacting DTDC', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-08T00:00:00Z'));
  const response = await handle(request({ ...quoteRequest({ expectedBookingDate: '2026-12-07' }), confirmed: true }));
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: expect.stringContaining('cannot be in the past') });
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it('rejects invalid calendar dates without contacting DTDC', async () => {
  expect((await handle(request({ ...quoteRequest({ expectedBookingDate: '2026-99-99' }), confirmed: true }))).status).toBe(400);
  expect(mocks.fetch).not.toHaveBeenCalled();
});
