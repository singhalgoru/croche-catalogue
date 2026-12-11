import { useEffect, useState } from 'react';
import type { Cart } from '../types/cart';
import { fetchLiveCheckoutRecovery, fetchLiveCheckoutStatus, type LiveCheckoutRecoveryStatus,
  type LiveGatewaySettings, type LivePaymentProvider } from '../services/checkout';
import RazorpayCheckout from './RazorpayCheckout';
import CashfreeCheckout from './CashfreeCheckout';
import EasebuzzCheckout from './EasebuzzCheckout';
import CCAvenueCheckout from './CCAvenueCheckout';
import { getCheckoutSupportWhatsAppLink } from '../utils/whatsapp';

const providerNames: Record<LivePaymentProvider, string> = {
  razorpay: 'Razorpay',
  cashfree: 'Cashfree',
  easebuzz: 'Easebuzz',
  ccavenue: 'CCAvenue',
};
const providerLogos: Record<LivePaymentProvider, string> = {
  razorpay: 'razorpay.svg',
  cashfree: 'cashfree.svg',
  easebuzz: 'easebuzz.svg',
  ccavenue: 'ccavenue.png',
};

interface Props {
  cart: Cart;
  settings: LiveGatewaySettings;
  disabled: boolean;
  confirmationOnly?: boolean;
  confirmationRequest?: string;
  stickyActions?: boolean;
  onConfirmed?: (requestId: string | undefined, purchasedCart: Cart) => void;
  onReturnToCart?: () => void;
}

export default function LiveGatewayCheckout({ cart, settings, disabled, confirmationOnly, confirmationRequest, stickyActions, onConfirmed, onReturnToCart }: Props) {
  const [provider, setProvider] = useState<LivePaymentProvider>(
    () => (['razorpay', 'cashfree', 'easebuzz', 'ccavenue'] as const).find(option => settings[option]) ?? 'razorpay',
  );
  const [recovery, setRecovery] = useState<LiveCheckoutRecoveryStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const check = async () => {
      try {
        if (confirmationOnly && confirmationRequest) {
          const result = await fetchLiveCheckoutStatus(confirmationRequest);
          if (!active) return;
          if (!result) throw new Error('No accessible order was found. Contact Luvia if you paid; do not pay again.');
          setProvider(result.provider);
          setLocked(true);
          if ((result.provider === 'cashfree' || result.provider === 'easebuzz') && result.status === 'link_created') {
            const saved = await fetchLiveCheckoutRecovery(cart.id);
            if (!active) return;
            setRecovery(saved?.requestKey === confirmationRequest && saved.provider === result.provider ? saved : null);
          }
        } else {
          const result = await fetchLiveCheckoutRecovery(cart.id);
          if (!active) return;
          setRecovery(result);
          if (result) {
            setProvider(result.provider);
            setLocked(true);
          }
        }
      } catch (failure) {
        if (active) setError(failure instanceof Error ? failure.message : 'Unable to check earlier payments. Contact Luvia before paying again.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void check();
    return () => { active = false; };
  }, [cart.id, confirmationOnly, confirmationRequest, attempt]);

  if (loading) return <p role="status" className="mt-2 text-sm">Checking for an earlier payment…</p>;
  if (error) return <div className="mt-2">
    <p role="alert" className="text-sm text-red-700">{error}</p>
    <button type="button" className="min-h-11 underline" onClick={() => setAttempt(value => value + 1)}>Retry payment status check</button>
    <a href={getCheckoutSupportWhatsAppLink(cart)} target="_blank" rel="noopener noreferrer"
      className="mt-2 block text-sm underline">Get payment help on WhatsApp</a>
  </div>;
  const options = (['razorpay', 'cashfree', 'easebuzz', 'ccavenue'] as const).filter(option => settings[option]);
  if (!locked && !confirmationOnly && options.length === 0) return null;
  const activeProvider = !locked && !confirmationOnly && !settings[provider]
    ? options[0] ?? provider
    : provider;
  const lockProvider = () => { setProvider(activeProvider); setLocked(true); };
  return <>
    {!locked && !confirmationOnly && options.length > 1 && <fieldset className="mt-3 rounded-xl border border-mustard/40 p-3">
      <legend className="px-1 text-sm font-semibold">Choose a payment provider</legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {options.map(option => <label key={option}
          className={`flex min-h-16 cursor-pointer items-center gap-3 rounded-xl border-2 px-3 py-3 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-cocoa ${
            activeProvider === option ? 'border-cocoa bg-mustard/10' : 'border-cocoa/20 bg-white hover:border-mustard'
          }`}>
          <input type="radio" name="payment-gateway" value={option} checked={activeProvider === option}
            onChange={() => setProvider(option)} className="h-5 w-5 shrink-0 accent-cocoa" />
          <img src={`${import.meta.env.BASE_URL}images/payments/${providerLogos[option]}`} alt={providerNames[option]}
            className="h-6 w-20 shrink-0 object-contain object-left" />
          <span aria-hidden="true" className="min-w-0 text-sm font-semibold text-cocoa">
            {providerNames[option]}
          </span>
          {activeProvider === option && <span aria-hidden="true" className="ml-auto shrink-0 text-xs font-semibold text-green-800">Selected</span>}
        </label>)}
      </div>
    </fieldset>}
    {(options.length === 1 || locked || confirmationOnly) && <div className="mt-3 flex min-h-16 items-center rounded-xl border border-cocoa/20 bg-white px-3 py-3">
      <img src={`${import.meta.env.BASE_URL}images/payments/${providerLogos[activeProvider]}`} alt={providerNames[activeProvider]}
        className="h-6 w-20 object-contain object-left" />
    </div>}
    {activeProvider === 'razorpay' ? <RazorpayCheckout cart={cart} disabled={disabled} live allowNewPayments={settings.razorpay}
      confirmationOnly={confirmationOnly} confirmationRequest={confirmationRequest} stickyActions={stickyActions}
      onAttempt={lockProvider} onConfirmed={onConfirmed} />
      : activeProvider === 'cashfree' ? <CashfreeCheckout cart={cart} disabled={disabled} allowNewPayments={settings.cashfree} recovery={recovery}
        confirmationOnly={confirmationOnly} confirmationRequest={confirmationRequest}
        stickyActions={stickyActions} onAttempt={lockProvider} onConfirmed={onConfirmed}
        onReleased={() => { setLocked(false); setRecovery(null); setAttempt(value => value + 1); }} />
      : activeProvider === 'easebuzz' ? <EasebuzzCheckout cart={cart} disabled={disabled} allowNewPayments={settings.easebuzz} recovery={recovery}
        confirmationOnly={confirmationOnly} confirmationRequest={confirmationRequest}
        stickyActions={stickyActions} onAttempt={lockProvider} onConfirmed={onConfirmed} />
      : <CCAvenueCheckout cart={cart} disabled={disabled} allowNewPayments={settings.ccavenue} recovery={recovery}
        confirmationOnly={confirmationOnly} confirmationRequest={confirmationRequest}
        stickyActions={stickyActions} onAttempt={lockProvider} onConfirmed={onConfirmed} onReturnToCart={onReturnToCart}
        onReleased={() => { setLocked(false); setRecovery(null); setAttempt(value => value + 1); }} />}
  </>;
}
