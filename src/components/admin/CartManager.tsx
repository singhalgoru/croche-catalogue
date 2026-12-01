import { useCallback, useEffect, useState } from 'react';
import { deleteAdminCart, fetchAdminCarts, fetchCartSessionBlocks, setCartSessionBlocked, redeemAdminCartCoupon } from '../../services/cart';
import type { AdminCart, CartSessionBlock } from '../../types/cart';
import { formatINR } from '../../utils/currency';
import { formatDeliveryDays } from '../../utils/deliveryEstimate';
import { deliveryAddressText } from '../../utils/customer';
import { cartQualityFlags } from '../../utils/cartQuality';

export default function CartManager() {
  const [carts, setCarts] = useState<AdminCart[]>([]);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [blocks, setBlocks] = useState<CartSessionBlock[]>([]);
  const [blockId, setBlockId] = useState<string | null>(null);
  const [couponConfirmId, setCouponConfirmId] = useState<string | null>(null);
  const [reviewOnly, setReviewOnly] = useState(false);

  const loadCarts = useCallback(async () => {
    setIsLoading(true);
    try {
      const [loadedCarts, loadedBlocks] = await Promise.all([fetchAdminCarts(), fetchCartSessionBlocks()]);
      setCarts(loadedCarts);
      setBlocks(loadedBlocks);
      setError(null);
    } catch (loadError) {
      setError(
        loadError instanceof Error ? loadError.message : 'Unable to load customer carts.',
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => void loadCarts());
  }, [loadCarts]);

  const removeCart = async (cartId: string) => {
    setBusyId(cartId);
    setError(null);
    try {
      await deleteAdminCart(cartId);
      setCarts((current) => current.filter((cart) => cart.id !== cartId));
      setDeleteId(null);
    } catch (deleteError) {
      setError(
        deleteError instanceof Error ? deleteError.message : 'Unable to delete the cart.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const changeBlock = async (userId: string, blocked: boolean) => {
    setBusyId(userId);
    setError(null);
    try {
      await setCartSessionBlocked(userId, blocked);
      setBlocks(await fetchCartSessionBlocks());
      setBlockId(null);
    } catch (blockError) {
      setError(blockError instanceof Error ? blockError.message : 'Unable to update the cart session block.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="mb-8 rounded-2xl border border-mustard/40 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setIsExpanded((current) => !current)}
          aria-expanded={isExpanded}
          aria-controls="cart-activity-content"
          className="flex min-w-0 flex-1 items-center justify-between gap-4 text-left"
        >
          <span>
            <span className="block font-heading text-2xl font-bold text-cocoa">
              Customer cart activity
            </span>
            <span className="mt-1 block text-sm text-cocoa/65">
              {carts.length} active cart{carts.length === 1 ? '' : 's'} from the last 30 days
            </span>
          </span>
          <span
            aria-hidden="true"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-mustard/20 text-xl text-cocoa transition-transform ${
              isExpanded ? 'rotate-180' : ''
            }`}
          >
            ⌄
          </span>
        </button>
        <button
          type="button"
          onClick={() => void loadCarts()}
          disabled={isLoading}
          className="rounded-full border border-cocoa/25 px-4 py-2 text-sm font-semibold text-cocoa disabled:opacity-50"
        >
          {isLoading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      <div id="cart-activity-content" hidden={!isExpanded}>
        <p className="mt-4 text-sm text-cocoa/65">
          These are customer product interests, not completed orders. Saved contact and delivery
          details are shopper-provided.
        </p>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={reviewOnly} onChange={event => setReviewOnly(event.target.checked)} />
          Show only carts needing review
        </label>
        {error && (
          <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}
        {!isLoading && !error && carts.length === 0 && (
          <p className="mt-5 rounded-xl bg-cream/60 p-4 text-sm text-cocoa/65">
            No active customer carts yet.
          </p>
        )}
        {!isLoading && !error && reviewOnly && carts.length > 0 && !carts.some(cart => cartQualityFlags(cart).length > 0) && (
          <p className="mt-5 text-sm text-cocoa/65">No carts currently have review flags.</p>
        )}
        <div className="mt-5 space-y-4">
          {carts.filter(cart => !reviewOnly || cartQualityFlags(cart).length > 0).map((cart) => {
            const flags = cartQualityFlags(cart);
            const total = cart.items.reduce(
              (sum, item) => sum + (item.unitPrice ?? 0) * item.quantity,
              0,
            );
            const hasUnpricedItems = cart.items.some((item) => item.unitPrice === null);
            return (
              <article key={cart.id} className="rounded-2xl border border-mustard/30 bg-cream/40 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-heading text-lg font-bold text-cocoa">{cart.reference}</h3>
                    {flags.length > 0 && <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-cocoa">
                      <p className="font-semibold">Check details before follow-up or fulfilment</p>
                      <ul className="mt-1 list-inside list-disc">{flags.map(flag => <li key={flag}>{flag}</li>)}</ul>
                      <p className="mt-1">These are review signals, not proof of fraud.</p>
                    </div>}
                    <p className="text-xs text-cocoa/55">
                      Last activity {new Date(cart.updatedAt).toLocaleString()}
                    </p>
                    <p className="mt-2 text-sm text-cocoa/75">
                      {cart.deliveryPinCode ? `Delivery pincode: ${cart.deliveryPinCode} (shopper-provided, unverified)` : 'Delivery pincode: not provided'}
                    </p>
                    <p className="mt-1 break-all text-xs text-cocoa/65">
                      Network IP: {cart.networkDetails?.ipAddress || 'Not recorded'}
                    </p>
                    {cart.networkDetails && <p className="mt-1 text-xs text-cocoa/65">
                      Approx. location: {cart.networkDetails.location
                        ? [cart.networkDetails.location.city, cart.networkDetails.location.region,
                          cart.networkDetails.location.country ?? cart.networkDetails.location.countryCode].filter(Boolean).join(', ')
                        : 'Unavailable'}
                    </p>}
                    {cart.deliveryDetails && <div className="mt-2 break-words text-sm text-cocoa">
                      <p>{cart.deliveryDetails.name} · +91 {cart.deliveryDetails.phone}</p>
                      {cart.deliveryDetails.email && <p>{cart.deliveryDetails.email}</p>}
                      <p>Delivery address (shopper-provided): {deliveryAddressText(cart.deliveryDetails)}</p>
                    </div>}
                    {cart.welcomeCouponCode && <div className="mt-2 text-xs">
                      <p>Requested coupon: {cart.welcomeCouponCode}</p>
                      {couponConfirmId === cart.id ? <div className="mt-2 rounded-lg border border-mustard/50 p-2">
                        <p>Confirm that this offline order is paid and the coupon terms/minimum were checked. This records coupon use only; it does not charge money or update stock.</p>
                        <div className="mt-2 flex gap-3">
                          <button type="button" disabled={busyId !== null} className="font-semibold underline" onClick={() => {
                            setBusyId(cart.id); setError(null);
                            void redeemAdminCartCoupon(cart.id).then(async () => { setCouponConfirmId(null); await loadCarts(); })
                              .catch(error => setError(error instanceof Error ? error.message : 'Unable to record coupon use.'))
                              .finally(() => setBusyId(null));
                          }}>Confirm paid-order coupon use</button>
                          <button type="button" disabled={busyId !== null} className="underline" onClick={() => setCouponConfirmId(null)}>Cancel</button>
                        </div>
                      </div> : <button type="button" disabled={busyId !== null} className="mt-1 underline"
                        onClick={() => setCouponConfirmId(cart.id)}>Mark coupon used for paid offline order</button>}
                    </div>}
                    {cart.deliveryPinLocation && <p className="mt-1 text-xs text-cocoa/65">
                      Postal area: {(cart.deliveryPinLocation.cities ?? cart.deliveryPinLocation.districts).join(', ')} · {cart.deliveryPinLocation.states.join(', ')} · {cart.deliveryPinLocation.country}.
                      {' '}Pincode checked {cart.deliveryPinLocation.provider === 'shiprocket' ? 'with Shiprocket' : 'against postal records'}{cart.deliveryPinCheckedAt ? ` on ${new Date(cart.deliveryPinCheckedAt).toLocaleString()}` : ''}; shopper address and delivery availability are not verified.
                    </p>}
                    {cart.deliveryPinCode && cart.deliveryPinCheckedAt && !cart.deliveryPinLocation && <p className="mt-1 text-xs text-cocoa/65">
                      Postal area could not be confirmed by lookup; confirm delivery availability before fulfilment.
                    </p>}
                    {cart.deliveryPinCode && cart.deliveryEstimate && <p className="mt-1 text-xs text-cocoa/65">
                      Shiprocket estimate: {formatINR(cart.deliveryEstimate.minCharge)}
                      {cart.deliveryEstimate.maxCharge !== cart.deliveryEstimate.minCharge ? `–${formatINR(cart.deliveryEstimate.maxCharge)}` : ''}
                      {' '}prepaid for {cart.deliveryEstimate.weightGrams / 1000} kg ({cart.deliveryEstimate.itemCount} item{cart.deliveryEstimate.itemCount === 1 ? '' : 's'})
                      {formatDeliveryDays(cart.deliveryEstimate) ? `, ${formatDeliveryDays(cart.deliveryEstimate)}` : ''}.
                    </p>}
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-bold ${
                      cart.status === 'whatsapp_started'
                        ? 'bg-green-100 text-green-800'
                        : 'bg-mustard/20 text-cocoa'
                    }`}
                  >
                    {cart.status === 'whatsapp_started' ? 'WhatsApp opened' : 'Active'}
                  </span>
                </div>
                {cart.items.length === 0 ? (
                  <p className="mt-3 text-sm text-cocoa/55">This cart is empty.</p>
                ) : (
                  <ul className="mt-3 divide-y divide-mustard/20">
                    {cart.items.map((item) => (
                      <li key={item.id} className="flex items-center gap-3 py-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-cocoa">
                            {item.productName}
                          </p>
                          <p className="text-xs text-cocoa/60">
                            {item.variantName} · Qty {item.quantity}
                          </p>
                        </div>
                        <span className="text-sm font-semibold text-cocoa">
                          {item.unitPrice === null
                            ? 'Enquire'
                            : formatINR(item.unitPrice * item.quantity)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {cart.items.length > 0 && (
                  <p className="mt-2 text-right text-sm font-bold text-cocoa">
                    {hasUnpricedItems ? 'Priced items: ' : 'Estimated total: '}
                    {formatINR(total)}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                  {blocks.some(block => block.userId === cart.userId) ? (
                    <p className="text-sm font-semibold text-red-700">Cart session blocked</p>
                  ) : blockId === cart.userId ? (
                  <div className="basis-full rounded-xl border border-red-200 bg-red-50 p-3">
                    <p className="text-sm text-red-800">Block new cart changes and PIN lookups for this session? This is not an IP ban; a different browser can create a new session.</p>
                    <div className="mt-2 flex gap-3">
                      <button type="button" disabled={busyId !== null} onClick={() => void changeBlock(cart.userId, true)}
                        className="min-h-11 px-3 text-sm font-semibold text-red-700 underline disabled:opacity-50">Confirm block</button>
                      <button type="button" disabled={busyId !== null} onClick={() => setBlockId(null)}
                        className="min-h-11 px-3 text-sm underline disabled:opacity-50">Cancel block</button>
                    </div>
                  </div>
                ) : (
                  <button type="button" disabled={busyId !== null} onClick={() => setBlockId(cart.userId)}
                    className="min-h-11 text-sm font-semibold text-red-700 underline disabled:opacity-50">Block cart session</button>
                )}
                {deleteId === cart.id ? (
                  <div className="basis-full rounded-xl border border-red-200 bg-red-50 p-3">
                    <p className="text-sm font-semibold text-red-800">
                      Delete this cart and all of its items permanently?
                    </p>
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() => void removeCart(cart.id)}
                        disabled={busyId !== null}
                        className="rounded-full bg-red-700 px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                      >
                        {busyId === cart.id ? 'Deleting…' : 'Yes, delete cart'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteId(null)}
                        disabled={busyId !== null}
                        className="rounded-full border border-cocoa/25 px-4 py-1.5 text-sm font-semibold text-cocoa disabled:opacity-50"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDeleteId(cart.id)}
                    disabled={busyId !== null}
                    className="min-h-11 text-sm font-semibold text-red-700 underline disabled:opacity-50"
                  >
                    Delete cart
                  </button>
                )}
                </div>
              </article>
            );
          })}
        </div>
        {carts.some(cart => cart.networkDetails?.location) && <p className="mt-3 text-xs text-cocoa/55">
          Includes GeoLite2 data created by <a href="https://www.maxmind.com" target="_blank"
            rel="noopener noreferrer" className="underline">MaxMind</a>.
        </p>}
        {blocks.length > 0 && <div className="mt-5 rounded-xl border border-red-200 p-3">
          <h3 className="font-semibold">Blocked cart sessions</h3>
          <p className="mt-1 text-xs text-cocoa/65">Blocks remain after cart deletion. Unblock here if a session was flagged by mistake.</p>
          <ul className="mt-2">
            {blocks.map(block => <li key={block.userId} className="flex items-center gap-3 border-t border-mustard/20 py-2">
              <span className="min-w-0 flex-1 break-all text-xs">{block.userId} · {new Date(block.createdAt).toLocaleString()}</span>
              <button type="button" disabled={busyId !== null} onClick={() => void changeBlock(block.userId, false)}
                className="min-h-11 shrink-0 px-3 text-sm underline disabled:opacity-50">Unblock session</button>
            </li>)}
          </ul>
        </div>}
      </div>
    </section>
  );
}
