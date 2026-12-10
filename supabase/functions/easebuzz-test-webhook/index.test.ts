// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { easebuzzReverseHash } from '../_shared/easebuzz.ts';

const mocks = vi.hoisted(() => ({ read: vi.fn(), mark: vi.fn(), status: vi.fn() }));
vi.mock('../_shared/gatewaySandboxAttempts.ts', () => ({ readSandboxAttempt: mocks.read, markSandboxWebhook: mocks.mark }));
vi.mock('../_shared/easebuzz.ts', async original => ({
  ...await original<typeof import('../_shared/easebuzz.ts')>(), retrieveEasebuzzTransaction: mocks.status,
}));
const txnid = 'EB' + 'a'.repeat(23);
const fields = { key: 'key', txnid, amount: '10.00', productinfo: 'Sandbox', firstname: 'Buyer',
  email: 'buyer@example.test', status: 'success' };
let environment: Record<string, string>;
let handle: (request: Request) => Promise<Response>;
beforeAll(async () => {
  vi.stubGlobal('Deno', { env: { get: (name: string) => environment[name] },
    serve: (handler: typeof handle) => { handle = handler; } });
  await import('./index');
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.clearAllMocks();
  environment = { EASEBUZZ_TEST_ENABLED: 'true', EASEBUZZ_TEST_MERCHANT_KEY: 'key', EASEBUZZ_TEST_SALT: 'salt' };
  mocks.read.mockResolvedValue({ webhook_verified: false });
  mocks.status.mockResolvedValue({ success: true, amount: 10, easebuzzId: 'EASE123', status: 'success' });
  mocks.mark.mockResolvedValue(undefined);
});
function request(values = fields, mutate?: (body: URLSearchParams) => void) {
  const body = new URLSearchParams({ ...values, hash: easebuzzReverseHash(values, 'salt') });
  mutate?.(body);
  return new Request('https://example.test', { method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
}
it('records only a signed sandbox success independently confirmed by Easebuzz', async () => {
  expect((await handle(request())).status).toBe(200);
  expect(mocks.status).toHaveBeenCalledWith({ merchantKey: 'key', salt: 'salt', environment: 'test' }, txnid);
  expect(mocks.mark).toHaveBeenCalledWith('easebuzz', 'EB_TEST_' + 'a'.repeat(23));
});
it('rejects invalid signatures and mismatched amounts without recording', async () => {
  expect((await handle(request(fields, body => body.set('status', 'failed')))).status).toBe(401);
  expect((await handle(request({ ...fields, amount: '1.00' }))).status).toBe(400);
  expect(mocks.mark).not.toHaveBeenCalled();
});
it('ignores unknown attempts and does not record unconfirmed or mismatched provider payments', async () => {
  mocks.read.mockResolvedValueOnce(null);
  expect(await (await handle(request())).json()).toEqual({ received: true, ignored: true });
  mocks.status.mockResolvedValueOnce({ success: false, amount: 10, easebuzzId: null });
  expect((await handle(request())).status).toBe(503);
  mocks.status.mockResolvedValueOnce({ success: true, amount: 1, easebuzzId: 'EASE123' });
  expect((await handle(request())).status).toBe(503);
  expect(mocks.mark).not.toHaveBeenCalled();
});
it('does not record failed notifications or process disabled sandbox webhooks', async () => {
  expect((await handle(request({ ...fields, status: 'failure' }))).status).toBe(200);
  environment.EASEBUZZ_TEST_ENABLED = 'false';
  expect((await handle(request())).status).toBe(503);
  expect(mocks.mark).not.toHaveBeenCalled();
});
