import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PaymentSettings from './PaymentSettings';

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), save: vi.fn(), fetchAvailability: vi.fn(), saveAvailability: vi.fn() }));
vi.mock('../../services/checkout', () => ({
  fetchLiveGatewaySettings: mocks.fetch, saveLiveGatewaySettings: mocks.save, cashfreeLiveAvailable: true,
  easebuzzLiveAvailable: true, ccavenueLiveAvailable: false,
  fetchGatewayLiveAvailability: mocks.fetchAvailability, saveGatewayLiveAvailability: mocks.saveAvailability,
  paymentGateways: ['razorpay', 'cashfree', 'easebuzz', 'payu', 'ccavenue', 'phonepe'],
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.fetch.mockResolvedValue({ razorpay: true, cashfree: false, easebuzz: false, ccavenue: false });
  mocks.save.mockResolvedValue(undefined);
  mocks.fetchAvailability.mockResolvedValue({ razorpay: true, cashfree: true, easebuzz: false, payu: false, ccavenue: false, phonepe: false });
  mocks.saveAvailability.mockResolvedValue(undefined);
});
afterEach(cleanup);

it('saves the live gateway switch without offering sandbox PayU as a live option', async () => {
  render(<PaymentSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Live payment gateways' }));
  const toggle = await screen.findByRole('checkbox', { name: 'Enable Razorpay for customer payments' });
  expect((toggle as HTMLInputElement).checked).toBe(true);
  expect(screen.getByText(/PayU: sandbox only/)).toBeTruthy();
  expect(screen.getByText(/CCAvenue: sandbox only/)).toBeTruthy();
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Enable Cashfree for customer payments' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save payment settings' }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledWith({ razorpay: false, cashfree: true, easebuzz: false, ccavenue: false }));
  expect((await screen.findByRole('status')).textContent).toContain('saved');
});

it('disables a locked live gateway and requires a separate save to enable it again', async () => {
  render(<PaymentSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Live payment gateways' }));
  const liveToggle = await screen.findByRole('checkbox', { name: 'Enable Razorpay for customer payments' }) as HTMLInputElement;
  const availability = screen.getByRole('checkbox', { name: 'Razorpay available for live payments' }) as HTMLInputElement;
  fireEvent.click(availability);
  await waitFor(() => expect(mocks.saveAvailability).toHaveBeenCalledWith('razorpay', false));
  await waitFor(() => expect(liveToggle.disabled).toBe(true));
  expect(liveToggle.checked).toBe(false);
  fireEvent.click(availability);
  await waitFor(() => expect(mocks.saveAvailability).toHaveBeenCalledWith('razorpay', true));
  await waitFor(() => expect(liveToggle.disabled).toBe(false));
  expect(liveToggle.checked).toBe(false);
  expect(mocks.save).not.toHaveBeenCalled();
});

it('does not change availability when saving the lock fails', async () => {
  mocks.saveAvailability.mockRejectedValue(new Error('Availability update failed.'));
  render(<PaymentSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Live payment gateways' }));
  const availability = await screen.findByRole('checkbox', { name: 'Razorpay available for live payments' }) as HTMLInputElement;
  fireEvent.click(availability);
  expect((await screen.findByRole('alert')).textContent).toContain('Availability update failed');
  expect(availability.checked).toBe(true);
  expect((screen.getByRole('checkbox', { name: 'Enable Razorpay for customer payments' }) as HTMLInputElement).checked).toBe(true);
});

it('requires Easebuzz to be unlocked before its live switch can be enabled', async () => {
  render(<PaymentSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Live payment gateways' }));
  const liveToggle = await screen.findByRole('checkbox', { name: 'Enable Easebuzz for customer payments' }) as HTMLInputElement;
  expect(liveToggle.disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Easebuzz available for live payments' }));
  await waitFor(() => expect(mocks.saveAvailability).toHaveBeenCalledWith('easebuzz', true));
  await waitFor(() => expect(liveToggle.disabled).toBe(false));
  expect(liveToggle.checked).toBe(false);
  fireEvent.click(liveToggle);
  fireEvent.click(screen.getByRole('button', { name: 'Save payment settings' }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledWith({ razorpay: true, cashfree: false, easebuzz: true, ccavenue: false }));
});

it('shows save errors without claiming the setting was saved', async () => {
  mocks.save.mockRejectedValue(new Error('Verified admin access is required.'));
  render(<PaymentSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Live payment gateways' }));
  await screen.findByRole('checkbox', { name: 'Enable Razorpay for customer payments' });
  fireEvent.click(screen.getByRole('button', { name: 'Save payment settings' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Verified admin access');
  expect(screen.queryByRole('status')).toBeNull();
});
