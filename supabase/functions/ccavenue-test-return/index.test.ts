// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ decrypt: vi.fn(), save: vi.fn() }));
vi.mock('../_shared/ccavenueTestCheckout.ts', () => ({ decryptCCAvenueResponse: mocks.decrypt }));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({ createClient: () => ({ from: () => new Query() }) }));

class Query {
  select() { return this; }
  eq() { return this; }
  maybeSingle() { return Promise.resolve({ data: { order_id: 'order', payment_orders: { total_paise: 12500, is_test_checkout: true } }, error: null }); }
  update(value: object) { mocks.save(value); return this; }
  is() { return Promise.resolve({ error: null }); }
}
let handler: (request: Request) => Promise<Response>;
let origin: string | undefined;
beforeAll(async () => {
  vi.stubGlobal('Deno', {
    env: { get: (name: string) => name === 'CCAVENUE_TEST_RETURN_ORIGIN' ? origin : 'test' },
    serve: (callback: typeof handler) => { handler = callback; },
  });
  await import('./index');
});
beforeEach(() => {
  vi.clearAllMocks();
  origin = undefined;
  mocks.decrypt.mockReturnValue(new URLSearchParams({ order_id: 'T' + 'a'.repeat(32), order_status: 'Success',
    currency: 'INR', amount: '125.00' }).toString());
});
afterAll(() => vi.unstubAllGlobals());
function responseRequest() {
  return new Request('https://example.test', { method: 'POST', body: 'encResp=test' });
}

it('records a matching response only as an unverified sandbox result', async () => {
  const response = await handler(responseRequest());
  expect(mocks.save).toHaveBeenCalledWith({ response_status: 'Success' });
  expect(response.status).toBe(303);
  expect(response.headers.get('Location')).toBe('https://luviacreations.com/?ccavenue_test_return=1#admin');
  expect(response.headers.get('Cache-Control')).toBe('no-store');
});

it('does not record a mismatched amount', async () => {
  mocks.decrypt.mockReturnValue(new URLSearchParams({ order_id: 'T' + 'a'.repeat(32), order_status: 'Success',
    currency: 'INR', amount: '1.00' }).toString());
  const response = await handler(responseRequest());
  expect(mocks.save).not.toHaveBeenCalled();
  expect(response.headers.get('Location')).toContain('ccavenue_test_response_error=1');
});

it('rejects non-POST requests and unsafe return origins', async () => {
  expect((await handler(new Request('https://example.test'))).status).toBe(405);
  origin = 'https://other.example';
  expect((await handler(responseRequest())).status).toBe(500);
});
