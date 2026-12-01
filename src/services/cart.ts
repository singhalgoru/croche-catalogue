import { isSupabaseConfigured, loadSupabase } from '../lib/supabaseConfig';
import type { Product, ProductVariant } from '../types/product';
import { normalizeProductImageUrl } from '../utils/productImageUrl';
import { getPublicVariantPrice } from '../utils/productPrice';
import type { AdminCart, Cart, CartCoupon, CartItem, CartSessionBlock } from '../types/cart';
import type { DeliveryDetails, ReorderResult } from '../types/customer';
import { normalizeDeliveryPin } from '../utils/deliveryPin';
import { isDeliveryEstimateOutdated } from '../utils/deliveryEstimate';
import { validateDeliveryDetails } from '../utils/customer';
import { requestCartCaptcha } from './cartCaptcha';
import {
  clampCartQuantity,
  getNextCartQuantity,
  normalizeMinimumOrderQuantity,
} from '../utils/minimumOrderQuantity';

interface CartItemRow {
  id: string;
  product_id: string;
  variant_id: string;
  product_name: string;
  product_public_slug?: string | null;
  variant_name: string;
  image_url: string;
  unit_price: number | null;
  quantity: number;
  created_at: string;
}

interface CartNetworkRow {
  ip_address: string;
  captured_at: string;
  location?: NonNullable<AdminCart['networkDetails']>['location'];
}
interface CartRow {
  cart_delivery_details?: DeliveryDetailsRow | DeliveryDetailsRow[] | null;
  cart_network_details?: CartNetworkRow | CartNetworkRow[] | null;
  delivery_pin_code?: string | null;
  delivery_pin_location?: Cart['deliveryPinLocation'];
  delivery_pin_checked_at?: string | null;
  delivery_estimate?: Cart['deliveryEstimate'];
  id: string;
  user_id: string;
  reference: string;
  status: Cart['status'];
  created_at: string;
  updated_at: string;
  expires_at: string;
  whatsapp_started_at: string | null;
  cart_items?: CartItemRow[];
}
interface CouponRow { code: string; percent?: number; max_discount_rupees?: number; minimum_subtotal_rupees?: number }
interface DeliveryDetailsRow {
  details: DeliveryDetails;
  welcome_coupons?: CouponRow | CouponRow[] | null;
  campaign_coupons?: CouponRow | CouponRow[] | null;
}

const CART_COLUMNS =
  'id, user_id, reference, status, created_at, updated_at, expires_at, whatsapp_started_at, delivery_pin_code, delivery_pin_location, delivery_pin_checked_at, delivery_estimate, cart_delivery_details(details,welcome_coupons(code,percent,max_discount_rupees,minimum_subtotal_rupees),campaign_coupons(code,percent,max_discount_rupees,minimum_subtotal_rupees)), cart_items(id, product_id, variant_id, product_name, product_public_slug, variant_name, image_url, unit_price, quantity, created_at)';
const LOCAL_CART_KEY = 'luvia-cart';
const CART_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

const mapItem = (row: CartItemRow): CartItem => ({
  id: row.id,
  productId: row.product_id,
  variantId: row.variant_id,
  productName: row.product_name,
  productSlug: row.product_public_slug ?? undefined,
  variantName: row.variant_name,
  image: normalizeProductImageUrl(row.image_url),
  unitPrice: row.unit_price,
  quantity: row.quantity,
});

// Newest additions appear first. Sorting on created_at (never touched by
// quantity updates) keeps an item anchored in place while its quantity
// changes, unlike updated_at which would make the row jump to the top.
export const sortCartItemsByCreatedAt = (items: CartItemRow[]) =>
  [...items].sort((left, right) => {
    const leftCreatedAt = new Date(left.created_at).getTime();
    const rightCreatedAt = new Date(right.created_at).getTime();
    return rightCreatedAt - leftCreatedAt;
  });

const mapCoupon = (row?: CouponRow | null): CartCoupon | null =>
  row && typeof row.percent === 'number' && typeof row.max_discount_rupees === 'number' && typeof row.minimum_subtotal_rupees === 'number'
    ? { code: row.code, percent: row.percent, maxDiscountRupees: row.max_discount_rupees, minimumSubtotalRupees: row.minimum_subtotal_rupees }
    : null;

