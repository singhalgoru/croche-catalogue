import { useState, type FormEvent } from 'react';
import { bookDtdcTest, clearDtdcTest, labelDtdcTest, listDtdcTests, trackDtdcTest,
  type DtdcTestBooking } from '../../services/dtdcSandbox';
import { quoteDtdcRate, type DtdcRateQuoteRequest } from '../../services/dtdcRateQuote';

function localDate() {
  const today = new Date();
  today.setMinutes(today.getMinutes() - today.getTimezoneOffset());
  return today.toISOString().slice(0, 10);
}

export default function DtdcSandbox() {
  const [bookings, setBookings] = useState<DtdcTestBooking[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [clearId, setClearId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [rateError, setRateError] = useState('');
  const [rateBusy, setRateBusy] = useState(false);
  const [rateConfirmed, setRateConfirmed] = useState(false);
  const [rateQuote, setRateQuote] = useState<Record<string, unknown> | null>(null);
  const unresolved = bookings?.some(item => item.state === 'pending' || item.state === 'review') ?? false;
  const button = 'min-h-11 rounded-full border border-cocoa/25 px-4 py-2 text-sm font-semibold disabled:opacity-50';

  async function submitRateQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const request: DtdcRateQuoteRequest = {
      originPincode: String(form.get('originPincode') ?? ''),
      destPincode: String(form.get('destPincode') ?? ''),
      weight: Number(form.get('weight')),
      expectedBookingDate: String(form.get('expectedBookingDate') ?? ''),
      invoiceValue: Number(form.get('invoiceValue')),
      mode: String(form.get('mode')) as DtdcRateQuoteRequest['mode'],
      pieces: Number(form.get('pieces')),
      documentType: String(form.get('documentType')) as DtdcRateQuoteRequest['documentType'],
      insured: String(form.get('insured')) as DtdcRateQuoteRequest['insured'],
      ...(form.get('insuredBy') ? { insuredBy: String(form.get('insuredBy')) as DtdcRateQuoteRequest['insuredBy'] } : {}),
      ...(form.get('codAmount') ? { codAmount: Number(form.get('codAmount')) } : {}),
    };
    setRateBusy(true); setRateError(''); setRateQuote(null);
    try { setRateQuote(await quoteDtdcRate(request)); }
    catch (failure) { setRateError(failure instanceof Error ? failure.message : 'DTDC rate quote failed.'); }
    finally { setRateBusy(false); }
  }

  async function refresh() {
    setBusy(true); setError('');
    try { setBookings(await listDtdcTests()); }
    catch (failure) {
      setBookings(null);
      setError(failure instanceof Error ? failure.message : 'Unable to load DTDC sandbox.');
    }
    finally { setBusy(false); }
  }
  async function book() {
    setBusy(true); setError(''); setNotice(''); setConfirmed(false);
    try {
      await bookDtdcTest();
      setBookings(await listDtdcTests());
      setNotice('Test booking created. This is not a customer order.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Test booking could not be confirmed.');
      setBookings(null);
    } finally { setBusy(false); }
  }
  async function clear(id: string) {
    setBusy(true); setError(''); setNotice('');
    try {
      await clearDtdcTest(id);
      setBookings(await listDtdcTests());
      setClearId(null);
      setNotice('Test booking cleared after your confirmation.');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Unable to clear test booking.'); }
    finally { setBusy(false); }
  }
  async function tracking(id: string) {
    setBusy(true); setError(''); setNotice('');
    try { setNotice(`DTDC test tracking: ${await trackDtdcTest(id)}`); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Unable to track test booking.'); }
    finally { setBusy(false); }
  }
  async function label(booking: DtdcTestBooking) {
    setBusy(true); setError(''); setNotice('');
    try {
      const pdf = await labelDtdcTest(booking.id);
      const url = URL.createObjectURL(pdf);
      const link = document.createElement('a');
      link.href = url; link.download = `dtdc-test-${booking.awb}.pdf`; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Unable to download test label.'); }
    finally { setBusy(false); }
  }
  return <details className="my-3 rounded-xl border border-cocoa/20 bg-white p-3"
    onToggle={event => { if (event.currentTarget.open && bookings === null && !busy) void refresh(); }}>
    <summary className="cursor-pointer font-semibold">DTDC sandbox tests</summary>
    <p className="mt-2 text-xs">Sandbox only. Uses synthetic parcel and address details; never uses customer orders.
      Test booking may create a record in DTDC&apos;s test account.</p>
    <section className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3">
      <h3 className="font-semibold">Live DTDC rate quote</h3>
      <p className="mt-1 text-xs">Uses DTDC&apos;s production rate API. This requests an estimate only and does not book a shipment.
        Uses the customer code and rate API key configured in Supabase. Rates are indicative and may differ at booking.</p>
      <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={event => void submitRateQuote(event)}>
        <label className="text-sm">Origin pincode
          <input className="mt-1 w-full rounded border border-cocoa/25 p-2" name="originPincode" inputMode="numeric"
            pattern="[0-9]{6}" maxLength={6} required />
        </label>
        <label className="text-sm">Destination pincode
          <input className="mt-1 w-full rounded border border-cocoa/25 p-2" name="destPincode" inputMode="numeric"
            pattern="[0-9]{6}" maxLength={6} required />
        </label>
        <label className="text-sm">Weight (kg)
          <input className="mt-1 w-full rounded border border-cocoa/25 p-2" name="weight" type="number" min="0.01"
            step="0.01" required />
        </label>
        <label className="text-sm">Expected booking date
          <input className="mt-1 w-full rounded border border-cocoa/25 p-2" name="expectedBookingDate" type="date"
            min={localDate()} defaultValue={localDate()} required />
        </label>
        <label className="text-sm">Invoice value (INR)
          <input className="mt-1 w-full rounded border border-cocoa/25 p-2" name="invoiceValue" type="number"
            min="0.01" step="0.01" required />
        </label>
        <label className="text-sm">Transport mode
          <select className="mt-1 w-full rounded border border-cocoa/25 p-2" name="mode" defaultValue="AIR">
            <option value="AIR">Air</option><option value="SURFACE">Surface</option>
          </select>
        </label>
        <label className="text-sm">Pieces
          <input className="mt-1 w-full rounded border border-cocoa/25 p-2" name="pieces" type="number" min="1"
            step="1" defaultValue="1" required />
        </label>
        <label className="text-sm">Shipment type
          <select className="mt-1 w-full rounded border border-cocoa/25 p-2" name="documentType" defaultValue="N">
            <option value="N">Non-document</option><option value="D">Document</option>
          </select>
        </label>
        <label className="text-sm">Insurance
          <select className="mt-1 w-full rounded border border-cocoa/25 p-2" name="insured" defaultValue="N">
            <option value="N">No</option><option value="Y">Yes (owner pays)</option>
          </select>
        </label>
        <label className="text-sm">Insurance paid by
          <select className="mt-1 w-full rounded border border-cocoa/25 p-2" name="insuredBy" defaultValue="OWNER">
            <option value="OWNER">Owner</option><option value="CARRIER">Carrier</option>
          </select>
        </label>
        <label className="text-sm">COD amount (optional, INR)
          <input className="mt-1 w-full rounded border border-cocoa/25 p-2" name="codAmount" type="number" min="0.01" step="0.01" />
        </label>
        <label className="flex items-start gap-2 text-xs sm:col-span-2">
          <input type="checkbox" checked={rateConfirmed} onChange={event => setRateConfirmed(event.target.checked)} />
          I understand this sends shipment details to DTDC&apos;s production rate API.
        </label>
        <button className={`${button} sm:col-span-2`} type="submit" disabled={rateBusy || !rateConfirmed}>
          {rateBusy ? 'Requesting live quote…' : 'Get live rate quote'}
        </button>
      </form>
      {rateError && <p role="alert" className="mt-3 text-sm text-red-700">{rateError}</p>}
      {rateQuote && <pre role="status" className="mt-3 max-h-96 overflow-auto rounded bg-white p-3 text-xs">
        {JSON.stringify(rateQuote, null, 2)}
      </pre>}
    </section>
    <button type="button" className={`${button} mt-2`} disabled={busy} onClick={() => void refresh()}>Refresh test bookings</button>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="mt-2 text-sm">{notice}</p>}
    {bookings && <>
      {unresolved && <p role="alert" className="mt-2 text-sm text-red-700">
        A booking needs reconciliation. Check its reference in DTDC before clearing it or creating another test.
      </p>}
      <label className="mt-3 flex items-start gap-2 text-sm">
        <input type="checkbox" checked={confirmed} disabled={busy || unresolved} onChange={event => setConfirmed(event.target.checked)} />
        I confirm this creates a synthetic test shipment in DTDC&apos;s sandbox.
      </label>
      <button type="button" className={`${button} mt-2`} disabled={busy || unresolved || !confirmed}
        onClick={() => void book()}>Create test booking</button>
      {!bookings.length && <p className="mt-2 text-sm">No DTDC test bookings yet.</p>}
      {bookings.map(item => <article key={item.id} className="mt-3 rounded-lg border border-cocoa/20 p-3 text-sm">
        <p>Reference: {item.customer_reference}</p>
        <p>State: {item.state}{item.awb ? ` · AWB: ${item.awb}` : ''}</p>
        {item.state === 'booked' && <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className={button} disabled={busy} onClick={() => void tracking(item.id)}>Track test shipment</button>
          <button type="button" className={button} disabled={busy} onClick={() => void label(item)}>Download test label</button>
        </div>}
        {(item.state === 'review' || item.state === 'pending') && <div className="mt-2">
          <p>Wait at least five minutes and check DTDC using the reference. Clearing does not cancel a shipment.</p>
          <label className="mt-2 flex gap-2"><input type="checkbox" checked={clearId === item.id} disabled={busy}
            onChange={event => setClearId(event.target.checked ? item.id : null)} />
            I checked DTDC and reconciled this test booking.</label>
          <button type="button" className={`${button} mt-2`} disabled={busy || clearId !== item.id}
            onClick={() => void clear(item.id)}>Clear reconciled test</button>
        </div>}
      </article>)}
    </>}
  </details>;
}
