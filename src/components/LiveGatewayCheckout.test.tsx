import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Cart } from '../types/cart';
import LiveGatewayCheckout from './LiveGatewayCheckout';

const mocks = vi.hoisted(() => ({ recovery: vi.fn(), status: vi.fn() }));
vi.mock('../services/checkout', () => ({ fetchLiveCheckoutRecovery: mocks.recovery, fetchLiveCheckoutStatus: mocks.status }));
vi.mock('./RazorpayCheckout', () => ({ default: ({ onAttempt }: { onAttempt: () => void }) =>
  <button onClick={onAttempt}>Open Razorpay</button> }));
vi.mock('./CashfreeCheckout', () => ({ default: ({ onAttempt, onReleased, recovery, stickyActions }: {
  onAttempt: () => void; onReleased?: () => void; recovery: { requestKey: string } | null; stickyActions?: boolean;
}) => <><button onClick={onAttempt}>Open Cashfree</button>
  <button onClick={onReleased}>Release Cashfree</button>
  {recovery && <span>Recovered {recovery.requestKey}</span>}
  {stickyActions && <span>Sticky actions</span>}</> }));
vi.mock('./EasebuzzCheckout', () => ({ default: ({ onAttempt, recovery }: { onAttempt: () => void; recovery: { requestKey: string } | null }) =>
  <><button onClick={onAttempt}>Open Easebuzz</button>{recovery && <span>Recovered {recovery.requestKey}</span>}</> }));
vi.mock('./CCAvenueCheckout', () => ({ default: ({ onAttempt }: { onAttempt: () => void }) =>
  <button onClick={onAttempt}>Open CCAvenue</button> }));
const cart: Cart = { id: 'cart', reference: 'CRT', status: 'active', updatedAt: '', expiresAt: '', whatsappStartedAt: null, items: [] };
const settings = { razorpay: true, cashfree: true, easebuzz: false, ccavenue: false };
beforeEach(() => { vi.clearAllMocks(); mocks.recovery.mockResolvedValue(null); });
afterEach(cleanup);

it('allows selection only before creating a payment attempt', async () => {
  render(<LiveGatewayCheckout cart={cart} settings={settings} disabled={false} />);
  fireEvent.click(await screen.findByRole('radio', { name: 'Cashfree' }));
  fireEvent.click(screen.getByRole('button', { name: 'Open Cashfree' }));
  expect(screen.queryByRole('radio', { name: 'Razorpay' })).toBeNull();
});

it('shows accessible logos for the enabled payment gateways', async () => {
  render(<LiveGatewayCheckout cart={cart} settings={{ razorpay: true, cashfree: true, easebuzz: true, ccavenue: true }} disabled={false} />);
  for (const [name, file] of [
    ['Razorpay', 'razorpay.svg'], ['Cashfree', 'cashfree.svg'], ['Easebuzz', 'easebuzz.svg'], ['CCAvenue', 'ccavenue.png'],
  ]) {
    const radio = await screen.findByRole('radio', { name });
    const logo = radio.closest('label')?.querySelector('img');
    expect(logo?.getAttribute('src')).toBe(`${import.meta.env.BASE_URL}images/payments/${file}`);
    expect(logo?.getAttribute('alt')).toBe(name);
  }
});

it('shows the gateway logo without extra text when only one gateway is enabled', async () => {
  render(<LiveGatewayCheckout cart={cart} settings={{ razorpay: false, cashfree: false, easebuzz: false, ccavenue: true }} disabled={false} />);
  const logo = await screen.findByRole('img', { name: 'CCAvenue' });
  expect(logo.getAttribute('src')).toBe(`${import.meta.env.BASE_URL}images/payments/ccavenue.png`);
  expect(screen.queryByRole('radio')).toBeNull();
  expect(screen.queryByText('CCAvenue')).toBeNull();
});

