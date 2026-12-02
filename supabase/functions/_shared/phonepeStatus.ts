export type PhonePeOrderState = 'PENDING' | 'FAILED' | 'COMPLETED';

export function parsePhonePeStatus(
  result: Record<string, unknown>, merchantOrderId: string, amountPaise: number,
): { state: PhonePeOrderState; paymentId: string | null } {
  if (!Number.isSafeInteger(amountPaise) || amountPaise < 100
    || (result.state !== 'PENDING' && result.state !== 'FAILED' && result.state !== 'COMPLETED')
    || !/^\d+$/.test(String(result.amount)) || Number(result.amount) !== amountPaise
    || (result.merchantOrderId !== undefined && result.merchantOrderId !== merchantOrderId)
    || (result.currency !== undefined && result.currency !== 'INR')) {
    throw new Error('Invalid PhonePe status response.');
  }
  if (result.state !== 'COMPLETED') return { state: result.state, paymentId: null };
  if (!Array.isArray(result.paymentDetails)) throw new Error('PhonePe payment details are not confirmed.');
  const completed = result.paymentDetails.filter((item: unknown) => {
    if (!item || typeof item !== 'object') return false;
    const payment = item as Record<string, unknown>;
    return payment.state === 'COMPLETED';
  });
  if (completed.length !== 1) throw new Error('PhonePe payment details are not confirmed.');
  const payment = completed[0] as Record<string, unknown>;
  if (!/^\d+$/.test(String(payment.amount)) || Number(payment.amount) !== amountPaise
    || (payment.currency !== undefined && payment.currency !== 'INR')
    || typeof payment.transactionId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(payment.transactionId)) {
    throw new Error('PhonePe payment details are not confirmed.');
  }
  return { state: result.state, paymentId: payment.transactionId };
}
