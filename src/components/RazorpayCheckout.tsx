import { useEffect, useRef, useState } from 'react';
import type { Cart } from '../types/cart';
import { createCheckoutOrder, loadRazorpay, verifyCheckoutPayment, readCheckoutRecovery, saveCheckoutRecovery, fetchLiveCheckoutStatus, fetchLiveCheckoutRecovery, fetchLiveCheckoutEnabled } from '../services/checkout';
import type { PaymentResponse } from '../services/checkout';
import { formatINR } from '../utils/currency';
import { trackCartStep, trackEvent } from '../services/analytics';
import { trackVerifiedPurchase } from '../services/purchaseAnalytics';
import { calculateEstimatedDeliveryDate, renderGoogleCustomerReviewsOptIn } from '../services/googleCustomerReviews';
import { getCheckoutSupportWhatsAppLink, getConfirmedOrderWhatsAppLink } from '../utils/whatsapp';
import { canOpenCheckout } from '../services/checkoutGuardrails';

interface Props { cart: Cart; disabled: boolean; live?: boolean; onConfirmed?: (requestId: string | undefined, purchasedCart: Cart) => void; onAttempt?: () => void; confirmationOnly?: boolean; confirmationRequest?: string; stickyActions?: boolean; allowNewPayments?: boolean }

