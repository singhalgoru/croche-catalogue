export interface CheckoutAttemptGuard {
  locked: boolean;
  disabled: boolean;
  allowNewPayments: boolean;
  checking: boolean;
  needsReview: boolean;
  paymentActionAllowed: boolean;
}

// Provider-specific recovery rules must also be enforced by the server.
export function canOpenCheckout(guard: CheckoutAttemptGuard): boolean {
  return !guard.locked && !guard.disabled && guard.allowNewPayments && !guard.checking
    && !guard.needsReview && guard.paymentActionAllowed;
}