const mapCart = (row: CartRow): Cart => {
  const delivery = Array.isArray(row.cart_delivery_details) ? row.cart_delivery_details[0] : row.cart_delivery_details;
  const coupon = Array.isArray(delivery?.welcome_coupons) ? delivery.welcome_coupons[0] : delivery?.welcome_coupons;
  const campaign = Array.isArray(delivery?.campaign_coupons) ? delivery.campaign_coupons[0] : delivery?.campaign_coupons;
  return {
  deliveryDetails: delivery?.details ?? null,
  welcomeCouponCode: coupon?.code ?? campaign?.code ?? null,
  coupon: mapCoupon(coupon ?? campaign),
  deliveryPinCode: row.delivery_pin_code ?? null,
  deliveryPinLocation: row.delivery_pin_location ?? null,
  deliveryPinCheckedAt: row.delivery_pin_checked_at ?? null,
  deliveryEstimate: row.delivery_estimate ?? null,
  id: row.id,
  reference: row.reference,
  status: row.status,
  updatedAt: row.updated_at,
  expiresAt: row.expires_at,
  whatsappStartedAt: row.whatsapp_started_at,
  items: sortCartItemsByCreatedAt(row.cart_items ?? []).map(mapItem),
  };
};

const createLocalCart = (): Cart => {
  const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase();
  const now = new Date();
  return {
    id: crypto.randomUUID(),
    reference: `CRT-${suffix}`,
    status: 'active',
    updatedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + CART_LIFETIME_MS).toISOString(),
    whatsappStartedAt: null,
    items: [],
  };
};

const readLocalCart = (): Cart => {
  try {
    const stored = localStorage.getItem(LOCAL_CART_KEY);
    if (!stored) return createLocalCart();
    const cart = JSON.parse(stored) as Cart;
    if (new Date(cart.expiresAt).getTime() <= Date.now()) return createLocalCart();
    return {
      ...cart,
      items: cart.items.map((item) => ({
        ...item,
        image: normalizeProductImageUrl(item.image),
      })),
    };
  } catch {
    return createLocalCart();
  }
};

const writeLocalCart = (cart: Cart) => {
  localStorage.setItem(LOCAL_CART_KEY, JSON.stringify(cart));
  return cart;
};

const refreshLocalCart = (cart: Cart): Cart => {
  const now = new Date();
  return {
    ...cart,
    status: 'active',
    updatedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + CART_LIFETIME_MS).toISOString(),
    whatsappStartedAt: null,
  };
};

const ensureCartSession = async () => {
  const supabase = await loadSupabase();
  if (!supabase) return null;
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw new Error(`Unable to restore your cart session: ${sessionError.message}`);
  if (sessionData.session) return sessionData.session.user;

  const captchaToken = await requestCartCaptcha();
  const { data, error } = await supabase.auth.signInAnonymously(
    captchaToken ? { options: { captchaToken } } : undefined,
  );
  if (error) {
    throw new Error(
      `Unable to create an anonymous cart session: ${error.message}. Enable anonymous sign-ins in Supabase Auth settings.`,
    );
  }
  if (!data.user) throw new Error('Supabase did not return an anonymous cart user.');
  return data.user;
};

const loadRemoteCart = async (createIfMissing = false): Promise<Cart> => {
  const supabase = await loadSupabase();
  if (!supabase) throw new Error('Supabase is not configured.');
  const user = await ensureCartSession();
  if (!user) throw new Error('Unable to identify the cart owner.');

  const { data: existing, error: loadError } = await supabase
    .from('carts')
    .select(CART_COLUMNS)
    .eq('user_id', user.id)
    .maybeSingle();
  if (loadError) throw new Error(`Unable to load your cart: ${loadError.message}`);

  if (existing && new Date((existing as CartRow).expires_at).getTime() > Date.now()) {
    return mapCart(existing as CartRow);
  }

  if (!createIfMissing) return createLocalCart();

  if (existing) {
    const { error: clearError } = await supabase
      .from('cart_items')
      .delete()
      .eq('cart_id', (existing as CartRow).id);
    if (clearError) throw new Error(`Unable to clear the expired cart: ${clearError.message}`);

    const { data, error } = await supabase
      .from('carts')
      .update({
        status: 'active',
        updated_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + CART_LIFETIME_MS).toISOString(),
        whatsapp_started_at: null,
        delivery_pin_code: null,
        delivery_pin_location: null,
        delivery_pin_checked_at: null,
        delivery_estimate: null,
      })
      .eq('id', (existing as CartRow).id)
      .select(CART_COLUMNS)
      .single();
    if (error) throw new Error(`Unable to renew your cart: ${error.message}`);
    return mapCart(data as CartRow);
  }

  const { data, error } = await supabase
    .from('carts')
    .insert({ user_id: user.id })
    .select(CART_COLUMNS)
    .single();
  if (error) {
    const { data: racedCart, error: reloadError } = await supabase
      .from('carts')
      .select(CART_COLUMNS)
      .eq('user_id', user.id)
      .single();
    if (reloadError) throw new Error(`Unable to create your cart: ${error.message}`);
    return mapCart(racedCart as CartRow);
  }
  return mapCart(data as CartRow);
};

