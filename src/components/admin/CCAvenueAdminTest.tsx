import { useEffect, useRef, useState } from 'react';
import { fetchCart } from '../../services/cart';
import { createCCAvenueTestCheckout, recoverCCAvenueTestCheckout, type CCAvenueTestRecovery } from '../../services/checkout';
import type { Cart } from '../../types/cart';
import SandboxTestDetails from './SandboxTestDetails';

export default function CCAvenueAdminTest() {
  const [expanded, setExpanded] = useState(() => new URLSearchParams(window.location.search).has('ccavenue_test_return'));
  const [cart, setCart] = useState<Cart | null>(null);
  const [checkout, setCheckout] = useState<CCAvenueTestRecovery | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const locked = useRef(false);

  useEffect(() => {
    if (!expanded) return;
    let active = true;
    void (async () => {
      try {
        const loaded = await fetchCart();
        const saved = await recoverCCAvenueTestCheckout(loaded.id);
        if (!active) return;
        setCart(loaded);
        setCheckout(saved);
        setName(loaded.deliveryDetails?.name ?? '');
        setPhone(loaded.deliveryDetails?.phone ?? '');
        setEmail(loaded.deliveryDetails?.email ?? '');
        setError('');
      } catch (failure) {
        if (active) setError(failure instanceof Error ? failure.message : 'Unable to load the sandbox checkout.');
      } finally { if (active) setBusy(false); }
    })();
    return () => { active = false; };
  }, [expanded, attempt]);

  const start = async () => {
    if (!cart || busy || locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    const requestKey = crypto.randomUUID();
    try {
      const result = await createCCAvenueTestCheckout({
        cartId: cart.id, requestKey, customerName: name.trim(), customerPhone: phone, customerEmail: email.trim(),
      });
      setCheckout({ requestKey, reference: result.reference, transactionId: result.transactionId, responseStatus: null });
      const form = document.createElement('form');
      form.method = 'POST';
      form.action = 'https://test.ccavenue.com/transaction/transaction.do?command=initiateTransaction';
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
    } catch (failure) {
      console.error('Unable to start CCAvenue test checkout:', failure);
      setError('Unable to start the test checkout. Retry the status check before starting another test.');
    } finally { locked.current = false; setBusy(false); }
  };

  return <section aria-label="CCAvenue sandbox" className="mb-8 rounded-2xl border border-mustard/40 bg-white p-5 text-cocoa shadow-sm">
    <button type="button" aria-expanded={expanded} onClick={() => { if (!expanded) setBusy(true); setExpanded(value => !value); }}
      className="flex w-full items-center justify-between text-left font-heading text-xl font-bold">
      <span>CCAvenue sandbox test</span><span aria-hidden="true">{expanded ? '−' : '+'}</span>
    </button>
    {expanded && <div>
      <p className="mt-2 text-sm text-cocoa/70">Add an available product to your admin cart. This sandbox does not place a real order or change stock.</p>
      <SandboxTestDetails gateway="CCAvenue" />
      {busy && <p role="status" className="mt-2 text-sm">Checking test checkout...</p>}
      {error && <div><p role="alert" className="mt-2 text-sm text-red-700">{error}</p>
        <button type="button" disabled={busy} className="min-h-11 underline" onClick={() => { setBusy(true); setError(''); setAttempt(value => value + 1); }}>Retry test status check</button></div>}
      {!busy && !error && cart && !cart.items.length && <p className="mt-2 text-sm">Your cart is empty. Add a product in the catalogue first.</p>}
      {!busy && !error && checkout && <div className="mt-3 text-sm">
        <p>Test checkout {checkout.reference}. Return to the site does not confirm the result. Check order ID <strong>{checkout.transactionId}</strong> in the CCAvenue test dashboard.</p>
        {checkout.responseStatus && <p className="mt-2">Gateway response: {checkout.responseStatus} (unverified).</p>}
        {!checkout.responseStatus && new URLSearchParams(window.location.search).has('ccavenue_test_response_error')
          && <p role="alert" className="mt-2 text-red-700">The test response could not be recorded. Check the provider dashboard.</p>}
        <button type="button" className="mt-2 min-h-11 underline" onClick={() => setCheckout(null)}>Start another sandbox test</button>
      </div>}
      {!error && !checkout && cart && cart.items.length > 0 && <form className="mt-3 grid gap-2" onSubmit={event => { event.preventDefault(); void start(); }}>
        <label className="text-xs">Name<input required maxLength={80} value={name} onChange={event => setName(event.target.value)} disabled={busy}
          autoComplete="name" className="mt-1 w-full rounded border border-cocoa/20 bg-white p-2" /></label>
        <label className="text-xs">Indian mobile number<input required inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} value={phone}
          onChange={event => setPhone(event.target.value)} disabled={busy} autoComplete="tel-national" className="mt-1 w-full rounded border border-cocoa/20 bg-white p-2" /></label>
        <label className="text-xs">Email<input required type="email" maxLength={254} value={email} onChange={event => setEmail(event.target.value)}
          disabled={busy} autoComplete="email" className="mt-1 w-full rounded border border-cocoa/20 bg-white p-2" /></label>
        <button type="submit" disabled={busy} className="min-h-11 rounded-full bg-cocoa px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
          Try CCAvenue test checkout
        </button>
      </form>}
    </div>}
  </section>;
}
