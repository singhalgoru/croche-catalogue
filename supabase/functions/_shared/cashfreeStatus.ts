export type CashfreeOrderState = 'ACTIVE' | 'PAID' | 'EXPIRED' | 'TERMINATED' | 'TERMINATION_REQUESTED';

export function parseCashfreeOrder(
  order: Record<string, unknown>, orderId: string, amountPaise: number,
): CashfreeOrderState {
  if (!Number.isSafeInteger(amountPaise) || amountPaise < 100
    || order.order_id !== orderId || order.order_currency !== 'INR' || order.order_amount !== amountPaise / 100) {
    throw new Error('Cashfree order does not match the expected amount and currency.');
  }
  if (order.order_status !== 'ACTIVE' && order.order_status !== 'PAID' && order.order_status !== 'EXPIRED'
    && order.order_status !== 'TERMINATED' && order.order_status !== 'TERMINATION_REQUESTED') {
    throw new Error('Invalid Cashfree status response.');
  }
  return order.order_status;
}

export function parseCashfreeCapturedPayment(payments: unknown, orderId: string, amountPaise: number): string {
  if (!Array.isArray(payments) || !Number.isSafeInteger(amountPaise) || amountPaise < 100) {
    throw new Error('Invalid Cashfree payment details.');
  }
  const successful = payments.filter((item: unknown) =>
    item !== null && typeof item === 'object' && (item as Record<string, unknown>).payment_status === 'SUCCESS');
  if (successful.length !== 1) throw new Error('Cashfree payment details are not confirmed.');
  const payment = successful[0] as Record<string, unknown>;
  const id = payment.cf_payment_id;
  const paymentId = typeof id === 'string' ? id : typeof id === 'number' && Number.isSafeInteger(id) ? String(id) : '';
  if (!/^[0-9]{1,32}$/.test(paymentId) || payment.order_id !== orderId || payment.is_captured !== true
    || payment.order_amount !== amountPaise / 100 || payment.order_currency !== 'INR'
    || payment.payment_amount !== amountPaise / 100 || payment.payment_currency !== 'INR') {
    throw new Error('Cashfree payment details are not confirmed.');
  }
  return paymentId;
}
