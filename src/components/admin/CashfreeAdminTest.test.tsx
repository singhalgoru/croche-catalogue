import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import CashfreeAdminTest from './CashfreeAdminTest';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabaseConfig', () => ({ loadSupabase: async () => ({ functions: { invoke } }) }));
afterEach(() => { cleanup(); sessionStorage.clear(); vi.clearAllMocks(); delete window.Cashfree; });

it('opens only sandbox checkout and checks the saved order separately after return', async () => {
  const checkout = vi.fn().mockResolvedValue(undefined);
  window.Cashfree = vi.fn().mockReturnValue({ checkout });
  invoke.mockImplementation(async (_name, options) => {
    expect(sessionStorage.getItem('luvia-cashfree-sandbox-order')).toBe(options.body.orderId);
    return { data: options.body.action === 'create'
      ? { testMode: true, paymentSessionId: 'session_test_123' }
      : { testMode: true, status: 'PAID', webhookVerified: false }, error: null };
  });
  const page = render(<CashfreeAdminTest />);
  fireEvent.click(screen.getByRole('button', { name: 'Cashfree sandbox test' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start Cashfree sandbox test' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open Cashfree sandbox' }));
  await waitFor(() => expect(checkout).toHaveBeenCalledWith({ paymentSessionId: 'session_test_123', redirectTarget: '_self' }));
  expect(window.Cashfree).toHaveBeenCalledWith({ mode: 'sandbox' });
  page.unmount();
  render(<CashfreeAdminTest />);
  fireEvent.click(screen.getByRole('button', { name: 'Cashfree sandbox test' }));
  fireEvent.click(screen.getByRole('button', { name: 'Check test status' }));
  expect(await screen.findByText('Cashfree sandbox status: PAID')).toBeTruthy();
  expect(screen.getByText('No verified sandbox webhook received yet.')).toBeTruthy();
});

it('retains the order after an ambiguous error and does not expose a checkout button', async () => {
  invoke.mockResolvedValue({ data: null, error: { message: 'failure' } });
  render(<CashfreeAdminTest />);
  fireEvent.click(screen.getByRole('button', { name: 'Cashfree sandbox test' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start Cashfree sandbox test' }));
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Check test status' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Open Cashfree sandbox' })).toBeNull();
});

it('shows provider status with an older checkout function that lacks webhook tracking', async () => {
  sessionStorage.setItem('luvia-cashfree-sandbox-order', `CF_TEST_${'a'.repeat(32)}`);
  invoke.mockResolvedValue({ data: { testMode: true, status: 'PAID' }, error: null });
  render(<CashfreeAdminTest />);
  fireEvent.click(screen.getByRole('button', { name: 'Cashfree sandbox test' }));
  fireEvent.click(screen.getByRole('button', { name: 'Check test status' }));
  expect(await screen.findByText('Cashfree sandbox status: PAID')).toBeTruthy();
  expect(screen.getByText('Sandbox webhook tracking is not available.')).toBeTruthy();
});
