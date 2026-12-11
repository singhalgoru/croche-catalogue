import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Cart } from '../types/cart';
import EasebuzzCheckout from './EasebuzzCheckout';

const mocks = vi.hoisted(() => ({ create: vi.fn(), check: vi.fn(), settings: vi.fn(), track: vi.fn() }));
vi.mock('../services/checkout', () => ({
  createEasebuzzLiveCheckout: mocks.create, checkEasebuzzLiveCheckout: mocks.check, fetchLiveGatewaySettings: mocks.settings,
}));
vi.mock('../services/purchaseAnalytics', () => ({ trackVerifiedPurchase: mocks.track }));
const cart: Cart = { id: 'cart', reference: 'CRT', status: 'active', updatedAt: '', expiresAt: '', whatsappStartedAt: null, items: [] };
const recovery = { requestKey: 'key', status: 'link_created' as const, reference: 'LUV-1', cartMatches: true, provider: 'easebuzz' as const };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.track.mockResolvedValue(undefined);
  mocks.check.mockResolvedValue({ status: 'link_created', reference: 'LUV-1' });
});
afterEach(cleanup);

it('verifies a recovered payment even when new payments are disabled', async () => {
  const confirmed = vi.fn();
  mocks.check.mockResolvedValue({ status: 'paid', reference: 'LUV-1' });
  render(<EasebuzzCheckout cart={cart} disabled allowNewPayments={false} recovery={recovery} onAttempt={vi.fn()} onConfirmed={confirmed} />);
  expect(await screen.findByText(/Payment received/)).toBeTruthy();
  await waitFor(() => expect(confirmed).toHaveBeenCalledExactlyOnceWith('key', cart));
  expect(mocks.track).toHaveBeenCalledExactlyOnceWith('key');
  expect(mocks.check).toHaveBeenCalledWith('cart', 'key');
  expect(mocks.create).not.toHaveBeenCalled();
});

it('never offers another payment while the previous attempt is unresolved', async () => {
  render(<EasebuzzCheckout cart={cart} disabled={false} allowNewPayments recovery={recovery} onAttempt={vi.fn()} />);
  expect(await screen.findByText(/Payment is not confirmed/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Proceed to payment' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Get payment help on WhatsApp' })).toBeTruthy();
});

it('surfaces verification errors without showing a paid confirmation', async () => {
  mocks.check.mockRejectedValue(new Error('Verification unavailable'));
  render(<EasebuzzCheckout cart={cart} disabled={false} allowNewPayments recovery={recovery} onAttempt={vi.fn()} />);
  expect((await screen.findByRole('alert')).textContent).toContain('Verification unavailable');
  expect(screen.queryByText(/Payment received/)).toBeNull();
});

it('offers a new session only for a matching checkout and verified cancellation', async () => {
  mocks.check.mockResolvedValue({ status: 'link_created', reference: 'LUV-1', resumable: true });
  mocks.create.mockRejectedValue(new Error('Retry blocked'));
  render(<EasebuzzCheckout cart={cart} disabled={false} allowNewPayments recovery={recovery} onAttempt={vi.fn()} />);
  const resume = await screen.findByRole('button', { name: 'Resume secure payment' });
  fireEvent.click(resume);
  await waitFor(() => expect(mocks.create).toHaveBeenCalledWith('cart', expect.any(String), 'key'));
});

it('blocks retry when the saved cart does not match', async () => {
  mocks.check.mockResolvedValue({ status: 'link_created', reference: 'LUV-1', resumable: true });
  render(<EasebuzzCheckout cart={cart} disabled={false} allowNewPayments recovery={{ ...recovery, cartMatches: false }} onAttempt={vi.fn()} />);
  await waitFor(() => expect(mocks.check).toHaveBeenCalled());
  expect(screen.queryByRole('button', { name: 'Resume secure payment' })).toBeNull();
});
