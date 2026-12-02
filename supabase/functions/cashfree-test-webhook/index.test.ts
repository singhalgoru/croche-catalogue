// @vitest-environment node
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ read: vi.fn(), mark: vi.fn(), status: vi.fn() }));
vi.mock('../_shared/gatewaySandboxAttempts.ts', () => ({ readSandboxAttempt: mocks.read, markSandboxWebhook: mocks.mark }));
vi.mock('../_shared/cashfreeTest.ts', async original => ({
  ...await original<typeof import('../_shared/cashfreeTest.ts')>(), getCashfreeTestStatus: mocks.status,
}));
const id = 'CF_TEST_' + 'a'.repeat(32);
const timestamp = '1796198400000';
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
  environment = { CASHFREE_TEST_WEBHOOK_ENABLED: 'true', CASHFREE_TEST_CLIENT_ID: 'client', CASHFREE_TEST_CLIENT_SECRET: 'secret' };
  mocks.read.mockResolvedValue({ webhook_verified: false });
  mocks.status.mockResolvedValue('PAID');
});
function request(body: string, signBody = body) {
  const signature = createHmac('sha256', 'secret').update(timestamp + signBody).digest('base64');
  return new Request('https://example.test', { method: 'POST',
    headers: { 'x-webhook-timestamp': timestamp, 'x-webhook-signature': signature }, body });
}
const payload = JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK',
  data: { order: { order_id: id, order_amount: 10, order_currency: 'INR' } } });

it('verifies the raw signature and provider status before recording a test webhook', async () => {
  expect((await handle(request(payload))).status).toBe(200);
  expect(mocks.status).toHaveBeenCalledWith({ clientId: 'client', clientSecret: 'secret' }, id);
  expect(mocks.mark).toHaveBeenCalledWith('cashfree', id);
});

it('rejects altered raw bodies and mismatched amounts without recording', async () => {
  expect((await handle(request(payload + ' ', payload))).status).toBe(401);
  const wrongAmount = payload.replace('"order_amount":10', '"order_amount":1');
  expect((await handle(request(wrongAmount))).status).toBe(400);
  expect(mocks.mark).not.toHaveBeenCalled();
});

it('rejects invalid UTF-8 rather than normalizing the signed raw body', async () => {
  const body = Uint8Array.from([0xff]);
  const signature = createHmac('sha256', 'secret').update(timestamp + '\ufffd').digest('base64');
  const invalid = new Request('https://example.test', { method: 'POST',
    headers: { 'x-webhook-timestamp': timestamp, 'x-webhook-signature': signature }, body });
  expect((await handle(invalid)).status).toBe(400);
  expect(mocks.mark).not.toHaveBeenCalled();
});

it('fails closed when the sandbox webhook is disabled', async () => {
  environment.CASHFREE_TEST_WEBHOOK_ENABLED = 'false';
  expect((await handle(request(payload))).status).toBe(503);
  expect(mocks.read).not.toHaveBeenCalled();
});

it('ignores unknown sandbox orders and reports retryable provider failures', async () => {
  mocks.read.mockResolvedValueOnce(null);
  expect(await (await handle(request(payload))).json()).toEqual({ received: true, ignored: true });
  mocks.status.mockRejectedValueOnce(new Error('unavailable'));
  expect((await handle(request(payload))).status).toBe(503);
  expect(mocks.mark).not.toHaveBeenCalled();
});

it('does not record a successful callback while the provider reports an active order', async () => {
  mocks.status.mockResolvedValueOnce('ACTIVE');
  expect((await handle(request(payload))).status).toBe(503);
  expect(mocks.mark).not.toHaveBeenCalled();
});
