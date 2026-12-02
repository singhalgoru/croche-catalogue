import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PaymentSettings from './PaymentSettings';

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), save: vi.fn() }));
vi.mock('../../services/checkout', () => ({
  fetchLiveGatewaySettings: mocks.fetch, saveLiveGatewaySettings: mocks.save, cashfreeLiveAvailable: true,
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.fetch.mockResolvedValue({ razorpay: true, cashfree: false });
  mocks.save.mockResolvedValue(undefined);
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
  await waitFor(() => expect(mocks.save).toHaveBeenCalledWith({ razorpay: false, cashfree: true }));
  expect((await screen.findByRole('status')).textContent).toContain('saved');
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
