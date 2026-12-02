import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import PaymentGateways from './PaymentGateways';

vi.mock('./PaymentSettings', () => ({ default: () => <button>Live payment gateways</button> }));
vi.mock('./CartSandboxTest', () => ({ default: () => <button>Razorpay sandbox test</button> }));
vi.mock('./PayUAdminTest', () => ({ default: () => null }));
vi.mock('./CCAvenueAdminTest', () => ({ default: () => null }));
vi.mock('./PhonePeAdminTest', () => ({ default: () => null }));
vi.mock('./CashfreeAdminTest', () => ({ default: () => <button>Cashfree sandbox test</button> }));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  window.history.replaceState({}, '', '/');
});

it('groups live controls and sandbox testing under one expandable section', () => {
  render(<PaymentGateways />);
  const section = screen.getByRole('region', { name: 'Payment gateways' });
  const toggle = within(section).getByRole('button', { name: 'Payment gateways' });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(toggle);
  expect(within(section).getByRole('button', { name: 'Live payment gateways' })).toBeTruthy();
  fireEvent.click(within(section).getByRole('button', { name: 'Payment gateway testing' }));
  expect(within(section).getByRole('button', { name: 'Razorpay sandbox test' })).toBeTruthy();
});

it('opens both levels after a sandbox redirect', () => {
  vi.stubEnv('VITE_ENABLE_CASHFREE_TEST_CHECKOUT', 'true');
  window.history.replaceState({}, '', '/?cashfree_test_return=1#admin');
  render(<PaymentGateways />);
  expect(screen.getByRole('button', { name: 'Payment gateways' }).getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByRole('button', { name: 'Payment gateway testing' }).getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByRole('button', { name: 'Cashfree sandbox test' })).toBeTruthy();
});
