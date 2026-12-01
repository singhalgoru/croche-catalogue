import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import PayUTestCheckout from './PayUTestCheckout';
import type { Cart } from '../types/cart';

const mocks = vi.hoisted(() => ({ create: vi.fn(), recover: vi.fn(), verify: vi.fn() }));
vi.mock('../services/checkout', () => ({
  createPayUTestCheckout: mocks.create, recoverPayUTestCheckout: mocks.recover, verifyPayUTestCheckout: mocks.verify,
}));
const cart: Cart = { id: 'cart-test', reference: 'CRT-TEST', status: 'active', updatedAt: '', expiresAt: '', whatsappStartedAt: null, items: [] };
beforeEach(() => { vi.clearAllMocks(); mocks.recover.mockResolvedValue(null); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('posts a server-created checkout only to the PayU sandbox', async () => {
  mocks.create.mockResolvedValue({ reference: 'TEST-1', fields: { txnid: 'T123', hash: 'example' } });
  const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
    expect(this.action).toBe('https://test.payu.in/_payment');
    expect(new FormData(this).get('txnid')).toBe('T123');
  });
  render(<PayUTestCheckout cart={cart} disabled={false} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Try PayU test checkout' }).hasAttribute('disabled')).toBe(false));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Buyer' } });
  fireEvent.change(screen.getByLabelText('Indian mobile number'), { target: { value: '9876543210' } });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'buyer@example.test' } });
  fireEvent.click(screen.getByRole('button', { name: 'Try PayU test checkout' }));
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ cartId: cart.id, customerPhone: '9876543210' }));
});

it('recovers an earlier test and does not claim success when verification fails', async () => {
  mocks.recover.mockResolvedValue({ requestKey: 'saved', reference: 'TEST-1', verified: false });
  mocks.verify.mockRejectedValueOnce(new Error('Test payment is not confirmed.'));
  render(<PayUTestCheckout cart={cart} disabled={false} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Verify PayU test payment' }));
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('not confirmed'));
  expect(mocks.verify).toHaveBeenCalledWith(cart.id, 'saved');
  expect(screen.queryByText(/Test payment verified/)).toBeNull();
  mocks.verify.mockResolvedValueOnce('TEST-1');
  fireEvent.click(screen.getByRole('button', { name: 'Verify PayU test payment' }));
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Test payment verified'));
});
