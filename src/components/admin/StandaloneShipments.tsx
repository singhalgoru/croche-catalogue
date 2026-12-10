import { useEffect, useState, type FormEvent } from 'react';
import { ShippingRequestError } from '../../services/orderShipping';
import { listShadowfaxOrigins, saveShadowfaxOrigin, listStandaloneShipments, requestStandaloneShipping, type ShadowfaxOrigin, type ShippingProvider, type StandaloneDraft,
  type StandaloneShipment, type StandaloneSummary } from '../../services/standaloneShipping';
import { formatINRExact } from '../../utils/currency';
import { downloadShippingPdf } from '../../utils/shippingLabel';
import type { SampleBookingDetails } from './SampleShippingRates';
import CourierPickupOrigins from './CourierPickupOrigins';

type Selection = { provider: ShippingProvider; courierId: number; mode?: 'AIR' | 'SURFACE';
  courierName?: string; details?: SampleBookingDetails };
type ItemForm = { name: string; sku: string; quantity: string; unitPrice: string; gstPercent: string };
const emptyItem = (): ItemForm => ({ name: '',sku: '',quantity: '1',unitPrice: '',gstPercent: '' });
const button = 'min-h-11 rounded-full border border-cocoa/25 px-4 py-2 text-sm font-semibold disabled:opacity-50';
const input = 'mt-1 block min-h-11 w-full rounded-lg border border-cocoa/25 bg-white p-2';

