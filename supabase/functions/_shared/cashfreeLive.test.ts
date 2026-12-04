// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { createCashfreeLive, getCashfreeLiveStatus, isCashfreeLiveReleasable } from './cashfreeLive';

const credentials = { clientId: 'client', clientSecret: 'secret' };
const id = 'LUVIA_' + 'a'.repeat(32);
const order = { order_id: id, order_amount: 550.25, order_currency: 'INR',
  order_status: 'ACTIVE', payment_session_id: 'session_fixture' };
const expiry = () => new Date(Date.now() + 30 * 60 * 1000).toISOString();
const ok = (body: unknown) => new Response(JSON.stringify(body));
afterEach(() => vi.unstubAllGlobals());

it('creates a production order for the server-supplied amount', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(ok(order));
  vi.stubGlobal('fetch', fetchMock);
  const expiresAt = expiry();
  expect(await createCashfreeLive(credentials, id, 55025, 'customer_1', '9876543210', 'https://luviacreations.com/', expiresAt))
    .toBe('session_fixture');
  expect(fetchMock.mock.calls[0][0]).toBe('https://api.cashfree.com/pg/orders');
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).order_amount).toBe(550.25);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).order_expiry_time).toBe(expiresAt);
  expect(fetchMock.mock.calls[0][1].redirect).toBe('error');
});

it('checks the order and captured payment independently before reporting paid', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(ok({ ...order, order_status: 'PAID' })).mockResolvedValueOnce(ok([{
    order_id: id, order_amount: 550.25, order_currency: 'INR', payment_amount: 550.25,
    payment_currency: 'INR', payment_status: 'SUCCESS', is_captured: true, cf_payment_id: '12345',
  }]));
  vi.stubGlobal('fetch', fetchMock);
  expect(await getCashfreeLiveStatus(credentials, id, 55025)).toEqual({ state: 'PAID', paymentId: '12345', resumable: false });
  expect(fetchMock.mock.calls[1][0]).toBe(`https://api.cashfree.com/pg/orders/${id}/payments`);
});

it('permits resuming only an active order with no payment attempts', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(ok(order)).mockResolvedValueOnce(ok([]))
    .mockResolvedValueOnce(ok(order)).mockResolvedValueOnce(ok([{ payment_status: 'PENDING', payment_time: '2026-01-01T00:00:00Z' }]))
    .mockResolvedValueOnce(ok(order)).mockResolvedValueOnce(ok([{ payment_status: 'FAILED' }]))
    .mockResolvedValueOnce(ok({ ...order, order_status: 'EXPIRED' }))
    .mockResolvedValueOnce(ok(order)).mockResolvedValueOnce(ok({ error: 'invalid' }));
  vi.stubGlobal('fetch', fetchMock);
  expect((await getCashfreeLiveStatus(credentials, id, 55025)).resumable).toBe(true);
  expect((await getCashfreeLiveStatus(credentials, id, 55025)).resumable).toBe(false);
  expect((await getCashfreeLiveStatus(credentials, id, 55025)).resumable).toBe(false);
  expect((await getCashfreeLiveStatus(credentials, id, 55025)).resumable).toBe(false);
  await expect(getCashfreeLiveStatus(credentials, id, 55025)).rejects.toThrow('Invalid Cashfree payment details');
});

it('permits resuming closed unpaid attempts only after the late-confirmation grace period', async () => {
  const attempt = { payment_status: 'USER_DROPPED', payment_time: '2026-01-01T10:00:00+05:30',
    payment_completion_time: '2026-01-01T10:01:00+05:30' };
  const completed = Date.parse(attempt.payment_completion_time);
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(ok(order)).mockResolvedValueOnce(ok([attempt]))
    .mockResolvedValueOnce(ok(order)).mockResolvedValueOnce(ok([attempt, { ...attempt, payment_status: 'FAILED' }]))
    .mockResolvedValueOnce(ok(order)).mockResolvedValueOnce(ok([attempt, { ...attempt, payment_status: 'SUCCESS' }]))
    .mockResolvedValueOnce(ok(order)).mockResolvedValueOnce(ok([attempt, attempt, attempt, attempt]));
  vi.stubGlobal('fetch', fetchMock);
  expect(await getCashfreeLiveStatus(credentials, id, 55025, completed + 9 * 60 * 1000)).toEqual({
    state: 'ACTIVE', paymentId: null, resumable: false, resumeAfter: new Date(completed + 10 * 60 * 1000).toISOString() });
  expect((await getCashfreeLiveStatus(credentials, id, 55025, completed + 10 * 60 * 1000)).resumable).toBe(true);
  expect(await getCashfreeLiveStatus(credentials, id, 55025, completed + 60 * 60 * 1000))
    .toEqual({ state: 'ACTIVE', paymentId: null, resumable: false });
  expect(await getCashfreeLiveStatus(credentials, id, 55025, completed + 60 * 60 * 1000))
    .toEqual({ state: 'ACTIVE', paymentId: null, resumable: false });
});

it('releases an expired order only when Cashfree closed it and every attempt ended unpaid', async () => {
  const expiresAt = '2026-01-01T10:30:00+05:30';
  const expiry = Date.parse(expiresAt);
  const later = expiry + 11 * 60 * 1000;
  const dropped = { payment_status: 'USER_DROPPED', payment_time: '2026-01-01T10:05:00+05:30' };
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(ok({ ...order, order_status: 'EXPIRED' })).mockResolvedValueOnce(ok([dropped, dropped, dropped, dropped]))
    .mockResolvedValueOnce(ok({ ...order, order_status: 'EXPIRED' })).mockResolvedValueOnce(ok([dropped, { payment_status: 'PENDING', payment_time: dropped.payment_time }]))
    .mockResolvedValueOnce(ok(order))
    .mockResolvedValueOnce(ok({ ...order, order_status: 'PAID' }));
  vi.stubGlobal('fetch', fetchMock);
  expect(await isCashfreeLiveReleasable(credentials, id, 55025, expiresAt, expiry + 5 * 60 * 1000)).toBe(false);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(await isCashfreeLiveReleasable(credentials, id, 55025, expiresAt, later)).toBe(true);
  expect(await isCashfreeLiveReleasable(credentials, id, 55025, expiresAt, later)).toBe(false);
  expect(await isCashfreeLiveReleasable(credentials, id, 55025, expiresAt, later)).toBe(false);
  expect(await isCashfreeLiveReleasable(credentials, id, 55025, expiresAt, later)).toBe(false);
});

it('does not confirm a paid order with an uncaptured payment', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(ok({ ...order, order_status: 'PAID' }))
    .mockResolvedValueOnce(ok([{ payment_status: 'SUCCESS', is_captured: false }]));
  vi.stubGlobal('fetch', fetchMock);
  await expect(getCashfreeLiveStatus(credentials, id, 55025)).rejects.toThrow('not confirmed');
});

it('rejects invalid customer details, amounts and return origins before contacting Cashfree', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  await expect(createCashfreeLive(credentials, id, 55025, 'customer_1', '123', 'https://luviacreations.com/', expiry())).rejects.toThrow();
  await expect(createCashfreeLive(credentials, id, 55025, 'customer_1', '9876543210', 'https://example.com/', expiry())).rejects.toThrow();
  await expect(createCashfreeLive(credentials, id, 55025, 'customer_1', '9876543210', 'https://luviacreations.com/', new Date().toISOString())).rejects.toThrow();
  await expect(getCashfreeLiveStatus(credentials, id, 0)).rejects.toThrow();
  expect(fetchMock).not.toHaveBeenCalled();
});
