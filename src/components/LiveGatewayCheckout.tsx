import { useEffect, useState } from 'react';
import type { Cart } from '../types/cart';
import { fetchLiveCheckoutRecovery, fetchLiveCheckoutStatus, type LiveCheckoutRecoveryStatus,
  type LiveGatewaySettings, type LivePaymentProvider } from '../services/checkout';
import RazorpayCheckout from './RazorpayCheckout';
import CashfreeCheckout from './CashfreeCheckout';
import EasebuzzCheckout from './EasebuzzCheckout';
import { getCheckoutSupportWhatsAppLink } from '../utils/whatsapp';

const providerNames: Record<LivePaymentProvider, string> = {
  razorpay: 'Razorpay',
  cashfree: 'Cashfree',
  easebuzz: 'Easebuzz',
};

interface Props {
  cart: Cart;
  settings: LiveGatewaySettings;
  disabled: boolean;
  confirmationOnly?: boolean;
  confirmationRequest?: string;
  stickyActions?: boolean;
  onConfirmed?: (requestId: string | undefined, purchasedCart: Cart) => void;
}

export default function LiveGatewayCheckout({ cart, settings, disabled, confirmationOnly, confirmationRequest, stickyActions, onConfirmed }: Props) {
  const [provider, setProvider] = useState<LivePaymentProvider>(settings.razorpay ? 'razorpay' : settings.cashfree ? 'cashfree' : 'easebuzz');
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
          if (result.provider === 'cashfree' && result.status === 'link_created') {
            const saved = await fetchLiveCheckoutRecovery(cart.id);
            if (!active) return;
            setRecovery(saved?.requestKey === confirmationRequest && saved.provider === 'cashfree' ? saved : null);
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
  const options = (['razorpay', 'cashfree', 'easebuzz'] as const).filter(option => settings[option]);
  if (!locked && !confirmationOnly && options.length === 0) return null;
  const activeProvider = !locked && !confirmationOnly && !settings[provider]
    ? options[0] ?? provider
    : provider;
  const lockProvider = () => { setProvider(activeProvider); setLocked(true); };
  return <>
    {!locked && !confirmationOnly && options.length > 1 && <fieldset className="mt-3 rounded-xl border border-mustard/40 p-3">
      <legend className="px-1 text-sm font-semibold">Choose a payment gateway</legend>
      <div className="flex flex-wrap gap-x-4">
        {options.map(option => <label key={option} className="inline-flex min-h-11 items-center gap-2">
          <input type="radio" name="payment-gateway" value={option} checked={activeProvider === option} onChange={() => setProvider(option)} />
          <img src={`${import.meta.env.BASE_URL}images/payments/${option}.svg`} alt={providerNames[option]}
            className="h-6 w-28 object-contain object-left" />
        </label>)}
      </div>
    </fieldset>}
    {activeProvider === 'razorpay' ? <RazorpayCheckout cart={cart} disabled={disabled} live allowNewPayments={settings.razorpay}
      confirmationOnly={confirmationOnly} confirmationRequest={confirmationRequest} stickyActions={stickyActions}
      onAttempt={lockProvider} onConfirmed={onConfirmed} />
      : activeProvider === 'cashfree' ? <CashfreeCheckout cart={cart} disabled={disabled} allowNewPayments={settings.cashfree} recovery={recovery}
        confirmationOnly={confirmationOnly} confirmationRequest={confirmationRequest}
        stickyActions={stickyActions} onAttempt={lockProvider} onConfirmed={onConfirmed}
        onReleased={() => { setLocked(false); setRecovery(null); setAttempt(value => value + 1); }} />
      : <EasebuzzCheckout cart={cart} disabled={disabled} allowNewPayments={settings.easebuzz} recovery={recovery}
        confirmationOnly={confirmationOnly} confirmationRequest={confirmationRequest}
        stickyActions={stickyActions} onAttempt={lockProvider} onConfirmed={onConfirmed} />}
  </>;
}
