import { useEffect, useState } from 'react';
import { fetchCart } from '../../services/cart';
import type { Cart } from '../../types/cart';
import PayUTestCheckout from '../PayUTestCheckout';
import RazorpayCheckout from '../RazorpayCheckout';
import SandboxTestDetails from './SandboxTestDetails';

export default function CartSandboxTest({ gateway }: { gateway: 'PayU' | 'Razorpay' }) {
  const [expanded, setExpanded] = useState(() => gateway === 'PayU' && new URLSearchParams(window.location.search).has('payu_test_return'));
  const [cart, setCart] = useState<Cart | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!expanded) return;
    let active = true;
    void fetchCart().then(value => {
      if (active) setCart(value);
    }).catch(failure => {
      if (active) setError(failure instanceof Error ? failure.message : 'Unable to load your test cart.');
    });
    return () => { active = false; };
  }, [expanded, attempt]);

  return <section aria-label={`${gateway} sandbox`} className="mb-4 rounded-2xl border border-mustard/40 bg-white p-5 text-cocoa shadow-sm">
    <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}
      className="flex w-full items-center justify-between text-left font-heading text-lg font-bold">
      <span>{gateway} sandbox test</span><span aria-hidden="true">{expanded ? '−' : '+'}</span>
    </button>
    {expanded && <div>
      <p className="mt-2 text-sm text-cocoa/70">Add an available product to your own cart while signed in as this admin, then return here. This test never places a real order or changes stock.</p>
      <SandboxTestDetails gateway={gateway} />
      {error && <div><p role="alert" className="mt-2 text-sm text-red-700">{error}</p>
        <button type="button" className="min-h-11 underline" onClick={() => { setError(''); setAttempt(value => value + 1); }}>Retry cart</button></div>}
      {!cart && !error && <p role="status" className="mt-2 text-sm">Loading your cart...</p>}
      {cart && !cart.items.length && <p className="mt-2 text-sm">Your cart is empty. Add a product in the catalogue first.</p>}
      {cart && cart.items.length > 0 && (gateway === 'PayU'
        ? <PayUTestCheckout cart={cart} disabled={false} />
        : <RazorpayCheckout cart={cart} disabled={false} />)}
    </div>}
  </section>;
}
