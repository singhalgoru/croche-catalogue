import type { Page, Route } from '@playwright/test';

export interface ProductRow {
  product_making_videos?: {
    title?: string;
    video_url: string; poster_url: string; duration_seconds: number; width: number; height: number;
  } | null;
  id: string;
  sku?: string | null;
  sort_order: number;
  name: string;
  category: string;
  description: string;
  seo_description?: string | null;
  color: string;
  in_stock: boolean;
  available_quantity: number;
  image_path: string;
  image_url: string;
  published: boolean;
  published_at: string | null;
  featured: boolean;
  price: number | null;
  show_price: boolean;
  created_at: string;
  product_variants: VariantRow[];
}

export interface VariantRow {
  id: string;
  product_id: string;
  name: string;
  color: string;
  price: number | null;
  in_stock: boolean;
  image_path: string;
  image_url: string;
  sort_order: number;
  product_variant_images: GalleryImageRow[];
}

export interface GalleryImageRow {
  id: string;
  variant_id: string;
  image_path: string;
  image_url: string;
  sort_order: number;
}

export interface MockCatalogueState {
  /** Access token a mocked password-reset email link would carry, set once a reset is requested. */
  recoveryAccessToken?: string;
  categories: string[];
  categorySettings: Record<string, { priority: number; isSeasonal?: boolean; visible?: boolean; productIds?: string[]; overview?: string; shortDescription?: string; coverImage?: string; featuredTicker?: boolean; imageHotspots?: { productId: string; variantId?: string; x: number; y: number }[]; subcollections?: { id: string; slug: string; title: string; description: string; visible: boolean; metaTitle: string; questions: [string, string][]; productIds: string[]; coverImage: string }[] }>;
  products: ProductRow[];
  carts: CartRow[];
  cartSessionBlocks: { user_id: string; created_at: string }[];
  tickerMessages: TickerMessageRow[];
  spotlight: { product_id: string | null; eyebrow: string | null; heading: string | null; description: string | null; link_label: string | null };
}

export interface TickerMessageRow {
  id: string;
  message: string;
  is_active: boolean;
  sort_order: number;
}

export interface CartItemRow {
  id: string;
  cart_id: string;
  product_id: string;
  variant_id: string;
  product_name: string;
  variant_name: string;
  image_url: string;
  unit_price: number | null;
  quantity: number;
  created_at: string;
  updated_at: string;
}

export interface CartRow {
  delivery_pin_code?: string | null;
  delivery_pin_location?: { districts: string[]; states: string[]; country: 'India' } | null;
  delivery_pin_checked_at?: string | null;
  id: string;
  user_id: string;
  reference: string;
  status: 'active' | 'whatsapp_started';
  created_at: string;
  updated_at: string;
  expires_at: string;
  whatsapp_started_at: string | null;
  cart_items: CartItemRow[];
}

const image =
  'http://supabase.test/storage/v1/object/public/product-images/seed/mock.png';
const imageBuffer = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z4l8AAAAASUVORK5CYII=',
  'base64',
);

const adminUser = {
  id: 'admin-user',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'admin@luvia.test',
  email_confirmed_at: '2026-01-01T00:00:00.000Z',
  phone: '',
  confirmed_at: '2026-01-01T00:00:00.000Z',
  last_sign_in_at: '2026-01-01T00:00:00.000Z',
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: {},
  identities: [],
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  is_anonymous: false,
};

const anonymousUser = {
  ...adminUser,
  id: 'anonymous-user',
  email: '',
  email_confirmed_at: null,
  confirmed_at: null,
  app_metadata: { provider: 'anonymous', providers: ['anonymous'] },
  is_anonymous: true,
};

const encodeTokenPart = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

const createAccessToken = (user = adminUser) => {
  const now = Math.floor(Date.now() / 1000);
  return `${encodeTokenPart({ alg: 'HS256', typ: 'JWT' })}.${encodeTokenPart({
    aud: 'authenticated',
    exp: now + 3600,
    iat: now,
    role: 'authenticated',
    sub: user.id,
    email: user.email,
  })}.test-signature`;
};

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({
    status,
    contentType: 'application/json',
    headers: { 'access-control-expose-headers': 'content-range' },
    body: JSON.stringify(body),
  });

