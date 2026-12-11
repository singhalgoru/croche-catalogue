import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PaymentSettings from './PaymentSettings';

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), save: vi.fn(), fetchAvailability: vi.fn(), saveAvailability: vi.fn() }));
vi.mock('../../services/checkout', () => ({
  fetchLiveGatewaySettings: mocks.fetch,
  saveLiveGatewaySettings: mocks.save,
  ccavenueLiveAvailable: true,
  cashfreeLiveAvailable: false,
  easebuzzLiveAvailable: false,
  fetchGatewayLiveAvailability: mocks.fetchAvailability,
  saveGatewayLiveAvailability: mocks.saveAvailability,
  paymentGateways: ['razorpay', 'cashfree', 'easebuzz', 'payu', 'ccavenue', 'phonepe'],
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.fetch.mockResolvedValue({ razorpay: false, cashfree: false, easebuzz: false, ccavenue: false });
  mocks.save.mockResolvedValue(undefined);
  mocks.fetchAvailability.mockResolvedValue({
    razorpay: false, cashfree: false, easebuzz: false, payu: false, ccavenue: false, phonepe: false,
  });
  mocks.saveAvailability.mockResolvedValue(undefined);
});
afterEach(cleanup);

it('requires CCAvenue availability to be unlocked separately before enabling live checkout', async () => {
  render(<PaymentSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Live payment gateways' }));
  const enabled = await screen.findByRole('checkbox', { name: 'Enable CCAvenue for customer payments' }) as HTMLInputElement;
  expect(enabled.checked).toBe(false);
  expect(enabled.disabled).toBe(true);

  fireEvent.click(screen.getByRole('checkbox', { name: 'CCAvenue available for live payments' }));
  await waitFor(() => expect(mocks.saveAvailability).toHaveBeenCalledWith('ccavenue', true));
  await waitFor(() => expect(enabled.disabled).toBe(false));
  expect(enabled.checked).toBe(false);

  fireEvent.click(enabled);
  fireEvent.click(screen.getByRole('button', { name: 'Save payment settings' }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledWith({
    razorpay: false, cashfree: false, easebuzz: false, ccavenue: true,
  }));
});
