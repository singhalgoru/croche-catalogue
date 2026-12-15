import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Product } from './types/product';
import App from './App';
import storeContent from './content/storeContent.json';
import styleGuide from './content/styleGuide.json';
vi.mock('./components/MobileNavigation', () => ({ default: () => null }));
vi.mock('./components/InstagramFeed', () => ({ default: () => <section aria-label="Instagram feed test stub" /> }));
vi.mock('./components/ProductInstagramBytes', () => ({ default: ({ productId }: { productId: string }) =>
  <section aria-label="Product Instagram test stub">{productId}</section> }));
vi.mock('./components/CustomerLove', () => ({ default: () => <section aria-label="Customer Love test stub" /> }));
vi.mock('./components/admin/AdminPage', () => ({ default: () => <div>Admin route test stub</div> }));
vi.mock('./services/artisans', async importOriginal => ({
  ...await importOriginal<typeof import('./services/artisans')>(),
  checkArtisanInvitation: vi.fn().mockResolvedValue('available'),
}));

const product: Product = {
  id: 'test-product', name: 'Test Coaster', category: 'Home', price: 100,
  showPrice: true, description: 'A handmade test coaster.', color: '#ffffff', inStock: true,
  image: '/coaster.webp', variants: [{
    id: 'variant-red', name: 'Red', color: '#ff0000', price: null, inStock: true,
    availableQuantity: 1, image: '/coaster.webp', imagePath: 'coaster.webp', gallery: [],
  }],
};
const addItem = vi.hoisted(() => vi.fn().mockResolvedValue(true));
let catalogueProducts = [product];
let catalogueLoading = false;
let catalogueSnapshot = false;
vi.mock('virtual:pwa-register/react', () => ({ useRegisterSW: vi.fn() }));
vi.mock('./hooks/useCatalogueProducts', () => ({
  useCatalogueProducts: () => ({
    products: catalogueProducts, categorySettings: [...new Set(catalogueProducts.map(item => item.category))]
      .map((name, priority) => ({ name, priority })),
    isLoading: catalogueLoading, loadError: null, refreshProducts: vi.fn(),
    hasCatalogueSnapshot: catalogueSnapshot,
    homepageMetadata: { title: 'Catalogue', description: 'Catalogue summary.', canonical: 'https://luviacreations.com/' },
  }),
}));
vi.mock('./hooks/useTickerMessages', () => ({ useTickerMessages: () => ['Shipping across India'] }));
vi.mock('./hooks/useCart', () => ({
  useCart: () => ({ itemCount: 0, cartUpdateCount: 0, cart: null, isBusy: false, addItem }),
}));
vi.mock('./hooks/useCustomerName', () => ({ useCustomerName: () => null }));
vi.mock('./services/analytics', () => ({
  trackEvent: vi.fn(), trackPageView: vi.fn(), trackProductSelected: vi.fn(), trackProductViewed: vi.fn(),
  trackWhatsAppEnquiry: vi.fn(), trackWhatsAppCart: vi.fn(), trackContactClick: vi.fn(),
}));
vi.mock('./components/ProductGrid', () => ({
  default: ({ onSelect, products, limit }: {
    onSelect: (product: Product) => void; products: Product[]; limit?: number;
  }) => {
    const visibleProducts = limit === undefined ? products : products.slice(0, limit);
    return <div>
      <button onClick={() => onSelect(product)}>Open test product</button>
      <output aria-label="Filtered products">{visibleProducts.map((item) => item.name).join(', ')}</output>
    </div>;
  },
}));

