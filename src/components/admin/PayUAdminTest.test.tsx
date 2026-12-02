import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import PayUAdminTest from './PayUAdminTest';
import CartSandboxTest from './CartSandboxTest';
import { fetchCart } from '../../services/cart';

vi.mock('../../services/cart', () => ({ fetchCart: vi.fn() }));
vi.mock('../PayUTestCheckout', () => ({ default: () => <div>Sandbox checkout form</div> }));
vi.mock('../RazorpayCheckout', () => ({ default: () => <div>Razorpay sandbox checkout form</div> }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it('loads the signed-in admin cart only when opening the sandbox', async () => {
  vi.mocked(fetchCart).mockResolvedValue({
    id: 'cart-test', reference: 'CRT-TEST', status: 'active', updatedAt: '', expiresAt: '', whatsappStartedAt: null,
    items: [{ id: 'item', productId: 'p', variantId: 'v', productName: 'Test', variantName: '',
      image: '', unitPrice: 1, quantity: 1 }],
  });

  render(<PayUAdminTest />);
  expect(fetchCart).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'PayU sandbox test' }));
  expect(await screen.findByText('Sandbox checkout form')).toBeTruthy();
  expect(fetchCart).toHaveBeenCalledOnce();
});

it('offers the existing Razorpay test checkout using the admin cart', async () => {
  vi.mocked(fetchCart).mockResolvedValue({
    id: 'cart-test', reference: 'CRT-TEST', status: 'active', updatedAt: '', expiresAt: '', whatsappStartedAt: null,
    items: [{ id: 'item', productId: 'p', variantId: 'v', productName: 'Test', variantName: '',
      image: '', unitPrice: 1, quantity: 1 }],
  });
  render(<CartSandboxTest gateway="Razorpay" />);
  expect(fetchCart).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Razorpay sandbox test' }));
  expect(await screen.findByText('Razorpay sandbox checkout form')).toBeTruthy();
  expect(fetchCart).toHaveBeenCalledOnce();
});
