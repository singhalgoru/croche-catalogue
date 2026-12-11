import { useEffect, useRef, useState } from 'react';
import type { Cart } from '../types/cart';
import { checkEasebuzzLiveCheckout, createEasebuzzLiveCheckout, fetchLiveGatewaySettings,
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
}

export default function EasebuzzCheckout({ cart, disabled, allowNewPayments, recovery, confirmationRequest,
  confirmationOnly = false, stickyActions = false, onAttempt, onConfirmed }: Props) {
  const [requestKey, setRequestKey] = useState(confirmationRequest ?? recovery?.requestKey ?? '');
  const [reference, setReference] = useState(recovery?.reference ?? '');
  const [status, setStatus] = useState(recovery?.status ?? '');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [resumable, setResumable] = useState(false);
  const [error, setError] = useState('');
  const [checkAttempt, setCheckAttempt] = useState(0);
  const locked = useRef(false);
  const notified = useRef(false);
  const purchaseCart = useRef(cart);
  const confirmedCallback = useRef(onConfirmed);
  useEffect(() => { confirmedCallback.current = onConfirmed; }, [onConfirmed]);

  useEffect(() => {
    if (!requestKey || status === 'paid' || busy) return;
    let active = true;
    let inFlight = false;
    const check = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const result = await checkEasebuzzLiveCheckout(cart.id, requestKey);
        if (!active) return;
        setReference(result.reference);
        setStatus(result.status);
        setResumable(result.resumable);
        setError('');
      } catch (failure) {
        if (active) {
          setResumable(false);
          setError(failure instanceof Error ? failure.message : 'Unable to confirm payment. Contact Luvia before paying again.');
        }
      } finally {
        inFlight = false;
        if (active) setChecking(false);
      }
    };
    setChecking(true);
    void check();
    const timer = window.setInterval(() => { void check(); }, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [cart.id, requestKey, status, checkAttempt, busy]);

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

  const canResume = Boolean(requestKey && status === 'link_created' && resumable
    && recovery?.requestKey === requestKey && recovery.cartMatches === true);
  const start = async () => {
    if (!canOpenCheckout({ locked: locked.current, disabled, allowNewPayments, checking, needsReview: Boolean(error),
      paymentActionAllowed: (!requestKey && !confirmationOnly) || canResume })) return;
    locked.current = true;
    setBusy(true);
    setError('');
    onAttempt();
    purchaseCart.current = cart;
    const previousKey = canResume ? requestKey : undefined;
    const key = crypto.randomUUID();
    setRequestKey(key);
    setResumable(false);
    try {
      const session = await createEasebuzzLiveCheckout(cart.id, key, previousKey);
      setReference(session.reference);
      setStatus('link_created');
      if (!(await fetchLiveGatewaySettings()).easebuzz) {
        throw new Error('Online payments are temporarily unavailable. Contact Luvia before paying again.');
      }
      window.location.assign(`https://pay.easebuzz.in/pay/${encodeURIComponent(session.accessKey)}`);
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
      {requestKey && <p role="status" className="mt-2 text-sm">
        {reference && `Order ${reference}. `}Payment is not confirmed. If money was debited, contact Luvia before paying again.
      </p>}
      {checking && <p className="mt-2 text-xs">Checking payment status…</p>}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {(requestKey || error || !allowNewPayments) && <a href={getCheckoutSupportWhatsAppLink(cart, reference || undefined)}
        target="_blank" rel="noopener noreferrer"
        className="mt-3 inline-flex min-h-11 items-center rounded-full bg-green-800 px-4 py-2 text-sm font-semibold text-white">Get payment help on WhatsApp</a>}
      {allowNewPayments && ((!requestKey && !confirmationOnly) || canResume) && <div className={stickyActions ? 'checkout-step-actions' : undefined}>
        <button type="button" disabled={busy || disabled || checking || Boolean(error)} onClick={() => void start()}
          className="mt-3 min-h-11 w-full rounded-full bg-cocoa px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? 'Payment in progress…' : canResume ? 'Resume secure payment' : 'Proceed to payment'}
        </button>
      </div>}
      {error && requestKey && <button type="button" className="mt-2 min-h-11 underline" onClick={() => setCheckAttempt(value => value + 1)}>Retry payment status check</button>}
    </>}
  </section>;
}
