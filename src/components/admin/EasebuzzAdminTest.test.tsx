import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import EasebuzzAdminTest from './EasebuzzAdminTest';

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../../lib/supabaseConfig', () => ({ loadSupabase: async () => ({ functions: { invoke: mocks.invoke } }) }));
afterEach(() => { cleanup(); sessionStorage.clear(); vi.clearAllMocks(); });

it('starts an isolated sandbox attempt and checks its status', async () => {
  mocks.invoke.mockResolvedValueOnce({ data: { testMode: true, accessKey: 'access', txnid: 'EB' + 'a'.repeat(23) }, error: null })
    .mockResolvedValueOnce({ data: { testMode: true, status: 'success' }, error: null });
  render(<EasebuzzAdminTest />);
  fireEvent.click(screen.getByRole('button', { name: 'Easebuzz sandbox test' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start Easebuzz sandbox test' }));
  expect(await screen.findByRole('button', { name: 'Open Easebuzz sandbox' })).toBeTruthy();
  const id = sessionStorage.getItem('luvia-easebuzz-sandbox-order');
  expect(id).toMatch(/^EB_TEST_[0-9a-f]{23}$/);
  fireEvent.click(screen.getByRole('button', { name: 'Check test status' }));
  expect(await screen.findByText('Easebuzz sandbox status: success')).toBeTruthy();
  expect(mocks.invoke).toHaveBeenLastCalledWith('easebuzz-test-checkout', { body: { action: 'status', orderId: id } });
});
