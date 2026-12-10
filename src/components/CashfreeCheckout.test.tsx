import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Cart } from '../types/cart';
import CashfreeCheckout from './CashfreeCheckout';

const mocks = vi.hoisted(() => ({ create: vi.fn(), check: vi.fn(), settings: vi.fn(), sdk: vi.fn(), checkout: vi.fn(), track: vi.fn() }));
vi.mock('../services/checkout', () => ({ createCashfreeLiveCheckout: mocks.create, checkCashfreeLiveCheckout: mocks.check, fetchLiveGatewaySettings: mocks.settings }));
vi.mock('../services/cashfree', () => ({ loadCashfree: mocks.sdk }));
vi.mock('../services/purchaseAnalytics', () => ({ trackVerifiedPurchase: mocks.track }));
vi.mock('../services/googleCustomerReviews', () => ({ calculateEstimatedDeliveryDate: vi.fn(), renderGoogleCustomerReviewsOptIn: vi.fn() }));
const cart: Cart = { id: 'cart', reference: 'CRT', status: 'active', updatedAt: '', expiresAt: '', whatsappStartedAt: null, items: [],
  deliveryDetails: { name: 'Buyer', phone: '9876543210', email: '', addressLine1: '', addressLine2: '', city: '', state: '', pincode: '' } };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.create.mockResolvedValue({ paymentSessionId: 'session_fixture', reference: 'LUV-1', amount: 50000 });
  mocks.check.mockResolvedValue({ status: 'link_created', reference: 'LUV-1', resumable: true });
  mocks.settings.mockResolvedValue({ razorpay: true, cashfree: true });
  mocks.checkout.mockResolvedValue(undefined);
  mocks.sdk.mockResolvedValue(() => ({ checkout: mocks.checkout }));
  mocks.track.mockResolvedValue(undefined);
});
afterEach(cleanup);

it('starts the live session and confirms only after server-verified payment', async () => {
  const confirmed = vi.fn();
  const onAttempt = vi.fn();
  render(<CashfreeCheckout cart={cart} disabled={false} allowNewPayments recovery={null} onAttempt={onAttempt} onConfirmed={confirmed} />);
  expect(mocks.sdk).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Proceed to payment' }));
  await waitFor(() => expect(mocks.checkout).toHaveBeenCalledWith({ paymentSessionId: 'session_fixture', redirectTarget: '_self' }));
  expect(onAttempt).toHaveBeenCalledOnce();
  expect(confirmed).not.toHaveBeenCalled();
  expect(mocks.create).toHaveBeenCalledWith('cart', expect.any(String));
});

