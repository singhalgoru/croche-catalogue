import { expect, it } from 'vitest';
import { canOpenCheckout, type CheckoutAttemptGuard } from './checkoutGuardrails';

const ready: CheckoutAttemptGuard = {
  locked: false, disabled: false, allowNewPayments: true, checking: false, needsReview: false,
  paymentActionAllowed: true,
};

it('allows a new checkout only while availability and safety checks pass', () => {
  expect(canOpenCheckout(ready)).toBe(true);
  for (const blocked of [
    { locked: true }, { disabled: true }, { allowNewPayments: false },
    { needsReview: true }, { paymentActionAllowed: false },
  ]) expect(canOpenCheckout({ ...ready, ...blocked })).toBe(false);
});

it('blocks a permitted recovery action while status is being checked', () => {
  expect(canOpenCheckout({ ...ready, checking: true })).toBe(false);
});
