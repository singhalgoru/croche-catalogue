import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import StorePages from './StorePages';
import storeContent from '../content/storeContent.json';
import contentArticles from '../content/contentArticles.json';
import styleGuide from '../content/styleGuide.json';
import type { Product } from '../types/product';
import { isStorePage } from '../utils/storePageRoute';

vi.mock('./Header', () => ({ default: ({ categories }: { categories: string[] }) => <header>{categories.join(', ')}</header> }));
vi.mock('./Footer', () => ({ default: () => <footer /> }));
vi.mock('./InstagramFeed', () => ({ default: () => <section aria-label="Instagram post gallery" /> }));
const products: Product[] = [{ id: 'p1', name: 'Bunny', category: 'Toys', description: 'Crochet bunny.',
  price: 500, showPrice: true, image: 'https://images.luviacreations.com/products/admin/bunny.webp', inStock: true, color: '#ffffff',
  variants: [{ id: 'v1', name: 'White', color: '#ffffff', price: null, inStock: true, availableQuantity: 10,
    image: 'https://images.luviacreations.com/products/admin/bunny.webp', imagePath: 'products/admin/bunny.webp', gallery: [] }] }];
const initial = { products, categorySettings: [{ name: 'Toys', priority: 10 }], isLoading: false,
  loadError: null, hasCatalogueSnapshot: true, onAddToCart: vi.fn().mockResolvedValue(true),
  isCartBusy: false, getCartQuantity: () => 0, cartItemCount: 0, cartUpdateCount: 0, onOpenCart: vi.fn() };
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); window.history.replaceState(null, '', '/'); document.querySelector('meta[name="robots"]')?.remove(); });