const defaultProducts = (): ProductRow[] => [
  {
    id: 'product-1',
    sort_order: 0,
    name: 'Rose Charm',
    category: 'Charms',
    description: 'A detailed handmade rose charm for bags and keys.',
    color: '#f6c453',
    in_stock: true,
    image_path: 'seed/rose.jpg',
    image_url: image,
    published: true,
    published_at: '2025-01-01T00:00:00.000Z',
    featured: true,
    price: 349,
    show_price: true,
    created_at: '2026-01-01T00:00:00.000Z',
    product_variants: [
      {
        id: 'variant-1',
        product_id: 'product-1',
        name: 'Rose Pink',
        color: '#f6c453',
        price: null,
        in_stock: true,
        available_quantity: 3,
        image_path: 'seed/rose.jpg',
        image_url: image,
        sort_order: 0,
        product_variant_images: [
          {
            id: 'gallery-1',
            variant_id: 'variant-1',
            image_path: 'seed/rose-angle.jpg',
            image_url: image,
            sort_order: 0,
          },
        ],
      },
      {
        id: 'variant-2',
        product_id: 'product-1',
        name: 'Ivory',
        color: '#fffaf0',
        price: null,
        in_stock: false,
        available_quantity: 0,
        image_path: 'seed/rose-ivory.jpg',
        image_url: image,
        sort_order: 1,
        product_variant_images: [],
      },
    ],
  },
  {
    id: 'product-2',
    sort_order: 2,
    name: 'Flower Coaster',
    category: 'Home Decor',
    description: 'A cheerful crochet coaster for a cosy table setting.',
    color: '#e2a933',
    in_stock: false,
    image_path: 'seed/coaster.jpg',
    image_url: image,
    published: true,
    published_at: '2025-01-02T00:00:00.000Z',
    featured: false,
    price: 249,
    show_price: false,
    created_at: '2026-01-02T00:00:00.000Z',
    product_variants: [
      {
        id: 'variant-3',
        product_id: 'product-2',
        name: 'Standard',
        color: '#e2a933',
        price: null,
        in_stock: false,
        available_quantity: 0,
        image_path: 'seed/coaster.jpg',
        image_url: image,
        sort_order: 0,
        product_variant_images: [],
      },
    ],
  },
  {
    id: 'product-3',
    sort_order: 1,
    name: 'New Heart Charm',
    category: 'Charms',
    description: 'A newly published crochet heart charm.',
    color: '#d96c75',
    in_stock: true,
    image_path: 'seed/heart.jpg',
    image_url: image,
    published: true,
    published_at: new Date().toISOString(),
    featured: false,
    price: null,
    show_price: false,
    created_at: '2026-01-03T00:00:00.000Z',
    product_variants: [
      {
        id: 'variant-4',
        product_id: 'product-3',
        name: 'Standard',
        color: '#d96c75',
        price: null,
        in_stock: true,
        available_quantity: 1,
        image_path: 'seed/heart.jpg',
        image_url: image,
        sort_order: 0,
        product_variant_images: [],
      },
    ],
  },
];

const getRequestBody = <T>(route: Route) => route.request().postDataJSON() as T;

export const createMockDraftStorage = () => ({
  rows: new Map<string, { id: string; version: number; payload: unknown; updated_at: string }>(),
  files: new Map<string, { body: Buffer; contentType: string }>(),
});