export default function StandaloneShipments({ initialSelection }: { initialSelection?: Selection }) {
  const [list,setList] = useState<StandaloneSummary[]>([]);
  const [loadingList,setLoadingList] = useState(true);
  const [more,setMore] = useState(false);
  const [state,setState] = useState<StandaloneShipment | null>(null);
  const [creating,setCreating] = useState(Boolean(initialSelection));
  const [provider,setProvider] = useState<ShippingProvider>(initialSelection?.provider ?? 'shiprocket');
  const [mode,setMode] = useState<'AIR' | 'SURFACE'>(initialSelection?.mode ?? 'AIR');
  const [commodity,setCommodity] = useState('');
  const [originPincode,setOriginPincode] = useState(initialSelection?.details?.originPincode ?? '');
  const [origins,setOrigins] = useState<ShadowfaxOrigin[]>([]);
  const [originId,setOriginId] = useState('');
  const [courierOriginId,setCourierOriginId] = useState('');
  const [originLoading,setOriginLoading] = useState(initialSelection?.provider === 'shadowfax');
  const [addOrigin,setAddOrigin] = useState(false);
  const [originForm,setOriginForm] = useState({ nickname: '',name: '',contact: '',address_line_1: '',city: '',pincode: '' });
  const [originAttempt,setOriginAttempt] = useState<ShadowfaxOrigin | null>(null);
  const [address,setAddress] = useState({ name: '',phone: '',email: '',addressLine1: '',addressLine2: '',
    city: '',state: '',pincode: initialSelection?.details?.destinationPincode ?? '' });
  const [parcel,setParcel] = useState(initialSelection?.details?.parcel ?? { weight: '',length: '',breadth: '',height: '' });
  const [items,setItems] = useState<ItemForm[]>(initialSelection?.details?.items.length ? initialSelection.details.items : [emptyItem()]);
  const [attempt,setAttempt] = useState<{ id: string; draft: StandaloneDraft } | null>(null);
  const [selected,setSelected] = useState('');
  const [ready,setReady] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [now,setNow] = useState(Date.now);
  const [outcome,setOutcome] = useState<'not_created' | 'booked'>('not_created');
  const [reconciliation,setReconciliation] = useState({ note: '',awb: '',shipmentId: '',providerOrderId: '' });
  const [confirmed,setConfirmed] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()),30000);
    return () => window.clearInterval(timer);
  },[]);
  useEffect(() => {
    if (provider !== 'shadowfax') return;
    let active = true;
    void listShadowfaxOrigins().then(values => {
      if (active) setOrigins(values);
    }).catch(failure => {
      if (active) setError(failure instanceof Error ? failure.message : 'Unable to load Shadowfax pickup addresses.');
    }).finally(() => { if (active) setOriginLoading(false); });
    return () => { active = false; };
  },[provider]);
  async function addPickupOrigin() {
    const next = originAttempt ?? { id: crypto.randomUUID(),...originForm };
    setOriginAttempt(next); setBusy(true); setError('');
    try {
      const saved = await saveShadowfaxOrigin(next);
      setOrigins(current => [saved,...current.filter(value => value.id !== saved.id)]);
      setOriginId(saved.id); setOriginPincode(saved.pincode); setOriginAttempt(null);
      setOriginForm({ nickname: '',name: '',contact: '',address_line_1: '',city: '',pincode: '' }); setAddOrigin(false);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Unable to save pickup address.'); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    let active = true;
    void listStandaloneShipments(0).then(values => {
      if (active) { setList(values); setMore(values.length === 50); }
    }).catch(failure => {
      if (active) setError(failure instanceof Error ? failure.message : 'Unable to load standalone shipments.');
    }).finally(() => { if (active) setLoadingList(false); });
    return () => { active = false; };
  },[]);
  async function loadList(offset = 0) {
    setLoadingList(true);
    try {
      const values = await listStandaloneShipments(offset);
      setList(current => offset ? [...current,...values] : values);
      setMore(values.length === 50);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Unable to load standalone shipments.'); }
    finally { setLoadingList(false); }
  }
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = attempt ?? { id: crypto.randomUUID(),draft: {
      address,originPincode,provider,dtdcMode: mode,commodityId: commodity,
      ...(provider === 'shadowfax' && originId ? { shadowfaxOriginId: originId } : {}),
      ...(provider !== 'shadowfax' && courierOriginId ? { courierOriginId } : {}),
      parcel: { weight: Number(parcel.weight),length: Number(parcel.length),breadth: Number(parcel.breadth),height: Number(parcel.height) },
      items: items.map(item => ({ name: item.name,sku: item.sku,quantity: Number(item.quantity),
        unitPrice: Number(item.unitPrice),gstPercent: item.gstPercent === '' ? null : Number(item.gstPercent) })),
    } };
    setAttempt(next); setBusy(true); setError('');
    try {
      const saved = await requestStandaloneShipping('create',next.id,{ ...next.draft });
      setState(saved); setCreating(false); setAttempt(null); setSelected(''); setReady(false);
      await loadList();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Unable to save shipment draft.'); }
    finally { setBusy(false); }
  }
  async function run(action: 'status' | 'quote' | 'book' | 'label' | 'resolve',id = state?.id) {
    if (!id) return;
    setBusy(true); setError('');
    try {
      const options = action === 'book' ? { courierId: Number(selected),quotedAt: state?.quotedAt,readyToShip: ready }
        : action === 'resolve' ? { confirmed,outcome,note: reconciliation.note,
          ...(outcome === 'booked' ? { awb: reconciliation.awb,providerShipmentId: reconciliation.shipmentId,
            providerOrderId: reconciliation.providerOrderId } : {}) } : {};
      const saved = await requestStandaloneShipping(action,id,options);
      setState(saved); setCreating(false); setNow(Date.now()); setReady(false); setConfirmed(false);
      const matched = action === 'quote' && initialSelection?.provider === saved.provider
        ? saved.quotes.find(quote => quote.id === initialSelection.courierId) : undefined;
      setSelected(matched ? String(matched.id) : '');
      if (action === 'book' || action === 'resolve') await loadList();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Standalone shipping request failed.');
      if (action === 'book') {
        setReady(false); setSelected('');
        const uncertain = !(failure instanceof ShippingRequestError) || failure.reviewRequired !== false;
        setState(current => current ? { ...current,reviewRequired: uncertain,quotes: [],quotedAt: null } : current);
      }
    } finally { setBusy(false); }
  }
  const quote = state?.quotes.find(value => String(value.id) === selected);
  const blocked = busy || Boolean(state?.busy || state?.reviewRequired);
  const expired = !state?.quotedAt || Date.parse(state.quotedAt) < now-15*60*1000;
  const total = items.reduce((sum,item) => sum + Number(item.quantity) * Number(item.unitPrice),0);
  return <div className="p-4">
    <p className="text-sm">Standalone prepaid shipments are separate from online orders. Save the recipient and item details, check fresh rates and explicitly approve before booking. Arrange pickup with the courier.</p>
    {initialSelection?.courierName && <p className="mt-2 text-sm font-semibold">Selected courier: {initialSelection.courierName}. The sample rate must be checked again before booking.</p>}
    {initialSelection?.details && <p className="mt-1 text-xs">Review the carried-over items and parcel. The declared value is recalculated from item prices and may differ from a manually adjusted sample value.</p>}
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" className={button} disabled={busy} onClick={() => {
        setCreating(true); setState(null); setAttempt(null); setOriginId(''); setCourierOriginId(''); setError('');
      }}>New standalone shipment</button>
      <button type="button" className={button} disabled={busy || loadingList} onClick={() => void loadList()}>
        {loadingList ? 'Loading...' : 'Refresh shipments'}</button>
    </div>
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    {list.length > 0 && <div className="mt-3">
      <label className="text-sm">Saved standalone shipments
        <select value={state?.id ?? ''} disabled={busy} className={input}
          onChange={event => { if (event.target.value) void run('status',event.target.value); }}>
          <option value="">Select a saved shipment</option>
          {list.map(row => <option key={row.id} value={row.id}>{row.reference} · {row.delivery_details.name}
            {' '}· {row.awb ? `AWB ${row.awb}` : row.operation || row.review_required ? 'Needs review' : 'Draft'}</option>)}
        </select>
      </label>
      {more && <button type="button" className={`${button} mt-2`} disabled={loadingList} onClick={() => void loadList(list.length)}>Load more shipments</button>}
    </div>}
    {creating && <form className="mt-4" onSubmit={event => void create(event)}>
      <p className="text-sm font-semibold">Recipient and parcel</p>
      <p className="mt-1 text-xs">Details are saved as a fixed draft. For corrections, create a new draft; no booking is made until you approve a fresh quote.</p>
      <p className="mt-1 text-xs">Choose a saved pickup address or use the configured default. Confirm the location is permitted and serviced by the courier.</p>
      {provider === 'shadowfax' && <div className="mt-3 rounded-lg border border-cocoa/20 p-3">
        <p className="text-xs">Saved addresses are only in this app and do not sync with Shadowfax 360. Failed deliveries return to the chosen address.</p>
        <label className="block text-sm">Shadowfax pickup and return address
          <select className={input} value={originId} disabled={busy || Boolean(attempt) || originLoading}
            onChange={event => {
              const id = event.target.value; setOriginId(id);
              const origin = origins.find(value => value.id === id);
              if (origin) setOriginPincode(origin.pincode);
            }}>
            <option value="">Configured default pickup</option>
            {origins.map(origin => <option key={origin.id} value={origin.id}>
              {origin.nickname} · {origin.name} · {origin.address_line_1} · {origin.city} · {origin.pincode}
            </option>)}
          </select>
        </label>
        <button type="button" className={`${button} mt-2`} disabled={busy || Boolean(attempt)}
          onClick={() => setAddOrigin(current => !current)}>{addOrigin ? 'Hide pickup address form' : 'Add Shadowfax pickup address'}</button>
        {addOrigin && <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <p className="text-xs sm:col-span-2">Saved in this app, not registered in the Shadowfax portal. Confirm the location is permitted by your account. Failed deliveries return here.</p>
          {([['nickname','Pickup nickname'],['name','Pickup contact name'],['contact','Pickup phone'],['address_line_1','Pickup address'],['city','Pickup city'],['pincode','Pickup pincode']] as const).map(([key,label]) =>
            <label key={key} className="text-sm">{label}<input className={input} value={originForm[key]} disabled={busy || Boolean(originAttempt)}
              onChange={event => setOriginForm(current => ({ ...current,[key]: event.target.value }))} /></label>)}
          <div className="sm:col-span-2">
            <button type="button" className={button} disabled={busy} onClick={() => void addPickupOrigin()}>
              {originAttempt ? 'Retry saving pickup address' : 'Save pickup address'}</button>
            {originAttempt && <button type="button" className={`${button} ml-2`} disabled={busy}
              onClick={() => setOriginAttempt(null)}>Unlock pickup details</button>}
          </div>
        </div>}
      </div>}
      {provider !== 'shadowfax' && <CourierPickupOrigins key={provider} provider={provider} disabled={busy || Boolean(attempt)}
        onSelect={(id,pincode) => { setCourierOriginId(id); if (pincode) setOriginPincode(pincode); }} />}
      <fieldset disabled={busy || Boolean(attempt)} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="text-sm">Shipping partner<select className={input} value={provider} onChange={event => {
          const value = event.target.value;
          if (value === 'shiprocket' || value === 'delhivery' || value === 'shadowfax' || value === 'dtdc') {
            if (value === 'shadowfax' && provider !== 'shadowfax') setOriginLoading(true);
            if (value !== provider) { setOriginId(''); setCourierOriginId(''); }
            setProvider(value);
          }
        }}><option value="shiprocket">Shiprocket</option><option value="delhivery">Delhivery</option>
          <option value="shadowfax">Shadowfax</option><option value="dtdc">DTDC</option></select></label>
        {provider === 'dtdc' && <>
          <label className="text-sm">DTDC transport mode<select className={input} value={mode}
            onChange={event => setMode(event.target.value === 'SURFACE' ? 'SURFACE' : 'AIR')}>
            <option value="AIR">Air</option><option value="SURFACE">Surface</option></select></label>
          <label className="text-sm">Shipment commodity<select required className={input} value={commodity} onChange={event => setCommodity(event.target.value)}>
            <option value="">Select commodity</option><option value="7">Others</option><option value="37">Toys</option>
            <option value="38">Clothing</option><option value="42">Furniture</option><option value="155">Decorative items</option></select></label>
        </>}
        <label className="text-sm">Origin pincode<input className={input} required inputMode="numeric"
          readOnly={provider === 'shadowfax' ? Boolean(originId) : Boolean(courierOriginId)}
          pattern="[1-9][0-9]{5}" value={originPincode} onChange={event => setOriginPincode(event.target.value)} /></label>
        {([['name','Recipient name'],['phone','Recipient phone'],['email','Recipient email'],['addressLine1','Address line 1'],
          ['addressLine2','Address line 2 (optional)'],['city','City'],['state','State'],['pincode','Delivery pincode']] as const).map(([key,label]) =>
          <label key={key} className="text-sm">{label}<input className={input} required={key !== 'addressLine2'}
            type={key === 'email' ? 'email' : 'text'} pattern={key === 'phone' ? '[6-9][0-9]{9}' : key === 'pincode' ? '[1-9][0-9]{5}' : undefined}
            value={address[key]} onChange={event => setAddress(current => ({ ...current,[key]: event.target.value }))} /></label>)}
        {([['weight','Packed weight (kg)'],['length','Length (cm)'],['breadth','Width (cm)'],['height','Height (cm)']] as const).map(([key,label]) =>
          <label key={key} className="text-sm">{label}<input className={input} required type="number" step="0.001"
            min={key === 'weight' ? 0.001 : 0.5} max={key === 'weight' ? 50 : 200} value={parcel[key]}
            onChange={event => setParcel(current => ({ ...current,[key]: event.target.value }))} /></label>)}
      </fieldset>
      <fieldset disabled={busy || Boolean(attempt)} className="mt-4">
        <legend className="font-semibold">Shipment items</legend>
        {items.map((item,index) => <div key={index} className="mt-3 grid grid-cols-1 gap-3 rounded-lg border border-cocoa/20 p-3 sm:grid-cols-2">
          {([['name','Product name'],['sku','SKU'],['quantity','Quantity'],['unitPrice','Unit price (₹)'],['gstPercent','GST (%)']] as const).map(([key,label]) =>
            <label key={key} className="text-sm">{label} {key === 'gstPercent' && provider !== 'shadowfax' ? '(optional)' : ''}
              <input aria-label={`${label} for item ${index+1}`} className={input} required={key !== 'gstPercent' || provider === 'shadowfax'}
                type={key === 'quantity' || key === 'unitPrice' || key === 'gstPercent' ? 'number' : 'text'}
                min={key === 'quantity' ? 1 : key === 'unitPrice' ? 0.01 : key === 'gstPercent' ? 0 : undefined}
                max={key === 'quantity' ? 10000 : key === 'gstPercent' ? 100 : undefined}
                step={key === 'quantity' ? '1' : key === 'unitPrice' || key === 'gstPercent' ? '0.01' : undefined}
                value={item[key]} onChange={event => setItems(current => current.map((value,i) =>
                  i === index ? { ...value,[key]: event.target.value } : value))} /></label>)}
          {items.length > 1 && <button type="button" className={button}
            onClick={() => setItems(current => current.filter((_,i) => i !== index))}>Remove item {index+1}</button>}
        </div>)}
        <button type="button" className={`${button} mt-2`} disabled={items.length >= 50}
          onClick={() => setItems(current => [...current,emptyItem()])}>Add item</button>
      </fieldset>
      <p className="mt-3 text-sm">Declared invoice value: {Number.isFinite(total) && total > 0 ? formatINRExact(total) : 'Enter item prices'}</p>
      {provider === 'shadowfax' && <p className="mt-1 text-xs">Enter the actual GST rate for each item; Shadowfax requires it to calculate product value.</p>}
      {attempt && <p className="mt-2 text-sm">Retry saving the same draft if the response was lost. To correct details, unlock them and save a new draft; check the saved list first.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="submit" className={button} disabled={busy}>{attempt ? 'Retry saving draft' : 'Save draft'}</button>
        {attempt && <button type="button" className={button} disabled={busy} onClick={() => setAttempt(null)}>Unlock details for a new draft</button>}
      </div>
    </form>}
    {!creating && state && <section className="mt-4 rounded-lg border border-cocoa/20 p-3" aria-label="Standalone shipment">
      <p className="font-semibold">{state.reference} · {state.address.name}</p>
      <p className="text-sm">{state.provider} · Declared value {formatINRExact(state.subtotal)} · {state.address.pincode}</p>
      <p className="text-sm">Origin: {state.originPincode ?? 'Registered courier pickup (older draft)'}</p>
      {state.shadowfaxPickup && <p className="text-sm">Pickup and return: {state.shadowfaxPickup.name} · {state.shadowfaxPickup.address_line_1} · {state.shadowfaxPickup.city} · {state.shadowfaxPickup.pincode}</p>}
      {state.courierPickup && <p className="text-sm">Pickup: {state.courierPickup.nickname} · {state.courierPickup.pincode}
        {state.courierPickup.details.address_line_1 ? ` · ${state.courierPickup.details.address_line_1}` : ''}</p>}
      <p className="text-sm">{[state.address.addressLine1,state.address.addressLine2,state.address.city,state.address.state,state.address.pincode].filter(Boolean).join(', ')}</p>
      <p className="text-sm">{state.address.phone} · {state.address.email}</p>
      <ul className="mt-2 text-sm">{state.items.map((item,index) => <li key={index}>
        {item.product_name} · SKU {item.variant_id} · {item.quantity} × {formatINRExact(item.unit_price_paise / 100)}
        {item.seller_sales.length ? ` · GST ${item.seller_sales[0].gst_percent}%` : ' · GST not provided'}
      </li>)}</ul>
      <p className="text-xs">Package: {state.parcel.weight} kg · {state.parcel.length} × {state.parcel.breadth} × {state.parcel.height} cm</p>
      <button type="button" className={`${button} mt-2`} disabled={busy} onClick={() => void run('status')}>Refresh shipment status</button>
      {(state.busy || state.reviewRequired) && <div className="mt-3 rounded-lg border border-red-300 p-3">
        <p role="alert" className="text-sm text-red-700">Booking may already exist or be running. Check {state.provider} using {state.reference} before any retry. {state.lastError}</p>
        <p className="mt-2 text-xs">If a request was interrupted, wait at least five minutes. Check the provider portal, including any partially created order, then record the verified result.</p>
        <label className="mt-2 block text-sm">Verified outcome<select className={input} value={outcome}
          onChange={event => setOutcome(event.target.value === 'booked' ? 'booked' : 'not_created')}>
          <option value="not_created">No provider order or shipment exists</option><option value="booked">Shipment exists with AWB</option></select></label>
        {outcome === 'booked' && <>
          <label className="mt-2 block text-sm">Verified AWB<input className={input} value={reconciliation.awb}
            onChange={event => setReconciliation(current => ({ ...current,awb: event.target.value }))} /></label>
          {state.provider === 'shiprocket' && <>
            <label className="mt-2 block text-sm">Shiprocket shipment ID<input className={input} type="number" min="1" step="1"
              value={reconciliation.shipmentId} onChange={event => setReconciliation(current => ({ ...current,shipmentId: event.target.value }))} /></label>
            <label className="mt-2 block text-sm">Shiprocket order ID (optional)<input className={input} type="number" min="1" step="1"
              value={reconciliation.providerOrderId} onChange={event => setReconciliation(current => ({ ...current,providerOrderId: event.target.value }))} /></label>
          </>}
        </>}
        <label className="mt-2 block text-sm">Verification note<input className={input} value={reconciliation.note}
          onChange={event => setReconciliation(current => ({ ...current,note: event.target.value }))} /></label>
        <label className="mt-2 flex gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={busy}
          onChange={event => setConfirmed(event.target.checked)} />I checked the provider and verified this outcome.</label>
        <button type="button" className={`${button} mt-2`} disabled={busy || !confirmed || reconciliation.note.trim().length < 10}
          onClick={() => void run('resolve')}>Save verified outcome</button>
      </div>}
      {state.lastError && !state.busy && !state.reviewRequired && <p role="alert" className="mt-2 text-sm text-red-700">{state.lastError}</p>}
      {state.awb ? <div className="mt-3">
        <p className="text-sm">Courier: {state.courierName} · AWB: {state.awb}</p>
        <p className="mt-1 text-xs">Generate the waybill, then download or open it to print and attach to the package. Arrange pickup with the provider.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className={button} disabled={busy} onClick={() => void run('label')}>Generate waybill</button>
          {state.labelUrl?.startsWith('https://') && <a className={button} href={state.labelUrl} target="_blank" rel="noopener noreferrer">Open waybill</a>}
          {state.labelPdf && <button type="button" className={button} onClick={() => {
            if (state.labelPdf && state.awb) downloadShippingPdf(state.labelPdf,state.awb);
          }}>Download waybill PDF</button>}
        </div>
      </div> : !state.shipmentId && <>
        <button type="button" className={`${button} mt-3`} disabled={blocked} onClick={() => void run('quote')}>Check available couriers</button>
        {state.quotes.length > 0 && <>
          <label className="mt-3 block text-sm">Approve courier<select className={input} value={selected} disabled={blocked}
            onChange={event => { setSelected(event.target.value); setReady(false); }}>
            <option value="">Select courier</option>
            {state.quotes.map(value => <option key={value.id} value={value.id}>{value.name} · {formatINRExact(value.charge)}
              {value.days ? ` · ${value.days} days` : ' · Transit estimate unavailable'}</option>)}</select></label>
          <label className="mt-3 flex gap-2 text-sm"><input type="checkbox" checked={ready} disabled={blocked}
            onChange={event => setReady(event.target.checked)} />The prepaid shipment is ready. I approve this courier and estimated charge.</label>
          {expired && <p className="mt-2 text-sm text-red-700">Rates expired. Check available couriers again.</p>}
          <button type="button" className={`${button} mt-2 bg-cocoa text-white`} disabled={blocked || !ready || !quote || expired}
            onClick={() => void run('book')}>{quote ? `Book ${quote.name} · ${formatINRExact(quote.charge)}` : 'Book approved courier'}</button>
        </>}
      </>}
    </section>}
  </div>;
}
