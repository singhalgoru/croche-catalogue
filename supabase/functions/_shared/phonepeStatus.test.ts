// @vitest-environment node
import { expect, it } from 'vitest';
import { parsePhonePeStatus } from './phonepeStatus';

const expected = 'LUVIA_123';
const payment = { state: 'COMPLETED', amount: 55000, currency: 'INR', transactionId: 'OM123' };
const order = { merchantOrderId: expected, state: 'COMPLETED', amount: 55000, paymentDetails: [payment] };

it('returns the independently confirmed payment identity for an exact order amount', () => {
  expect(parsePhonePeStatus(order, expected, 55000)).toEqual({ state: 'COMPLETED', paymentId: 'OM123' });
  expect(parsePhonePeStatus({ state: 'PENDING', amount: 55000 }, expected, 55000))
    .toEqual({ state: 'PENDING', paymentId: null });
});

it('rejects mismatched payment details and ambiguous multiple successes', () => {
  for (const paymentDetails of [
    [{ ...payment, amount: 1 }],
    [{ ...payment, currency: 'USD' }],
    [{ ...payment, transactionId: '' }],
    [payment, { ...payment, transactionId: 'OM456' }],
    [],
  ]) {
    expect(() => parsePhonePeStatus({ ...order, paymentDetails }, expected, 55000)).toThrow();
  }
});

it('rejects an incorrect order identity, amount or currency', () => {
  expect(() => parsePhonePeStatus({ ...order, merchantOrderId: 'other' }, expected, 55000)).toThrow();
  expect(() => parsePhonePeStatus({ ...order, amount: 1 }, expected, 55000)).toThrow();
  expect(() => parsePhonePeStatus({ ...order, currency: 'USD' }, expected, 55000)).toThrow();
});