beforeEach(() => {
  catalogueProducts = [product];
  catalogueLoading = false;
  catalogueSnapshot = false;
  window.history.replaceState(null, '', '/');
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.stubGlobal('scrollTo', vi.fn());
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('Hybrid product navigation', () => {
  it('opens the admin route when the fragment changes before route effects run', async () => {
    function NavigateBeforeEffects() {
      useLayoutEffect(() => {
        window.history.pushState(null, '', '/#admin');
      }, []);
      return null;
    }
    render(<><App /><NavigateBeforeEffects /></>);
    await screen.findByText('Admin route test stub');
    expect(window.location.hash).toBe('#admin');
  });

  it('shows the Instagram feed on the homepage while catalogue data is loading', () => {
    catalogueLoading = true;
    catalogueSnapshot = false;
    render(<App />);
    expect(screen.getByRole('region', { name: 'Instagram feed test stub' })).toBeTruthy();
  });
  it.each([
    ...Object.values(storeContent.faqAnchors).map(id => ['/faq/', id]),
    ...storeContent.faqGroups.map(group => ['/faq/', group.id]),
    ['/terms-and-conditions/', 'policy-section-3'],
    ['/about/', 'contact-luvia'],
  ])('preserves the informational section %s#%s through route cleanup', async (path, id) => {
    window.history.replaceState(null, '', `${path}#${id}`);
    render(<App />);
    await waitFor(() => {
      expect(window.location.hash).toBe(`#${id}`);
      const target = document.getElementById(id);
      expect(target).not.toBeNull();
      if (target instanceof HTMLDetailsElement) expect(target.open).toBe(true);
    }, { timeout: 5000 });
  });
  it('preserves the founder position and places the style guide after shopping sections', () => {
    catalogueProducts = [{ ...product, featured: true, publishedAt: '2020-01-01T00:00:00Z' }];
    render(<App />);
    const spotlight = screen.getByRole('region', { name: 'Latest from Luvia' });
    const featured = screen.getByRole('region', { name: 'Featured products' });
    const instagram = screen.getByRole('region', { name: 'Instagram feed test stub' });
    const campaigns = screen.getByRole('region', { name: 'Explore gifting and customisation' });
    const catalogueHeading = screen.getByRole('heading', { name: 'Shop the Collection' });
    const customerLove = screen.getByRole('region', { name: 'Customer Love test stub' });
    const founder = screen.getByRole('heading', { name: storeContent.brandStory.teaser.title });
    const collections = screen.getByRole('navigation', { name: 'Explore collections' });
    const styleGuides = screen.getByRole('region', { name: styleGuide.homepage.multipleHeading });
    expect(within(founder.closest('section')!).getByText('A growing community of artisans')).toBeTruthy();
    expect(within(founder.closest('section')!).getByRole('link', { name: /Create with Luvia/ }).getAttribute('href')).toBe('#collaborate');
    expect(document.getElementById('collaborate')).not.toBeNull();
    expect(founder.compareDocumentPosition(collections) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(founder.compareDocumentPosition(styleGuides) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(spotlight.compareDocumentPosition(featured) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(featured.nextElementSibling).toBe(styleGuides);
    expect(styleGuides.compareDocumentPosition(instagram) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(spotlight.compareDocumentPosition(campaigns) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(campaigns.compareDocumentPosition(featured) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Make it your own' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Bulk orders & corporate gifting' })).toBeNull();
    expect(featured.compareDocumentPosition(catalogueHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(catalogueHeading.compareDocumentPosition(customerLove) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it.each(['collaborate', 'bulk-orders', 'products'])('anchors #%s after delayed catalogue loading while retaining PWA parameters', async id => {
    catalogueLoading = true;
    window.history.replaceState(null, '', `/?utm_source=pwa&utm_medium=app#${id}`);
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
    const { rerender } = render(<App />);
    expect(scroll).not.toHaveBeenCalled();
    catalogueLoading = false;
    rerender(<App />);
    await waitFor(() => expect(scroll).toHaveBeenCalledWith({ behavior: 'instant', block: 'start' }));
    expect(scroll.mock.instances.at(-1)).toBe(document.getElementById(id));
    expect(window.location.search).toBe('?utm_source=pwa&utm_medium=app');
    expect(window.location.hash).toBe(`#${id}`);
  });
  it('preserves and scrolls the collaboration anchor on a direct product page', async () => {
    window.history.replaceState(null, '', '/p/test-coaster/?utm_source=pwa#collaborate');
    render(<App />);
    await screen.findByRole('heading', { name: 'Test Coaster', level: 1 });
    const scroll = vi.mocked(HTMLElement.prototype.scrollIntoView);
    await waitFor(() => expect(scroll.mock.instances.at(-1)).toBe(document.getElementById('collaborate')));
    expect(window.location.hash).toBe('#collaborate');
    expect(window.location.search).toBe('?utm_source=pwa');
  });
  it('handles section hash changes and history without resetting the page to the top', async () => {
    render(<App />);
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
    window.history.pushState(null, '', '/#collaborate');
    fireEvent(window, new HashChangeEvent('hashchange'));
    await waitFor(() => expect(scroll.mock.instances.at(-1)).toBe(document.getElementById('collaborate')));
    scroll.mockClear();
    vi.mocked(window.scrollTo).mockClear();
    window.history.pushState(null, '', '/#products');
    fireEvent(window, new PopStateEvent('popstate'));
    await waitFor(() => expect(scroll.mock.instances.at(-1)).toBe(document.getElementById('products')));
    expect(window.scrollTo).not.toHaveBeenCalled();
  });
  it('returns from a product page to an anchored catalogue history entry', async () => {
    window.history.replaceState(null, '', '/?utm_source=pwa#collaborate');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Open test product' }));
    await screen.findByRole('heading', { name: 'Test Coaster', level: 1 });
    window.history.replaceState(null, '', '/?utm_source=pwa#collaborate');
    fireEvent(window, new PopStateEvent('popstate'));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Test Coaster', level: 1 })).toBeNull());
    const scroll = vi.mocked(HTMLElement.prototype.scrollIntoView);
    await waitFor(() => expect(scroll.mock.instances.at(-1)).toBe(document.getElementById('collaborate')));
    expect(window.location.hash).toBe('#collaborate');
  });
  it('preserves private artisan invitation fragments through route cleanup and navigation', async () => {
    const token = 'a'.repeat(64);
    window.history.replaceState(null, '', `/artisans/#invite=${token}`);
    render(<App />);
    expect(window.location.hash).toBe(`#invite=${token}`);
    await waitFor(() => expect(document.title).toBe('Create with Luvia: artisan application | Luvia Creations'));
    fireEvent(window, new PopStateEvent('popstate'));
    expect(window.location.hash).toBe(`#invite=${token}`);
    expect(document.title).toBe('Create with Luvia: artisan application | Luvia Creations');
  });
  it('introduces the founder story on the catalogue with a crawlable about link', () => {
    render(<App />);
    const teaser = screen.getByRole('region', { name: storeContent.brandStory.teaser.title });
    expect(teaser.querySelector('h2')?.textContent).toBe(`${storeContent.brandStory.teaser.title}™`);
    expect(within(teaser).getByText(storeContent.brandStory.teaser.text)).toBeTruthy();
    expect(within(teaser).getByText(storeContent.brandStory.teaser.mobileText)).toBeTruthy();
    expect(within(teaser).getByRole('img', { name: storeContent.brandStory.portrait.alt }).getAttribute('src')).toBe(storeContent.brandStory.portrait.thumbnail);
    expect(within(teaser).getByRole('img', { name: storeContent.brandStory.portrait.alt }).getAttribute('srcset'))
      .toContain(`${storeContent.brandStory.portrait.src} 450w`);
    expect(within(teaser).getByRole('link', { name: /Read.*story/ }).getAttribute('href')).toBe('/about/');
    expect(within(teaser).queryByRole('link', { name: 'Connect with Tanushree on LinkedIn' })).toBeNull();
    expect(teaser.parentElement?.firstElementChild).toBe(teaser);
  });
  it('renders watch pages with compact branding and the interactive footer, not the catalogue', () => {
    catalogueProducts = [{ ...product, materials: '**Cotton** yarn', makingVideo: {
      title: 'Handcrafting a coaster', videoUrl: 'https://videos.luviacreations.com/making-videos/test/video.mp4',
      posterUrl: 'https://videos.luviacreations.com/making-videos/test/poster.webp',
      durationSeconds: 20, width: 848, height: 478,
    } }];
    window.history.replaceState(null, '', '/watch/test-coaster/');
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Handcrafting a coaster', level: 1 })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: storeContent.homepage.headline })).toBeNull();
    expect(screen.getByRole('img', { name: /Luvia/ }).getAttribute('sizes')).toBe('48px');
    expect(screen.getByRole('button', { name: 'Open navigation' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close navigation' }));
    const footer = screen.getByRole('contentinfo');
    fireEvent.click(within(footer).getByRole('button', { name: 'Help & information' }));
    expect(within(footer).getByRole('link', { name: 'Contact on Instagram' })).toBeTruthy();
    expect(screen.queryByLabelText('Filtered products')).toBeNull();
    expect(screen.getByRole('link', { name: /View Test Coaster/ }).getAttribute('href')).toContain('/p/test-coaster/');
    expect(screen.getByRole('heading', { name: 'About Test Coaster', level: 2 })).toBeTruthy();
    expect(screen.getByText(/Materials:/).parentElement?.textContent).toContain('Cotton yarn');
    expect(document.querySelector('main video')?.getAttribute('preload')).toBe('none');
    expect(window.location.pathname).toBe('/watch/test-coaster/');
  });

  it('opens feedback as a dedicated page without requiring sign-in', async () => {
    window.history.replaceState(null, '', '/?page=feedback');
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Share feedback', level: 1 })).toBeTruthy();
    expect(await screen.findByRole('form', { name: 'Share feedback form' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to shop' }).getAttribute('href')).toBe('/');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(screen.getByRole('contentinfo')).queryByRole('form')).toBeNull();
  });
  it('preserves email-link credentials until the lazy authentication client consumes them', () => {
    window.history.replaceState(null, '', '/#access_token=test-callback&refresh_token=test-refresh&type=magiclink');
    render(<App />);
    expect(new URLSearchParams(window.location.hash.slice(1)).get('access_token')).toBe('test-callback');
  });

  it('opens the variant from a Reddit static path and preserves that share destination', async () => {
    catalogueProducts = [{ ...product, variants: [
      product.variants[0],
      { ...product.variants[0], id: 'variant-white', name: 'White', publicSlug: 'white', image: '/white.webp' },
    ] }];
    const description = document.createElement('meta');
    description.name = 'description';
    const social = document.createElement('meta');
    social.setAttribute('property', 'og:description');
    document.head.append(description, social);
    try {
      window.history.replaceState(null, '', '/p/test-coaster/variant/white/?utm_source=reddit');
      render(<App />);
      await screen.findByRole('heading', { name: 'Test Coaster', level: 1 });
      expect((await screen.findByRole('img', { name: 'Test Coaster — White' })).getAttribute('src')).toBe('/white.webp');
      expect(window.location.pathname).toBe('/p/test-coaster/variant/white/');
      expect(new URLSearchParams(window.location.search).get('utm_source')).toBe('reddit');
      expect(description.content).toBe('Test Coaster — White. A handmade test coaster.');
      expect(social.content).toBe(description.content);
    } finally {
      description.remove();
      social.remove();
    }
  });

  it('adds from a collection card and opens the shared cart without leaving the collection', async () => {
    window.history.replaceState(null, '', '/collections/home/');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Add to cart — Test Coaster' }));
    await waitFor(() => expect(addItem).toHaveBeenCalledWith(product, product.variants[0]));
    fireEvent.click(screen.getAllByRole('button', { name: 'Open cart with 0 items' })[0]);
    expect(await screen.findByRole('navigation', { name: 'Checkout steps' })).toBeTruthy();
    expect(window.location.search).toContain('checkout=cart');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Your cart is empty')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close cart' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.location.pathname).toBe('/collections/home/');
  });

  it('offers a single collection carousel above products without changing product ordering', () => {
    render(<App />);
    const nav = screen.getByRole('navigation', { name: 'Explore collections' });
    expect(within(nav).getByRole('link', { name: 'Home' }).getAttribute('href')).toBe('/collections/home/');
    const grid = screen.getByLabelText('Filtered products');
    expect(grid.textContent).toBe('Test Coaster');
    expect(grid.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(screen.getAllByRole('navigation', { name: 'Explore collections' })).toHaveLength(1);
  });
  it('starts with eight homepage products and can reveal the full catalogue', () => {
    catalogueProducts = Array.from({ length: 12 }, (_, index) => ({
      ...product,
      id: `home-product-${index + 1}`,
      name: `Home product ${index + 1}`,
    }));
    render(<App />);
    expect(screen.getByLabelText('Filtered products').textContent?.split(', ')).toHaveLength(8);
    expect(screen.getByText('Showing 8 of 12 products')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'View all 12 products' }));
    expect(screen.getByLabelText('Filtered products').textContent?.split(', ')).toHaveLength(12);
    expect(screen.getByText('Showing all 12 products')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show fewer products' }));
    expect(screen.getByLabelText('Filtered products').textContent?.split(', ')).toHaveLength(8);
  });
  it('composes price and category filters without including unpriced products in a selected range', () => {
    catalogueProducts = [
      product,
      { ...product, id: 'home-mid', name: 'Mid-priced Home item', price: 250 },
      { ...product, id: 'toy', name: 'Toy item', category: 'Toys', price: 300 },
      { ...product, id: 'toy-low', name: 'Low-priced toy', category: 'Toys', price: 100 },
      { ...product, id: 'enquiry', name: 'Enquiry item', price: null, showPrice: false },
    ];
    render(<App />);
    fireEvent.click(screen.getByText('Filter by price'));
    fireEvent.change(screen.getByLabelText('Minimum'), { target: { value: '200' } });
    fireEvent.change(screen.getByLabelText('Maximum'), { target: { value: '350' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(screen.getByLabelText('Filtered products').textContent)
      .toBe('Mid-priced Home item, Toy item');

    fireEvent.click(screen.getByText('Filter by category'));
    fireEvent.click(screen.getByRole('button', { name: 'Toys' }));
    expect(screen.getByLabelText('Filtered products').textContent).toBe('Toy item');
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters ×' }));
    expect(screen.getByLabelText('Filtered products').textContent.split(',')).toHaveLength(5);
    expect(screen.queryByRole('button', { name: 'Clear price filter' })).toBeNull();
    expect(screen.getByText('Filter by category')).toBeTruthy();
  });
  it('keeps fixed quick price ranges for each category and clears incompatible ranges', () => {
    catalogueProducts = [
      { ...product, id: 'home-low', name: 'Low-priced Home item', price: 100 },
      { ...product, id: 'home-high', name: 'High-priced Home item', price: 250 },
      { ...product, id: 'toy-low', name: 'Low-priced Toy', category: 'Toys', price: 300 },
      { ...product, id: 'toy-high', name: 'High-priced Toy', category: 'Toys', price: 1000 },
    ];
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: /^Filters/ }));
    let panel = screen.getByRole('dialog', { name: 'Filter products' });
    expect(within(panel).getAllByRole('button', { name: /₹/ })).toHaveLength(4);
    fireEvent.click(within(panel).getByRole('button', { name: 'Toys' }));
    panel = screen.getByRole('dialog', { name: 'Filter products' });
    expect(within(panel).getAllByRole('button', { name: /₹/ }).map(button => button.textContent))
      .toEqual(['Up to ₹500', '₹500–₹1,000', '₹1,000–₹2,000', '₹2,000+']);
    expect(screen.getByLabelText('Filtered products').textContent)
      .toContain('Low-priced Home item');

    fireEvent.click(within(panel).getByRole('button', { name: '₹500–₹1,000' }));
    expect(screen.getByRole('dialog', { name: 'Filter products' })).toBeTruthy();
    expect(screen.getByLabelText('Filtered products').textContent)
      .toContain('Low-priced Home item');
    fireEvent.click(screen.getByRole('button', { name: 'Show results' }));
    expect(screen.getByLabelText('Filtered products').textContent).toBe('High-priced Toy');
    fireEvent.click(screen.getByRole('button', { name: /^Filters/ }));
    panel = screen.getByRole('dialog', { name: 'Filter products' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Home' }));
    expect(screen.getByLabelText('Filtered products').textContent).toBe('High-priced Toy');
    fireEvent.click(screen.getByRole('button', { name: 'Show results' }));
    expect(screen.getByLabelText('Filtered products').textContent)
      .toBe('Low-priced Home item, High-priced Home item');
    fireEvent.click(screen.getByRole('button', { name: 'Clear all filters' }));
    expect(screen.getByLabelText('Filtered products').textContent.split(',')).toHaveLength(4);
  });
  it('restores product and checkout pages on Back/Forward and returns to the original collection', async () => {
    window.history.replaceState(null, '', '/?utm_source=instagram');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Open test product' }));
    await screen.findByRole('heading', { name: 'Test Coaster', level: 1 });
    expect(window.location.search).toContain('utm_source=instagram');
    fireEvent.click(screen.getByRole('button', { name: 'Open cart with 0 items' }));
    await screen.findByRole('navigation', { name: 'Checkout steps' });
    window.history.back();
    await screen.findByRole('heading', { name: 'Test Coaster', level: 1 });
    expect(screen.queryByRole('navigation', { name: 'Checkout steps' })).toBeNull();
    window.history.forward();
    await screen.findByRole('navigation', { name: 'Checkout steps' });
    fireEvent.click(screen.getByRole('button', { name: 'Close cart' }));
    await screen.findByRole('heading', { name: 'Test Coaster', level: 1 });
    expect(window.location.search).not.toContain('checkout=');
    fireEvent.click(screen.getByRole('link', { name: 'Back to collection' }));
    await screen.findByRole('searchbox', { name: 'Search crochet items' });
    expect(window.location.pathname).toBe('/');
    expect(window.location.search).toContain('utm_source=instagram');
  });
  it('shows snapshot product details immediately and replaces them with live copy without losing the page', async () => {
    catalogueSnapshot = true;
    catalogueLoading = true;
    window.history.replaceState(null, '', '/p/test-coaster/');
    const view = render(<App />);
    await screen.findByRole('heading', { name: 'Test Coaster', level: 1 });
    expect(screen.queryByText('Loading product details…')).toBeNull();
    catalogueProducts = [{ ...product, description: 'Fresh product description.', image: '/fresh.webp',
      variants: [{ ...product.variants[0], image: '/fresh.webp' }] }];
    catalogueLoading = false;
    view.rerender(<App />);
    await screen.findByText('Fresh product description.');
    expect(screen.getByRole('img', { name: 'Test Coaster' }).getAttribute('src')).toBe('/fresh.webp');
  });

  it('removes snapshot details when live data confirms that the product is no longer published', async () => {
    catalogueSnapshot = true;
    catalogueLoading = true;
    window.history.replaceState(null, '', '/p/test-coaster/');
    const view = render(<App />);
    await screen.findByRole('heading', { name: 'Test Coaster', level: 1 });
    catalogueProducts = [];
    catalogueLoading = false;
    view.rerender(<App />);
    expect(screen.getByRole('alert').textContent).toContain('no longer published');
    expect(screen.queryByRole('heading', { name: 'Test Coaster', level: 1 })).toBeNull();
  });

  it('displays a built catalogue while live data loads instead of the loading screen', () => {
    catalogueLoading = true;
    catalogueSnapshot = true;
    render(<App />);
    expect(screen.queryByText('Loading the catalogue…')).toBeNull();
    expect(screen.getByLabelText('Filtered products').textContent).toBe('Test Coaster');
    expect(screen.getByRole('navigation', { name: 'Explore collections' }).textContent).toContain('Home');
    fireEvent.click(screen.getByText('Filter by category'));
    expect(screen.getByRole('button', { name: 'Home' })).toBeTruthy();
  });

  it('returns home from a direct product page without navigation reload and restores homepage metadata', async () => {
    window.history.replaceState(null, '', '/p/test-coaster/');
    render(<App />);
    await screen.findByRole('heading', { name: 'Test Coaster', level: 1 });
    fireEvent.click(screen.getByRole('link', { name: 'Luvia Creations — home' }));
    expect(window.location.pathname).toBe('/');
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).toBeNull();
    expect(screen.getByLabelText('Filtered products').textContent).toBe('Test Coaster');
    expect(document.title).toBe('Catalogue');
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Main navigation' }))
      .getAllByRole('link', { name: 'Home' })[0]);
    expect(window.location.pathname).toBe('/');
  });

  it('shows linked breadcrumbs only on full product pages', async () => {
    window.history.replaceState(null, '', '/p/test-coaster/');
    render(<App />);
    const breadcrumb = within(await screen.findByRole('navigation', { name: 'Breadcrumb' }));
    const links = breadcrumb.getAllByRole('link');
    expect(links[0].textContent).toBe('Home');
    expect(links[0].getAttribute('href')).toBe('/');
    expect(links[1].getAttribute('href')).toBe('/collections/home/');
    expect(breadcrumb.getByText('Test Coaster').getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('region', { name: 'Product Instagram test stub' }).textContent).toBe(product.id);
  });

  it('opens category URLs with the matching catalogue filter', () => {
    catalogueProducts = [product, { ...product, id: 'toy', name: 'Bunny Toy', category: 'Toys' }];
    window.history.replaceState(null, '', '/?category=Home');
    render(<App />);
    expect(screen.getByLabelText('Filtered products').textContent).toBe('Test Coaster');
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).toBeNull();
  });

  it('uses the full collection for an unavailable category URL', () => {
    window.history.replaceState(null, '', '/?category=Unknown');
    render(<App />);
    expect(screen.getByLabelText('Filtered products').textContent).toBe('Test Coaster');
  });

  it.each([undefined, 'Handmade cotton crochet coaster with scalloped edges.'])(
    'keeps search and social descriptions consistent with custom SEO or automatic summaries (%s)',
    async (seoDescription) => {
      const metas = [
        ['name', 'description'],
        ['property', 'og:description'],
        ['name', 'twitter:description'],
      ].map(([attribute, value]) => {
        const meta = document.createElement('meta');
        meta.setAttribute(attribute, value);
        meta.content = 'Original catalogue summary.';
        document.head.append(meta);
        return meta;
      });
      try {
        catalogueProducts = [{
          ...product,
          description: `${'Long product description '.repeat(20)}.`,
          seoDescription,
        }];
        window.history.replaceState(null, '', '/p/test-coaster/');
        render(<App />);
        await screen.findByRole('heading', { name: 'Test Coaster', level: 1 });
        for (const meta of metas) {
          expect(meta.content).toBe(seoDescription ??
            "Test Coaster: handmade crochet from Luvia Creations' Home collection. Shipped across India.");
        }
      } finally {
        metas.forEach((meta) => meta.remove());
      }
    },
  );

  it('waits for the live catalogue before resolving a direct product link', async () => {
    const staleProduct: Product = {
      ...product,
      id: 'p29',
      name: 'Lilac Ruffle Scrunchie',
      image: '/images/processed/scrunchie-lilac-ruffle.jpg',
      variants: [{
        ...product.variants[0],
        id: 'p29-default',
        image: '/images/processed/scrunchie-lilac-ruffle.jpg',
      }],
    };
    const liveProduct: Product = {
      ...staleProduct,
      id: 'live-lilac-scrunchie',
      publicSlug: 'lilac-ruffle-scrunchie',
      image: 'https://images.luviacreations.com/products/lilac-ruffle-scrunchie.webp',
      variants: [{
        ...staleProduct.variants[0],
        id: 'live-lilac-variant',
        image: 'https://images.luviacreations.com/products/lilac-ruffle-scrunchie.webp',
      }],
    };
    catalogueProducts = [staleProduct];
    catalogueLoading = true;
    window.history.replaceState(null, '', '/p/lilac-ruffle-scrunchie/');
    const { rerender } = render(<App />);

    expect(screen.getByRole('status').textContent).toContain('Loading product details');

    catalogueProducts = [liveProduct];
    catalogueLoading = false;
    rerender(<App />);

    await screen.findByRole('heading', { name: 'Lilac Ruffle Scrunchie', level: 1 });
    expect(screen.getByRole('img', { name: 'Lilac Ruffle Scrunchie' }).getAttribute('src'))
      .toBe('https://images.luviacreations.com/products/lilac-ruffle-scrunchie.webp');
  });

  it('opens related pages with the same cart and restores the prior page on browser Back', async () => {
    const related = { ...product, id: 'related-product', name: 'Related Coaster' };
    catalogueProducts = [product, related];
    window.history.replaceState(null, '', '/p/test-coaster--test-product/?variant=variant-red&utm_source=instagram');
    render(<App />);
    await screen.findByRole('heading', { name: 'Test Coaster', level: 1 }, { timeout: 5000 });
    fireEvent.click(screen.getByRole('link', { name: /Related Coaster/ }));
    await screen.findByRole('heading', { name: 'Related Coaster', level: 1 });
    expect(window.location.pathname).toBe('/p/related-coaster/');
    expect(window.location.search).not.toContain('variant=');
    expect(window.location.search).toContain('utm_source=instagram');
    fireEvent.click(await screen.findByRole('button', { name: 'Add to cart — Related Coaster' }));
    await waitFor(() => expect(addItem).toHaveBeenCalledWith(related, related.variants[0]));
    window.history.back();
    await screen.findByRole('heading', { name: 'Test Coaster', level: 1 });
    expect(window.location.search).toContain('variant=red');
  });

  it('returns directly to the catalogue after following related products from a full product page', async () => {
    catalogueProducts = [product, { ...product, id: 'related-product', name: 'Related Coaster' }];
    render(<App />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search crochet items' }), { target: { value: 'coaster' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open test product' }));
    await screen.findByRole('heading', { name: 'Test Coaster', level: 1 });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(await screen.findByRole('link', { name: /Related Coaster/ }));
    await screen.findByRole('heading', { name: 'Related Coaster', level: 1 });
    fireEvent.click(screen.getByRole('link', { name: 'Back to collection' }));
    await waitFor(() => expect(screen.getByRole('searchbox', { name: 'Search crochet items' })).toHaveProperty('value', 'coaster'));
    expect(window.location.pathname).toBe('/');
  });

  it('opens direct product links as full pages with the existing cart actions', async () => {
    window.history.replaceState(null, '', '/p/old-name--test-product/?variant=variant-red');
    render(<App />);
    expect((await screen.findByRole('heading', { level: 1 }, { timeout: 5000 })).textContent).toBe('Test Coaster');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to collection' })).toBeTruthy();
    expect(window.location.pathname).toBe('/p/test-coaster/');
    fireEvent.click(screen.getByRole('button', { name: 'Add to cart — Test Coaster' }));
    await waitFor(() => expect(addItem).toHaveBeenCalledWith(product, product.variants[0]));
  });

  it('opens a catalogue product as a page and restores catalogue filters on Back', async () => {
    render(<App />);
    const search = screen.getByRole('searchbox', { name: 'Search crochet items' });
    fireEvent.change(search, { target: { value: 'coaster' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open test product' }));
    await screen.findByRole('heading', { name: 'Test Coaster', level: 1 });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Test Coaster');
    expect(window.location.pathname).toBe('/p/test-coaster/');
    fireEvent.click(screen.getByRole('link', { name: 'Back to collection' }));
    await waitFor(() => expect(screen.getByRole('searchbox', { name: 'Search crochet items' })).toHaveProperty('value', 'coaster'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps old homepage hash links as quick-view popups', async () => {
    window.history.replaceState(null, '', '/#product=test-coaster--test-product');
    render(<App />);
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).toBeNull();
    expect(window.location.pathname).toBe('/');
  });

  it('shows an explicit unavailable message for a missing product', async () => {
    window.history.replaceState(null, '', '/p/missing--unknown/');
    render(<App />);
    expect(screen.getByRole('alert').textContent).toContain('unavailable or no longer published');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('bootstraps a newly published link and replaces its temporary query URL', async () => {
    window.history.replaceState(null, '', '/?productPage=old-name--test-product&variant=variant-red&utm_source=instagram');
    render(<App />);
    await screen.findByRole('heading', { name: 'Test Coaster', level: 1 });
    expect(window.location.pathname).toBe('/p/test-coaster/');
    expect(window.location.search).toContain('variant=red');
    expect(window.location.search).toContain('utm_source=instagram');
    expect(window.location.search).not.toContain('productPage');
  });
});
