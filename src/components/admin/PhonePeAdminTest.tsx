import { useState } from 'react';
import { loadSupabase } from '../../lib/supabaseConfig';
import SandboxTestDetails from './SandboxTestDetails';

const storageKey = 'luvia-phonepe-sandbox-order';
const validId = (id: string) => /^LUVIA_TEST_[0-9a-f]{32}$/i.test(id);

async function request(action: 'create' | 'status', merchantOrderId: string): Promise<Record<string, unknown>> {
  const client = await loadSupabase();
  if (!client) throw new Error('PhonePe sandbox requires an online connection.');
  const { data, error } = await client.functions.invoke('phonepe-test-checkout', { body: { action, merchantOrderId } });
  if (error) {
    if (error.context instanceof Response) {
      const payload: unknown = await error.context.json();
      if (payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string') {
        throw new Error(payload.error);
      }
    }
    throw new Error('Unable to contact the PhonePe sandbox.');
  }
  if (!data || typeof data !== 'object' || data.testMode !== true) throw new Error('Invalid PhonePe sandbox response.');
  return data;
}

function sandboxUrl(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Invalid PhonePe sandbox checkout URL.');
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('Invalid PhonePe sandbox checkout URL.'); }
  if (url.protocol !== 'https:' || url.hostname !== 'mercury-uat.phonepe.com'
    || url.username || url.password || url.port) throw new Error('Invalid PhonePe sandbox checkout URL.');
  return url.href;
}

export default function PhonePeAdminTest() {
  const [expanded, setExpanded] = useState(() => new URLSearchParams(window.location.search).has('phonepe_test_return'));
  const [orderId, setOrderId] = useState(() => sessionStorage.getItem(storageKey) ?? '');
  const [checkoutUrl, setCheckoutUrl] = useState('');
  const [status, setStatus] = useState('');
  const [webhookVerified, setWebhookVerified] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const create = async () => {
    setBusy(true); setError(''); setStatus('');
    try {
      const id = `LUVIA_TEST_${crypto.randomUUID().replace(/-/g, '')}`;
      sessionStorage.setItem(storageKey, id);
      setOrderId(id);
      const result = await request('create', id);
      setCheckoutUrl(sandboxUrl(result.redirectUrl));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to start the sandbox test.');
    } finally { setBusy(false); }
  };
  const check = async () => {
    setBusy(true); setError('');
    try {
      if (!validId(orderId)) throw new Error('Invalid saved test order ID.');
      const result = await request('status', orderId);
      if (result.status !== 'PENDING' && result.status !== 'FAILED' && result.status !== 'COMPLETED') {
        throw new Error('Invalid PhonePe sandbox status.');
      }
      if (result.webhookVerified !== undefined && typeof result.webhookVerified !== 'boolean') throw new Error('Invalid PhonePe webhook status.');
      setStatus(result.status);
      setWebhookVerified(result.webhookVerified ?? null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to check the sandbox test.');
    } finally { setBusy(false); }
  };
  const clear = () => {
    sessionStorage.removeItem(storageKey);
    setOrderId(''); setCheckoutUrl(''); setStatus(''); setWebhookVerified(null); setError('');
  };

  return <section aria-label="PhonePe sandbox" className="mb-8 rounded-2xl border border-mustard/40 bg-white p-5 text-cocoa shadow-sm">
    <button type="button" aria-expanded={expanded} disabled={busy} onClick={() => setExpanded(value => !value)}
      className="flex w-full items-center justify-between text-left font-heading text-xl font-bold">
      <span>PhonePe sandbox test</span><span aria-hidden="true">{expanded ? '−' : '+'}</span>
    </button>
    {expanded && <div>
      <p className="mt-2 text-sm text-cocoa/70">A ₹10 sandbox test only. It does not create a shop order or change stock.</p>
      <SandboxTestDetails gateway="PhonePe" />
      {!orderId && <button type="button" disabled={busy} onClick={() => void create()}
        className="mt-3 min-h-11 rounded-full bg-cocoa px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
        Start PhonePe sandbox test
      </button>}
      {orderId && <div className="mt-3 text-sm">
        <p>Sandbox order ID: <strong>{orderId}</strong></p>
        <p>Returning from PhonePe does not confirm payment. Check the status below.</p>
        {checkoutUrl && <a href={checkoutUrl} className="mt-2 inline-flex min-h-11 items-center rounded-full bg-cocoa px-4 py-2 font-semibold text-white">Open PhonePe sandbox</a>}
        <div className="flex flex-wrap gap-3">
          <button type="button" disabled={busy} onClick={() => void check()} className="min-h-11 underline">Check test status</button>
          <button type="button" disabled={busy} onClick={clear} className="min-h-11 underline">Start another sandbox test</button>
        </div>
        {status && <p role="status">PhonePe sandbox status: {status}</p>}
        {status && <p>{webhookVerified === null ? 'Sandbox webhook tracking is not available.'
          : webhookVerified ? 'Verified sandbox webhook received.' : 'No verified sandbox webhook received yet.'}</p>}
      </div>}
      {busy && <p role="status" className="mt-2 text-sm">Contacting the sandbox...</p>}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </div>}
  </section>;
}
