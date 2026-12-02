// @vitest-environment node
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ read: vi.fn(), mark: vi.fn(), status: vi.fn() }));
vi.mock('../_shared/gatewaySandboxAttempts.ts', () => ({ readSandboxAttempt: mocks.read, markSandboxWebhook: mocks.mark }));
vi.mock('../_shared/phonepeTest.ts', async original => ({
  ...await original<typeof import('../_shared/phonepeTest.ts')>(), getPhonePeTestStatus: mocks.status,
}));
const id = 'LUVIA_TEST_' + 'a'.repeat(32);
const authorization = createHash('sha256').update('user:password').digest('hex');
let environment: Record<string, string>;
let handle: (request: Request) => Promise<Response>;
beforeAll(async () => {
  vi.stubGlobal('Deno', {
    env: { get: (name: string) => environment[name] },
    serve: (handler: typeof handle) => { handle = handler; },
  });
  await import('./index');
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.clearAllMocks();
  environment = { PHONEPE_TEST_WEBHOOK_ENABLED: 'true', PHONEPE_TEST_WEBHOOK_USERNAME: 'user',
    PHONEPE_TEST_WEBHOOK_PASSWORD: 'password', PHONEPE_TEST_CLIENT_ID: 'client', PHONEPE_TEST_CLIENT_SECRET: 'secret',
    PHONEPE_TEST_CLIENT_VERSION: '1' };
  mocks.read.mockResolvedValue({ webhook_verified: false });
  mocks.status.mockResolvedValue('COMPLETED');
});
function request(auth = authorization, order = id, amount = 1000) {
  return new Request('https://example.test', { method: 'POST', headers: { authorization: auth },
    body: JSON.stringify({ event: 'checkout.order.completed', payload: { merchantOrderId: order, amount, state: 'COMPLETED' } }) });
}

it('authenticates, independently verifies, and idempotently records a known sandbox attempt', async () => {
  expect((await handle(request())).status).toBe(200);
  expect((await handle(request())).status).toBe(200);
  expect(mocks.status).toHaveBeenCalledWith({ clientId: 'client', clientSecret: 'secret', clientVersion: '1' }, id);
  expect(mocks.mark).toHaveBeenCalledTimes(2);
  expect(mocks.mark).toHaveBeenCalledWith('phonepe', id);
});

it('rejects unauthorized and incorrect sandbox data without processing', async () => {
  expect((await handle(request('bad'))).status).toBe(401);
  expect((await handle(request(authorization, id, 100))).status).toBe(400);
  expect(mocks.mark).not.toHaveBeenCalled();
});

it('fails closed when the sandbox webhook is disabled', async () => {
  environment.PHONEPE_TEST_WEBHOOK_ENABLED = 'false';
  expect((await handle(request())).status).toBe(503);
  expect(mocks.read).not.toHaveBeenCalled();
});

it('ignores unknown attempts and retries provider verification failures', async () => {
  mocks.read.mockResolvedValueOnce(null);
  expect(await (await handle(request())).json()).toEqual({ received: true, ignored: true });
  mocks.status.mockRejectedValueOnce(new Error('unavailable'));
  expect((await handle(request())).status).toBe(503);
  expect(mocks.mark).not.toHaveBeenCalled();
});

it('does not record a completed callback while the provider still reports pending', async () => {
  mocks.status.mockResolvedValueOnce('PENDING');
  expect((await handle(request())).status).toBe(503);
  expect(mocks.mark).not.toHaveBeenCalled();
});
