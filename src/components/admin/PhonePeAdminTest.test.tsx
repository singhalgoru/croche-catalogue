import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import PhonePeAdminTest from './PhonePeAdminTest';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabaseConfig', () => ({ loadSupabase: async () => ({ functions: { invoke } }) }));
afterEach(() => { cleanup(); sessionStorage.clear(); vi.clearAllMocks(); });

it('retains the test order before creation and verifies status separately after a return', async () => {
  invoke.mockImplementation(async (_name, options) => {
    expect(sessionStorage.getItem('luvia-phonepe-sandbox-order')).toBe(options.body.merchantOrderId);
    return { data: options.body.action === 'create'
      ? { testMode: true, redirectUrl: 'https://mercury-uat.phonepe.com/transact' }
      : { testMode: true, status: 'COMPLETED', webhookVerified: true }, error: null };
  });
  const page = render(<PhonePeAdminTest />);
  fireEvent.click(screen.getByRole('button', { name: 'PhonePe sandbox test' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start PhonePe sandbox test' }));
  expect((await screen.findByRole('link', { name: 'Open PhonePe sandbox' })).getAttribute('href')).toBe('https://mercury-uat.phonepe.com/transact');
  page.unmount();
  render(<PhonePeAdminTest />);
  fireEvent.click(screen.getByRole('button', { name: 'PhonePe sandbox test' }));
  fireEvent.click(screen.getByRole('button', { name: 'Check test status' }));
  expect(await screen.findByText('PhonePe sandbox status: COMPLETED')).toBeTruthy();
  expect(screen.getByText('Verified sandbox webhook received.')).toBeTruthy();
  expect(invoke).toHaveBeenCalledTimes(2);
});

it('retains an ambiguous attempt and refuses an unsafe checkout URL', async () => {
  invoke.mockResolvedValue({ data: { testMode: true, redirectUrl: 'https://attacker.example/' }, error: null });
  render(<PhonePeAdminTest />);
  fireEvent.click(screen.getByRole('button', { name: 'PhonePe sandbox test' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start PhonePe sandbox test' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Invalid PhonePe sandbox checkout URL');
  expect(screen.getByRole('button', { name: 'Check test status' })).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Open PhonePe sandbox' })).toBeNull();
});

it('shows provider status with an older checkout function that lacks webhook tracking', async () => {
  sessionStorage.setItem('luvia-phonepe-sandbox-order', `LUVIA_TEST_${'a'.repeat(32)}`);
  invoke.mockResolvedValue({ data: { testMode: true, status: 'COMPLETED' }, error: null });
  render(<PhonePeAdminTest />);
  fireEvent.click(screen.getByRole('button', { name: 'PhonePe sandbox test' }));
  fireEvent.click(screen.getByRole('button', { name: 'Check test status' }));
  expect(await screen.findByText('PhonePe sandbox status: COMPLETED')).toBeTruthy();
  expect(screen.getByText('Sandbox webhook tracking is not available.')).toBeTruthy();
});
