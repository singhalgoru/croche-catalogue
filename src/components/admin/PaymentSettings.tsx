import { useEffect, useState, type FormEvent } from 'react';
import { cashfreeLiveAvailable, fetchLiveGatewaySettings, saveLiveGatewaySettings, type LiveGatewaySettings } from '../../services/checkout';

export default function PaymentSettings() {
  const [expanded, setExpanded] = useState(false);
  const [enabled, setEnabled] = useState<LiveGatewaySettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!expanded) return;
    let active = true;
    void fetchLiveGatewaySettings().then(value => {
      if (active) setEnabled(value);
    }, failure => {
      if (active) setError(failure instanceof Error ? failure.message : 'Unable to load payment settings.');
    });
    return () => { active = false; };
  }, [expanded]);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (enabled === null) return;
    setBusy(true); setError(''); setMessage('');
    try {
      await saveLiveGatewaySettings(enabled);
      setMessage('Payment settings saved. Customers see the change when checkout reloads.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to save payment settings.');
    } finally { setBusy(false); }
  };

  return <section aria-label="Live payment gateway settings" className="mb-4 rounded-2xl border border-mustard/40 bg-cream p-4 text-cocoa">
    <button type="button" aria-expanded={expanded} aria-controls="payment-settings-content" disabled={busy}
      className="flex min-h-11 w-full items-center justify-between text-left font-heading text-lg font-bold"
      onClick={() => { setExpanded(value => !value); setEnabled(null); setError(''); setMessage(''); }}>
      <span>Live payment gateways</span><span aria-hidden="true">{expanded ? '−' : '+'}</span>
    </button>
    <div id="payment-settings-content" hidden={!expanded}>
      <p className="mt-2 text-sm text-cocoa/70">Select which live payment gateways customers can use. Existing payments still require verification when a gateway is disabled.</p>
      {enabled !== null && <form className="mt-4 grid gap-3" onSubmit={event => void save(event)}>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={enabled.razorpay} disabled={busy} onChange={event => setEnabled({ ...enabled, razorpay: event.target.checked })} />
          Enable Razorpay for customer payments
        </label>
        {cashfreeLiveAvailable && <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={enabled.cashfree} disabled={busy} onChange={event => setEnabled({ ...enabled, cashfree: event.target.checked })} />
          Enable Cashfree for customer payments
        </label>}
        <p className="text-sm text-cocoa/70">PayU: sandbox only. Live customer payments are not available yet.</p>
        <p className="text-sm text-cocoa/70">CCAvenue: sandbox only. Live customer payments are not available yet.</p>
        <p className="text-sm text-cocoa/70">PhonePe: sandbox only. Live customer payments are not available yet.</p>
        {!cashfreeLiveAvailable && <p className="text-sm text-cocoa/70">Cashfree: sandbox only. Live customer payments are not available yet.</p>}
        <p className="text-sm text-cocoa/70">When no live gateway is enabled, customers can contact us on WhatsApp for payment and order confirmation.</p>
        <button type="submit" disabled={busy} className="min-h-11 justify-self-start rounded-full bg-cocoa px-5 py-2 font-semibold text-cream disabled:opacity-60">
          {busy ? 'Saving…' : 'Save payment settings'}
        </button>
      </form>}
      {message && <p role="status" className="mt-3 text-sm text-green-800">{message}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </div>
  </section>;
}