export default function RazorpayCheckout({ cart, disabled, live = false, onConfirmed, onAttempt, confirmationOnly = false, confirmationRequest, stickyActions = false, allowNewPayments = true }: Props) {
  const fingerprintForCart = () => JSON.stringify([cart.id, cart.items.map(item => [item.variantId, item.quantity, item.unitPrice]),
    cart.deliveryPinCode, cart.deliveryEstimate, cart.deliveryDetails, cart.welcomeCouponCode,
    cart.deliveryDetails?.name.trim() ?? '', cart.deliveryDetails?.phone ?? '']);
  const cartFingerprint = fingerprintForCart();
  const [recovery] = useState(() => {
    try {
      if (live && confirmationOnly && confirmationRequest) {
        return { request: { fingerprint: '', key: confirmationRequest }, pending: null, verified: false, error: false };
      }
      const saved = readCheckoutRecovery(cart.id, live);
      if (live && !confirmationOnly && saved.verified && saved.request?.fingerprint !== cartFingerprint) {
        return { request: null, pending: null, verified: false, error: false };
      }
      return { ...saved, verified: confirmationOnly ? false : saved.verified, error: false };
    }
    catch (error) {
      console.error('Unable to restore checkout:', error);
      return { request: null, pending: null, verified: false, error: true };
    }
  });
  const [name, setName] = useState(cart.deliveryDetails?.name ?? '');
  const [phone, setPhone] = useState(cart.deliveryDetails?.phone ?? '');
  const [busy, setBusy] = useState(false);
  const [syncingRecovery, setSyncingRecovery] = useState(live && !confirmationOnly && !recovery.error
    && !recovery.pending && !recovery.verified);
  const [syncError, setSyncError] = useState(false);
  const [syncAttempt, setSyncAttempt] = useState(0);
  const [message, setMessage] = useState(recovery.error
    ? 'Unable to restore checkout. Contact Luvia before paying again.'
    : recovery.verified ? live ? 'Your order is confirmed. Signed-in customers can view it in My orders. Do not pay again.' : 'Test payment already verified. No real order was placed.'
    : recovery.pending ? 'Payment needs verification. Retry verification; do not pay again.'
    : confirmationOnly ? recovery.request ? 'Checking your saved order. Do not pay again.'
      : 'No saved payment was found in this browser. If you paid, contact Luvia or check My orders if signed in. Do not pay again.' : '');
  const [pending, setPending] = useState<PaymentResponse | null>(recovery.pending);
  const [verified, setVerified] = useState(recovery.verified);
  const [interruption, setInterruption] = useState<'closed' | 'failed' | 'blocked' | 'issue' | 'unavailable' | null>(null);
  const [checkoutReference, setCheckoutReference] = useState<string | undefined>();
  const [paymentWindowOpen, setPaymentWindowOpen] = useState(false);
  const recoveryPanel = useRef<HTMLDivElement>(null);
  const paymentFailed = useRef(false);
  const purchaseCart = useRef(cart);
  const confirmedCallback = useRef(onConfirmed);
  useEffect(() => { confirmedCallback.current = onConfirmed; }, [onConfirmed]);
  const locked = useRef(false);
  const paid = useRef(Boolean(recovery.pending || recovery.verified));
  const request = useRef<{ fingerprint: string; key: string; previousRequestKey?: string } | null>(recovery.request);
  const [statusRequest, setStatusRequest] = useState(recovery.request?.key ?? null);
  const [confirmedOrderId, setConfirmedOrderId] = useState<string | null>(null);
  const optInTriggered = useRef(false);
  useEffect(() => {
    if (!live || confirmationOnly || recovery.error || recovery.pending || recovery.verified) {
      setSyncingRecovery(false);
      return;
    }
    setSyncingRecovery(true);
    setSyncError(false);
    let current = true;
    const sync = async () => {
      try {
        const latest = await fetchLiveCheckoutRecovery(cart.id);
        if (!current || paid.current || locked.current) return;
        if (!latest) { setMessage(''); return; }
        if (latest.provider !== 'razorpay') {
          setCheckoutReference(latest.reference);
          setInterruption('blocked');
          setMessage(`Checkout ${latest.reference} needs verification with its original payment provider. Contact Luvia before paying again.`);
          return;
        }
        setCheckoutReference(latest.reference);
        if (request.current?.key !== latest.requestKey) {
          request.current = { fingerprint: latest.cartMatches ? cartFingerprint : '', key: latest.requestKey };
        }
        setStatusRequest(latest.requestKey);
        try {
          saveCheckoutRecovery(cart.id, {
            request: request.current, pending: null, verified: latest.status === 'paid',
          }, true);
        } catch (error) {
          console.error('Unable to save synced checkout recovery:', error);
        }
        if (latest.status === 'paid') {
          paid.current = true;
          locked.current = false;
          setConfirmedOrderId(latest.reference);
          setVerified(true);
          setPending(null);
          setInterruption(null);
          setMessage(`Order confirmed — ${latest.reference}. Payment received. Save this reference; signed-in customers can view it in My orders.`);
          return;
        }
        if (latest.status === 'review_required') {
          setInterruption('blocked');
          setMessage(`Checkout ${latest.reference} needs verification. Contact Luvia before paying again.`);
          return;
        }
        setInterruption('closed');
        setMessage(allowNewPayments
          ? `This cart has a pending payment (${latest.reference}). Resume it here or contact Luvia before paying again.`
          : `This cart has an unconfirmed payment (${latest.reference}). Contact Luvia before paying again.`);
      } catch (error) {
        if (current) {
          console.error('Unable to sync live checkout:', error);
          setSyncError(true);
          setMessage(error instanceof Error ? error.message : 'Unable to check your earlier payment. Please retry before paying.');
        }
      } finally {
        if (current) setSyncingRecovery(false);
      }
    };
    void sync();
    return () => { current = false; };
  }, [cart.id, cartFingerprint, confirmationOnly, live, recovery.error, recovery.pending, recovery.verified, syncAttempt, allowNewPayments]);
  useEffect(() => {
    if (live && verified) {
      if (statusRequest) void trackVerifiedPurchase(statusRequest);
      confirmedCallback.current?.(statusRequest ?? undefined, purchaseCart.current);
      const email = purchaseCart.current.deliveryDetails?.email?.trim();
      const orderId = confirmedOrderId ?? statusRequest ?? cart.reference;
      if (email && orderId && !optInTriggered.current) {
        optInTriggered.current = true;
        renderGoogleCustomerReviewsOptIn({
          orderId,
          email,
          deliveryCountry: 'IN',
          estimatedDeliveryDate: calculateEstimatedDeliveryDate(
            purchaseCart.current.deliveryEstimate?.maxDays ? Math.max(5, purchaseCart.current.deliveryEstimate.maxDays) : 9,
          ),
          optInStyle: 'CENTER_DIALOG',
        });
      }
    }
  }, [live, verified, statusRequest, confirmedOrderId, cart.reference]);
  useEffect(() => {
    if (!live || !statusRequest || verified) return;
    let current = true;
    const check = async () => {
      try {
        const result = await fetchLiveCheckoutStatus(statusRequest);
        if (!current) return;
        if (result?.status !== 'paid') {
          if (confirmationOnly) setMessage(result
            ? `Payment is not confirmed for ${result.reference}. If money was debited, contact Luvia. Do not pay again.`
            : 'No accessible order was found for this checkout. Contact Luvia if you paid. Do not pay again.');
          return;
        }
        paid.current = true; locked.current = false;
        setPaymentWindowOpen(false);
        if (!confirmationRequest) saveCheckoutRecovery(cart.id, { request: request.current, pending: null, verified: true }, true);
        setConfirmedOrderId(result.reference);
        setVerified(true); setPending(null); setBusy(false);
        setMessage(`Order confirmed — ${result.reference}. Payment received. Save this reference; signed-in customers can view it in My orders.`);
      } catch (failure) {
        if (current) setMessage(failure instanceof Error ? failure.message : 'Unable to confirm order status. Do not pay again.');
      }
    };
    void check();
    const timer = window.setInterval(() => { void check(); }, 5000);
    return () => { current = false; window.clearInterval(timer); };
  }, [live, statusRequest, verified, cart.id, confirmationRequest, confirmationOnly]);

  const verify = async (payment: PaymentResponse) => {
    paid.current = true;
    setPaymentWindowOpen(false);
    setInterruption(null);
    setMessage('Checking your payment. Please wait; do not pay again.');
    setPending(payment);
    setBusy(true);
    try { saveCheckoutRecovery(cart.id, { request: request.current, pending: payment, verified: false }, live); }
    catch (error) { console.error('Unable to save payment recovery; keep checkout open:', error); }
    try {
      const id = live ? await verifyCheckoutPayment(payment, true) : await verifyCheckoutPayment(payment);
      if (live) setConfirmedOrderId(id);
      setVerified(true);
      setPending(null);
      try { saveCheckoutRecovery(cart.id, { request: request.current, pending: null, verified: true }, live); }
      catch (error) { console.error('Unable to save verified checkout recovery:', error); }
      setMessage(live ? `Order confirmed — ${id}. Payment received. Save this reference; signed-in customers can view the order in My orders.`
        : `Test payment verified (${id}). No real money was charged and no order was placed. Your cart is unchanged.`);
    } catch (error) {
      if (live) trackEvent('payment_verification_pending', { payment_type: 'Razorpay' });
      setMessage(error instanceof Error ? error.message : 'Verification failed. Retry verification; do not pay again.');
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };
  const start = async () => {
    if (!canOpenCheckout({ locked: locked.current, disabled, allowNewPayments, checking: syncingRecovery,
      needsReview: paid.current || recovery.error || syncError,
      paymentActionAllowed: !confirmationOnly && interruption !== 'blocked' && interruption !== 'unavailable' })) return;
    locked.current = true;
    if (live) onAttempt?.();
    purchaseCart.current = cart;
    setBusy(true);
    setMessage('');
    setInterruption(null);
    paymentFailed.current = false;
    let openingPaymentWindow = true;
    try {
      if (live && !await fetchLiveCheckoutEnabled()) throw new Error('Online payments are not enabled yet.');
      const Constructor = await loadRazorpay();
      openingPaymentWindow = false;
      const fingerprint = live ? cartFingerprint : JSON.stringify([cart.id, cart.items.map(item => [item.variantId, item.quantity, item.unitPrice]),
        cart.deliveryPinCode, cart.deliveryEstimate, cart.deliveryDetails, cart.welcomeCouponCode, name.trim(), phone]);
      if (live && request.current) {
        const existing = await fetchLiveCheckoutStatus(request.current.key);
        const needsReplacement = request.current.fingerprint !== fingerprint || existing?.status === 'expired';
        if (needsReplacement && existing && !['link_created','cancelled','expired'].includes(existing.status)) {
          throw new Error(`Checkout ${existing.reference} needs verification. Contact Luvia before another payment.`);
        }
        if (needsReplacement && existing) {
          request.current = { fingerprint, key: crypto.randomUUID(), previousRequestKey: request.current.key };
        } else if (request.current.previousRequestKey) {
          request.current = { ...request.current, fingerprint };
        }
      }
      if (request.current?.fingerprint !== fingerprint) {
        request.current = { fingerprint, key: crypto.randomUUID() };
      }
      saveCheckoutRecovery(cart.id, { request: request.current, pending: null, verified: false }, live);
      const body = {
        cartId: cart.id, requestKey: request.current.key, customerName: name.trim(), customerPhone: phone,
        ...(request.current.previousRequestKey ? { previousRequestKey: request.current.previousRequestKey } : {}),
      };
      const order = live ? await createCheckoutOrder(body, true) : await createCheckoutOrder(body);
      if (live) setCheckoutReference(order.reference);
      if (live) trackCartStep('add_payment_info', cart);
      if (live) setStatusRequest(request.current.key);
      if (live && request.current.previousRequestKey) {
        delete request.current.previousRequestKey;
        saveCheckoutRecovery(cart.id, { request: request.current, pending: null, verified: false }, true);
      }
      setMessage(live ? `Pay ${formatINR(order.amount / 100)} securely online.`
        : `Test checkout: ${formatINR(order.amount / 100)}. No real money will be charged.`);
      openingPaymentWindow = true;
      const checkout = new Constructor({
        key: order.key_id, amount: order.amount, currency: order.currency, order_id: order.order_id,
        name: 'Luvia Creations', description: live ? `Order ${order.reference}` : `TEST ONLY — ${order.reference}`,
        prefill: { name: live ? cart.deliveryDetails?.name ?? name.trim() : name.trim(), contact: `+91${live ? cart.deliveryDetails?.phone ?? phone : phone}` },
        handler: payment => { void verify(payment); },
        modal: {
          ondismiss: () => {
            if (paid.current) return;
            if (live) trackEvent('payment_window_closed', { payment_type: 'Razorpay' });
            locked.current = false;
            setPaymentWindowOpen(false);
            setBusy(false);
            if (live) {
              if (!paymentFailed.current) {
                setInterruption('closed');
                setMessage('Payment confirmation has not arrived yet. If you are approving payment in your bank or UPI app, finish there and wait here. Your cart and delivery details are saved. Do not start another payment while one is in progress.');
              }
            } else setMessage('Test checkout closed. No order was placed.');
          },
        },
      });
      checkout.on('payment.failed', response => {
        if (live && !paid.current) trackEvent('payment_failed', { payment_type: 'Razorpay' });
        if (!paid.current) {
          if (live) {
            paymentFailed.current = true;
            setInterruption('failed');
            setMessage('We could not complete this payment. Your order is not confirmed yet. Your cart and delivery details are saved.');
          } else setMessage(response.error?.description || 'Test payment failed. Try another test payment method or close checkout.');
        }
      });
      if (live) setPaymentWindowOpen(true);
      checkout.open();
    } catch (error) {
      if (live) trackEvent('checkout_error', { checkout_stage: 'opening_payment', payment_type: 'Razorpay' });
      locked.current = false;
      setPaymentWindowOpen(false);
      setBusy(false);
      const failureMessage = error instanceof Error ? error.message : live ? 'Unable to open checkout. Contact Luvia before another payment.' : 'Unable to open test checkout.';
      if (live && /online payments are not enabled yet/i.test(failureMessage)) {
        setInterruption('unavailable');
        setMessage('Online payments are temporarily unavailable. Your order is not confirmed.');
      } else if (live && /pending payment|needs verification|needs review|verify it before|already paid|do not pay again|before another payment|before paying again/i.test(failureMessage)) {
        setInterruption('blocked');
        setMessage('Your earlier payment needs checking. Contact us before paying again.');
      } else if (live && (openingPaymentWindow || /unable to create your payment order/i.test(failureMessage))) {
        console.error('Unable to open online checkout:', error);
        setInterruption('issue');
        setMessage('We could not open payment. Your order is not confirmed yet.');
      } else setMessage(failureMessage);
    }
  };
  const showRecovery = live && interruption !== null && !verified && !pending && !busy;
  useEffect(() => {
    if (showRecovery) recoveryPanel.current?.scrollIntoView?.({ block: 'center', behavior: 'auto' });
  }, [showRecovery]);
  if (!allowNewPayments && !confirmationOnly && !syncingRecovery && !syncError && !recovery.error
    && !showRecovery && !pending && !verified && !statusRequest) return null;
  return (
    <section className={live && verified
      ? 'mt-3 rounded-xl border border-green-200 bg-green-50 p-4'
      : showRecovery ? 'mt-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-4 shadow-md'
      : 'mt-3 rounded-xl border border-cocoa/20 p-3'} aria-label={live ? 'Secure online checkout' : 'Razorpay test checkout'}>
      {live && verified && <div>
        <h3 className="font-heading text-xl font-bold text-green-800">Thank you! Your order is confirmed.</h3>
        <p className="mt-2 text-sm text-green-900">Payment received successfully. Do not pay again.</p>
        <p className="mt-2 text-sm text-cocoa">Your order confirmation is sent separately by email. Please check your inbox and Spam folder. Contact orders@luviacreations.com if it does not arrive.</p>
        {confirmedOrderId && <div className="mt-3">
          <a href={getConfirmedOrderWhatsAppLink(cart, confirmedOrderId)} target="_blank" rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-green-800 px-4 py-2 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa">
            Send order to seller on WhatsApp
          </a>
          <p className="mt-1 text-xs text-cocoa/70">WhatsApp opens with the order summary ready. Review it and tap Send to notify the seller.</p>
        </div>}
      </div>}
      {showRecovery && <div ref={recoveryPanel} role="status" aria-live="polite" aria-atomic="true">
        {interruption !== 'blocked' && <p className="mb-2 inline-flex rounded-full bg-amber-200 px-3 py-1 text-xs font-bold uppercase tracking-wide text-cocoa">
          {interruption === 'unavailable' ? 'Online payment unavailable'
            : interruption === 'failed' || interruption === 'issue' ? 'Payment incomplete' : 'Awaiting payment confirmation'}
        </p>}
        <h3 className="font-heading text-xl font-bold text-cocoa">
          {interruption === 'blocked' ? 'An earlier payment needs checking.'
            : interruption === 'unavailable' ? 'Online payments are temporarily unavailable.'
            : interruption === 'failed' || interruption === 'issue' ? 'We could not complete your payment.' : 'Waiting for your payment confirmation.'}
        </h3>
        {interruption !== 'blocked' && <p className="mt-2 text-sm text-cocoa">If you had trouble paying, we may be experiencing a temporary issue. Contact us on WhatsApp for help with payment and order confirmation.</p>}
        <p className="mt-2 break-words text-sm text-cocoa">{message || 'Your saved checkout is available. Your order is not confirmed yet.'}</p>
        <p className="mt-2 text-sm font-semibold text-cocoa">
          {interruption === 'blocked'
            ? 'We cannot safely start another payment from this checkout. Contact Luvia to check the earlier payment and help you continue. '
            : allowNewPayments && interruption !== 'unavailable' ? 'Only resume if you have stopped the earlier payment and no money was debited. '
              : 'Online payments are currently unavailable. Contact Luvia to check your earlier payment. '}
          If money was debited, contact Luvia before paying again.
        </p>
      </div>}
      {!(live && verified) && !showRecovery && allowNewPayments && <p className="text-xs text-cocoa/70">{live ? 'Pay securely online. Your order is confirmed only after payment verification. Close any earlier payment windows and use only the latest checkout.'
        : 'Test checkout only — no real money, purchase or dispatch. Shipping remains indicative.'}</p>}
      {live && syncingRecovery && <p role="status" className="mt-2 text-xs text-cocoa">Checking for an earlier payment on this cart…</p>}
      {syncError && <button type="button" onClick={() => setSyncAttempt(attempt => attempt + 1)}
        className="mt-2 min-h-11 rounded-full bg-cocoa px-3 py-2 text-sm font-semibold text-white">
        Retry payment status check
      </button>}
      {live && !verified && (showRecovery || pending || recovery.error || syncError || confirmationOnly) && <a href={getCheckoutSupportWhatsAppLink(cart, checkoutReference)} target="_blank" rel="noopener noreferrer"
        className="mt-3 inline-flex min-h-11 items-center justify-center rounded-full bg-green-800 px-4 py-2 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa">
        Get payment help on WhatsApp
      </a>}
      {showRecovery && <p className="mt-1 text-xs text-cocoa/70">Review the message in WhatsApp and tap Send. We will check the payment before confirming your order.</p>}
      {allowNewPayments && !confirmationOnly && !verified && !pending && !recovery.error && interruption !== 'blocked' && interruption !== 'unavailable' && (
        <form onSubmit={event => { event.preventDefault(); void start(); }} className="mt-2 grid gap-2">
          {!live && <><label className="text-xs text-cocoa">
            Name
            <input required maxLength={80} value={name} disabled={busy || disabled}
              onChange={event => setName(event.target.value)} autoComplete="name"
              className="mt-1 w-full rounded border border-cocoa/20 bg-white p-2" />
          </label>
          <label className="text-xs text-cocoa">
            Indian mobile number
            <input required inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10}
              value={phone} disabled={busy || disabled} onChange={event => setPhone(event.target.value)}
              autoComplete="tel-national" className="mt-1 w-full rounded border border-cocoa/20 bg-white p-2" />
          </label></>}
          <div className={stickyActions ? 'checkout-step-actions' : undefined}>
          {live && busy && paymentWindowOpen ? <div className="w-full">
            <p className="mb-2 text-sm font-semibold text-cocoa" aria-live="polite">
              Payment is not confirmed. If you had trouble, there may be a temporary issue. If money was debited, contact us before paying again.
            </p>
            <a href={getCheckoutSupportWhatsAppLink(cart, checkoutReference)} target="_blank" rel="noopener noreferrer"
              className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-green-800 px-4 py-2 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa">
              Get payment help on WhatsApp
            </a>
          </div> : <button type="submit" disabled={busy || disabled || syncingRecovery || syncError}
            className={showRecovery
              ? 'min-h-12 w-full rounded-full border-2 border-cocoa bg-mustard px-4 py-3 text-base font-bold text-cocoa shadow-sm hover:bg-mustard/80 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cocoa disabled:opacity-50'
              : 'min-h-11 w-full rounded-full bg-cocoa px-3 py-2 text-sm font-semibold text-white disabled:opacity-50'}>
            {busy ? live ? 'Payment in progress…' : 'Test checkout in progress…' : live ? showRecovery ? 'Resume secure payment' : 'Proceed to payment' : 'Try Razorpay test checkout'}
          </button>}
          </div>
          {showRecovery && !busy && <p className="text-center text-xs text-cocoa">
            No need to start over. Review your saved details and finish securely.
          </p>}
        </form>
      )}
      {pending && <div className={stickyActions ? 'checkout-step-actions' : undefined}><button type="button" disabled={busy} onClick={() => { void verify(pending); }}
        className="mt-2 rounded-full bg-cocoa px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
        {busy ? 'Verifying…' : 'Retry payment verification'}
      </button></div>}
      {message && !showRecovery && <p role="status" className={live && verified
        ? 'mt-3 break-words text-sm font-semibold text-green-900'
        : 'mt-2 break-words text-xs text-cocoa'}>{message}</p>}
    </section>
  );
}
