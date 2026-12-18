import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import Header from '../Header';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { fetchCategorySettings } from '../../services/categories';
import type { CategorySettings } from '../../types/product';
import AdminLogin from './AdminLogin';
import AdminMfa from './AdminMfa';
import CategoryManager from './CategoryManager';
import CartManager from './CartManager';
import CustomerOrders from '../CustomerOrders';
import { fetchAdminLiveOrders } from '../../services/customer';
import CustomerSummary from './CustomerSummary';
import ProductManager from './ProductManager';
import InventoryManager from './InventoryManager';
import HamperDraftManager from './HamperDraftManager';
import ProductDiscountManager from './ProductDiscountManager';
import BulkPricingCalculator from './BulkPricingCalculator';
import ProductUploadForm from './ProductUploadForm';
import AdminImageLibrary from './AdminImageLibrary';
import SellerSalesDashboard from './SellerSalesDashboard';
import TickerManager from './TickerManager';
import AdminWorkspace from './AdminWorkspace';
import SalesSnapshotWorkspace from './SalesSnapshotWorkspace';
import WelcomeOfferManager from './WelcomeOfferManager';
import CouponGenerator from './CouponGenerator';
import AdminUsers from './AdminUsers';
import ArtisanManager from './ArtisanManager';
import CustomerLoveManager from './CustomerLoveManager';
import MarketingDashboard from './MarketingDashboard';
import IntegrationSettings from './IntegrationSettings';
import SpotlightSettings from './SpotlightSettings';
import InstagramProductSettings from './InstagramProductSettings';
import MaterialsPanel from './MaterialsPanel';
import PaymentGateways from './PaymentGateways';
import { hasGatewayTestReturn } from './sandboxReturn';
import InvoiceManager from './InvoiceManager';
import type { CustomerOrder } from '../../types/customer';

const ADMIN_MANIFEST_HREF = `${import.meta.env.BASE_URL}admin-manifest.webmanifest`;

interface Props {
  onProductPublished: () => Promise<void>;
}

