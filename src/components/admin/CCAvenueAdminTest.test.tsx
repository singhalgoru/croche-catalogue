import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import CCAvenueAdminTest from './CCAvenueAdminTest';

const mocks = vi.hoisted(() => ({ cart: vi.fn(), create: vi.fn(), recover: vi.fn() }));
vi.mock('../../services/cart', () => ({ fetchCart: mocks.cart }));
vi.mock('../../services/checkout', () => ({ createCCAvenueTestCheckout: mocks.create, recoverCCAvenueTestCheckout: mocks.recover }));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.restoreAllMocks(); });

it('submits only the server-created form to the sandbox', async () => {
  mocks.cart.mockResolvedValue({ id: 'cart', items: [{ id: 'item' }] });
  mocks.recover.mockResolvedValue(null);
  mocks.create.mockResolvedValue({ reference: 'TEST-1', transactionId: 'T' + 'a'.repeat(32),
    fields: { encRequest: 'ciphertext', access_code: 'test-access' } });
  const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
    expect(this.action).toBe('https://test.ccavenue.com/transaction/transaction.do?command=initiateTransaction');
    expect(new FormData(this).get('encRequest')).toBe('ciphertext');
  });
  render(<CCAvenueAdminTest />);
  fireEvent.click(screen.getByRole('button', { name: 'CCAvenue sandbox test' }));
  await screen.findByRole('button', { name: 'Try CCAvenue test checkout' });
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Buyer' } });
  fireEvent.change(screen.getByLabelText('Indian mobile number'), { target: { value: '9876543210' } });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'buyer@example.test' } });
  fireEvent.click(screen.getByRole('button', { name: 'Try CCAvenue test checkout' }));
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
});

it('recovers the prior test without claiming the return was verified', async () => {
  mocks.cart.mockResolvedValue({ id: 'cart', items: [{ id: 'item' }] });
  mocks.recover.mockResolvedValue({ requestKey: 'saved', reference: 'TEST-1', transactionId: 'T' + 'a'.repeat(32), responseStatus: 'Success' });
  render(<CCAvenueAdminTest />);
  fireEvent.click(screen.getByRole('button', { name: 'CCAvenue sandbox test' }));
  expect(await screen.findByText(/Return to the site does not confirm the result/)).toBeTruthy();
  expect(screen.getByText('Gateway response: Success (unverified).')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Try CCAvenue test checkout' })).toBeNull();
});
