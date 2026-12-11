import { useEffect, useRef, useState } from 'react';
import type { Cart } from '../types/cart';
import { checkCCAvenueLiveCheckout, createCCAvenueLiveCheckout, fetchLiveGatewaySettings,
  type LiveCheckoutRecoveryStatus } from '../services/checkout';
import { trackVerifiedPurchase } from '../services/purchaseAnalytics';
import { calculateEstimatedDeliveryDate, renderGoogleCustomerReviewsOptIn } from '../services/googleCustomerReviews';
import { getCheckoutSupportWhatsAppLink } from '../utils/whatsapp';
import { canOpenCheckout } from '../services/checkoutGuardrails';

interface Props {
  cart: Cart;
  disabled: boolean;
  allowNewPayments: boolean;
  recovery: LiveCheckoutRecoveryStatus | null;
  confirmationRequest?: string;
  confirmationOnly?: boolean;
  stickyActions?: boolean;
  onAttempt: () => void;
  onConfirmed?: (requestId: string | undefined, purchasedCart: Cart) => void;
  onReleased?: () => void;
  onReturnToCart?: () => void;
}

export default function CCAvenueCheckout({ cart, disabled, allowNewPayments, recovery, confirmationRequest,
  confirmationOnly = false, stickyActions = false, onAttempt, onConfirmed, onReleased, onReturnToCart }: Props) {
  const [requestKey, setRequestKey] = useState(confirmationRequest ?? recovery?.requestKey ?? '');
  const [reference, setReference] = useState(recovery?.reference ?? '');
  const [status, setStatus] = useState(recovery?.status ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [checkAttempt, setCheckAttempt] = useState(0);
  const checking = Boolean(requestKey && !status && !error);
  const locked = useRef(false);
  const released = useRef(false);
  const notified = useRef(false);
  const purchaseCart = useRef(cart);
  const confirmedCallback = useRef(onConfirmed);
  useEffect(() => { confirmedCallback.current = onConfirmed; }, [onConfirmed]);

  useEffect(() => {
    if (!requestKey || status === 'paid' || status === 'cancelled' || busy) return;
    let active = true;
    let inFlight = false;
    const check = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const result = await checkCCAvenueLiveCheckout(cart.id, requestKey);
        if (!active) return;
        setReference(result.reference);
        setStatus(result.status);
        setError('');
      } catch (failure) {
        if (active) setError(failure instanceof Error ? failure.message : 'Unable to confirm payment. Contact Luvia before paying again.');
      } finally {
        inFlight = false;
      }
    };
    void check();
    const timer = window.setInterval(() => { void check(); }, 10000);
    return () => { active = false; window.clearInterval(timer); };
  }, [cart.id, requestKey, status, checkAttempt, busy]);

  useEffect(() => {
    if (status !== 'cancelled' || confirmationOnly || released.current) return;
    released.current = true;
    onReleased?.();
    setRequestKey('');
    setReference('');
    setStatus('');
  }, [status, confirmationOnly, onReleased]);

  useEffect(() => {
    if (status !== 'paid' || !requestKey || notified.current) return;
    notified.current = true;
    void trackVerifiedPurchase(requestKey);
    confirmedCallback.current?.(requestKey, purchaseCart.current);
    const email = purchaseCart.current.deliveryDetails?.email?.trim();
    if (email && reference) renderGoogleCustomerReviewsOptIn({
      orderId: reference, email, deliveryCountry: 'IN',
      estimatedDeliveryDate: calculateEstimatedDeliveryDate(
        purchaseCart.current.deliveryEstimate?.maxDays ? Math.max(5, purchaseCart.current.deliveryEstimate.maxDays) : 9,
      ),
      optInStyle: 'CENTER_DIALOG',
    });
  }, [status, requestKey, reference]);

  const start = async () => {
    if (!canOpenCheckout({ locked: locked.current, disabled, allowNewPayments, checking, needsReview: Boolean(error),
      paymentActionAllowed: !requestKey && !confirmationOnly })) return;
    locked.current = true;
    released.current = false;
    setBusy(true);
    setError('');
    onAttempt();
    purchaseCart.current = cart;
    const key = crypto.randomUUID();
    setRequestKey(key);
    try {
      const session = await createCCAvenueLiveCheckout(cart.id, key);
      setReference(session.reference);
      setStatus('link_created');
      if (!(await fetchLiveGatewaySettings()).ccavenue) {
        throw new Error('Online payments are temporarily unavailable. Contact Luvia before paying again.');
      }
      const form = document.createElement('form');
      form.method = 'POST';
      form.action = session.url;
      form.acceptCharset = 'UTF-8';
      for (const [name, value] of Object.entries(session.fields)) {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = name;
        input.value = value;
        form.appendChild(input);
      }
      document.body.appendChild(form);
      form.submit();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to open payment. Contact Luvia before paying again.');
    } finally {
      locked.current = false;
      setBusy(false);
      setCheckAttempt(value => value + 1);
    }
  };
  return <section aria-label="Secure online checkout" className="mt-3 rounded-xl border border-cocoa/20 p-3">
    {status === 'paid' ? <div>
      <h3 className="font-heading text-xl font-bold text-green-800">Thank you! Your order is confirmed.</h3>
      <p className="mt-2 text-sm text-green-900">Payment received. Order {reference}. Do not pay again.</p>
      <p className="mt-2 text-sm text-cocoa">Your order confirmation is sent separately by email. Please check your inbox and Spam folder.</p>
    </div> : <>
      <p className="text-xs text-cocoa/70">Pay securely online. Your order is confirmed only after payment verification.</p>
      {busy && <p role="status" className="mt-2 text-sm">Opening secure payment…</p>}
      {requestKey && !busy && <p role="status" className="mt-2 text-sm">
        {reference && `Order ${reference}. `}
        {status === 'cancelled' && !error
          ? 'CCAvenue confirmed this checkout closed without payment.'
          : 'Payment is not confirmed. If money was debited, contact Luvia before paying again.'}
      </p>}
      {checking && <p className="mt-2 text-xs">Checking payment status…</p>}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {confirmationOnly && status === 'cancelled' && !error && onReturnToCart && <button type="button"
        className="mt-3 min-h-11 w-full rounded-full bg-cocoa px-3 py-2 text-sm font-semibold text-white"
        onClick={onReturnToCart}>Return to cart to try again</button>}
      {(requestKey || error || !allowNewPayments) && <a href={getCheckoutSupportWhatsAppLink(cart, reference || undefined)}
        target="_blank" rel="noopener noreferrer"
        className="mt-3 inline-flex min-h-11 items-center rounded-full bg-green-800 px-4 py-2 text-sm font-semibold text-white">Get payment help on WhatsApp</a>}
      {allowNewPayments && !requestKey && !confirmationOnly && <div className={stickyActions ? 'checkout-step-actions' : undefined}>
        <button type="button" disabled={busy || disabled || checking || Boolean(error)} onClick={() => void start()}
          className="mt-3 min-h-11 w-full rounded-full bg-cocoa px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? 'Payment in progress…' : 'Proceed to payment'}
        </button>
      </div>}
      {error && requestKey && <button type="button" className="mt-2 min-h-11 underline" onClick={() => {
        setError('');
        setStatus('');
        setCheckAttempt(value => value + 1);
      }}>Retry payment status check</button>}
    </>}
  </section>;
}
