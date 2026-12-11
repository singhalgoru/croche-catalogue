import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Cart } from '../types/cart';
import CCAvenueCheckout from './CCAvenueCheckout';

const mocks = vi.hoisted(() => ({ create: vi.fn(), check: vi.fn(), settings: vi.fn(), track: vi.fn() }));
vi.mock('../services/checkout', () => ({
  createCCAvenueLiveCheckout: mocks.create, checkCCAvenueLiveCheckout: mocks.check, fetchLiveGatewaySettings: mocks.settings,
}));
vi.mock('../services/purchaseAnalytics', () => ({ trackVerifiedPurchase: mocks.track }));
const cart: Cart = { id: 'cart', reference: 'CRT', status: 'active', updatedAt: '', expiresAt: '', whatsappStartedAt: null, items: [] };
const recovery = { requestKey: 'key', status: 'link_created' as const, reference: 'LUV-1', cartMatches: true, provider: 'ccavenue' as const };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.track.mockResolvedValue(undefined);
  mocks.check.mockResolvedValue({ status: 'link_created', reference: 'LUV-1' });
  mocks.settings.mockResolvedValue({ ccavenue: true });
});
afterEach(() => {
  document.querySelectorAll('form[action^="https://secure.ccavenue.com/"]').forEach(form => form.remove());
  cleanup();
});

it('verifies a returned CCAvenue checkout even when new payments are disabled', async () => {
  const confirmed = vi.fn();
  mocks.check.mockResolvedValue({ status: 'paid', reference: 'LUV-1' });
  render(<CCAvenueCheckout cart={cart} disabled allowNewPayments={false} recovery={recovery} onAttempt={vi.fn()} onConfirmed={confirmed} />);
  expect(await screen.findByText(/Payment received/)).toBeTruthy();
  await waitFor(() => expect(confirmed).toHaveBeenCalledExactlyOnceWith('key', cart));
  expect(mocks.track).toHaveBeenCalledExactlyOnceWith('key');
  expect(mocks.create).not.toHaveBeenCalled();
});

it('posts only the validated encrypted fields to the production billing page', async () => {
  const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});
  mocks.create.mockResolvedValue({
    url: 'https://secure.ccavenue.com/transaction/transaction.do?command=initiateTransaction',
    fields: { encRequest: 'ab'.repeat(16), access_code: 'access-code' }, reference: 'LUV-2', amount: 50000,
  });
  render(<CCAvenueCheckout cart={cart} disabled={false} allowNewPayments recovery={null} onAttempt={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Proceed to payment' }));
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  const form = document.querySelector<HTMLFormElement>('form[action^="https://secure.ccavenue.com/"]');
  expect(form?.method).toBe('post');
  expect(Array.from(form?.elements ?? []).map(element => (element as HTMLInputElement).name))
    .toEqual(['encRequest', 'access_code']);
  expect(mocks.create).toHaveBeenCalledWith('cart', expect.any(String));
});

it('does not claim payment confirmation when the status API fails', async () => {
  mocks.check.mockRejectedValue(new Error('Status verification unavailable.'));
  render(<CCAvenueCheckout cart={cart} disabled={false} allowNewPayments recovery={recovery} confirmationOnly
    onAttempt={vi.fn()} onReturnToCart={vi.fn()} />);
  expect((await screen.findByRole('alert')).textContent).toContain('Status verification unavailable');
  expect(screen.queryByText(/Payment received/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Proceed to payment' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Return to cart to try again' })).toBeNull();
});

it('offers a return to the cart after a verified unsuccessful checkout on the confirmation page', async () => {
  const returnToCart = vi.fn();
  mocks.check.mockResolvedValue({ status: 'cancelled', reference: 'LUV-1' });
  render(<CCAvenueCheckout cart={cart} disabled={false} allowNewPayments recovery={recovery} confirmationOnly
    onAttempt={vi.fn()} onReturnToCart={returnToCart} />);
  expect(await screen.findByText(/CCAvenue confirmed this checkout closed without payment/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Return to cart to try again' }));
  expect(returnToCart).toHaveBeenCalledOnce();
  expect(mocks.create).not.toHaveBeenCalled();
});

it('does not offer another payment when the existing checkout is still unconfirmed', async () => {
  render(<CCAvenueCheckout cart={cart} disabled={false} allowNewPayments recovery={recovery} confirmationOnly
    onAttempt={vi.fn()} onReturnToCart={vi.fn()} />);
  await waitFor(() => expect(mocks.check).toHaveBeenCalled());
  expect(screen.getByText(/Payment is not confirmed/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Return to cart to try again' })).toBeNull();
});

it('releases the checkout only after the provider reports a final unsuccessful status', async () => {
  const released = vi.fn();
  mocks.check.mockResolvedValue({ status: 'cancelled', reference: 'LUV-1' });
  render(<CCAvenueCheckout cart={cart} disabled={false} allowNewPayments recovery={recovery}
    onAttempt={vi.fn()} onReleased={released} />);
  await waitFor(() => expect(released).toHaveBeenCalledOnce());
  expect(await screen.findByRole('button', { name: 'Proceed to payment' })).toBeTruthy();
});