it('switches to the enabled gateway if settings change before an attempt', async () => {
  const { rerender } = render(<LiveGatewayCheckout cart={cart} settings={settings} disabled={false} />);
  expect(await screen.findByRole('button', { name: 'Open Razorpay' })).toBeTruthy();
  rerender(<LiveGatewayCheckout cart={cart} settings={{ razorpay: false, cashfree: true, easebuzz: false, ccavenue: false }} disabled={false} />);
  expect(screen.queryByRole('button', { name: 'Open Razorpay' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Open Cashfree' }));
  expect(screen.getByRole('button', { name: 'Open Cashfree' })).toBeTruthy();
});

it('restores a pending payment with its original provider even if it is disabled', async () => {
  mocks.recovery.mockResolvedValue({ requestKey: 'key', status: 'link_created', reference: 'LUV-1', cartMatches: true, provider: 'cashfree' });
  render(<LiveGatewayCheckout cart={cart} settings={{ razorpay: true, cashfree: false, easebuzz: false, ccavenue: false }} disabled={false} />);
  expect(await screen.findByRole('button', { name: 'Open Cashfree' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Open Razorpay' })).toBeNull();
  expect(screen.queryByRole('radio', { name: 'Razorpay' })).toBeNull();
});

it('fails closed when the earlier payment lookup fails', async () => {
  mocks.recovery.mockRejectedValue(new Error('Payment status unavailable'));
  render(<LiveGatewayCheckout cart={cart} settings={settings} disabled={false} />);
  expect((await screen.findByRole('alert')).textContent).toContain('Payment status unavailable');
  expect(screen.getByRole('link', { name: 'Get payment help on WhatsApp' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Open Razorpay' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Open Cashfree' })).toBeNull();
});

it('routes confirmation to the provider recorded on the original order', async () => {
  mocks.status.mockResolvedValue({ status: 'link_created', reference: 'LUV-1', provider: 'cashfree' });
  mocks.recovery.mockResolvedValue({ requestKey: 'key', status: 'link_created', reference: 'LUV-1', cartMatches: true, provider: 'cashfree' });
  render(<LiveGatewayCheckout cart={cart} settings={settings} disabled confirmationOnly confirmationRequest="key" />);
  expect(await screen.findByRole('button', { name: 'Open Cashfree' })).toBeTruthy();
  expect(mocks.status).toHaveBeenCalledWith('key');
  expect(screen.getByText('Recovered key')).toBeTruthy();
});

it('does not use a different pending checkout for confirmation recovery', async () => {
  mocks.status.mockResolvedValue({ status: 'link_created', reference: 'LUV-1', provider: 'cashfree' });
  mocks.recovery.mockResolvedValue({ requestKey: 'other', status: 'link_created', reference: 'LUV-2', cartMatches: true, provider: 'cashfree' });
  render(<LiveGatewayCheckout cart={cart} settings={settings} disabled={false} confirmationOnly confirmationRequest="key" />);
  expect(await screen.findByRole('button', { name: 'Open Cashfree' })).toBeTruthy();
  expect(screen.queryByText('Recovered other')).toBeNull();
});

it('loads only the matching Easebuzz recovery on the confirmation page', async () => {
  mocks.status.mockResolvedValue({ status: 'link_created', reference: 'LUV-1', provider: 'easebuzz' });
  mocks.recovery.mockResolvedValue({ requestKey: 'key', status: 'link_created', reference: 'LUV-1', cartMatches: true, provider: 'easebuzz' });
  render(<LiveGatewayCheckout cart={cart} settings={settings} disabled={false} confirmationOnly confirmationRequest="key" />);
  expect(await screen.findByText('Recovered key')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Open Easebuzz' })).toBeTruthy();
});

it('reloads recovery and unlocks new payment after an expired Cashfree checkout is released', async () => {
  mocks.recovery.mockResolvedValueOnce({ requestKey: 'key', status: 'review_required', reference: 'LUV-1', cartMatches: true, provider: 'cashfree' })
    .mockResolvedValueOnce(null);
  render(<LiveGatewayCheckout cart={cart} settings={settings} disabled={false} />);
  expect(await screen.findByText('Recovered key')).toBeTruthy();
  expect(screen.queryByRole('radio', { name: 'Razorpay' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Release Cashfree' }));
  expect(await screen.findByRole('radio', { name: 'Cashfree' })).toBeTruthy();
  expect(screen.queryByText('Recovered key')).toBeNull();
  expect(mocks.recovery).toHaveBeenCalledTimes(2);
});

it('passes sticky review actions through to Cashfree', async () => {
  render(<LiveGatewayCheckout cart={cart} settings={{ razorpay: false, cashfree: true, easebuzz: false, ccavenue: false }} disabled={false} stickyActions />);
  expect(await screen.findByText('Sticky actions')).toBeTruthy();
});

it('restores a pending Easebuzz checkout even when new Easebuzz payments are disabled', async () => {
  mocks.recovery.mockResolvedValue({ requestKey: 'key', status: 'link_created', reference: 'LUV-1', cartMatches: true, provider: 'easebuzz' });
  render(<LiveGatewayCheckout cart={cart} settings={settings} disabled={false} />);
  expect(await screen.findByRole('button', { name: 'Open Easebuzz' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Open Razorpay' })).toBeNull();
});

it('restores and routes CCAvenue checkouts without enabling new payments', async () => {
  mocks.recovery.mockResolvedValue({ requestKey: 'key', status: 'link_created', reference: 'LUV-1', cartMatches: true, provider: 'ccavenue' });
  render(<LiveGatewayCheckout cart={cart} settings={settings} disabled={false} />);
  expect(await screen.findByRole('button', { name: 'Open CCAvenue' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Open Razorpay' })).toBeNull();
});