const touchRemoteCart = async (cartId: string): Promise<Cart> => {
  const supabase = await loadSupabase();
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase
    .from('carts')
    .update({
      status: 'active',
      updated_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + CART_LIFETIME_MS).toISOString(),
      whatsapp_started_at: null,
    })
    .eq('id', cartId)
    .select(CART_COLUMNS)
    .single();
  if (error) throw new Error(`Unable to refresh your cart: ${error.message}`);
  return mapCart(data as CartRow);
};

export async function fetchCart(): Promise<Cart> {
  const supabase = await loadSupabase();
  if (!isSupabaseConfigured) return writeLocalCart(readLocalCart());
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error(`Unable to restore your cart session: ${error.message}`);
  if (!data.session) return createLocalCart();
  return loadRemoteCart();
}
export async function reorderCustomerOrder(orderId: string): Promise<ReorderResult & { cart: Cart }> {
  const supabase = await loadSupabase();
  if (!supabase) throw new Error('Supabase is not configured.');
  const cart = await loadRemoteCart(true);
  const { data, error } = await supabase.rpc('reorder_customer_order', { target_order_id: orderId, target_cart_id: cart.id });
  if (error) throw new Error(`Unable to reorder: ${error.message}`);
  if (!data || !Number.isInteger(data.added) || data.added < 0 || !Array.isArray(data.skipped)
    || !data.skipped.every((item: ReorderResult['skipped'][number]) => item && typeof item.productName === 'string'
      && typeof item.variantName === 'string' && typeof item.reason === 'string')) {
    throw new Error('Invalid reorder response. Check your cart before retrying.');
  }
  try {
    return { ...data, cart: await fetchCart() };
  } catch (failure) {
    throw new Error(`Reorder was saved, but the cart could not refresh. Open your cart before retrying. ${failure instanceof Error ? failure.message : ''}`);
  }
}

