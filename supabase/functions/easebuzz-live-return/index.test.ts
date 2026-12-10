// @vitest-environment node
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { easebuzzReverseHash } from '../_shared/easebuzz';

const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({ createClient: () => ({ from: mocks.from }) }));
const id = '11111111-1111-4111-8111-111111111111';
const fields = { key: 'key', txnid: 'EB' + 'a'.repeat(23), amount: '10.00', productinfo: 'Order',
  firstname: 'Name', email: 'buyer@example.com', status: 'success' };
let handle: (request: Request) => Promise<Response>;
beforeAll(async () => {
  const environment: Record<string, string> = { SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'service',
    EASEBUZZ_LIVE_MERCHANT_KEY: 'key', EASEBUZZ_LIVE_SALT: 'salt' };
  vi.stubGlobal('Deno', { env: { get: (name: string) => environment[name] },
    serve: (handler: typeof handle) => { handle = handler; } });
  mocks.from.mockImplementation(() => {
    const query = { select: () => query, eq: () => query,
      maybeSingle: async () => ({ data: { request_key: id }, error: null }) };
    return query;
  });
  await import('./index');
});
afterAll(() => vi.unstubAllGlobals());

it('redirects a signed provider return to the authenticated confirmation flow without settling', async () => {
  const body = new URLSearchParams({ ...fields, hash: easebuzzReverseHash(fields, 'salt') });
  const response = await handle(new Request('https://example.test', { method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() }));
  expect(response.status).toBe(303);
  expect(response.headers.get('Location')).toBe(`https://luviacreations.com/?checkout=confirmation&checkoutRequest=${id}`);
  expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
});

it('does not trust an altered callback or expose its request key', async () => {
  const body = new URLSearchParams({ ...fields, status: 'failed', hash: easebuzzReverseHash(fields, 'salt') });
  const response = await handle(new Request('https://example.test', { method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() }));
  expect(response.headers.get('Location')).toBe('https://luviacreations.com/?checkout=confirmation');
});
