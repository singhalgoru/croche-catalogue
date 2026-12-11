import { useState } from 'react';
import { loadSupabase } from '../../lib/supabaseConfig';
import SandboxTestDetails from './SandboxTestDetails';

const storageKey = 'luvia-easebuzz-sandbox-order';
const accessKeyForOrder = (orderId: string) => `luvia-easebuzz-sandbox-access-${orderId}`;

async function request(action: 'create' | 'status', orderId: string): Promise<Record<string, unknown>> {
  const client = await loadSupabase();
  if (!client) throw new Error('Easebuzz sandbox requires an online connection.');
  const { data, error } = await client.functions.invoke('easebuzz-test-checkout', { body: { action, orderId } });
  if (error) {
    if (error.context instanceof Response) {
      const payload: unknown = await error.context.json();
      if (payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string') {
        throw new Error(payload.error);
      }
    }
    throw new Error('Unable to contact the Easebuzz sandbox.');
  }
  if (!data || typeof data !== 'object' || data.testMode !== true) throw new Error('Invalid Easebuzz sandbox response.');
  return data;
}

export default function EasebuzzAdminTest() {
  const [expanded, setExpanded] = useState(() => new URLSearchParams(window.location.search).has('easebuzz_test_return'));
  const [orderId, setOrderId] = useState(() => sessionStorage.getItem(storageKey) ?? '');
  const [accessKey, setAccessKey] = useState(() => {
    const savedOrder = sessionStorage.getItem(storageKey);
    return savedOrder ? sessionStorage.getItem(accessKeyForOrder(savedOrder)) ?? '' : '';
  });
  const [txnid, setTxnid] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const create = async () => {
    setBusy(true); setError(''); setStatus('');
    try {
      const id = `EB_TEST_${crypto.randomUUID().replace(/-/g, '').slice(0, 23)}`;
      sessionStorage.setItem(storageKey, id);
      setOrderId(id);
      const result = await request('create', id);
      if (typeof result.accessKey !== 'string' || !result.accessKey
        || typeof result.txnid !== 'string' || !/^EB[A-Za-z0-9]{1,23}$/.test(result.txnid)) {
        throw new Error('Invalid Easebuzz sandbox access key.');
      }
      sessionStorage.setItem(accessKeyForOrder(id), result.accessKey);
      setAccessKey(result.accessKey); setTxnid(result.txnid);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to start the sandbox test.');
    } finally { setBusy(false); }
  };
  const open = () => {
    if (!accessKey) return;
    window.location.assign(`https://testpay.easebuzz.in/pay/${encodeURIComponent(accessKey)}`);
  };
  const check = async () => {
    setBusy(true); setError('');
    try {
      if (!/^EB_TEST_[0-9a-f]{23}$/.test(orderId)) throw new Error('Invalid saved test order ID.');
      const result = await request('status', orderId);
      if (typeof result.status !== 'string') throw new Error('Invalid Easebuzz sandbox status.');
      setStatus(result.status);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to check the sandbox test.');
    } finally { setBusy(false); }
  };
  const clear = () => {
    if (orderId) sessionStorage.removeItem(accessKeyForOrder(orderId));
    sessionStorage.removeItem(storageKey);
    setOrderId(''); setAccessKey(''); setTxnid(''); setStatus(''); setError('');
  };
  return <section aria-label="Easebuzz sandbox" className="mb-8 rounded-2xl border border-mustard/40 bg-white p-5 text-cocoa shadow-sm">
    <button type="button" aria-expanded={expanded} disabled={busy} onClick={() => setExpanded(value => !value)}
      className="flex w-full items-center justify-between text-left font-heading text-lg font-bold">
      <span>Easebuzz sandbox test</span><span aria-hidden="true">{expanded ? '−' : '+'}</span>
    </button>
    {expanded && <div>
      <p className="mt-2 text-sm text-cocoa/70">A ₹10 Easebuzz sandbox test only. It does not create a shop order or change stock.</p>
      <SandboxTestDetails gateway="Easebuzz" />
      {!orderId && <button type="button" disabled={busy} onClick={() => void create()}
        className="mt-3 min-h-11 rounded-full bg-cocoa px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
        Start Easebuzz sandbox test
      </button>}
      {orderId && <div className="mt-3 text-sm">
        <p>Sandbox order ID: <strong>{orderId}</strong></p>
        {txnid && <p>Easebuzz txnid: <strong>{txnid}</strong></p>}
        <p>Returning from Easebuzz does not confirm payment. Check the status below.</p>
        <p>For sandbox testing only: reopen the same checkout after checking its status. This does not establish that live retries are safe.</p>
        {accessKey && <button type="button" disabled={busy} onClick={open}
          className="mt-2 min-h-11 rounded-full bg-cocoa px-4 py-2 font-semibold text-white disabled:opacity-50">
          {status ? 'Reopen same Easebuzz sandbox checkout' : 'Open Easebuzz sandbox'}
        </button>}
        <div className="flex flex-wrap gap-3">
          <button type="button" disabled={busy} onClick={() => void check()} className="min-h-11 underline">Check test status</button>
          <button type="button" disabled={busy} onClick={clear} className="min-h-11 underline">Start another sandbox test</button>
        </div>
        {status && <p role="status">Easebuzz sandbox status: {status}</p>}
      </div>}
      {busy && <p role="status" className="mt-2 text-sm">Contacting the sandbox...</p>}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </div>}
  </section>;
}