export async function addProductToCart(
  product: Product,
  variant: ProductVariant,
): Promise<Cart> {
  const minimumQuantity = normalizeMinimumOrderQuantity(product.minimumOrderQuantity);
  const supabase = await loadSupabase();
  if (!isSupabaseConfigured || !supabase) {
    const current = readLocalCart();
    const existing = current.items.find(
      (item) => item.productId === product.id && item.variantId === variant.id,
    );
    const items = existing
      ? current.items.map((item) =>
          item.id === existing.id
            ? { ...item, quantity: getNextCartQuantity(item.quantity, minimumQuantity) }
            : item,
        )
      : [
          {
            id: crypto.randomUUID(),
            productId: product.id,
            variantId: variant.id,
            productName: product.name,
            productSlug: product.publicSlug,
            variantName: variant.name,
            image: variant.image,
            unitPrice: getPublicVariantPrice(product, variant),
            quantity: minimumQuantity,
          },
          ...current.items,
        ];
    return writeLocalCart({ ...refreshLocalCart(current), items });
  }

  const cart = await loadRemoteCart(true);
  const existing = cart.items.find(
    (item) => item.productId === product.id && item.variantId === variant.id,
  );
  const values = {
    cart_id: cart.id,
    product_id: product.id,
    variant_id: variant.id,
    product_name: product.name,
    product_public_slug: product.publicSlug ?? null,
    variant_name: variant.name,
    image_url: variant.image,
    unit_price: getPublicVariantPrice(product, variant),
    quantity: getNextCartQuantity(existing?.quantity ?? 0, minimumQuantity),
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabase
    .from('cart_items')
    .upsert(values, { onConflict: 'cart_id,product_id,variant_id' });
  if (error) throw new Error(`Unable to add this product to your cart: ${error.message}`);
  return touchRemoteCart(cart.id);
}

export async function updateCartItemQuantity(
  itemId: string,
  quantity: number,
  minimumQuantity = 1,
): Promise<Cart> {
  const supabase = await loadSupabase();
  const nextQuantity = clampCartQuantity(quantity, minimumQuantity);
  if (!isSupabaseConfigured || !supabase) {
    const current = readLocalCart();
    return writeLocalCart({
      ...refreshLocalCart(current),
      items: current.items.map((item) =>
        item.id === itemId ? { ...item, quantity: nextQuantity } : item,
      ),
    });
  }

  const cart = await loadRemoteCart();
  const { error } = await supabase
    .from('cart_items')
    .update({ quantity: nextQuantity, updated_at: new Date().toISOString() })
    .eq('id', itemId)
    .eq('cart_id', cart.id);
  if (error) throw new Error(`Unable to update the cart quantity: ${error.message}`);
  return touchRemoteCart(cart.id);
}

export async function removeCartItem(itemId: string): Promise<Cart> {
  const supabase = await loadSupabase();
  if (!isSupabaseConfigured || !supabase) {
    const current = readLocalCart();
    if (current.items.length === 1 && current.items[0].id === itemId) {
      localStorage.removeItem(LOCAL_CART_KEY);
      return createLocalCart();
    }
    return writeLocalCart({
      ...refreshLocalCart(current),
      items: current.items.filter((item) => item.id !== itemId),
    });
  }

  const cart = await loadRemoteCart();
  const isLastItem = cart.items.length === 1 && cart.items[0].id === itemId;
  if (isLastItem) {
    const { error } = await supabase.from('carts').delete().eq('id', cart.id);
    if (error) throw new Error(`Unable to delete the empty cart: ${error.message}`);
    return createLocalCart();
  }
  const { error } = await supabase
    .from('cart_items')
    .delete()
    .eq('id', itemId)
    .eq('cart_id', cart.id);
  if (error) throw new Error(`Unable to remove the cart item: ${error.message}`);
  return touchRemoteCart(cart.id);
}

export async function clearCart(): Promise<Cart> {
  const supabase = await loadSupabase();
  if (!isSupabaseConfigured || !supabase) {
    localStorage.removeItem(LOCAL_CART_KEY);
    return writeLocalCart(createLocalCart());
  }

  const cart = await loadRemoteCart();
  if (!cart.items.length) return createLocalCart();
  const { error } = await supabase.from('carts').delete().eq('id', cart.id);
  if (error) throw new Error(`Unable to delete your cart: ${error.message}`);
  return createLocalCart();
}

export async function updateCartDeliveryPin(value: string): Promise<Cart> {
  const pin = normalizeDeliveryPin(value);
  const supabase = await loadSupabase();
  if (!isSupabaseConfigured) {
    if (pin) throw new Error('PIN verification requires the online catalogue. Please leave it blank or try again online.');
    const cart = readLocalCart();
    if (!cart.items.length) throw new Error('Add a product before saving a delivery pincode.');
    return writeLocalCart({ ...cart, deliveryPinCode: null, deliveryPinLocation: null, deliveryPinCheckedAt: null, deliveryEstimate: null });
  }
  if (!supabase) throw new Error('Supabase is not configured.');
  const cart = await loadRemoteCart();
  if (!cart.items.length) throw new Error('Add a product before saving a delivery pincode.');
  if (pin) {
    const { error } = await supabase.functions.invoke('verify-delivery-pin', { body: { cartId: cart.id, pin } });
    if (error) {
      let message = error.message;
      if ('context' in error && error.context instanceof Response) {
        const payload: unknown = await error.context.json();
        if (payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string') message = payload.error;
      }
      throw new Error(message);
    }
    return loadRemoteCart();
  }
  const { data, error } = await supabase.from('carts')
    .update({ delivery_pin_code: null, delivery_pin_location: null, delivery_pin_checked_at: null, delivery_estimate: null, updated_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + CART_LIFETIME_MS).toISOString() })
    .eq('id', cart.id).select(CART_COLUMNS).single();
  if (error) throw new Error(`Unable to save your delivery pincode: ${error.message}`);
  return mapCart(data as CartRow);
}

export async function markCartWhatsAppStarted(): Promise<Cart> {
  const supabase = await loadSupabase();
  if (!isSupabaseConfigured || !supabase) {
    const current = readLocalCart();
    const now = new Date().toISOString();
    return writeLocalCart({
      ...current,
      status: 'whatsapp_started',
      whatsappStartedAt: now,
      updatedAt: now,
    });
  }

  const cart = await loadRemoteCart();
  const now = new Date().toISOString();
  const { error } = await supabase
    .from('carts')
    .update({
      status: 'whatsapp_started',
      whatsapp_started_at: now,
      updated_at: now,
      expires_at: new Date(Date.now() + CART_LIFETIME_MS).toISOString(),
    })
    .eq('id', cart.id);
  if (error) throw new Error(`Unable to mark the cart enquiry: ${error.message}`);
  return loadRemoteCart();
}

export async function fetchAdminCarts(): Promise<AdminCart[]> {
  const supabase = await loadSupabase();
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase
    .from('carts')
    .select(`${CART_COLUMNS},cart_network_details(ip_address,captured_at,location)`)
    .gte('expires_at', new Date().toISOString())
    .order('updated_at', { ascending: false });
  if (error) throw new Error(`Unable to load customer carts: ${error.message}`);
  return (data as CartRow[])
    .filter((row) => (row.cart_items?.length ?? 0) > 0)
    .map((row) => {
      const network = Array.isArray(row.cart_network_details)
        ? row.cart_network_details[0] : row.cart_network_details;
      return {
        ...mapCart(row),
        userId: row.user_id,
        createdAt: row.created_at,
        networkDetails: network ? {
          ipAddress: network.ip_address, capturedAt: network.captured_at,
          location: network.location ?? null,
        } : null,
      };
    });
}

export async function saveCartDeliveryDetails(details: DeliveryDetails): Promise<Cart> {
  const validation = validateDeliveryDetails(details);
  if (validation) throw new Error(validation);
  const client = await loadSupabase();
  if (!client) throw new Error('Delivery details require an online cart.');
  const cart = await loadRemoteCart();
  if (cart.deliveryPinCode !== details.pincode || !cart.deliveryPinCheckedAt || isDeliveryEstimateOutdated(cart)) {
    await updateCartDeliveryPin(details.pincode);
  }
  const { error } = await client.rpc('save_cart_delivery_details', { target_cart_id: cart.id, delivery: details });
  if (error) throw new Error(`Unable to save delivery details: ${error.message}`);
  return loadRemoteCart();
}

export async function selectCartWelcomeCoupon(code: string): Promise<Cart> {
  const client = await loadSupabase();
  if (!client) throw new Error('Coupons require an online cart.');
  const cart = await loadRemoteCart();
  const { error } = await client.rpc('select_cart_coupon', { target_cart_id: cart.id, coupon_code: code });
  if (error) throw new Error(`Unable to select coupon: ${error.message}`);
  return loadRemoteCart();
}

export async function redeemAdminCartCoupon(cartId: string): Promise<void> {
  const client = await loadSupabase();
  if (!client) throw new Error('Coupon redemption requires an online admin session.');
  const { error } = await client.rpc('redeem_cart_coupon_manually', { target_cart_id: cartId });
  if (error) throw new Error(`Unable to record coupon use: ${error.message}`);
}

export async function captureCartNetwork(cartId: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  const supabase = await loadSupabase();
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.functions.invoke('capture-cart-network', { body: { cartId } });
  if (error) throw new Error(`Unable to record cart network information: ${error.message}`);
}

export async function deleteAdminCart(cartId: string): Promise<void> {
  const supabase = await loadSupabase();
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('carts').delete().eq('id', cartId);
  if (error) throw new Error(`Unable to delete the customer cart: ${error.message}`);
}

export async function fetchCartSessionBlocks(): Promise<CartSessionBlock[]> {
  const supabase = await loadSupabase();
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.from('cart_session_blocks')
    .select('user_id,created_at').order('created_at', { ascending: false });
  if (error) throw new Error(`Unable to load blocked cart sessions: ${error.message}`);
  return data.map(row => ({ userId: row.user_id, createdAt: row.created_at }));
}

export async function setCartSessionBlocked(userId: string, blocked: boolean): Promise<void> {
  const supabase = await loadSupabase();
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = blocked
    ? await supabase.from('cart_session_blocks').upsert({ user_id: userId }, { ignoreDuplicates: true })
    : await supabase.from('cart_session_blocks').delete().eq('user_id', userId);
  if (error) throw new Error(`Unable to ${blocked ? 'block' : 'unblock'} the cart session: ${error.message}`);
}