describe('live store pages', () => {
  it('renders focused collections with current matching products and answers', () => {
    window.history.replaceState(null, '', '/collections/crochet-gajra/');
    const gajra = { ...products[0], publicSlug: 'ivory-rose-gajra', name: 'Rose Gajra', category: 'Hair Accessories' };
    const other = { ...gajra, id: 'other', publicSlug: 'lilac-ruffle-scrunchie', name: 'Scrunchie' };
    render(<StorePages {...initial} products={[gajra, other]} categorySettings={[{ name: 'Hair Accessories', priority: 1, subcollections: [{
      id: 'g', slug: 'crochet-gajra', title: 'Crochet Gajra', description: 'Find gajras.', visible: true,
      productIds: ['p1'], coverImage: '', metaTitle: 'Crochet Gajra for Hair | Luvia', questions: [['How do I style a crochet gajra?', 'Use pins.']],
    }] }]} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Crochet Gajra' })).toBeTruthy();
    expect(document.title).toBe('Crochet Gajra for Hair | Luvia');
    expect(screen.getByText('How do I style a crochet gajra?')).toBeTruthy();
    expect(screen.getByText('Rose Gajra')).toBeTruthy();
    expect(screen.queryByText('Scrunchie')).toBeNull();
    expect(screen.getByRole('link', { name: 'Browse Hair Accessories' }).getAttribute('href')).toBe('/collections/hair-accessories/');
  });
  it('shows populated visible sub-collections as parent tiles and omits hidden or moved products', () => {
    window.history.replaceState(null, '', '/collections/hair-accessories/');
    const gajra = { ...products[0], category: 'Hair Accessories' };
    const sub = { id: 'g', slug: 'gajra', title: 'Gajra', description: 'Gajras.', visible: true,
      productIds: ['p1'], coverImage: '', metaTitle: '', questions: [] };
    render(<StorePages {...initial} products={[gajra]} categorySettings={[{ name: 'Hair Accessories', priority: 1, subcollections: [
      sub, { ...sub, id: 'hidden', slug: 'hidden', title: 'Hidden', visible: false },
      { ...sub, id: 'empty', slug: 'empty', title: 'Empty', productIds: ['moved'] },
    ] }]} />);
    const tiles = screen.getByRole('region', { name: 'Shop Hair Accessories by type' });
    expect(within(tiles).getByRole('link', { name: /Gajra/ }).getAttribute('href')).toBe('/collections/gajra/');
    expect(within(tiles).queryByText('Hidden')).toBeNull();
    expect(within(tiles).queryByText('Empty')).toBeNull();
  });
  it('lists live gajra and scrunchie sub-collections as counted cards on the style hub', () => {
    window.history.replaceState(null, '', '/style-guide/');
    const gajra = { ...products[0], category: 'Hair Accessories' };
    const scrunchie = { ...products[0], id: 'p2', publicSlug: 'lilac-ruffle-scrunchie', category: 'Hair Accessories' };
    const subcollection = (id: string, slug: string, title: string, productId: string) => ({
      id, slug, title, description: '', visible: true, productIds: [productId],
      coverImage: '', metaTitle: '', questions: [],
    });
    render(<StorePages {...initial} products={[gajra, scrunchie]} categorySettings={[{
      name: 'Hair Accessories', priority: 1, subcollections: [
        subcollection('g', 'crochet-gajra', 'Crochet Gajra', 'p1'),
        subcollection('s', 'crochet-scrunchies', 'Crochet Scrunchies', 'p2'),
      ],
    }]} />);
    const collections = screen.getByRole('navigation', { name: 'Explore collections' });
    for (const [title, path] of styleGuide.collections.map(item => [item.title, item.path] as const)) {
      const link = within(collections).getByRole('link', { name: title });
      expect(link.getAttribute('href')).toBe(path);
      expect(link.getAttribute('aria-description')).toBe('1 product');
      expect(within(link).getByText('1 product')).toBeTruthy();
    }
  });
  it('shows the renamed keychains collection at its existing address', () => {
    window.history.replaceState(null, '', '/collections/charms-keychains/');
    render(<StorePages {...initial} products={[{ ...products[0], category: 'Charms & Keychains' }]}
      categorySettings={[{ name: 'Charms & Keychains', priority: 1 }]} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Crochet Keychains & Bag Charms' })).toBeTruthy();
    expect(document.title).toBe('Crochet Keychains & Bag Charms | Luvia Creations');
  });
  it.each(['/from-instagram/', '/from-instagram'])('renders the Instagram gallery at %s', pathname => {
    window.history.replaceState(null, '', pathname);
    expect(isStorePage()).toBe(true);
    render(<StorePages {...initial} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Crochet Gifts & Accessories from Instagram' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Instagram post gallery' })).toBeTruthy();
    expect(document.title).toBe('Crochet Gifts & Accessories from Instagram | Luvia Creations');
  });
  it('groups every FAQ answer once and keeps all topic links valid', () => {
    window.history.replaceState(null, '', '/faq/');
    render(<StorePages {...initial} />);
    const topics = screen.getByRole('navigation', { name: 'FAQ topics' });
    for (const group of storeContent.faqGroups) {
      const link = topics.querySelector(`a[href="#${group.id}"]`);
      expect(link?.querySelector('[aria-hidden="true"] svg path')?.getAttribute('d')).toBe(group.iconPath);
      expect(document.getElementById(group.id)?.querySelector('h2')?.textContent).toBe(group.title);
    }
    for (const [question, answer] of storeContent.questions) {
      expect(screen.getAllByText(question)).toHaveLength(1);
      expect(screen.getByText(answer)).toBeTruthy();
      expect(screen.getByText(question).closest('details')?.id).toBe(storeContent.faqAnchors[question as keyof typeof storeContent.faqAnchors]);
    }
    expect(document.querySelectorAll('main details')).toHaveLength(storeContent.questions.length + 1);
  });
  it('uses the category cover for collection thumbnails and falls back when no image is available', () => {
    window.history.replaceState(null, '', '/about/');
    const coverImage = 'https://images.luviacreations.com/products/admin/toys-cover.webp';
    const view = render(<StorePages {...initial} categorySettings={[{ name: 'Toys', priority: 10, coverImage }]} />);
    const thumbnail = () => within(screen.getByRole('navigation', { name: 'Explore collections' }))
      .getByRole('link', { name: 'Toys' }).querySelector('img')!;
    expect(thumbnail().getAttribute('src')).toContain('toys-cover-w160.webp');
    view.rerender(<StorePages {...initial} products={[{ ...products[0], image: '' }]} />);
    expect(thumbnail().getAttribute('src')).toBe('/images/luvia-logo-320.webp');
  });
  it.each([
    ['materials-sizing-care', 'What materials and sizes are used?'],
    ['dispatch-delivery', 'When will my order be dispatched?'],
    ['packaging', 'How does Luvia package handmade crochet gifts?'],
    ['track-order', 'How can I track my order?'],
  ])('opens the FAQ section addressed by #%s', (anchor, question) => {
    window.history.replaceState(null, '', `/faq/#${anchor}`);
    render(<StorePages {...initial} />);
    const target = screen.getByText(question).closest('details')!;
    expect(target.id).toBe(anchor);
    expect(target.open).toBe(true);
    if (anchor === 'materials-sizing-care') {
      expect(screen.getByText('How should I care for my crochet product?').closest('details')!.open).toBe(true);
    }
  });
  it('explains tracking for signed-in and guest buyers with useful links', () => {
    window.history.replaceState(null, '', '/faq/#track-order');
    render(<StorePages {...initial} />);
    const details = screen.getByText('How can I track my order?').closest('details')!;
    expect(details.textContent).toContain('If you placed your online order while signed in');
    expect(details.textContent).toContain('If you ordered as a guest');
    expect(within(details).getByRole('link', { name: 'My orders' }).getAttribute('href')).toBe('/?account=orders');
    expect(within(details).getByRole('link', { name: 'Contact us' }).getAttribute('href')).toBe('/about/');
  });
  it.each(['/crochet-gift-guide/', '/crochet-gift-guide'])('renders the gift guide at %s even when catalogue loading fails', pathname => {
    window.history.replaceState(null, '', pathname);
    expect(isStorePage()).toBe(true);
    const guide = storeContent.giftGuide;
    const meta = document.createElement('meta');
    meta.name = 'description';
    const canonical = document.createElement('link');
    canonical.rel = 'canonical';
    document.head.append(meta, canonical);
    try {
      render(<StorePages {...initial} products={[]} hasCatalogueSnapshot={false} loadError="Catalogue unavailable" />);
      expect(screen.getByRole('heading', { level: 1, name: guide.title })).toBeTruthy();
      expect(screen.getByText('Catalogue unavailable')).toBeTruthy();
      for (const section of guide.sections) {
        expect(screen.getByRole('heading', { level: 2, name: section.title })).toBeTruthy();
        expect(screen.getByText(section.text)).toBeTruthy();
        expect(screen.getByRole('link', { name: section.link.label }).getAttribute('href')).toBe(section.link.href);
      }
      expect(screen.getByRole('link', { name: 'Read the return and refund policy' }).getAttribute('href')).toBe('/return-policy/');
      expect(document.title).toBe(guide.metaTitle);
      expect(meta.content).toBe(guide.description);
      expect(canonical.href).toBe(`${window.location.origin}${guide.path}`);
      expect(screen.queryByText('Find your favourites by collection, then open a product for photos and details.')).toBeNull();
    } finally {
      meta.remove();
      canonical.remove();
    }
  });
  it('renders the budget article with current public catalogue prices and recognizes its clean route', () => {
    window.history.replaceState(null, '', '/handmade-gifts-by-budget/');
    const article = contentArticles.find(item => item.path === '/handmade-gifts-by-budget/')!;
    expect(isStorePage()).toBe(true);
    const bunny = { ...products[0], image: 'https://images.luviacreations.com/products/admin/bunny.webp', variants: [
      products[0].variants[0],
      { ...products[0].variants[0], id: 'v2', name: 'Gold', price: 1200 },
    ] };
    render(<StorePages {...initial} products={[
      bunny,
      { ...products[0], id: 'hidden', name: 'Private price', price: 250, showPrice: false },
      { ...products[0], id: 'outside', name: 'Over budget', price: 2500 },
    ]} />);
    expect(screen.getByRole('heading', { level: 1, name: article.title })).toBeTruthy();
    const firstBudget = screen.getByRole('heading', { name: 'Gift ideas under ₹500' }).closest('section')!;
    const secondBudget = screen.getByRole('heading', { name: 'Gift ideas under ₹1,000' }).closest('section')!;
    expect(new URL(within(firstBudget).getByRole('link', { name: 'Bunny' }).getAttribute('href')!).pathname).toBe('/p/bunny/variant/white/');
    expect(within(firstBudget).getByRole('link', { name: 'Bunny' })).toBeTruthy();
    expect(within(secondBudget).queryByRole('link', { name: 'Bunny' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Private price' })).toBeNull();
    expect(within(document.getElementById('budget-over-2000')!).getByRole('link', { name: 'Over budget' })).toBeTruthy();
    expect(within(firstBudget).getByRole('img', { name: 'Bunny' }).getAttribute('src')).toContain('bunny');
    expect(within(firstBudget).getByRole('img', { name: 'Bunny' }).getAttribute('srcset')).toContain('bunny-w960.webp 960w');
    expect(screen.getByRole('navigation', { name: 'Choose a gift budget' }).querySelectorAll('a')).toHaveLength(4);
    expect(screen.queryByRole('heading', { name: 'Explore collections' })).toBeNull();
    expect(document.title.length).toBeLessThanOrEqual(60);
  });
  it('uses non-overlapping budget boundaries and actual variant prices instead of an overridden base', () => {
    window.history.replaceState(null, '', '/handmade-gifts-by-budget/');
    const priced = [500, 500.01, 1000, 1000.01, 2000, 2000.01].map(price =>
      ({ ...products[0], id: `price-${price}`, name: `Gift ${price}`, price }));
    render(<StorePages {...initial} products={[...priced, {
      ...products[0], id: 'overridden', name: 'Variant-priced gift', price: 100,
      variants: [{ ...products[0].variants[0], price: 900 }, { ...products[0].variants[0], id: 'v2', price: 1200 }],
    }]} />);
    const band = (maximum: number) => document.getElementById(`budget-${maximum}`)!;
    for (const [price, maximum] of [[500, 500], [500.01, 1000], [1000, 1000], [1000.01, 2000], [2000, 2000]]) {
      expect(within(band(maximum)).getByRole('link', { name: `Gift ${price}` })).toBeTruthy();
      expect(screen.getAllByRole('link', { name: `Gift ${price}` })).toHaveLength(1);
    }
    expect(within(document.getElementById('budget-over-2000')!).getByRole('link', { name: 'Gift 2000.01' })).toBeTruthy();
    expect(within(band(500)).queryByRole('link', { name: 'Variant-priced gift' })).toBeNull();
    expect(within(band(1000)).getByRole('link', { name: 'Variant-priced gift' })).toBeTruthy();
    expect(within(band(1000)).getByText('₹900')).toBeTruthy();
    expect(within(band(2000)).getByText('₹1,200')).toBeTruthy();
  });
  it('shows higher-priced options in their own band and selects that option', async () => {
    window.history.replaceState(null, '', '/handmade-gifts-by-budget/');
    const headband = { ...products[0], name: 'Woollen Headband', publicSlug: 'woollen-headband',
      variants: [{ ...products[0].variants[0], price: 500 }, { ...products[0].variants[0], id: 'v2', name: 'Wide', price: 800 }] };
    render(<StorePages {...initial} products={[headband]} />);
    const band = document.getElementById('budget-1000')!;
    expect(within(band).getByText('₹800')).toBeTruthy();
    expect(within(band).getByRole('link', { name: 'Woollen Headband' }).getAttribute('href')).toContain('/variant/wide/');
    fireEvent.click(within(band).getByRole('button', { name: 'Add to cart — Woollen Headband' }));
    const dialog = await screen.findByRole('dialog', { name: 'Woollen Headband' });
    expect(within(dialog).getByRole('button', { name: 'Wide' }).getAttribute('aria-pressed')).toBe('true');
  });
  it('shows current separate-item prices and the free-shipping shortfall for gift pairings', () => {
    window.history.replaceState(null, '', '/handmade-gifts-by-budget/');
    const item = (id: string, slug: string, name: string, price: number) => ({
      ...products[0], id, publicSlug: slug, name, price,
    });
    render(<StorePages {...initial} products={[
      item('gajra', 'ivory-rose-gajra', 'Rose Gajra', 449),
      item('pin', 'red-rose-bun-pin', 'Rose Pin', 249),
    ]} initialBestsellerIds={['pin']} />);
    const pairing = screen.getByRole('heading', { name: 'Rose gajra and bun pin' }).parentElement!;
    const gajraLink = within(pairing).getByRole('link', { name: /Rose Gajra/ });
    expect(gajraLink.getAttribute('href')).toContain('/p/ivory-rose-gajra/');
    expect(gajraLink.querySelector('img')?.getAttribute('src')).toContain('bunny-w160.webp');
    expect(gajraLink.querySelector('img')?.getAttribute('loading')).toBe('lazy');
    expect(pairing.querySelectorAll('img')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'Popular gifts under ₹300' })).toBeTruthy();
    expect(screen.getByText('From ₹698 when bought separately. Free shipping when the items subtotal after discounts is at least ₹500.')).toBeTruthy();
    expect(screen.getAllByText(/add ₹251 more for free shipping/).length).toBeGreaterThan(0);
    expect(screen.getByText(/not discounted bundles/)).toBeTruthy();
    expect(screen.queryByText(/₹649/)).toBeNull();
  });
  it('shows live gift picks by occasion without promising a Christmas delivery date', () => {
    window.history.replaceState(null, '', '/crochet-gift-guide/');
    const muffler = { ...products[0], publicSlug: 'handmade-maroon-crochet-muffler', name: 'Muffler', price: 1199 };
    const keychain = { ...products[0], id: 'key', publicSlug: 'star-keychain', name: 'Star Keychain', price: 249, image: '' };
    render(<StorePages {...initial} products={[muffler, keychain]} />);
    const winter = screen.getByRole('heading', { name: 'Christmas and winter gifts' }).closest('section')!;
    const mufflerLink = within(winter).getByRole('link', { name: /Muffler/ });
    expect(mufflerLink.getAttribute('href')).toContain('/p/handmade-maroon-crochet-muffler/');
    expect(mufflerLink.querySelector('img')?.getAttribute('src')).toContain('bunny-w160.webp');
    expect(mufflerLink.querySelector('img')?.getAttribute('alt')).toBe('');
    expect(mufflerLink.querySelector('img')?.getAttribute('loading')).toBe('lazy');
    expect(winter.textContent).toContain('₹1,199');
    expect(within(winter).getByText(/courier delivery takes additional time/)).toBeTruthy();
    const santa = screen.getByRole('heading', { name: 'Secret Santa gifts under ₹300' }).closest('section')!;
    expect(within(santa).getByRole('link', { name: /Star Keychain/ }).querySelector('img')).toBeNull();
    expect(santa.textContent).toContain('₹249');
  });
  it.each([
    { isLoading: true, loadError: null },
    { isLoading: false, loadError: 'Catalogue unavailable' },
  ])('does not present unavailable catalogue data as empty budget ranges: %j', state => {
    window.history.replaceState(null, '', '/handmade-gifts-by-budget/');
    render(<StorePages {...initial} {...state} hasCatalogueSnapshot={false} products={[]} />);
    expect(screen.queryByText(/No gifts in this range/)).toBeNull();
    expect(screen.queryByText('0 to explore')).toBeNull();
    expect(screen.getByRole('navigation', { name: 'Choose a gift budget' })).toBeTruthy();
    expect(state.isLoading ? screen.getByRole('status') : screen.getByText('Catalogue unavailable')).toBeTruthy();
  });
  it('lets shoppers choose a variant through the budget cart icon before adding it', async () => {
    window.history.replaceState(null, '', '/handmade-gifts-by-budget/');
    const bunny = { ...products[0], variants: [
      { ...products[0].variants[0], price: 1200 },
      { ...products[0].variants[0], id: 'gold', name: 'Gold', price: 500 },
    ] };
    const onAddToCart = vi.fn().mockResolvedValue(true);
    const view = render(<StorePages {...initial} products={[bunny]} onAddToCart={onAddToCart} />);
    fireEvent.click(within(document.getElementById('budget-500')!).getByRole('button', { name: 'Add to cart — Bunny' }));
    const dialog = await screen.findByRole('dialog', { name: 'Bunny' });
    expect(onAddToCart).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('button', { name: 'Gold' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(dialog).getByRole('button', { name: 'White' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add to cart — Bunny' }));
    await waitFor(() => expect(onAddToCart).toHaveBeenCalledWith(bunny, bunny.variants[0]));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close product details' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    view.rerender(<StorePages {...initial} products={[bunny]} isCartBusy={true} />);
    expect((within(document.getElementById('budget-500')!).getByRole('button', { name: 'Add to cart — Bunny' }) as HTMLButtonElement).disabled).toBe(true);
    view.rerender(<StorePages {...initial} products={[{ ...bunny, inStock: false }]} />);
    expect((within(document.getElementById('budget-500')!).getByRole('button', { name: 'Add to cart — Bunny' }) as HTMLButtonElement).disabled).toBe(true);
  });
  it('keeps the styled gajra guide and editorial photos available without catalogue data', () => {
    window.history.replaceState(null, '', '/style-guide/how-to-style-crochet-gajra/');
    const article = contentArticles.find(item => item.path === '/style-guide/how-to-style-crochet-gajra/')!;
    expect(isStorePage()).toBe(true);
    const view = render(<StorePages {...initial} products={[{
      ...products[0], publicSlug: 'ivory-rose-gajra', name: 'Rose Gajra',
    }]} />);
    expect(screen.getByRole('img', { name: article.heroImage!.alt }).getAttribute('draggable')).toBe('false');
    expect(screen.getByRole('heading', { name: 'Shop the gajras' })).toBeTruthy();
    expect(screen.getAllByText('₹500').length).toBeGreaterThan(0);
    expect(document.querySelectorAll('article ol li')).toHaveLength(6);
    expect(document.title).toBe(article.metaTitle);
    for (const item of article.faq!) expect(screen.getByText(item.question)).toBeTruthy();
    for (const section of article.sections!) {
      const sectionElement = screen.getByRole('heading', { name: section.title }).closest('section')!;
      for (const paragraph of section.paragraphs) expect(within(sectionElement).getByText(paragraph)).toBeTruthy();
      for (const link of section.links) {
        expect(sectionElement.querySelector(`a[href="${link.href}"]`)?.textContent).toContain(link.label);
      }
    }
    expect(screen.queryByRole('heading', { name: 'Explore collections' })).toBeNull();
    view.rerender(<StorePages {...initial} products={[]} hasCatalogueSnapshot={false} isLoading={true} />);
    expect(screen.getByRole('heading', { level: 1, name: article.title })).toBeTruthy();
    expect(screen.getByText(article.intro)).toBeTruthy();
    expect(screen.getByRole('img', { name: article.heroImage!.alt })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Shop the gajras' })).toBeNull();
  });
  it('renders a product-focused guide with current prices and generic article headings', () => {
    window.history.replaceState(null, '', '/style-guide/bag-charm-ideas/');
    const starKeychain = { ...products[0], publicSlug: 'star-keychain', name: 'Star Keychain', price: 250,
      image: 'https://images.luviacreations.com/products/admin/star-keychain-current.webp' };
    const article = contentArticles.find(item => item.path === '/style-guide/bag-charm-ideas/')!;
    const view = render(<StorePages {...initial} products={[starKeychain]} />);
    expect(screen.getByRole('heading', { level: 1, name: article.title })).toBeTruthy();
    expect(screen.getByRole('heading', { name: article.heroHeading })).toBeTruthy();
    expect(screen.getByRole('heading', { name: article.faqHeading })).toBeTruthy();
    expect(screen.queryByText('Styled image')).toBeNull();
    expect(screen.queryByText('Product photo')).toBeNull();
    const starImages = () => screen.getAllByRole('img', { name: 'Crochet Star Keychain' });
    expect(starImages()).toHaveLength(2);
    expect(starImages().every(image => image.getAttribute('src')?.endsWith('star-keychain-current-w960.webp'))).toBe(true);
    expect(screen.getByText(article.sections![0].image.caption)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'About product imagery' })).toBeTruthy();
    const ideas = screen.getByRole('heading', { name: 'Crochet keychain ideas: pick a motif' }).closest('section')!;
    expect(within(ideas).getByRole('link', { name: /Star Keychain.*₹250/ }).getAttribute('href')).toBe('/p/star-keychain/');
    expect(within(ideas).getByRole('link', { name: /Crescent Moon Keychain.*See current price/ }).getAttribute('href')).toBe('/p/crescent-moon-keychain/');
    expect(within(ideas).getByRole('link', { name: 'Shop crochet keychains and bag charms' }).getAttribute('href')).toBe('/collections/charms-keychains/');
    expect(screen.queryByRole('heading', { name: 'Shop the gajras' })).toBeNull();
    const newerStarKeychain = { ...starKeychain, image: 'https://images.luviacreations.com/products/admin/star-keychain-new.webp' };
    view.rerender(<StorePages {...initial} products={[newerStarKeychain]} />);
    expect(starImages().every(image => image.getAttribute('src')?.endsWith('star-keychain-new-w960.webp'))).toBe(true);
    view.rerender(<StorePages {...initial} products={[]} />);
    expect(screen.queryAllByRole('img', { name: 'Crochet Star Keychain' })).toHaveLength(0);
  });
  it.each(['/style-guide/', '/style-guide'])('renders the style hub and published guides at %s', pathname => {
    window.history.replaceState(null, '', pathname);
    expect(isStorePage()).toBe(true);
    const gajra = { ...products[0], publicSlug: 'og-mogra-gajra', name: 'Mogra Gajra' };
    const view = render(<StorePages {...initial} products={[gajra]} />);
    expect(screen.getByRole('heading', { level: 1, name: styleGuide.title })).toBeTruthy();
    expect(document.title).toBe(styleGuide.metaTitle);
    const tiles = within(screen.getByRole('navigation', { name: 'Explore guides' }));
    expect(tiles.getAllByRole('link')).toHaveLength(styleGuide.tiles.length);
    expect(tiles.getByRole('link', { name: /How to style a crochet gajra/ }).getAttribute('href')).toBe('/style-guide/how-to-style-crochet-gajra/');
    expect(tiles.getByRole('link', { name: /Crochet keychain ideas/ }).getAttribute('href')).toBe('/style-guide/bag-charm-ideas/');
    expect(tiles.getByRole('img', { name: styleGuide.tiles[0].imageAlt }).getAttribute('srcset')).toContain('bunny-w960.webp 960w');
    expect(tiles.getByRole('link', { name: /Gift guide: by budget and occasion/ }).getAttribute('href')).toBe('/crochet-gift-guide/');
    expect(screen.queryByRole('navigation', { name: 'Shop style guide collections' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Explore collections' })).toBeTruthy();
    expect(tiles.queryByText('Styled image')).toBeNull();
    expect(tiles.queryByText('Product photo')).toBeNull();
    expect(within(screen.getByRole('navigation', { name: 'Explore by occasion' })).getAllByRole('link')).toHaveLength(4);
    expect(screen.getByText('Updated December 2026')).toBeTruthy();
    expect(screen.getByRole('img', { name: styleGuide.preview.imageAlt }).getAttribute('loading')).toBe('eager');
    view.rerender(<StorePages {...initial} products={[]} hasCatalogueSnapshot={false} loadError="Catalogue unavailable" />);
    expect(screen.getByText('Catalogue unavailable')).toBeTruthy();
    expect(tiles.getAllByRole('link')).toHaveLength(styleGuide.tiles.length);
    expect(tiles.queryAllByRole('img')).toHaveLength(0);
    expect(tiles.getAllByText('Product photo unavailable')).toHaveLength(styleGuide.tiles.length);
    expect(screen.getByRole('link', { name: 'Read the full crochet gajra styling guide' }).getAttribute('href')).toBe(styleGuide.preview.path);
  });
  it.each(contentArticles.filter(article => article.heroImage?.type === 'product'))(
    'refreshes the exact product photos and share metadata on $path',
    article => {
      window.history.replaceState(null, '', article.path);
      const meta = document.createElement('meta');
      meta.setAttribute('property', 'og:image');
      document.head.append(meta);
      const slugs = [...new Set([article.heroImage!.productSlug!,
        ...article.sections!.flatMap(section => 'productSlug' in section.image ? [section.image.productSlug] : [])])];
      const catalogue = (version: string) => slugs.map(slug => ({
        ...products[0], id: slug, publicSlug: slug,
        image: `https://images.luviacreations.com/products/admin/${slug}-${version}.webp`,
      }));
      const view = render(<StorePages {...initial} products={catalogue('first')} />);
      const checkImages = (version: string) => {
        const hero = screen.getByRole('region', { name: article.heroHeading });
        expect(within(hero).getByRole('img').getAttribute('src'))
          .toContain(`${article.heroImage!.productSlug}-${version}-w960.webp`);
        expect(meta.content).toContain(`${article.heroImage!.productSlug}-${version}-w960.webp`);
        for (const section of article.sections!) {
          if (!('productSlug' in section.image)) continue;
          const element = screen.getByRole('heading', { name: section.title, level: 2 }).closest('section')!;
          expect(within(element).getByRole('img').getAttribute('src'))
            .toContain(`${section.image.productSlug}-${version}-w960.webp`);
        }
      };
      try {
        checkImages('first');
        view.rerender(<StorePages {...initial} products={catalogue('second')} />);
        checkImages('second');
        view.rerender(<StorePages {...initial} products={[]} />);
        expect(document.querySelectorAll('article figure img')).toHaveLength(0);
        expect(meta.content).toBe(`${window.location.origin}/images/luvia-logo.jpg`);
      } finally {
        meta.remove();
      }
    },
  );
  it('refreshes every style hub tile from its own product without old srcset candidates', () => {
    window.history.replaceState(null, '', styleGuide.path);
    const catalogue = (version: string) => styleGuide.tiles.map(tile => ({
      ...products[0], id: tile.imageSlug, publicSlug: tile.imageSlug,
      image: `https://images.luviacreations.com/products/admin/${tile.imageSlug}-${version}.webp`,
    }));
    const view = render(<StorePages {...initial} products={catalogue('first')} />);
    const checkTiles = (version: string) => {
      const nav = screen.getByRole('navigation', { name: 'Explore guides' });
      for (const tile of styleGuide.tiles) {
        const image = within(nav).getByRole('img', { name: tile.imageAlt });
        expect(image.getAttribute('src')).toContain(`${tile.imageSlug}-${version}-w480.webp`);
        expect(image.getAttribute('srcset')).toContain(`${tile.imageSlug}-${version}-w960.webp`);
        expect(image.getAttribute('srcset')).not.toContain(version === 'first' ? '-second-' : '-first-');
      }
    };
    checkTiles('first');
    view.rerender(<StorePages {...initial} products={catalogue('second')} />);
    checkTiles('second');
  });
  it.each([
    { path: '/style-guide/', type: 'CollectionPage', image: `${window.location.origin}${styleGuide.preview.image}` },
    { path: '/style-guide/how-to-style-crochet-gajra/', type: 'Article', image: contentArticles[0].heroImage!.src },
  ])('updates share metadata and structured data for $path', ({ path, type, image }) => {
    window.history.replaceState(null, '', path);
    const ogImage = document.createElement('meta');
    ogImage.setAttribute('property', 'og:image');
    const twitterImage = document.createElement('meta');
    twitterImage.name = 'twitter:image';
    const ogUrl = document.createElement('meta');
    ogUrl.setAttribute('property', 'og:url');
    const schema = document.createElement('script');
    schema.type = 'application/ld+json';
    document.head.append(ogImage, twitterImage, ogUrl, schema);
    try {
      render(<StorePages {...initial} products={[{ ...products[0], publicSlug: 'og-mogra-gajra' }]} />);
      expect(ogImage.content).toBe(image);
      expect(twitterImage.content).toBe(image);
      expect(ogUrl.content).toBe(`${window.location.origin}${path}`);
      const structured = JSON.parse(schema.textContent!);
      expect(structured['@type']).toBe(type);
      expect(structured.breadcrumb['@type']).toBe('BreadcrumbList');
      if (type === 'Article') expect(structured.breadcrumb.itemListElement.map((item: { name: string }) => item.name)).toEqual(['Home', 'Style Guide', contentArticles[0].title]);
    } finally {
      ogImage.remove(); twitterImage.remove(); ogUrl.remove(); schema.remove();
    }
  });
  it('keeps the full short budget title after rendering', () => {
    window.history.replaceState(null, '', '/handmade-gifts-by-budget/');
    render(<StorePages {...initial} />);
    expect(document.title).toBe('Crochet Gift Ideas Under ₹500, ₹1,000 & ₹2,000 | Luvia');
  });
  it('renders the dedicated international quote form and preselects a linked catalogue product', () => {
    window.history.replaceState(null, '', '/international-quote/?product=p1');
    render(<StorePages {...initial} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Request an international quote' })).toBeTruthy();
    expect(screen.getByRole('form', { name: 'International quote request' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Product 1 Bunny/ })).toBeTruthy();
    expect(document.title).toBe('Request an international quote | Luvia Creations');
  });
  it('retains submitted searches, reuses them and supports individual and complete removal', async () => {
    window.history.replaceState(null, '', '/search/');
    const view = render(<StorePages {...initial} />);
    const input = screen.getByRole('searchbox', { name: 'Search products' });
    fireEvent.change(input, { target: { value: '  white   bunny  ' } });
    expect(localStorage.getItem('luvia:recent-searches')).toBeNull();
    fireEvent.submit(screen.getByRole('search'));
    expect(JSON.parse(localStorage.getItem('luvia:recent-searches')!)).toEqual(['white bunny']);
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    fireEvent.change(input, { target: { value: 'gajra' } });
    fireEvent.submit(screen.getByRole('search'));
    view.unmount();
    window.history.replaceState(null, '', '/search/');
    render(<StorePages {...initial} />);
    const recent = await screen.findByRole('region', { name: 'Recent searches' });
    expect(within(recent).getAllByRole('listitem').map(item => item.textContent)).toEqual(['gajra×', 'white bunny×']);
    fireEvent.click(within(recent).getByRole('button', { name: 'white bunny' }));
    expect(new URLSearchParams(window.location.search).get('q')).toBe('white bunny');
    expect(screen.getByRole('article', { name: 'Product: Bunny' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove recent search: white bunny' }));
    expect(screen.queryByRole('button', { name: 'white bunny' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear all searches' }));
    expect(screen.queryByRole('region', { name: 'Recent searches' })).toBeNull();
    expect(localStorage.getItem('luvia:recent-searches')).toBeNull();
  });
  it('keeps live search usable and reports when recent searches cannot be saved', () => {
    window.history.replaceState(null, '', '/search/');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage blocked'); });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<StorePages {...initial} />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'bunny' } });
    fireEvent.submit(screen.getByRole('search'));
    expect(screen.getByRole('article', { name: 'Product: Bunny' })).toBeTruthy();
    expect(screen.getByText('Changes to recent searches could not be saved on this device.')).toBeTruthy();
    expect(log).toHaveBeenCalledWith('Unable to save recent searches:', expect.any(Error));
  });
  it('updates results as keywords are typed and saves the URL on Enter submission without a search button', () => {
    window.history.replaceState(null, '', '/search/?q=white%20bunny');
    render(<StorePages {...initial} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Search products' })).toBeTruthy();
    expect(screen.getByRole('article', { name: 'Product: Bunny' })).toBeTruthy();
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex,follow');
    const input = screen.getByRole('searchbox', { name: 'Search products' });
    fireEvent.change(input, { target: { value: 'not-present' } });
    expect(new URLSearchParams(window.location.search).get('q')).toBe('white bunny');
    expect(screen.queryByRole('article')).toBeNull();
    expect(screen.getByText(/No matching products/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Search' })).toBeNull();
    fireEvent.submit(screen.getByRole('search'));
    expect(new URLSearchParams(window.location.search).get('q')).toBe('not-present');
    expect(screen.queryByRole('article')).toBeNull();
    expect(screen.getByText(/No matching products/)).toBeTruthy();
    fireEvent.change(input, { target: { value: 'bun' } });
    expect(screen.getByRole('article', { name: 'Product: Bunny' })).toBeTruthy();
    expect(new URLSearchParams(window.location.search).get('q')).toBe('not-present');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.submit(screen.getByRole('search'));
    expect(window.location.search).toBe('');
    expect(screen.queryByRole('article')).toBeNull();
    expect(screen.getByText('Search for a product to see matching results.')).toBeTruthy();
    expect(screen.getByRole('search').getAttribute('method')).toBe('get');
    expect(screen.queryByText('Confirm the final price, shipping charges and dispatch estimate with us before paying.')).toBeNull();
  });
  it('renders the complete founder story with shared chrome and retains contact and ordering information', () => {
    window.history.replaceState(null, '', '/about/');
    const metas = ['description', 'og:description', 'twitter:description', 'og:title', 'twitter:title'].map(name => {
      const meta = document.createElement('meta');
      meta.setAttribute(name.startsWith('og:') ? 'property' : 'name', name);
      document.head.append(meta);
      return meta;
    });
    try {
      render(<StorePages {...initial} />);
      expect(screen.getByRole('heading', { level: 1, name: storeContent.brandStory.title }).textContent).toBe(`${storeContent.brandStory.title}™`);
      const story = screen.getByRole('article', { name: "Luvia's founder story" });
      expect(within(story).getByText(storeContent.brandStory.intro)).toBeTruthy();
      expect(within(story).getByRole('heading', { name: storeContent.brandStory.founderNote.title })).toBeTruthy();
      expect(within(story).getByText(storeContent.brandStory.founderNote.text)).toBeTruthy();
      expect(within(screen.getByRole('region', { name: storeContent.brandStory.founderNote.title })).getByText(storeContent.brandStory.founderNote.role)).toBeTruthy();
      expect(within(story).getByRole('link', { name: 'Connect with Tanushree on LinkedIn' }).getAttribute('href')).toBe('https://www.linkedin.com/in/tanushreemithal/');
      expect(within(story).getByRole('img', { name: storeContent.brandStory.portrait.alt }).getAttribute('src')).toBe(storeContent.brandStory.portrait.src);
      for (const section of storeContent.brandStory.sections) {
        expect(within(story).getByRole('heading', { name: section.title })).toBeTruthy();
        for (const paragraph of section.paragraphs) expect(within(story).getByText(paragraph)).toBeTruthy();
      }
      expect(within(story).getByRole('link', { name: storeContent.brandStory.shopLabel }).getAttribute('href')).toBe('/collections/');
      expect(screen.getByRole('heading', { name: 'Contact Luvia' })).toBeTruthy();
      const contact = screen.getByRole('region', { name: 'Contact Luvia' });
      expect(within(contact).getByRole('link', { name: 'Ask us on WhatsApp' }).getAttribute('href')).toMatch(/^https:\/\/wa\.me\//);
      expect(within(contact).getByRole('link', { name: 'orders@luviacreations.com' }).getAttribute('href')).toBe('mailto:orders@luviacreations.com');
      expect(within(contact).getByRole('link', { name: 'hello@luviacreations.com' }).getAttribute('href')).toBe('mailto:hello@luviacreations.com');
      expect(within(contact).getByRole('link', { name: 'Follow Luvia on Instagram' }).getAttribute('href')).toBe('https://www.instagram.com/luvia.craftedwithlove/');
      const collections = screen.getByRole('navigation', { name: 'Explore collections' });
      const toys = within(collections).getByRole('link', { name: 'Toys' });
      expect(toys.getAttribute('href')).toBe('/collections/toys/');
      expect(toys.getAttribute('aria-description')).toBe('1 product');
      expect(toys.querySelector('img')?.getAttribute('src')).toContain('bunny-w160.webp');
      expect(toys.querySelector('img')?.getAttribute('loading')).toBe('lazy');
      expect(toys.querySelector('img')?.getAttribute('alt')).toBe('');
      expect(screen.getByRole('link', { name: 'View all collections' }).getAttribute('href')).toBe('/collections/');
      expect(screen.queryByText(storeContent.dispatch)).toBeNull();
      expect(screen.queryByRole('heading', { name: 'Ordering across India' })).toBeNull();
      expect(screen.queryByRole('heading', { name: storeContent.orderingDisclosure.title })).toBeNull();
      expect(screen.getByRole('link', { name: 'Read our FAQ' }).getAttribute('href')).toBe('/faq/#faq-ordering');
      expect(screen.getByRole('banner')).toBeTruthy();
      expect(screen.getByRole('contentinfo')).toBeTruthy();
      expect(document.title).toBe(`${storeContent.brandStory.title} | Luvia Creations`);
      for (const meta of metas) expect(meta.content).toBe(
        (meta.getAttribute('property') || meta.name).endsWith('title') ? document.title : storeContent.brandStory.description);
    } finally {
      metas.forEach(meta => meta.remove());
    }
  });
  it('renders featured products with shared chrome and excludes sold out and unfeatured items', () => {
    window.history.replaceState(null, '', '/featured/');
    render(<StorePages {...initial} products={[
      { ...products[0], featured: true },
      { ...products[0], id: 'sold', name: 'Sold out', featured: true, variants: [] },
      { ...products[0], id: 'plain', name: 'Not featured' },
    ]} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Featured products' })).toBeTruthy();
    expect(screen.getByRole('article', { name: 'Product: Bunny' })).toBeTruthy();
    expect(screen.queryByRole('article', { name: 'Product: Sold out' })).toBeNull();
    expect(screen.queryByRole('article', { name: 'Product: Not featured' })).toBeNull();
    expect(screen.getByRole('banner')).toBeTruthy();
    expect(screen.getByRole('contentinfo')).toBeTruthy();
    expect(document.title).toBe('Featured products | Luvia Creations');
  });
  it('matches bounded collection metadata after hydration without shortening the visible overview', () => {
    window.history.replaceState(null, '', '/collections/toys/');
    const overview = 'Handmade crochet accessories with thoughtful details. '.repeat(9);
    const metas = ['description', 'og:description', 'twitter:description'].map(name => {
      const meta = document.createElement('meta');
      meta.setAttribute(name.startsWith('og:') ? 'property' : 'name', name);
      document.head.append(meta);
      return meta;
    });
    try {
      render(<StorePages {...initial} categorySettings={[{ name: 'Toys', priority: 10, overview }]} />);
      expect(metas[0].content.length).toBeLessThanOrEqual(155);
      expect(metas[0].content).toBe('Meet the handmade crochet toys in the Luvia collection.');
      expect(metas.every(meta => meta.content === metas[0].content)).toBe(true);
      expect(screen.getByText(overview.trim())).toBeTruthy();
    } finally {
      metas.forEach(meta => meta.remove());
    }
  });
  it('renders a single bootstrap bestseller on its dedicated page without inventing more products', () => {
    window.history.replaceState(null, '', '/bestsellers/');
    render(<StorePages {...initial} initialBestsellerIds={['p1', 'missing']} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Bestsellers' })).toBeTruthy();
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByRole('article', { name: 'Product: Bunny' })).toBeTruthy();
  });
  it.each([
    ['/collections/', ['Home', 'Explore our handmade collections'], ['/', '/collections/']],
    ['/collections/toys/', ['Home', 'Collections', 'Handmade Toys'], ['/', '/collections/', '/collections/toys/']],
  ])('preserves matching collection breadcrumbs and schema after app mount at %s', (pathname, names, paths) => {
    window.history.replaceState(null, '', pathname);
    const script = document.createElement('script');
    script.type = 'application/ld+json';
    document.head.append(script);
    try {
      render(<StorePages {...initial} />);
      const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
      expect([...nav.children].map(item => item.textContent)).toEqual(names);
      expect([...nav.querySelectorAll('a')].map(link => link.getAttribute('href'))).toEqual(paths.slice(0, -1));
      expect(JSON.parse(script.textContent!).breadcrumb).toEqual({
        '@type': 'BreadcrumbList',
        itemListElement: names.map((name, index) => ({
          '@type': 'ListItem', position: index + 1, name, item: `${window.location.origin}${paths[index]}`,
        })),
      });
    } finally {
      script.remove();
    }
  });

  it('opens a dedicated bulk gifting page with an immediately available enquiry form', () => {
    window.history.replaceState(null, '', '/bulk-orders/');
    render(<StorePages {...initial} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Bulk Orders & Corporate Gifting' })).toBeTruthy();
    expect(screen.getByRole('form', { name: 'Bulk order email enquiry' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Enquire on WhatsApp' })).toBeTruthy();
    expect(document.title).toBe('Bulk Orders & Corporate Gifting | Luvia Creations');
    expect(screen.queryByText('Find your favourites by collection, then open a product for photos and details.')).toBeNull();
  });
  it.each([
    ['/terms-and-conditions/', 'Terms & Conditions', 'Prices and payment'],
    ['/privacy-policy/', 'Privacy Policy', 'Your choices and requests'],
    ['/return-policy/', 'Return and Refund Policy', 'Which items can be returned?'],
  ])('renders a dedicated policy at %s without collection content', (path, title, section) => {
    window.history.replaceState(null, '', path);
    expect(isStorePage()).toBe(true);
    render(<StorePages {...initial} />);
    expect(screen.getByRole('heading', { name: title, level: 1 })).toBeTruthy();
    expect(screen.getByRole('heading', { name: section })).toBeTruthy();
    const updated = path === '/privacy-policy/' ? 'Last updated: 23 December 2026'
      : path === '/return-policy/' ? 'Effective date: 10 October 2026' : 'Last updated: 31 October 2026';
    expect(screen.getByText(updated)).toBeTruthy();
    if (path === '/privacy-policy/') {
      expect(screen.getByText(/latest eight submitted search keywords/)).toBeTruthy();
    }
    if (path === '/return-policy/') {
      expect(screen.getByRole('link', { name: 'Order cancellation' }).getAttribute('href')).toBe('#cancellation');
      expect(screen.getByRole('link', { name: 'orders@luviacreations.com' }).getAttribute('href')).toBe('mailto:orders@luviacreations.com');
    } else {
      expect(screen.getByRole('link', { name: 'Return and Refund Policy' }).getAttribute('href')).toBe('/return-policy/');
    }
    expect(screen.queryByText('Find your favourites by collection, then open a product for photos and details.')).toBeNull();
  });
  it('offers a public deletion request without requiring sign-in and explains retained records', () => {
    window.history.replaceState(null, '', '/account-deletion/');
    render(<StorePages {...initial} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Delete your Luvia account' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Email an account-deletion request' }).getAttribute('href'))
      .toBe('mailto:hello@luviacreations.com?subject=Luvia%20account%20deletion');
    expect(screen.getByText(/not an immediate automated deletion/)).toBeTruthy();
    expect(screen.getByText(/restricted backups/)).toBeTruthy();
  });
  it('explains AI lifestyle imagery using the shared FAQ disclosure', () => {
    window.history.replaceState(null, '', '/faq/');
    render(<StorePages {...initial} />);
    expect(screen.getByText('Are your product images generated using AI?')).toBeTruthy();
    expect(screen.getByText(/photographs of our actual handmade products/).textContent)
      .toContain('may not reproduce every stitch, colour or proportion exactly');
  });
  it('does not send collection shoppers back to homepage filters', () => {
    window.history.replaceState(null, '', '/collections/toys/');
    render(<StorePages {...initial} />);
    expect(screen.queryByRole('link', { name: /with the cart/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Share Toys collection' })).toBeTruthy();
  });
  it('filters a collection using the fixed price bands', () => {
    const highToy = { ...products[0], id: 'p2', name: 'Large Bunny', price: 900 };
    const decor = { ...products[0], id: 'p3', name: 'Flower', category: 'Decor', price: 100 };
    window.history.replaceState(null, '', '/collections/toys/');
    render(<StorePages {...initial}
      products={[{ ...products[0], price: 499 }, highToy, decor]}
      categorySettings={[
        { name: 'Toys', priority: 1 },
        { name: 'Decor', priority: 2 },
      ]} />);

    const priceFilter = screen.getByRole('region', { name: 'Filter collection products by price' });
    fireEvent.click(priceFilter.querySelector('summary')!);
    expect(within(priceFilter).getByRole('button', { name: 'Up to ₹500' })).toBeTruthy();
    expect(within(priceFilter).getByRole('button', { name: '₹500–₹1,000' })).toBeTruthy();
    expect(within(priceFilter).getByRole('button', { name: '₹1,000–₹2,000' })).toBeTruthy();
    expect(within(priceFilter).getByRole('button', { name: '₹2,000+' })).toBeTruthy();

    fireEvent.click(within(priceFilter).getByRole('button', { name: '₹500–₹1,000' }));
    expect(screen.getByRole('status').textContent).toBe('Showing 1 of 2 products');
    expect(screen.getByRole('article', { name: 'Product: Large Bunny' })).toBeTruthy();
    expect(screen.queryByRole('article', { name: 'Product: Bunny' })).toBeNull();

    fireEvent.click(within(priceFilter).getByRole('button', { name: 'Clear price filter' }));
    expect(screen.getByRole('status').textContent).toBe('Showing 2 of 2 products');
  });
  it('caps previously saved long overviews at 90 words', () => {
    window.history.replaceState(null, '', '/collections/toys/');
    render(<StorePages {...initial} categorySettings={[{ name: 'Toys', priority: 10, overview: Array(200).fill('crochet').join(' ') }]} />);
    expect(screen.getByText(Array(90).fill('crochet').join(' '))).toBeTruthy();
    expect(screen.queryByText(Array(200).fill('crochet').join(' '))).toBeNull();
  });
  it('shows seasonal membership and the saved overview without moving the primary category', () => {
    window.history.replaceState(null, '', '/collections/navaratri/');
    render(<StorePages {...initial} categorySettings={[...initial.categorySettings, {
      name: 'Navaratri', priority: 999, isSeasonal: true, visible: true, productIds: ['p1'], overview: 'Our reviewed seasonal overview.',
    }]} />);
    expect(screen.getByText('Our reviewed seasonal overview.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Share Navaratri collection' })).toBeTruthy();
    expect(screen.getByRole('article', { name: 'Product: Bunny' })).toBeTruthy();
    expect(screen.getByRole('banner').textContent).toBe('Navaratri, Toys');
  });
  it('shows the custom cover on collection cards and restores the product fallback', () => {
    const coverImage = 'https://images.luviacreations.com/products/admin/season.webp';
    const settings = [...initial.categorySettings, { name: 'Festive', priority: 1, isSeasonal: true, productIds: ['p1'], coverImage }];
    window.history.replaceState(null, '', '/collections/');
    const { rerender, unmount } = render(<StorePages {...initial} categorySettings={settings} />);
    const link = screen.getByRole('link', { name: 'Festive' });
    expect(link.querySelector('img:not([aria-hidden])')?.getAttribute('src')).toContain('season-w480.webp');
    rerender(<StorePages {...initial} categorySettings={[initial.categorySettings[0], { ...settings[1], coverImage: '' }]} />);
    expect(link.querySelector('img:not([aria-hidden])')?.getAttribute('src')).toContain('bunny-w480.webp');
    unmount();
    window.history.replaceState(null, '', '/collections/festive/');
    render(<StorePages {...initial} categorySettings={settings} />);
    expect(screen.queryByAltText('Festive collection')).toBeNull();
    expect(within(screen.getByRole('navigation', { name: 'Explore collections' })).getByRole('link', { name: 'Festive' }).querySelector('img')?.getAttribute('src')).toContain('season-w160.webp');
    expect(screen.getByRole('article', { name: 'Product: Bunny' })).toBeTruthy();
  });
  it.each(['/collections/toys/', '/bestsellers/', '/featured/', '/search/', '/bulk-orders/', '/international-quote/'])(
    'shows collection thumbnails on %s', pathname => {
      window.history.replaceState(null, '', pathname);
      render(<StorePages {...initial} />);
      const nav = screen.getByRole('navigation', { name: 'Explore collections' });
      expect(within(nav).getByRole('link', { name: 'Toys' }).querySelector('img')?.getAttribute('src')).toContain('bunny-w160.webp');
    },
  );
  it('shows the business phone and links to ordering help without repeating the order model on About', () => {
    window.history.replaceState(null, '', '/about/');
    render(<StorePages {...initial} />);
    expect(screen.queryByText(/then pay securely online/)).toBeNull();
    expect(screen.queryByText(/Prices are in Indian rupees/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Read our FAQ' }).getAttribute('href')).toBe('/faq/#faq-ordering');
    expect(screen.getByRole('link', { name: '+91 92059 07350' }).getAttribute('href')).toContain('https://wa.me/');
    expect(screen.getByRole('contentinfo')).toBeTruthy();
  });
  it('shows a compact photo-led hub with live product counts and no duplicate category section', () => {
    window.history.replaceState(null, '', '/collections/');
    const { rerender } = render(<StorePages {...initial} />);
    const nav = screen.getByRole('navigation', { name: 'Explore collections' });
    const toyLink = within(nav).getByRole('link', { name: 'Toys' });
    expect(toyLink.querySelectorAll('img')).toHaveLength(2);
    expect(toyLink.textContent).toContain('1 product');
    expect(screen.queryByRole('heading', { name: 'Explore collections' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Shop all products' }).getAttribute('href')).toBe('/#products');
    rerender(<StorePages {...initial} products={[...products, { ...products[0], id: 'p2' }]} />);
    expect(toyLink.textContent).toContain('2 products');
  });
  it('shows collection cards once on Customer Love without a repeated text list', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('[]', { headers: { 'Content-Type': 'application/json' } }));
    window.history.replaceState(null, '', '/customer-love/');
    render(<StorePages {...initial} />);
    expect(screen.getAllByRole('heading', { name: 'Explore collections' })).toHaveLength(1);
    const nav = screen.getByRole('navigation', { name: 'Explore collections' });
    expect(within(nav).getByRole('link', { name: /Toys/ }).querySelectorAll('img')).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: /^Toys/ })).toHaveLength(1);
    expect(screen.queryByText(/Find your favourites by collection/)).toBeNull();
  });
  it('uses the homepage warm card surface and full-photo layout without white padding', () => {
    window.history.replaceState(null, '', '/collections/toys/');
    render(<StorePages {...initial} />);
    const photoLink = screen.getByRole('button', { name: 'View Bunny' });
    const card = photoLink.closest('article');
    expect(card?.classList.contains('bg-mustard/25')).toBe(true);
    expect(card?.classList.contains('bg-white')).toBe(false);
    expect(photoLink.parentElement?.classList.contains('aspect-square')).toBe(true);
    expect(within(photoLink).getByRole('img', { name: 'Bunny' }).classList.contains('object-contain')).toBe(true);
    expect(photoLink.parentElement?.querySelector('img[aria-hidden="true"]')?.classList.contains('blur-xl')).toBe(true);
    expect(screen.getByRole('link', { name: 'Bunny' }).getAttribute('href')).toContain('/p/');
  });
  it('reflects admin additions and removals in the collections hub', () => {
    window.history.replaceState(null, '', '/collections/');
    const { rerender } = render(<StorePages {...initial} />);
    const nav = screen.getByRole('navigation', { name: 'Explore collections' });
    expect(within(nav).getByRole('link', { name: 'Toys' }).getAttribute('href')).toBe('/collections/toys/');
    rerender(<StorePages {...initial} products={[{ ...products[0], category: 'Gifts' }]} categorySettings={[{ name: 'Gifts', priority: 1 }]} />);
    expect(within(nav).queryByRole('link', { name: 'Toys' })).toBeNull();
    expect(within(nav).getByRole('link', { name: 'Gifts' }).getAttribute('href')).toBe('/collections/gifts/');
  });

  it('hides categories without published products on every store page and restores them after publication', () => {
    const settings = [...initial.categorySettings, { name: 'Rakhi', priority: 20 }];
    for (const pathname of ['/collections/', '/collections/toys/', '/about/', '/faq/']) {
      window.history.replaceState(null, '', pathname);
      const { rerender, unmount } = render(<StorePages {...initial} categorySettings={settings} />);
      const nav = screen.queryByRole('navigation', { name: 'Explore collections' });
      if (pathname === '/faq/') expect(nav).toBeNull();
      else expect(nav).not.toBeNull();
      if (nav) expect(within(nav).queryByRole('link', { name: 'Rakhi' })).toBeNull();
      expect(screen.getByRole('banner').textContent).not.toContain('Rakhi');
      rerender(<StorePages {...initial} categorySettings={settings} products={[...products, { ...products[0], id: 'r1', category: 'Rakhi' }]} />);
      if (nav) expect(within(nav).getByRole('link', { name: 'Rakhi' })).toBeTruthy();
      expect(screen.getByRole('banner').textContent).toContain('Rakhi');
      rerender(<StorePages {...initial} categorySettings={settings} />);
      if (nav) expect(within(nav).queryByRole('link', { name: 'Rakhi' })).toBeNull();
      unmount();
    }
  });
  it('updates product prices and removes unpublished items after a live refresh', () => {
    window.history.replaceState(null, '', '/collections/toys/');
    const { rerender } = render(<StorePages {...initial} />);
    expect(within(screen.getByRole('article', { name: 'Product: Bunny' })).getByText('₹500')).toBeTruthy();
    rerender(<StorePages {...initial} products={[{ ...products[0], price: 650, inStock: false,
      variants: products[0].variants.map(variant => ({ ...variant, inStock: false })) }]} />);
    expect(within(screen.getByRole('article', { name: 'Product: Bunny' })).getByText('₹650')).toBeTruthy();
    expect(screen.getAllByText('Out of stock')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Add to cart — Bunny' })).toBeNull();
    rerender(<StorePages {...initial} products={[]} />);
    expect(screen.queryByRole('heading', { name: 'Bunny' })).toBeNull();
    expect(screen.getByText('No published products in this collection yet.')).toBeTruthy();
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex,follow');
  });

  it('adds the selected variant from collection cards and shares the product link', async () => {
    window.history.replaceState(null, '', '/collections/toys/');
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    try {
      render(<StorePages {...initial} />);
      fireEvent.click(screen.getByRole('button', { name: 'Add to cart — Bunny' }));
      await waitFor(() => expect(initial.onAddToCart).toHaveBeenCalledWith(products[0], products[0].variants[0]));
      fireEvent.click(screen.getByRole('button', { name: 'Share Bunny' }));
      await waitFor(() => expect(share).toHaveBeenCalledWith(expect.objectContaining({
        title: expect.stringContaining('Bunny'), url: expect.stringContaining('/p/bunny/'),
      })));
    } finally {
      Reflect.deleteProperty(navigator, 'share');
    }
  });

  it('blocks cart additions while checking availability or when refresh fails', () => {
    window.history.replaceState(null, '', '/collections/toys/');
    const { rerender } = render(<StorePages {...initial} isLoading />);
    expect(screen.getByRole('button', { name: 'Add to cart — Bunny' }).hasAttribute('disabled')).toBe(true);
    rerender(<StorePages {...initial} loadError="Offline" />);
    expect(screen.getByRole('button', { name: 'Add to cart — Bunny' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Share Bunny' }).hasAttribute('disabled')).toBe(false);
  });

  it('preserves minimum orders, private prices and the shopper-selected variant', async () => {
    window.history.replaceState(null, '', '/collections/toys/');
    const second = { ...products[0].variants[0], id: 'v2', name: 'Pink', image: '/pink.webp' };
    const item = { ...products[0], showPrice: false, minimumOrderQuantity: 3,
      variants: [...products[0].variants, second] };
    render(<StorePages {...initial} products={[item]} />);
    expect(screen.getByText('Minimum 3 pieces')).toBeTruthy();
    expect(screen.queryByText('₹500')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show Pink variant image for Bunny' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to cart — Bunny' }));
    await waitFor(() => expect(initial.onAddToCart).toHaveBeenCalledWith(item, second));
  });

  it('shows a removed collection as unavailable, never the full catalogue', () => {
    window.history.replaceState(null, '', '/collections/toys/');
    render(<StorePages {...initial} categorySettings={[{ name: 'Gifts', priority: 1 }]} />);
    expect(screen.getByRole('alert').textContent).toContain('no longer available');
    expect(screen.queryByRole('heading', { name: 'Bunny' })).toBeNull();
  });

  it('resolves newly added collection URLs through the pre-deployment fallback', () => {
    window.history.replaceState(null, '', '/?collectionPage=toys');
    render(<StorePages {...initial} />);
    expect(screen.getByRole('heading', { name: 'Handmade Toys' })).toBeTruthy();
    expect(window.location.pathname).toBe('/collections/toys/');
  });

  it('removes manual refresh and explains automatic retries without hiding load errors', () => {
    window.history.replaceState(null, '', '/about/');
    render(<StorePages {...initial} loadError="Network unavailable" />);
    expect(screen.getByRole('alert').textContent).toContain('Network unavailable');
    expect(screen.queryByRole('button', { name: 'Refresh catalogue' })).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('Retrying automatically');
  });

  it('keeps factual FAQ answers without duplicating collection navigation', () => {
    window.history.replaceState(null, '', '/faq/');
    render(<StorePages {...initial} />);
    expect(screen.getByText('How do I place an order?')).toBeTruthy();
    expect(screen.getByText(/sending a message does not confirm an order/)).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Explore collections' })).toBeNull();
    expect(screen.getByRole('banner').textContent).toContain('Toys');
  });

  it('positions the brand as premium on the about page without changing product details', () => {
    window.history.replaceState(null, '', '/about/');
    render(<StorePages {...initial} />);
    expect(screen.getByRole('heading', { name: 'Thoughtfully crafted crochet, made to be treasured' })).toBeTruthy();
    expect(screen.getByText(/brings a premium touch to handmade crochet accessories/)).toBeTruthy();
  });

  it('does not expose bundled legacy products after an initial live load fails without a snapshot', () => {
    window.history.replaceState(null, '', '/collections/toys/');
    render(<StorePages {...initial} hasCatalogueSnapshot={false} loadError="Network unavailable" />);
    expect(screen.queryByRole('heading', { name: 'Bunny' })).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('Retrying automatically');
  });
});