it('waits for checkout creation before checking payment status', async () => {
  let resolveSession!: (session: { paymentSessionId: string; reference: string; amount: number }) => void;
  mocks.create.mockReturnValue(new Promise(resolve => { resolveSession = resolve; }));
  render(<CashfreeCheckout cart={cart} disabled={false} allowNewPayments recovery={null} onAttempt={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Proceed to payment' }));
  expect(screen.getByRole('status').textContent).toContain('Opening secure payment');
  expect(screen.queryByText(/Payment is not confirmed/)).toBeNull();
  expect(mocks.check).not.toHaveBeenCalled();

  await act(async () => { resolveSession({ paymentSessionId: 'session_fixture', reference: 'LUV-1', amount: 50000 }); });
  await waitFor(() => expect(mocks.check).toHaveBeenCalledWith('cart', expect.any(String)));
});

it('never offers another payment for a mismatched or review-required attempt', async () => {
  mocks.check.mockResolvedValue({ status: 'review_required', reference: 'LUV-1', resumable: false });
  render(<CashfreeCheckout cart={cart} disabled={false} allowNewPayments onAttempt={vi.fn()}
    recovery={{ provider: 'cashfree', requestKey: 'key', reference: 'LUV-1', status: 'review_required', cartMatches: false }} />);
  await screen.findByText(/Payment is not confirmed/);
  expect(screen.queryByRole('button', { name: 'Resume secure payment' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Proceed to payment' })).toBeNull();
  expect(mocks.create).not.toHaveBeenCalled();
  expect(mocks.sdk).not.toHaveBeenCalled();
});

it('does not load the SDK if Cashfree was disabled while the session was being created', async () => {
  mocks.settings.mockResolvedValue({ razorpay: true, cashfree: false });
  render(<CashfreeCheckout cart={cart} disabled={false} allowNewPayments recovery={null} onAttempt={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Proceed to payment' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Online payments are temporarily unavailable');
  expect(mocks.sdk).not.toHaveBeenCalled();
});

it('does not load the SDK when Cashfree availability cannot be checked', async () => {
  mocks.settings.mockRejectedValue(new Error('Payment availability is unavailable.'));
  render(<CashfreeCheckout cart={cart} disabled={false} allowNewPayments recovery={null} onAttempt={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Proceed to payment' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Payment availability is unavailable.');
  expect(mocks.sdk).not.toHaveBeenCalled();
});

it('confirms the saved request after the server reports it paid', async () => {
  const confirmed = vi.fn();
  mocks.check.mockResolvedValue({ status: 'paid', reference: 'LUV-1', resumable: false });
  render(<CashfreeCheckout cart={cart} disabled allowNewPayments={false} confirmationOnly confirmationRequest="key"
    recovery={null} onAttempt={vi.fn()} onConfirmed={confirmed} />);
  expect(await screen.findByRole('heading', { name: 'Thank you! Your order is confirmed.' })).toBeTruthy();
  await waitFor(() => expect(confirmed).toHaveBeenCalledOnce());
  expect(confirmed).toHaveBeenCalledWith('key', cart);
  expect(mocks.create).not.toHaveBeenCalled();
});

it('resumes the same confirmed-matching checkout after returning without a payment', async () => {
  render(<CashfreeCheckout cart={cart} disabled={false} allowNewPayments confirmationOnly confirmationRequest="key"
    recovery={{ provider: 'cashfree', requestKey: 'key', reference: 'LUV-1', status: 'link_created', cartMatches: true }}
    onAttempt={vi.fn()} />);
  const resume = await screen.findByRole('button', { name: 'Resume secure payment' });
  await waitFor(() => expect(resume.hasAttribute('disabled')).toBe(false));
  expect(screen.queryByRole('link', { name: /WhatsApp/ })).toBeNull();
  fireEvent.click(resume);
  await waitFor(() => expect(mocks.create).toHaveBeenCalledWith('cart', 'key'));
  expect(mocks.checkout).toHaveBeenCalledWith({ paymentSessionId: 'session_fixture', redirectTarget: '_self' });
});

it('offers resume without WhatsApp help on a normal cart recovery', async () => {
  render(<CashfreeCheckout cart={cart} disabled={false} allowNewPayments
    recovery={{ provider: 'cashfree', requestKey: 'key', reference: 'LUV-1', status: 'link_created', cartMatches: true }}
    onAttempt={vi.fn()} />);
  expect(await screen.findByRole('button', { name: 'Resume secure payment' })).toBeTruthy();
  expect(screen.queryByRole('link', { name: /WhatsApp/ })).toBeNull();
});

it.each([
  ['pending provider attempt', true, false],
  ['changed cart', false, true],
])('does not resume for %s', async (_label, cartMatches, resumable) => {
  mocks.check.mockResolvedValue({ status: 'link_created', reference: 'LUV-1', resumable });
  render(<CashfreeCheckout cart={cart} disabled={false} allowNewPayments confirmationOnly confirmationRequest="key"
    recovery={{ provider: 'cashfree', requestKey: 'key', reference: 'LUV-1', status: 'link_created', cartMatches }}
    onAttempt={vi.fn()} />);
  expect(await screen.findByRole('link', { name: 'Get payment help on WhatsApp' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Resume secure payment' })).toBeNull();
  expect(mocks.create).not.toHaveBeenCalled();
});

it('uses sticky mobile actions for review checkout', () => {
  render(<CashfreeCheckout cart={cart} disabled={false} allowNewPayments stickyActions recovery={null} onAttempt={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'Proceed to payment' }).parentElement?.className).toContain('checkout-step-actions');
  expect(screen.queryByRole('link', { name: /WhatsApp/ })).toBeNull();
});
