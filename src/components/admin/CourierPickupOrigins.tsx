import { useEffect, useState } from 'react';
import { listCourierOrigins, listCourierRegistrations, registerCourierOrigin, resolveCourierRegistration,
  saveCourierOrigin, type CourierOrigin, type CourierRegistration, type CourierRegistrationInput } from '../../services/standaloneShipping';

type Provider = CourierOrigin['provider'];
const input = 'mt-1 block min-h-11 w-full rounded-lg border border-cocoa/25 bg-white p-2';
const button = 'min-h-11 rounded-full border border-cocoa/25 px-4 py-2 text-sm font-semibold disabled:opacity-50';
const blank = { nickname: '',pincode: '',name: '',phone: '',email: '',address_line_1: '',address_line_2: '',city: '',state: '' };

export default function CourierPickupOrigins({ provider,disabled,onSelect }: {
  provider: Provider; disabled: boolean; onSelect: (id: string, pincode?: string) => void;
}) {
  const [origins,setOrigins] = useState<CourierOrigin[]>([]);
  const [registrations,setRegistrations] = useState<CourierRegistration[]>([]);
  const [selected,setSelected] = useState('');
  const [showForm,setShowForm] = useState(false);
  const [existing,setExisting] = useState(false);
  const [form,setForm] = useState(blank);
  const [attempt,setAttempt] = useState<{ id: string; form: typeof blank; existing: boolean } | null>(null);
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');
  const [note,setNote] = useState('');
  const [outcome,setOutcome] = useState<'confirmed' | 'not_created'>('confirmed');
  const [checked,setChecked] = useState(false);
  const [reviewId,setReviewId] = useState('');
  async function load() {
    setLoading(true);
    try {
      const [values,pending] = await Promise.all([listCourierOrigins(provider),
        provider === 'dtdc' ? Promise.resolve([]) : listCourierRegistrations(provider)]);
      setOrigins(values); setRegistrations(pending);
      if (selected && !values.some(value => value.id === selected)) {
        setSelected(''); onSelect(''); setMessage('The selected pickup address is no longer available. Select another address.');
      }
      return values;
    } finally { setLoading(false); }
  }
  useEffect(() => {
    let active = true;
    void Promise.all([listCourierOrigins(provider),
      provider === 'dtdc' ? Promise.resolve([]) : listCourierRegistrations(provider)])
      .then(([values,pending]) => { if (active) { setOrigins(values); setRegistrations(pending); } })
      .catch(failure => { if (active) setError(failure instanceof Error ? failure.message : 'Unable to load pickup addresses.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  },[provider]);
  async function save() {
    const next = attempt ?? { id: crypto.randomUUID(),form,existing };
    setAttempt(next);
    setBusy(true); setError(''); setMessage('');
    try {
      const { id,form: details } = next;
      if (provider === 'dtdc') {
        const origin = await saveCourierOrigin({ id,provider,nickname: details.nickname,pincode: details.pincode,
          details: { name: details.name,phone: details.phone,address_line_1: details.address_line_1,
            address_line_2: details.address_line_2,city: details.city,state: details.state } });
        setOrigins(current => [origin,...current]); setSelected(origin.id); onSelect(origin.id,origin.pincode);
      } else if (provider === 'delhivery' && next.existing) {
        const origin = await saveCourierOrigin({ id,provider,nickname: details.nickname,pincode: details.pincode,
          details: { warehouse: details.nickname } });
        setOrigins(current => [origin,...current]); setSelected(origin.id); onSelect(origin.id,origin.pincode);
      } else {
        const registration: CourierRegistrationInput = { id,provider,...details };
        await registerCourierOrigin(registration);
        const values = await load();
        const matches = values.filter(value => value.nickname === details.nickname && value.pincode === details.pincode);
        if (matches.length === 1) {
          setSelected(matches[0].id); onSelect(matches[0].id,matches[0].pincode);
        } else setMessage('Registration confirmed. Refresh and select the address when it appears.');
      }
      setAttempt(null); setForm(blank); setShowForm(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to save pickup address.');
      if (provider !== 'dtdc' && !next.existing) {
        try { await load(); } catch (refreshFailure) {
          setError(`${failure instanceof Error ? failure.message : 'Registration failed.'} ${refreshFailure instanceof Error ? refreshFailure.message : 'Unable to refresh registrations.'}`);
        }
      }
    } finally { setBusy(false); }
  }
  async function resolve() {
    setBusy(true); setError('');
    try {
      await resolveCourierRegistration(reviewId,outcome,note);
      setReviewId(''); setNote(''); setChecked(false); await load();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Unable to resolve registration.'); }
    finally { setBusy(false); }
  }
  return <div className="mt-3 rounded-lg border border-cocoa/20 p-3">
    <p className="text-xs">{provider === 'shiprocket' ? 'Select an address from Shiprocket or register a new one.'
      : provider === 'delhivery' ? 'Delhivery requires a registered warehouse. Register one here or save its exact existing name.'
        : 'DTDC addresses are stored in this app. Confirm that your account permits the pickup location.'}</p>
    <label className="block text-sm">Pickup address
      <select className={input} value={selected} disabled={disabled || busy || loading}
        onChange={event => {
          const id = event.target.value; setSelected(id);
          onSelect(id,origins.find(value => value.id === id)?.pincode);
        }}>
        <option value="">Configured default pickup</option>
        {origins.map(origin => <option key={origin.id} value={origin.id}>{origin.nickname} · {origin.pincode}
          {origin.details.address_line_1 ? ` · ${origin.details.address_line_1}` : ''}</option>)}
      </select>
    </label>
    <button type="button" className={`${button} mt-2`} disabled={disabled || busy}
      onClick={() => setShowForm(current => !current)}>{showForm ? 'Hide pickup address form' : 'Add pickup address'}</button>
    {showForm && <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
      {provider === 'delhivery' && <label className="text-sm sm:col-span-2">Address type
        <select className={input} value={existing ? 'existing' : 'new'} disabled={busy || Boolean(attempt)}
          onChange={event => setExisting(event.target.value === 'existing')}>
          <option value="new">Register a new Delhivery warehouse</option>
          <option value="existing">Save an existing registered warehouse name</option>
        </select></label>}
      {provider !== 'dtdc' && !existing && <p className="text-xs sm:col-span-2">Saving sends this address to the courier.
        For Delhivery, returns use this address. If confirmation is lost, check the courier portal before resolving; do not retry blindly.</p>}
      {provider === 'delhivery' && existing && <p className="text-xs sm:col-span-2">Enter the exact case-sensitive warehouse name already registered with Delhivery.</p>}
      {([['nickname',provider === 'delhivery' ? 'Warehouse name' : 'Pickup nickname'],['pincode','Pickup pincode'],
        ...(!(provider === 'delhivery' && existing) ? [
          ['name','Pickup contact name'],['phone','Pickup phone'],
          ...(provider !== 'dtdc' ? [['email','Pickup email']] : []),
          ['address_line_1','Pickup address'],['address_line_2','Pickup address line 2 (optional)'],
          ['city','Pickup city'],['state','Pickup state'],
        ] : [])] as [keyof typeof blank,string][]).map(([key,label]) =>
        <label key={key} className="text-sm">{label}<input className={input} value={form[key]} disabled={busy || disabled || Boolean(attempt)}
          onChange={event => setForm(current => ({ ...current,[key]: event.target.value }))} /></label>)}
      <div className="sm:col-span-2">
        <button type="button" className={button} disabled={busy || disabled}
          onClick={() => void save()}>{attempt ? 'Retry same request' : provider !== 'dtdc' && !existing
            ? 'Register pickup address' : 'Save pickup address'}</button>
        {attempt && <button type="button" className={`${button} ml-2`} disabled={busy || disabled}
          onClick={() => setAttempt(null)}>Unlock pickup details</button>}
        {attempt && provider !== 'dtdc' && !existing && <p className="mt-1 text-xs">
          Check the courier portal and any unconfirmed registrations before trying again.</p>}
      </div>
    </div>}
    {registrations.length > 0 && <div className="mt-3 rounded border border-amber-600 p-3 text-sm">
      <p>Unconfirmed registrations must be checked in the courier portal. Wait at least five minutes before recording the outcome.</p>
      <label>Registration<select className={input} value={reviewId} onChange={event => setReviewId(event.target.value)}>
        <option value="">Select registration</option>
        {registrations.map(value => <option key={value.id} value={value.id}>
          {value.origin.nickname} · {value.origin.pincode} · {value.status}
        </option>)}
      </select></label>
      <label className="block">Verified outcome<select className={input} value={outcome}
        onChange={event => setOutcome(event.target.value === 'not_created' ? 'not_created' : 'confirmed')}>
        <option value="confirmed">Address exists with matching details</option>
        <option value="not_created">Address was not created</option>
      </select></label>
      <label className="block">Verification note<input className={input} value={note} onChange={event => setNote(event.target.value)} /></label>
      <label className="mt-2 flex gap-2"><input type="checkbox" checked={checked} onChange={event => setChecked(event.target.checked)} />
        I checked the courier portal and verified the outcome.</label>
      <button type="button" className={`${button} mt-2`} disabled={disabled || busy || !reviewId || !checked || note.trim().length < 10}
        onClick={() => void resolve()}>Save registration outcome</button>
    </div>}
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {message && <p role="status" className="mt-2 text-sm">{message}</p>}
    <button type="button" className={`${button} mt-2`} disabled={busy || loading || disabled}
      onClick={() => { setError(''); void load().catch(failure => setError(failure instanceof Error ? failure.message : 'Unable to refresh pickup addresses.')); }}>
      Refresh pickup addresses</button>
  </div>;
}