export async function installMockSupabase(
  page: Page,
  draftStorage = createMockDraftStorage(),
): Promise<MockCatalogueState> {
  let skuSequence = 0;
  const state: MockCatalogueState = {
    categories: ['Charms', 'Home Decor', 'Empty Category'],
    categorySettings: {
      Charms: { priority: 20 },
      'Home Decor': { priority: 10 },
      'Empty Category': { priority: 30 },
    },
    products: defaultProducts(),
    spotlight: { product_id: null, eyebrow: null, heading: null, description: null, link_label: null },
    carts: [],
    cartSessionBlocks: [],
    tickerMessages: [
      {
        id: 'ticker-1',
        message: '🚚 Shipping available across India',
        is_active: true,
        sort_order: 0,
      },
      {
        id: 'ticker-2',
        message: 'Fresh crochet gifts added weekly',
        is_active: true,
        sort_order: 1,
      },
      {
        id: 'ticker-3',
        message: 'Hidden ticker message',
        is_active: false,
        sort_order: 2,
      },
    ],
  };
  let currentUser = adminUser;
  let customerUser: typeof adminUser | null = null;
  let pendingCustomerEmail = '';
  let pendingCustomerPassword = '';
  let customerPassword = '';
  let pendingSignupDetails: Record<string, unknown> | null = null;
  let customerProfile: Record<string, unknown> | null = null;
  let customerAddresses: { id: string; details: Record<string, unknown>; is_default: boolean }[] = [];
  let nextAddressId = 2;
  const draftRows = draftStorage.rows;
  const draftFiles = draftStorage.files;
  const sessionFor = (user: typeof adminUser, refreshToken: string) => ({
    access_token: createAccessToken(user), token_type: 'bearer', expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: refreshToken, user,
  });

  await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/, (route) => route.abort());
  await page.route('https://connect.facebook.net/**', (route) => route.abort());

  await page.route('http://supabase.test/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const { pathname } = url;

    if (pathname === '/auth/v1/token') {
      if (url.searchParams.get('grant_type') === 'password') {
        const body = getRequestBody<{ email: string; password: string }>(route);
        if (body.email !== adminUser.email) {
          if (!customerUser || body.email !== customerUser.email || !customerPassword || body.password !== customerPassword) {
            await json(route, { error: 'invalid_grant', error_description: 'Invalid login credentials',
              code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
            return;
          }
          currentUser = customerUser;
          await json(route, sessionFor(customerUser, 'customer-refresh-token'));
          return;
        }
      }
      currentUser = adminUser;
      const session = {
        access_token: createAccessToken(adminUser),
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: 'test-refresh-token',
        user: adminUser,
      };
      await json(route, session);
      return;
    }

    if (pathname === '/auth/v1/signup') {
      currentUser = anonymousUser;
      const session = {
        access_token: createAccessToken(anonymousUser),
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: 'anonymous-refresh-token',
        user: anonymousUser,
      };
      await json(route, session);
      return;
    }

    if (pathname === '/auth/v1/user') {
      const recoveryToken = state.recoveryAccessToken;
      if (customerUser && recoveryToken && request.headers().authorization === `Bearer ${recoveryToken}`) {
        currentUser = customerUser;
      }
      if (request.method() === 'PUT') {
        const body = getRequestBody<{ email?: string; password?: string }>(route);
        if (body.email) {
          pendingCustomerEmail = body.email;
          pendingCustomerPassword = body.password ?? '';
        } else if (body.password && customerUser && currentUser.id === customerUser.id) {
          customerPassword = body.password;
        }
      }
      await json(route, currentUser);
      return;
    }

    if (pathname === '/auth/v1/recover') {
      const body = getRequestBody<{ email: string }>(route);
      // Like Supabase, always succeed so the response does not reveal which emails have accounts.
      if (customerUser && body.email === customerUser.email) state.recoveryAccessToken = createAccessToken(customerUser);
      await json(route, {});
      return;
    }

    if (pathname === '/auth/v1/otp') {
      const body = getRequestBody<{ email: string; create_user: boolean }>(route);
      if (!customerUser || body.email !== customerUser.email || body.create_user !== false) {
        await json(route, { msg: 'Registered customer required.' }, 400);
      } else await json(route, {});
      return;
    }

    if (pathname === '/auth/v1/verify') {
      const body = getRequestBody<{ email: string; token: string; type: string }>(route);
      if (body.token !== '123456' || (body.type === 'email_change'
        ? body.email !== pendingCustomerEmail : body.email !== customerUser?.email)) {
        await json(route, { msg: 'Expired or invalid verification code.' }, 403);
        return;
      }
      if (body.type === 'email_change') {
        customerUser = { ...currentUser, email: body.email, is_anonymous: false,
          email_confirmed_at: new Date().toISOString(), confirmed_at: new Date().toISOString() };
        customerPassword = pendingCustomerPassword;
        customerProfile = pendingSignupDetails;
        customerAddresses = customerProfile ? [{ id: 'address-1', details: customerProfile, is_default: true }] : [];
        pendingSignupDetails = null;
      }
      if (!customerUser) { await json(route, { msg: 'Customer not found.' }, 400); return; }
      currentUser = customerUser;
      await json(route, { access_token: createAccessToken(currentUser), token_type: 'bearer',
        expires_in: 3600, refresh_token: 'customer-refresh-token', user: currentUser });
      return;
    }

    if (pathname === '/auth/v1/logout') {
      await route.fulfill({ status: 204 });
      return;
    }

    if (pathname === '/rest/v1/rpc/stage_customer_signup') {
      if (currentUser.is_anonymous !== true) {
        await json(route, { message: 'Only guest sessions can start signup.' }, 400);
        return;
      }
      pendingSignupDetails = getRequestBody<{ signup_details: Record<string, unknown> }>(route).signup_details;
      await route.fulfill({ status: 204 });
      return;
    }

    if (pathname === '/rest/v1/customer_addresses' && request.method() === 'GET') {
      const isCustomer = customerUser && currentUser.id === customerUser.id;
      await json(route, isCustomer ? customerAddresses : []);
      return;
    }
    if (pathname === '/rest/v1/rpc/get_customer_orders') {
      await json(route, []);
      return;
    }
    if (pathname === '/rest/v1/rpc/get_admin_live_orders') {
      await json(route, []);
      return;
    }
    if (pathname === '/rest/v1/checkout_settings') {
      await json(route, { id: true, live_enabled: false });
      return;
    }
    if (pathname === '/rest/v1/rpc/get_live_checkout_recovery' || pathname === '/rest/v1/rpc/get_live_checkout_status') {
      await json(route, null);
      return;
    }
    if (pathname === '/rest/v1/rpc/get_admin_customer_summary') {
      await json(route, { total: 0, verified: 0, pendingActivation: 0, welcomeEmailsSent: 0, totalPurchases: 0, customers: [] });
      return;
    }
    if (pathname === '/rest/v1/rpc/get_test_account_sales_order_ids') {
      await json(route, []);
      return;
    }

    if (pathname === '/rest/v1/rpc/save_customer_address') {
      const body = getRequestBody<{ address_id: string | null; address: Record<string, unknown>; make_default: boolean }>(route);
      const details = { ...body.address, email: customerUser?.email ?? '' };
      let id = body.address_id;
      if (id) customerAddresses = customerAddresses.map(address => address.id === id ? { ...address, details } : address);
      else {
        id = `address-${nextAddressId++}`;
        customerAddresses.push({ id, details, is_default: customerAddresses.length === 0 });
      }
      if (body.make_default) customerAddresses = customerAddresses.map(address => ({ ...address, is_default: address.id === id }));
      customerProfile = customerAddresses.find(address => address.is_default)?.details ?? customerProfile;
      await json(route, id);
      return;
    }

    if (pathname === '/rest/v1/rpc/delete_customer_address') {
      const { address_id: id } = getRequestBody<{ address_id: string }>(route);
      const removed = customerAddresses.find(address => address.id === id);
      customerAddresses = customerAddresses.filter(address => address.id !== id);
      if (removed?.is_default && customerAddresses[0]) customerAddresses[0].is_default = true;
      customerProfile = customerAddresses.find(address => address.is_default)?.details ?? customerProfile;
      await route.fulfill({ status: 204 });
      return;
    }

    if (pathname === '/rest/v1/customer_profiles' && request.method() === 'GET') {
      const profile = customerUser && currentUser.id === customerUser.id && customerProfile
        ? { details: customerProfile } : null;
      const wantsObject = (request.headers().accept ?? '').includes('vnd.pgrst.object');
      if (wantsObject) {
        if (profile) await json(route, profile);
        else await json(route, { code: 'PGRST116', message: 'No rows' }, 406);
      } else await json(route, profile ? [profile] : []);
      return;
    }

    if (pathname === '/rest/v1/rpc/list_customer_love') {
      await json(route, []);
      return;
    }

    if (pathname === '/rest/v1/rpc/is_catalogue_admin') {
      await json(route, currentUser.is_anonymous !== true);
      return;
    }
    if (pathname === '/rest/v1/rpc/product_pattern_product_ids' || pathname === '/rest/v1/rpc/list_product_patterns') {
      await json(route, []);
      return;
    }
    if (pathname === '/rest/v1/rpc/admin_access_status') {
      await json(route, { isAdmin: currentUser.is_anonymous !== true, verified: true, locked: false });
      return;
    }
    if (pathname === '/rest/v1/rpc/touch_admin_session') {
      await json(route, true);
      return;
    }

    if (pathname === '/rest/v1/product_profit_margins' && request.method() === 'DELETE') {
      await json(route, []);
      return;
    }

    if (pathname === '/rest/v1/rpc/bulk_update_product_descriptions') {
      const body = getRequestBody<{ changes: Array<{
        id: string; description: string; seoDescription: string;
        originalDescription: string; originalSeoDescription: string;
      }> }>(route);
      const conflict = body.changes.some(change => {
        const product = state.products.find(item => item.id === change.id);
        return !product || product.description !== change.originalDescription ||
          (product.seo_description ?? '') !== change.originalSeoDescription;
      });
      if (conflict) { await json(route, { message: 'Products changed; no changes saved.' }, 409); return; }
      for (const change of body.changes) {
        const product = state.products.find(item => item.id === change.id)!;
        product.description = change.description;
        product.seo_description = change.seoDescription || null;
      }
      await json(route, body.changes.length);
      return;
    }

    if (pathname === '/rest/v1/rpc/record_variant_sale') {
      const body = getRequestBody<{ target_variant_id: string; sold_quantity: number }>(route);
      const product = state.products.find((item) =>
        item.product_variants.some((variant) => variant.id === body.target_variant_id),
      );
      const variant = product?.product_variants.find(
        (item) => item.id === body.target_variant_id,
      );
      if (!product || !variant || body.sold_quantity < 1 || body.sold_quantity > variant.available_quantity) {
        await json(route, { message: 'Not enough inventory is available for this sale.' }, 400);
        return;
      }

      variant.available_quantity -= body.sold_quantity;
      variant.in_stock = variant.in_stock && variant.available_quantity > 0;
      product.in_stock = product.product_variants.some((item) => item.in_stock);
      await json(route, null);
      return;
    }

    if (pathname === '/rest/v1/rpc/add_variant_stock') {
      const body = getRequestBody<{ target_variant_id: string; added_quantity: number }>(route);
      const product = state.products.find((item) =>
        item.product_variants.some((variant) => variant.id === body.target_variant_id),
      );
      const variant = product?.product_variants.find(
        (item) => item.id === body.target_variant_id,
      );
      if (!product || !variant || body.added_quantity < 1) {
        await json(route, { message: 'Unable to add stock.' }, 400);
        return;
      }
      variant.available_quantity += body.added_quantity;
      variant.in_stock = true;
      product.in_stock = true;
      await json(route, null);
      return;
    }

    if (pathname === '/rest/v1/rpc/reorder_catalogue_products') {
      const body = getRequestBody<{ ordered_product_ids: string[] }>(route);
      if (currentUser.is_anonymous) {
        await json(route, { message: 'Admin access required.' }, 403);
        return;
      }
      if (
        body.ordered_product_ids.length !== state.products.length ||
        new Set(body.ordered_product_ids).size !== state.products.length ||
        body.ordered_product_ids.some(
          (id) => !state.products.some((product) => product.id === id),
        )
      ) {
        await json(
          route,
          { message: 'Product ordering must include every product exactly once.' },
          400,
        );
        return;
      }
      body.ordered_product_ids.forEach((id, sortOrder) => {
        const product = state.products.find((item) => item.id === id);
        if (product) product.sort_order = sortOrder;
      });
      await json(route, null);
      return;
    }

    if (pathname === '/rest/v1/cart_session_blocks') {
      const userId = url.searchParams.get('user_id')?.replace(/^eq\./, '');
      if (request.method() === 'GET') await json(route, state.cartSessionBlocks);
      else if (request.method() === 'POST') {
        const body = getRequestBody<{ user_id: string }>(route);
        if (!state.cartSessionBlocks.some(block => block.user_id === body.user_id)) {
          state.cartSessionBlocks.push({ user_id: body.user_id, created_at: new Date().toISOString() });
        }
        await json(route, []);
      } else if (request.method() === 'DELETE') {
        state.cartSessionBlocks = state.cartSessionBlocks.filter(block => block.user_id !== userId);
        await json(route, []);
      } else await json(route, { message: 'Unsupported block operation' }, 400);
      return;
    }
    if (pathname === '/rest/v1/carts') {
      const userId = url.searchParams.get('user_id')?.replace(/^eq\./, '');
      const cartId = url.searchParams.get('id')?.replace(/^eq\./, '');
      const wantsSingle = request.headers()['accept']?.includes('application/vnd.pgrst.object+json');

      if (request.method() === 'GET') {
        const carts = state.carts.filter(
          (cart) => (!userId || cart.user_id === userId) && (!cartId || cart.id === cartId),
        );
        await json(route, wantsSingle ? (carts[0] ?? null) : carts);
        return;
      }

      if (request.method() === 'POST') {
        const body = getRequestBody<{ user_id: string }>(route);
        const now = new Date().toISOString();
        const cart: CartRow = {
          id: `cart-${state.carts.length + 1}`,
          user_id: body.user_id,
          reference: `CRT-TEST000${state.carts.length + 1}`,
          status: 'active',
          created_at: now,
          updated_at: now,
          expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
          whatsapp_started_at: null,
          cart_items: [],
        };
        state.carts.push(cart);
        await json(route, wantsSingle ? cart : [cart], 201);
        return;
      }

      if (request.method() === 'PATCH') {
        const changes = getRequestBody<Partial<CartRow>>(route);
        const cart = state.carts.find((candidate) => candidate.id === cartId);
        if (cart) Object.assign(cart, changes);
        await json(route, wantsSingle ? cart : cart ? [cart] : []);
        return;
      }

      if (request.method() === 'DELETE') {
        state.carts = state.carts.filter((cart) => cart.id !== cartId);
        await json(route, []);
        return;
      }
    }

    if (pathname === '/rest/v1/ticker_messages') {
      const id = url.searchParams.get('id')?.replace(/^eq\./, '');
      const activeOnly = url.searchParams.get('is_active') === 'eq.true';

      if (request.method() === 'GET') {
        const messages = state.tickerMessages
          .filter((item) => (!id || item.id === id) && (!activeOnly || item.is_active))
          .sort((left, right) => left.sort_order - right.sort_order);
        await json(route, messages);
        return;
      }

      if (request.method() === 'POST') {
        const body = getRequestBody<Omit<TickerMessageRow, 'id'>>(route);
        state.tickerMessages.push({
          ...body,
          id: `ticker-${state.tickerMessages.length + 1}`,
        });
        await json(route, [], 201);
        return;
      }

      if (request.method() === 'PATCH') {
        const item = state.tickerMessages.find((candidate) => candidate.id === id);
        if (item) Object.assign(item, getRequestBody<Partial<TickerMessageRow>>(route));
        await json(route, []);
        return;
      }

      if (request.method() === 'DELETE') {
        state.tickerMessages = state.tickerMessages.filter((item) => item.id !== id);
        await json(route, []);
        return;
      }
    }

    if (pathname === '/rest/v1/cart_items') {
      const cartId = url.searchParams.get('cart_id')?.replace(/^eq\./, '');
      const itemId = url.searchParams.get('id')?.replace(/^eq\./, '');
      const cart = state.carts.find((candidate) => candidate.id === cartId);

      if (request.method() === 'POST') {
        const body = getRequestBody<Omit<CartItemRow, 'id' | 'created_at'>>(route);
        const targetCart = state.carts.find((candidate) => candidate.id === body.cart_id);
        if (!targetCart) {
          await json(route, { message: 'Cart not found' }, 404);
          return;
        }
        const existing = targetCart.cart_items.find(
          (item) =>
            item.product_id === body.product_id && item.variant_id === body.variant_id,
        );
        if (existing) {
          Object.assign(existing, body);
        } else {
          targetCart.cart_items.push({
            ...body,
            id: `cart-item-${Date.now()}`,
            created_at: new Date().toISOString(),
          });
        }
        await json(route, []);
        return;
      }

      const containingCart =
        cart ?? state.carts.find((candidate) => candidate.cart_items.some((item) => item.id === itemId));

      if (request.method() === 'PATCH' && containingCart) {
        const item = containingCart.cart_items.find((candidate) => candidate.id === itemId);
        if (item) Object.assign(item, getRequestBody<Partial<CartItemRow>>(route));
        await json(route, []);
        return;
      }

      if (request.method() === 'DELETE' && containingCart) {
        containingCart.cart_items = containingCart.cart_items.filter(
          (item) => (itemId ? item.id !== itemId : false),
        );
        await json(route, []);
        return;
      }
    }

    if (pathname === '/rest/v1/rpc/rename_catalogue_category') {
      const body = getRequestBody<{ current_name: string; replacement_name: string }>(route);
      state.categories = state.categories.map((category) =>
        category === body.current_name ? body.replacement_name : category,
      );
      state.categorySettings[body.replacement_name] =
        state.categorySettings[body.current_name] ?? { priority: 100 };
      delete state.categorySettings[body.current_name];
      state.products = state.products.map((product) =>
        product.category === body.current_name
          ? { ...product, category: body.replacement_name }
          : product,
      );
      await route.fulfill({ status: 204 });
      return;
    }

    if (pathname === '/rest/v1/rpc/update_catalogue_category_priority') {
      const body = getRequestBody<{
        category_name: string;
        category_priority: number;
      }>(route);
      state.categorySettings[body.category_name] = {
        ...state.categorySettings[body.category_name],
        priority: body.category_priority,
      };
      await route.fulfill({ status: 204 });
      return;
    }

    if (pathname === '/rest/v1/rpc/save_seasonal_category' || pathname === '/rest/v1/rpc/save_category_content' || pathname === '/rest/v1/rpc/save_category_content_with_summary') {
      const body = getRequestBody<{ category_name: string; selected_product_ids: string[]; show_category: boolean;
        category_overview: string; category_summary?: string; feature_in_ticker: boolean; category_cover_image?: string; category_hotspots?: { productId: string; x: number; y: number }[] }>(route);
      const current = state.categorySettings[body.category_name];
      const previous = current.coverImage ?? '';
      if (body.feature_in_ticker && body.show_category) {
        for (const settings of Object.values(state.categorySettings)) settings.featuredTicker = false;
      }
      Object.assign(current, { ...(current.isSeasonal ? { productIds: body.selected_product_ids } : {}), visible: body.show_category ?? true,
        overview: body.category_overview, ...(body.category_summary !== undefined ? { shortDescription: body.category_summary } : {}), featuredTicker: body.feature_in_ticker && body.show_category,
        coverImage: body.category_cover_image ?? previous, imageHotspots: body.category_hotspots ?? [] });
      await json(route, previous);
      return;
    }

    if (pathname === '/rest/v1/categories') {
      if (request.method() === 'GET') {
        await json(
          route,
          state.categories
            .map((name) => ({
              name,
              sort_order: state.categorySettings[name]?.priority ?? 100,
              is_seasonal: state.categorySettings[name]?.isSeasonal ?? false,
              visible: state.categorySettings[name]?.visible ?? true,
              overview: state.categorySettings[name]?.overview ?? '',
              short_description: state.categorySettings[name]?.shortDescription ?? null,
              cover_image_url: state.categorySettings[name]?.coverImage ?? '',
              image_hotspots: state.categorySettings[name]?.imageHotspots ?? [],
              featured_ticker: state.categorySettings[name]?.featuredTicker ?? false,
              seasonal_category_products: (state.categorySettings[name]?.productIds ?? []).map(product_id => ({ product_id })),
              subcollections: (state.categorySettings[name]?.subcollections ?? []).map(item => ({
                id: item.id, slug: item.slug, title: item.title, description: item.description, visible: item.visible,
                meta_title: item.metaTitle, questions: item.questions, cover_image_url: item.coverImage,
                subcollection_products: item.productIds.map(product_id => ({ product_id })),
              })),
            }))
            .sort(
              (left, right) =>
                left.sort_order - right.sort_order ||
                left.name.localeCompare(right.name),
            ),
        );
        return;
      }

      if (request.method() === 'POST') {
        const body = getRequestBody<{ name: string; is_seasonal?: boolean }>(route);
        state.categories.push(body.name);
        state.categorySettings[body.name] = { priority: 100, ...(body.is_seasonal ? { isSeasonal: true } : {}) };
        await route.fulfill({ status: 201 });
        return;
      }

      if (request.method() === 'DELETE') {
        const name = url.searchParams.get('name')?.replace(/^eq\./, '');
        state.categories = state.categories.filter((category) => category !== name);
        if (name) delete state.categorySettings[name];
        await route.fulfill({ status: 204 });
        return;
      }
    }

    if (pathname === '/rest/v1/homepage_spotlight_settings') {
      const wantsSingle = request.headers().accept?.includes('application/vnd.pgrst.object+json');
      await json(route, wantsSingle ? state.spotlight : [state.spotlight]);
      return;
    }

    if (pathname === '/rest/v1/rpc/update_homepage_spotlight') {
      const body = getRequestBody<{ p_product_id: string | null; p_eyebrow: string; p_heading: string; p_description: string; p_link_label: string }>(route);
      state.spotlight = { product_id: body.p_product_id, eyebrow: body.p_eyebrow || null,
        heading: body.p_heading || null, description: body.p_description || null, link_label: body.p_link_label || null };
      await json(route, true);
      return;
    }

    if (pathname === '/rest/v1/products') {
      if (request.method() === 'GET') {
        const publishedOnly = url.searchParams.get('published') === 'eq.true';
        const id = url.searchParams.get('id')?.replace(/^eq\./, '');
        const products = (publishedOnly
          ? state.products.filter((product) => product.published)
          : state.products
        )
          .filter((product) => !id || product.id === id)
          .sort(
            (left, right) =>
              (url.searchParams.get('order')?.startsWith('sort_order.desc')
                ? right.sort_order - left.sort_order
                : left.sort_order - right.sort_order) ||
              left.created_at.localeCompare(right.created_at),
          );
        const limit = Number(url.searchParams.get('limit'));
        const limitedProducts = limit > 0 ? products.slice(0, limit) : products;
        const wantsSingle = request.headers()['accept']?.includes('application/vnd.pgrst.object+json');
        await json(route, wantsSingle ? limitedProducts[0] : limitedProducts);
        return;
      }

      if (request.method() === 'POST') {
        const body = getRequestBody<
          Omit<ProductRow, 'id' | 'created_at' | 'published_at' | 'product_variants'>
        >(route);
        const product: ProductRow = {
          ...body,
          sku: `LUV-${String(++skuSequence).padStart(6, '0')}`,
          id: `product-${state.products.length + 1}`,
          created_at: new Date().toISOString(),
          published_at: body.published ? new Date().toISOString() : null,
          product_variants: [],
        };
        state.products.push(product);
        await json(route, product, 201);
        return;
      }

      const id = url.searchParams.get('id')?.replace(/^eq\./, '');
      const index = state.products.findIndex((product) => product.id === id);

      if (request.method() === 'PATCH' && index >= 0) {
        const changes = getRequestBody<Partial<ProductRow>>(route);
        if (changes.published && !state.products[index].published) {
          changes.published_at = new Date().toISOString();
        }
        state.products[index] = { ...state.products[index], ...changes };
        await json(route, state.products[index]);
        return;
      }

      if (request.method() === 'DELETE') {
        state.products = state.products.filter((product) => product.id !== id);
        await route.fulfill({ status: 204 });
        return;
      }
    }

    if (pathname === '/rest/v1/product_variants') {
      if (request.method() === 'POST') {
        const body = getRequestBody<
          | Omit<VariantRow, 'id'>
          | Array<Omit<VariantRow, 'id'>>
        >(route);
        const additions = (Array.isArray(body) ? body : [body]).map((variant, index) => ({
          ...variant,
          id: `variant-${state.products.reduce(
            (count, product) => count + product.product_variants.length,
            1,
          ) + index}`,
          product_variant_images: [] as GalleryImageRow[],
        }));
        for (const variant of additions) {
          const product = state.products.find((item) => item.id === variant.product_id);
          product?.product_variants.push(variant);
        }
        await json(route, additions, 201);
        return;
      }

      const id = url.searchParams.get('id')?.replace(/^eq\./, '');
      const product = state.products.find((item) =>
        item.product_variants.some((variant) => variant.id === id),
      );
      const variantIndex = product?.product_variants.findIndex((variant) => variant.id === id) ?? -1;

      if (request.method() === 'PATCH' && product && variantIndex >= 0) {
        const changes = getRequestBody<Partial<VariantRow>>(route);
        product.product_variants[variantIndex] = {
          ...product.product_variants[variantIndex],
          ...changes,
        };
        await json(route, product.product_variants[variantIndex]);
        return;
      }

      if (request.method() === 'DELETE' && product) {
        product.product_variants = product.product_variants.filter((variant) => variant.id !== id);
        await route.fulfill({ status: 204 });
        return;
      }
    }

    if (pathname === '/rest/v1/product_variant_images') {
      const findVariant = (variantId: string) =>
        state.products
          .flatMap((product) => product.product_variants)
          .find((variant) => variant.id === variantId);

      if (request.method() === 'POST') {
        const body = getRequestBody<Omit<GalleryImageRow, 'id'>>(route);
        const created: GalleryImageRow = {
          ...body,
          id: `gallery-${Date.now()}-${Math.round(Math.random() * 1_000_000)}`,
        };
        findVariant(body.variant_id)?.product_variant_images.push(created);
        await json(route, [created], 201);
        return;
      }

      const id = url.searchParams.get('id')?.replace(/^eq\./, '');
      const variant = state.products
        .flatMap((product) => product.product_variants)
        .find((item) => item.product_variant_images.some((image) => image.id === id));
      const imageIndex = variant?.product_variant_images.findIndex((image) => image.id === id) ?? -1;

      if (request.method() === 'PATCH' && variant && imageIndex >= 0) {
        const changes = getRequestBody<Partial<GalleryImageRow>>(route);
        variant.product_variant_images[imageIndex] = {
          ...variant.product_variant_images[imageIndex],
          ...changes,
        };
        await json(route, [variant.product_variant_images[imageIndex]]);
        return;
      }

      if (request.method() === 'DELETE' && variant && imageIndex >= 0) {
        const [removed] = variant.product_variant_images.splice(imageIndex, 1);
        await json(route, [removed]);
        return;
      }

      // Row not found for this id: mirrors RLS blocking a write by matching
      // zero rows, so the app's defensive "no matching row" checks get
      // exercised in tests too.
      await json(route, []);
      return;
    }

    if (pathname === '/functions/v1/r2-images') {
      if (request.headers()['content-type']?.includes('application/json')) {
        const body = getRequestBody<{ action: string; paths: string[] }>(route);
        if (body.action === 'asset-sizes') {
          await json(route, { sizes: body.paths.map(path => ({
            path, fullBytes: 256, publicBytes: 1024, originalBytes: 512, originalKey: path, complete: true,
          })) });
          return;
        }
        if (body.action !== 'delete') throw new Error('Unsupported mock R2 action');
        await json(route, { deleted: body.paths.length });
        return;
      }
      const body = request.postDataBuffer()?.toString('utf8') ?? '';
      const imageId = body.match(/name="imageId"\r\n\r\n([^\r\n]+)/)?.[1];
      if (!imageId) throw new Error('Missing image ID in mock R2 upload');
      if (body.includes('archive-original')) {
        await json(route, { imageId });
      } else {
        await json(route, {
          imagePath: `r2:products/admin-user/${imageId}`,
          imageUrl: `https://images.luviacreations.com/products/admin-user/${imageId}.webp`,
        });
      }
      return;
    }
    if (pathname === '/functions/v1/capture-cart-network') {
      await json(route, { recorded: true });
      return;
    }

    if (pathname === '/functions/v1/verify-delivery-pin') {
      const body = getRequestBody<{ cartId: string; pin: string }>(route);
      if (body.pin !== '110001') {
        await json(route, { error: 'Enter a valid pincode or keep it empty.' }, 422);
        return;
      }
      const cart = state.carts.find(item => item.id === body.cartId);
      if (!cart) { await json(route, { error: 'Cart not found.' }, 400); return; }
      const location = { districts: ['Central Delhi'], states: ['Delhi'], country: 'India' as const };
      cart.delivery_pin_code = body.pin;
      cart.delivery_pin_location = location;
      cart.delivery_pin_checked_at = new Date().toISOString();
      await json(route, { location, checkedAt: cart.delivery_pin_checked_at });
      return;
    }
    if (pathname === '/functions/v1/analyze-product') {
      const body = getRequestBody<{ mode?: string }>(route);
      if (body.mode === 'variant-name') {
        await json(route, { name: 'Ocean Blue', color: '#3b82c4' });
        return;
      }
      await json(route, {
        name: 'AI Bunny',
        category: state.categories[0],
        description: 'A soft handmade crochet bunny suggested by Gemini.',
        seoDescription: 'Handmade crochet bunny with a pastel finish.',
        color: '#d8b4e2',
      });
      return;
    }

    if (pathname === '/functions/v1/optimize-image-prompt') {
      await json(route, {
        prompt:
          'Style on warm cream linen with soft morning light, subtle handmade gift props, and a premium crochet catalogue look.',
      });
      return;
    }

    if (pathname === '/functions/v1/enhance-product-image') {
      const body = getRequestBody<{ provider?: string }>(route);
      const provider = body.provider || 'auto';
      await json(route, {
        imageBase64:
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z4l8AAAAASUVORK5CYII=',
        mimeType: 'image/png',
        provider,
        model:
          provider === 'openai'
            ? 'dall-e-2'
            : provider === 'gemini'
              ? 'gemini-3.1-flash-image'
              : '@cf/black-forest-labs/flux-2-klein-9b',
      });
      return;
    }

    if (pathname === '/rest/v1/product_drafts') {
      const idFilter = url.searchParams.get('id')?.replace('eq.', '');
      const versionFilter = url.searchParams.get('version')?.replace('eq.', '');
      const single = (request.headers().accept ?? '').includes('vnd.pgrst.object');
      const method = request.method();
      if (method === 'GET') {
        const rows = [...draftRows.values()].filter((row) => !idFilter || row.id === idFilter)
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
        await json(route, rows);
        return;
      }
      if (method === 'POST') {
        const body = getRequestBody<{ id: string; payload: unknown; updated_at: string }>(route);
        const row = { id: body.id, version: 1, payload: body.payload, updated_at: body.updated_at };
        draftRows.set(row.id, row);
        await json(route, single ? row : [row], 201);
        return;
      }
      if (method === 'PATCH') {
        const body = getRequestBody<{ payload: unknown; version: number; updated_at: string }>(route);
        const current = idFilter ? draftRows.get(idFilter) : undefined;
        if (!current || String(current.version) !== versionFilter) {
          await json(route, []);
          return;
        }
        const row = { ...current, payload: body.payload, version: body.version, updated_at: body.updated_at };
        draftRows.set(row.id, row);
        await json(route, [row]);
        return;
      }
      if (method === 'DELETE') {
        if (idFilter) draftRows.delete(idFilter);
        await route.fulfill({ status: 204 });
        return;
      }
    }

    if (pathname.startsWith('/storage/v1/object/product-drafts')) {
      const path = decodeURIComponent(pathname.replace('/storage/v1/object/product-drafts', '').replace(/^\//, ''));
      if (request.method() === 'POST') {
        draftFiles.set(path, {
          body: request.postDataBuffer() ?? Buffer.alloc(0),
          contentType: request.headers()['content-type'] ?? 'application/octet-stream',
        });
        await json(route, { Key: `product-drafts/${path}` });
        return;
      }
      if (request.method() === 'GET') {
        const file = draftFiles.get(path);
        if (!file) {
          await json(route, { message: 'Object not found' }, 404);
          return;
        }
        await route.fulfill({ status: 200, contentType: 'image/png', body: imageBuffer });
        return;
      }
      if (request.method() === 'DELETE') {
        for (const removed of getRequestBody<{ prefixes: string[] }>(route).prefixes) draftFiles.delete(removed);
        await json(route, []);
        return;
      }
    }

    if (
      request.method() === 'GET' &&
      pathname.startsWith('/storage/v1/object/public/product-images/')
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: imageBuffer,
      });
      return;
    }

    if (
      pathname === '/storage/v1/object/product-images' ||
      pathname.startsWith('/storage/v1/object/product-images/')
    ) {
      await json(route, { Key: pathname.replace('/storage/v1/object/', '') });
      return;
    }

    await json(route, { message: `Unhandled test request: ${request.method()} ${pathname}` }, 500);
  });

  return state;
}
