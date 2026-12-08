import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import PaymentGatewayTesting from './PaymentGatewayTesting';

vi.mock('./CartSandboxTest', () => ({ default: ({ gateway }: { gateway: string }) => <button>{gateway} sandbox test</button> }));
vi.mock('./PayUAdminTest', () => ({ default: () => <button>PayU sandbox test</button> }));
vi.mock('./CCAvenueAdminTest', () => ({ default: () => <button>CCAvenue sandbox test</button> }));
vi.mock('./PhonePeAdminTest', () => ({ default: () => <button>PhonePe sandbox test</button> }));
vi.mock('./CashfreeAdminTest', () => ({ default: () => <button>Cashfree sandbox test</button> }));
vi.mock('./EasebuzzAdminTest', () => ({ default: () => <button>Easebuzz sandbox test</button> }));
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  window.history.replaceState({}, '', '/');
});

it('groups enabled sandbox tests and always provides the admin Razorpay test', () => {
  vi.stubEnv('VITE_ENABLE_PAYU_TEST_CHECKOUT', 'true');
  vi.stubEnv('VITE_ENABLE_CCAVENUE_TEST_CHECKOUT', 'true');
  vi.stubEnv('VITE_ENABLE_PHONEPE_TEST_CHECKOUT', 'true');
  vi.stubEnv('VITE_ENABLE_CASHFREE_TEST_CHECKOUT', 'true');
  vi.stubEnv('VITE_ENABLE_RAZORPAY_TEST_CHECKOUT', 'false');
  render(<PaymentGatewayTesting />);
  const section = screen.getByRole('region', { name: 'Payment gateway testing' });
  fireEvent.click(within(section).getByRole('button', { name: 'Payment gateway testing' }));
  for (const gateway of ['Razorpay', 'PayU', 'CCAvenue', 'PhonePe', 'Cashfree']) {
    expect(within(section).getByRole('button', { name: `${gateway} sandbox test` })).toBeTruthy();
  }
});

it('opens the group after a sandbox redirect and respects provider flags', () => {
  vi.stubEnv('VITE_ENABLE_CASHFREE_TEST_CHECKOUT', 'true');
  vi.stubEnv('VITE_ENABLE_PHONEPE_TEST_CHECKOUT', 'false');
  window.history.replaceState({}, '', '/?cashfree_test_return=1#admin');
  render(<PaymentGatewayTesting />);
  expect(screen.getByRole('button', { name: 'Payment gateway testing' }).getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByRole('button', { name: 'Cashfree sandbox test' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'PhonePe sandbox test' })).toBeNull();
});

it('opens the Easebuzz test group after a sandbox redirect only when enabled', () => {
  vi.stubEnv('VITE_ENABLE_EASEBUZZ_TEST_CHECKOUT', 'true');
  window.history.replaceState({}, '', '/?easebuzz_test_return=1#admin');
  render(<PaymentGatewayTesting />);
  expect(screen.getByRole('button', { name: 'Payment gateway testing' }).getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByRole('button', { name: 'Easebuzz sandbox test' })).toBeTruthy();
});
