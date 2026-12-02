import { useState } from 'react';
import { loadSupabase } from '../../lib/supabaseConfig';
import SandboxTestDetails from './SandboxTestDetails';

const storageKey = 'luvia-cashfree-sandbox-order';
const validId = (id: string) => /^CF_TEST_[0-9a-f]{32}$/i.test(id);

interface CashfreeSandbox {
  checkout: (options: { paymentSessionId: string; redirectTarget: '_self' }) => Promise<{ error?: unknown } | undefined>;
}
declare global {
  interface Window { Cashfree?: (options: { mode: 'sandbox' }) => CashfreeSandbox }
}

let sdkPromise: Promise<NonNullable<Window['Cashfree']>> | null = null;
function loadCashfree(): Promise<NonNullable<Window['Cashfree']>> {
  if (window.Cashfree) return Promise.resolve(window.Cashfree);
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
    const timer = window.setTimeout(() => fail(), 15000);
    const fail = () => {
      window.clearTimeout(timer);
      script.remove();
      sdkPromise = null;
      reject(new Error('Unable to load the Cashfree sandbox checkout.'));
    };
    script.onerror = fail;
    script.onload = () => {
      window.clearTimeout(timer);
      if (!window.Cashfree) { fail(); return; }
      resolve(window.Cashfree);
    };
    document.head.appendChild(script);
  });
  return sdkPromise;
}

async function request(action: 'create' | 'status', orderId: string): Promise<Record<string, unknown>> {
  const client = await loadSupabase();
  if (!client) throw new Error('Cashfree sandbox requires an online connection.');
  const { data, error } = await client.functions.invoke('cashfree-test-checkout', { body: { action, orderId } });
  if (error) {
    if (error.context instanceof Response) {
      const payload: unknown = await error.context.json();
      if (payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string') {
        throw new Error(payload.error);
      }
    }
    throw new Error('Unable to contact the Cashfree sandbox.');
  }
  if (!data || typeof data !== 'object' || data.testMode !== true) throw new Error('Invalid Cashfree sandbox response.');
  return data;
}

export default function CashfreeAdminTest() {
  const [expanded, setExpanded] = useState(() => new URLSearchParams(window.location.search).has('cashfree_test_return'));
  const [orderId, setOrderId] = useState(() => sessionStorage.getItem(storageKey) ?? '');
  const [paymentSessionId, setPaymentSessionId] = useState('');
  const [status, setStatus] = useState('');
  const [webhookVerified, setWebhookVerified] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const create = async () => {
    setBusy(true); setError(''); setStatus('');
    try {
      const id = `CF_TEST_${crypto.randomUUID().replace(/-/g, '')}`;
      sessionStorage.setItem(storageKey, id);
      setOrderId(id);
      const result = await request('create', id);
      if (typeof result.paymentSessionId !== 'string' || !/^session_[A-Za-z0-9_-]+$/.test(result.paymentSessionId)) {
        throw new Error('Invalid Cashfree sandbox payment session.');
      }
      setPaymentSessionId(result.paymentSessionId);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to start the sandbox test.');
    } finally { setBusy(false); }
  };
  const open = async () => {
    setBusy(true); setError('');
    try {
      const cashfree = (await loadCashfree())({ mode: 'sandbox' });
      const result = await cashfree.checkout({ paymentSessionId, redirectTarget: '_self' });
      if (result?.error) throw new Error('Cashfree checkout could not open. Check the sandbox status.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to open the sandbox checkout.');
    } finally { setBusy(false); }
  };
  const check = async () => {
    setBusy(true); setError('');
    try {
      if (!validId(orderId)) throw new Error('Invalid saved test order ID.');
      const result = await request('status', orderId);
      if (result.status !== 'ACTIVE' && result.status !== 'PAID' && result.status !== 'EXPIRED'
        && result.status !== 'TERMINATED' && result.status !== 'TERMINATION_REQUESTED') {
        throw new Error('Invalid Cashfree sandbox status.');
      }
      if (result.webhookVerified !== undefined && typeof result.webhookVerified !== 'boolean') throw new Error('Invalid Cashfree webhook status.');
      setStatus(result.status);
      setWebhookVerified(result.webhookVerified ?? null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to check the sandbox test.');
    } finally { setBusy(false); }
  };
  const clear = () => {
    sessionStorage.removeItem(storageKey);
    setOrderId(''); setPaymentSessionId(''); setStatus(''); setWebhookVerified(null); setError('');
  };

  return <section aria-label="Cashfree sandbox" className="mb-8 rounded-2xl border border-mustard/40 bg-white p-5 text-cocoa shadow-sm">
    <button type="button" aria-expanded={expanded} disabled={busy} onClick={() => setExpanded(value => !value)}
      className="flex w-full items-center justify-between text-left font-heading text-xl font-bold">
      <span>Cashfree sandbox test</span><span aria-hidden="true">{expanded ? '−' : '+'}</span>
    </button>
    {expanded && <div>
      <p className="mt-2 text-sm text-cocoa/70">A ₹10 sandbox test only. It does not create a shop order or change stock.</p>
      <SandboxTestDetails gateway="Cashfree" />
      {!orderId && <button type="button" disabled={busy} onClick={() => void create()}
        className="mt-3 min-h-11 rounded-full bg-cocoa px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
        Start Cashfree sandbox test
      </button>}
      {orderId && <div className="mt-3 text-sm">
        <p>Sandbox order ID: <strong>{orderId}</strong></p>
        <p>Returning from Cashfree does not confirm payment. Check the status below.</p>
        {paymentSessionId && <button type="button" disabled={busy} onClick={() => void open()}
          className="mt-2 min-h-11 rounded-full bg-cocoa px-4 py-2 font-semibold text-white disabled:opacity-50">
          Open Cashfree sandbox
        </button>}
        <div className="flex flex-wrap gap-3">
          <button type="button" disabled={busy} onClick={() => void check()} className="min-h-11 underline">Check test status</button>
          <button type="button" disabled={busy} onClick={clear} className="min-h-11 underline">Start another sandbox test</button>
        </div>
        {status && <p role="status">Cashfree sandbox status: {status}</p>}
        {status && <p>{webhookVerified === null ? 'Sandbox webhook tracking is not available.'
          : webhookVerified ? 'Verified sandbox webhook received.' : 'No verified sandbox webhook received yet.'}</p>}
      </div>}
      {busy && <p role="status" className="mt-2 text-sm">Contacting the sandbox...</p>}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </div>}
  </section>;
}
