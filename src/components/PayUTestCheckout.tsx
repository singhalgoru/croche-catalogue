import { useEffect, useRef, useState } from 'react';
import type { Cart } from '../types/cart';
import { createPayUTestCheckout, recoverPayUTestCheckout, verifyPayUTestCheckout } from '../services/checkout';
import type { PayUTestRecovery } from '../services/checkout';

export default function PayUTestCheckout({ cart, disabled }: { cart: Cart; disabled: boolean }) {
  const [name, setName] = useState(cart.deliveryDetails?.name ?? '');
  const [phone, setPhone] = useState(cart.deliveryDetails?.phone ?? '');
  const [email, setEmail] = useState(cart.deliveryDetails?.email ?? '');
  const [checkout, setCheckout] = useState<PayUTestRecovery | null>(null);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState('Checking for a previous PayU test checkout...');
  const locked = useRef(false);

  useEffect(() => {
    let active = true;
    void recoverPayUTestCheckout(cart.id).then(saved => {
      if (!active) return;
      setCheckout(saved);
      setMessage(saved ? saved.verified
        ? `Test payment verified (${saved.reference}). No order was placed.`
        : `Test checkout ${saved.reference} needs verification. If you have already paid, do not pay again.`
        : '');
    }).catch(error => {
      if (!active) return;
      console.error('Unable to restore PayU test checkout:', error);
      setFailed(true);
      setMessage('Unable to check a previous PayU test. Retry before starting another payment.');
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [cart.id, attempt]);

  useEffect(() => {
    if (!checkout || checkout.verified || busy) return;
    const requestKey = checkout.requestKey;
    let active = true;
    const timer = window.setInterval(() => {
      void recoverPayUTestCheckout(cart.id).then(saved => {
        if (!active || !saved?.verified || saved.requestKey !== requestKey) return;
        setCheckout(saved);
        setMessage(`Test payment verified (${saved.reference}). No real order was placed; your cart is unchanged.`);
      }).catch(error => {
        if (!active) return;
        console.error('Unable to refresh PayU test status:', error);
        setMessage('Automatic test status refresh failed. Use Verify PayU test payment to retry.');
      });
    }, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [cart.id, checkout, busy]);

  const start = async () => {
    if (busy || disabled || failed || locked.current) return;
    locked.current = true;
    setBusy(true);
    const requestKey = crypto.randomUUID();
    try {
      const result = await createPayUTestCheckout({
        cartId: cart.id, requestKey, customerName: name.trim(), customerPhone: phone, customerEmail: email.trim(),
      });
      setCheckout({ requestKey, reference: result.reference, verified: false });
      setMessage('Opening PayU sandbox. If you have already paid, do not pay again.');
      const form = document.createElement('form');
      form.method = 'POST';
      form.action = 'https://test.payu.in/_payment';
      for (const [field, value] of Object.entries(result.fields)) {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = field;
        input.value = value;
        form.append(input);
      }
      document.body.append(form);
      form.submit();
      form.remove();
    } catch (error) {
      console.error('Unable to start PayU test checkout:', error);
      setFailed(true);
      setMessage('Unable to start the test checkout. Check its status before trying again.');
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };

  const verify = async () => {
    if (!checkout || busy || locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      const reference = await verifyPayUTestCheckout(cart.id, checkout.requestKey);
      setCheckout({ ...checkout, verified: true });
      setMessage(`Test payment verified (${reference}). No real order was placed; your cart is unchanged.`);
    } catch (error) {
      console.error('Unable to verify PayU test payment:', error);
      setMessage(error instanceof Error ? error.message : 'Unable to verify the test payment. Retry; do not pay again.');
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };

  return <section className="mt-3 rounded-xl border border-cocoa/20 p-3" aria-label="PayU test checkout">
    <p className="text-xs text-cocoa/70">PayU sandbox only. No real order or dispatch.</p>
    {!checkout && !failed && <form className="mt-2 grid gap-2" onSubmit={event => { event.preventDefault(); void start(); }}>
      <label className="text-xs text-cocoa">Name
        <input required maxLength={80} value={name} onChange={event => setName(event.target.value)} disabled={busy || disabled}
          autoComplete="name" className="mt-1 w-full rounded border border-cocoa/20 bg-white p-2" />
      </label>
      <label className="text-xs text-cocoa">Indian mobile number
        <input required inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} value={phone}
          onChange={event => setPhone(event.target.value)} disabled={busy || disabled} autoComplete="tel-national"
          className="mt-1 w-full rounded border border-cocoa/20 bg-white p-2" />
      </label>
      <label className="text-xs text-cocoa">Email
        <input required type="email" maxLength={254} value={email} onChange={event => setEmail(event.target.value)}
          disabled={busy || disabled} autoComplete="email" className="mt-1 w-full rounded border border-cocoa/20 bg-white p-2" />
      </label>
      <button type="submit" disabled={busy || disabled} className="min-h-11 rounded-full bg-cocoa px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
        {busy ? 'Checking test checkout...' : 'Try PayU test checkout'}
      </button>
    </form>}
    {checkout && !checkout.verified && <button type="button" disabled={busy} onClick={() => { void verify(); }}
      className="mt-2 min-h-11 rounded-full bg-cocoa px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
      {busy ? 'Verifying...' : 'Verify PayU test payment'}
    </button>}
    {checkout && <button type="button" disabled={busy} onClick={() => { setCheckout(null); setMessage('Start another test only if the previous test has finished.'); }}
      className="mt-2 ml-3 min-h-11 text-sm font-semibold underline disabled:opacity-50">Start another test</button>}
    {failed && <button type="button" disabled={busy} onClick={() => { setBusy(true); setFailed(false); setAttempt(value => value + 1); }}
      className="mt-2 min-h-11 text-sm font-semibold underline disabled:opacity-50">Retry test status check</button>}
    {message && <p role="status" className="mt-2 break-words text-xs text-cocoa">{message}</p>}
  </section>;
}