export default function AdminPage({ onProductPublished }: Props) {
  const [invoiceOrder, setInvoiceOrder] = useState<CustomerOrder | null>(null);
  const [snapshotRefreshKey, setSnapshotRefreshKey] = useState(0);
  const [salesRefreshKey, setSalesRefreshKey] = useState(0);
  const [artisansOpened, setArtisansOpened] = useState(false);
  const [customerLoveOpened, setCustomerLoveOpened] = useState(false);
  const [marketingOpened, setMarketingOpened] = useState(false);
  const [materialsOpened, setMaterialsOpened] = useState(false);
  // The customer shop manifest is linked by default (see vite.config.ts) so
  // it can be installed as its own app. While the admin console is open,
  // swap that link to admin-manifest.webmanifest so installing from #admin
  // creates a separate "Luvia Admin" app instead, then restore it on exit.
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const previousHref = link?.getAttribute('href') ?? null;
    if (link) link.setAttribute('href', ADMIN_MANIFEST_HREF);
    return () => {
      if (link && previousHref) link.setAttribute('href', previousHref);
    };
  }, []);

  const [productRefreshKey, setProductRefreshKey] = useState(0);
  const [productSection, setProductSection] = useState<'products' | 'inventory' | 'hampers' | 'bulk'>('products');
  const [imageLibraryOpened, setImageLibraryOpened] = useState(false);
  const [imageLibraryActive, setImageLibraryActive] = useState(false);
  const [inventoryOpened, setInventoryOpened] = useState(false);
  const [hampersOpened, setHampersOpened] = useState(false);
  const [bulkOpened, setBulkOpened] = useState(false);
  const [pricingRefreshKey, setPricingRefreshKey] = useState(0);
  const [categorySettings, setCategorySettings] = useState<CategorySettings[]>([]);
  const categories = categorySettings.filter(category => !category.isSeasonal).map((category) => category.name);
  const [session, setSession] = useState<Session | null>(null);
  const [isCheckingSession, setIsCheckingSession] = useState(isSupabaseConfigured);
  // Supabase re-emits SIGNED_IN / TOKEN_REFRESHED whenever the tab becomes
  // visible again. Keying the access check on the user id (rather than the
  // session object) keeps the console mounted through those refreshes, so
  // half-filled forms aren't wiped when the admin switches apps and returns.
  const sessionUserId = session?.user.id ?? null;
  const [adminCheck, setAdminCheck] = useState<{ userId: string; isAdmin: boolean; verified: boolean; locked: boolean } | null>(
    null,
  );
  const isAdmin =
    sessionUserId && adminCheck?.userId === sessionUserId ? adminCheck.isAdmin : null;
  const [authError, setAuthError] = useState<string | null>(null);
  const [activityError, setActivityError] = useState<string | null>(null);
  const [accessRefresh, setAccessRefresh] = useState(0);
  const verified = adminCheck?.userId === sessionUserId && adminCheck?.verified === true;

  useEffect(() => {
    if (!isAdmin || !verified || adminCheck?.locked) return;
    const previous = document.body.getAttribute('data-allow-media-save');
    document.body.setAttribute('data-allow-media-save', '');
    return () => {
      if (previous === null) document.body.removeAttribute('data-allow-media-save');
      else document.body.setAttribute('data-allow-media-save', previous);
    };
  }, [isAdmin, verified, adminCheck?.locked]);

  useEffect(() => {
    if (!supabase || !isAdmin || !verified || adminCheck?.locked) return;
    const client = supabase;
    let active = true;
    let inFlight = false;
    let lastAttempt = 0;
    const touch = () => {
      if (!active || inFlight || document.visibilityState !== 'visible' || Date.now() - lastAttempt < 30000) return;
      inFlight = true;
      lastAttempt = Date.now();
      void (async () => {
        try {
          const { data, error } = await client.rpc('touch_admin_session');
          if (!active) return;
          if (error || data !== true) {
            lastAttempt = 0;
            setActivityError(`Unable to extend admin verification: ${error?.message ?? 'Invalid server response.'} Your session may require verification again.`);
          } else setActivityError(null);
        } catch (failure: unknown) {
          if (!active) return;
          lastAttempt = 0;
          setActivityError(`Unable to extend admin verification: ${failure instanceof Error ? failure.message : 'Network error'}. Your session may require verification again.`);
        } finally { inFlight = false; }
      })();
    };
    const onActivity = (event: Event) => { if (event.isTrusted) touch(); };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    for (const event of events) document.addEventListener(event, onActivity, { passive: true });
    touch();
    return () => {
      active = false;
      for (const event of events) document.removeEventListener(event, onActivity);
    };
  }, [isAdmin, verified, adminCheck?.locked, sessionUserId]);

  useEffect(() => {
    if (!supabase) return;

    const client = supabase;
    void client.auth.getSession().then(({ data, error }) => {
      if (error) setAuthError(`Unable to restore the admin session: ${error.message}`);
      setSession(data.session);
      setIsCheckingSession(false);
    });

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setIsCheckingSession(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase || !sessionUserId) return;

    const client = supabase;
    let isCurrent = true;
    const check = () => void client.rpc('admin_access_status').then(({ data, error }) => {
      if (!isCurrent) return;
      if (error || typeof data?.isAdmin !== 'boolean' || typeof data?.verified !== 'boolean' || typeof data?.locked !== 'boolean') {
        setAuthError(`Unable to verify catalogue access: ${error?.message ?? 'Invalid access response.'}`);
        setAdminCheck({ userId: sessionUserId, isAdmin: false, verified: false, locked: true });
        return;
      }
      setAuthError(null);
      setAdminCheck({ userId: sessionUserId, isAdmin: data.isAdmin, verified: data.verified, locked: data.locked });
    });
    check();
    const timer = window.setInterval(check, 30000);

    return () => {
      isCurrent = false;
      window.clearInterval(timer);
    };
  }, [sessionUserId, session?.access_token, accessRefresh]);

  useEffect(() => {
    if (!isAdmin || !verified) return;

    void fetchCategorySettings(true).then(
      (nextCategories) => setCategorySettings(nextCategories),
      (error: unknown) =>
        setAuthError(error instanceof Error ? error.message : 'Unable to load categories.'),
    );
  }, [isAdmin, verified]);

  if (!isSupabaseConfigured) {
    return (
      <main className="min-h-screen bg-cream px-4 py-12">
        <div className="mx-auto max-w-xl rounded-2xl border border-mustard/40 bg-white p-6 shadow-lg">
          <h1 className="font-heading text-3xl font-bold text-cocoa">Admin setup required</h1>
          <p className="mt-3 text-cocoa/75">
            Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> to
            your environment, then rebuild the site.
          </p>
          <a href="./" className="mt-5 inline-block font-semibold text-cocoa underline">
            Back to catalogue
          </a>
        </div>
      </main>
    );
  }

  if (isCheckingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-cream text-cocoa">
        Checking admin session…
      </div>
    );
  }

  if (!session) {
    return <AdminLogin />;
  }

  const signOut = async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) setAuthError(`Unable to sign out: ${error.message}`);
  };

  if (isAdmin === null) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-cream text-cocoa">
        Verifying catalogue access…
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <main className="min-h-screen bg-cream px-4 py-12">
        <div className="mx-auto max-w-xl rounded-2xl border border-red-200 bg-white p-6 shadow-lg">
          <h1 className="font-heading text-3xl font-bold text-cocoa">Access not authorized</h1>
          <p className="mt-3 text-cocoa/75">
            This account is signed in but is not listed in the Supabase{' '}
            <code>catalogue_admins</code> table.
          </p>
          {authError && <p className="mt-3 text-sm text-red-700">{authError}</p>}
          <button
            type="button"
            onClick={() => void signOut()}
            className="mt-5 rounded-full bg-cocoa px-5 py-2 font-semibold text-cream"
          >
            Sign out
          </button>
        </div>
      </main>
    );
  }

  if (adminCheck?.locked) return <main className="min-h-screen bg-cream p-8 text-cocoa">
    <h1 className="font-heading text-2xl font-bold">Admin access temporarily locked</h1>
    <p className="mt-3">The project administrator has blocked admin operations for security. Customer shopping remains available.</p>
    <button type="button" onClick={() => void signOut()} className="mt-4 min-h-11 underline">Sign out</button>
  </main>;
  if (!verified) return <AdminMfa onSignOut={signOut} onVerified={async () => {
    if (!supabase) throw new Error('Admin verification requires an online connection.');
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    setSession(data.session); setAccessRefresh(value => value + 1);
  }} />;

  const handleProductChanged = async () => {
    await onProductPublished();
    setProductRefreshKey((current) => current + 1);
  };

  const handleCategoryChanged = async () => {
    const nextCategories = await fetchCategorySettings(true);
    setCategorySettings(nextCategories);
    await onProductPublished();
    setProductRefreshKey((current) => current + 1);
  };

  return (
    <div className="min-h-screen bg-cream">
      <Header showShippingTicker={false} showInstallPrompt={false} showHeading={false} showSocialLinks={false} compact />
      <main className="mx-auto max-w-6xl px-3 py-4 sm:px-4 sm:py-8">
        <div className="mb-4 flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm sm:mb-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-heading text-sm font-semibold uppercase tracking-widest text-mustard-dark">
              Catalogue admin
            </p>
            <h1 className="font-heading text-2xl font-bold text-cocoa sm:text-3xl">
              Manage catalogue
            </h1>
            <p className="mt-1 truncate text-xs text-cocoa/65 sm:text-sm">
              {session.user.email}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:gap-3">
            <a
              href="./"
              className="rounded-full border-2 border-mustard px-3 py-2 text-center text-sm font-semibold text-cocoa sm:px-4"
            >
              View catalogue
            </a>
            <button
              type="button"
              onClick={() => void signOut()}
              className="rounded-full bg-cocoa px-3 py-2 text-sm font-semibold text-cream sm:px-4"
            >
              Sign out
            </button>
          </div>
        </div>

        {authError && (
          <p className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {authError}
          </p>
        )}
        {activityError && <p role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{activityError}</p>}

        <AdminWorkspace initialSection={hasGatewayTestReturn() ? 'Settings' : 'Products'} onSectionChange={section => {
          setImageLibraryActive(section === 'Asset library');
          if (section === 'Financial snapshots') setSnapshotRefreshKey(current => current + 1);
          if (section === 'Artisans') setArtisansOpened(true);
          if (section === 'Customer Love') setCustomerLoveOpened(true);
          if (section === 'Marketing') setMarketingOpened(true);
          if (section === 'Materials') setMaterialsOpened(true);
          if (section === 'Asset library') setImageLibraryOpened(true);
        }}>{{
          Products: <>
            <nav aria-label="Product tools" className="flex flex-wrap gap-2 rounded-2xl bg-white p-2 shadow-sm">
              <button type="button" aria-pressed={productSection === 'products'} onClick={() => setProductSection('products')}
                className={`min-h-11 rounded-xl px-4 text-sm font-semibold ${productSection === 'products' ? 'bg-cocoa text-cream' : 'text-cocoa hover:bg-mustard/20'}`}>Products</button>
              <button type="button" aria-pressed={productSection === 'inventory'} onClick={() => { setInventoryOpened(true); setProductSection('inventory'); }}
                className={`min-h-11 rounded-xl px-4 text-sm font-semibold ${productSection === 'inventory' ? 'bg-cocoa text-cream' : 'text-cocoa hover:bg-mustard/20'}`}>Inventory</button>
              <button type="button" aria-pressed={productSection === 'hampers'} onClick={() => { setHampersOpened(true); setProductSection('hampers'); }}
                className={`min-h-11 rounded-xl px-4 text-sm font-semibold ${productSection === 'hampers' ? 'bg-cocoa text-cream' : 'text-cocoa hover:bg-mustard/20'}`}>Hampers</button>
              <button type="button" aria-pressed={productSection === 'bulk'} onClick={() => { setBulkOpened(true); setProductSection('bulk'); }}
                className={`min-h-11 rounded-xl px-4 text-sm font-semibold ${productSection === 'bulk' ? 'bg-cocoa text-cream' : 'text-cocoa hover:bg-mustard/20'}`}>Bulk pricing</button>
            </nav>
            <div hidden={productSection !== 'products'} className="space-y-4">
              <ProductUploadForm categories={categories} onPublished={handleProductChanged}
                onCategoryCreated={name => setCategorySettings(current => [...current, { name, priority: 100 }])} />
              <ProductManager categories={categories} refreshKey={productRefreshKey} salesRefreshKey={salesRefreshKey} onChanged={handleProductChanged}
                onPricingChanged={() => setPricingRefreshKey(current => current + 1)} />
              <ProductDiscountManager refreshKey={productRefreshKey + pricingRefreshKey} onChanged={handleProductChanged} />
            </div>
            <div hidden={productSection !== 'inventory'}>
              {inventoryOpened && <InventoryManager refreshKey={productRefreshKey} onChanged={handleProductChanged} />}
            </div>
            <div hidden={productSection !== 'hampers'}>
              {hampersOpened && <HamperDraftManager />}
            </div>
            <div hidden={productSection !== 'bulk'}>
              {bulkOpened && <BulkPricingCalculator refreshKey={productRefreshKey + pricingRefreshKey} />}
            </div>
          </>,
          'Asset library': imageLibraryOpened ? <AdminImageLibrary active={imageLibraryActive} /> : null,
          Orders: <><CustomerOrders loadOrders={fetchAdminLiveOrders} admin onInvoice={order => {
            setInvoiceOrder(order);
            document.getElementById('invoice-manager')?.scrollIntoView({ behavior: 'smooth' });
          }} />
            <InvoiceManager onlineOrder={invoiceOrder} onClearOnline={() => setInvoiceOrder(null)} /><CartManager /></>,
          Customers: <CustomerSummary />,
          'Customer Love': customerLoveOpened ? <CustomerLoveManager /> : null,
          Artisans: artisansOpened ? <ArtisanManager /> : null,
          Sales: <SellerSalesDashboard refreshKey={productRefreshKey + pricingRefreshKey} onSalesChanged={() => setSalesRefreshKey(current => current + 1)} />,
          Materials: materialsOpened ? <MaterialsPanel /> : null,
          'Financial snapshots': <SalesSnapshotWorkspace refreshKey={snapshotRefreshKey} />,
          Marketing: marketingOpened ? <MarketingDashboard /> : null,
          Settings: <>
            <PaymentGateways />
            <SpotlightSettings />
            <InstagramProductSettings />
            <IntegrationSettings />
            <AdminUsers />
            <WelcomeOfferManager />
            <CouponGenerator />
            <CategoryManager categories={categorySettings} onChanged={handleCategoryChanged} />
            <TickerManager />
          </>,
        }}</AdminWorkspace>
      </main>
    </div>
  );
}
