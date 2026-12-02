// @vitest-environment node
import { expect, it } from 'vitest';
import { parseCashfreeCapturedPayment, parseCashfreeOrder } from './cashfreeStatus';

const orderId = 'LUVIA_123';
const order = { order_id: orderId, order_amount: 550.25, order_currency: 'INR', order_status: 'PAID' };
const payment = { order_id: orderId, order_amount: 550.25, order_currency: 'INR', payment_amount: 550.25,
  payment_currency: 'INR', payment_status: 'SUCCESS', is_captured: true, cf_payment_id: '4128924251' };

it('verifies a paid order and its one captured payment independently', () => {
  expect(parseCashfreeOrder(order, orderId, 55025)).toBe('PAID');
  expect(parseCashfreeCapturedPayment([{ payment_status: 'FAILED' }, payment], orderId, 55025)).toBe('4128924251');
});

it('rejects mismatched orders and uncaptured, incorrect or duplicate payments', () => {
  expect(() => parseCashfreeOrder({ ...order, order_amount: 1 }, orderId, 55025)).toThrow();
  for (const payments of [
    [{ ...payment, is_captured: false }],
    [{ ...payment, payment_amount: 1 }],
    [{ ...payment, order_id: 'other' }],
    [{ ...payment, payment_currency: 'USD' }],
    [payment, { ...payment, cf_payment_id: '123' }],
    [],
  ]) {
    expect(() => parseCashfreeCapturedPayment(payments, orderId, 55025)).toThrow();
  }
});
