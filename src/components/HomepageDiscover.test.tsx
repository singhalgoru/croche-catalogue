import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Product } from '../types/product';
import { trackEvent } from '../services/analytics';
import { HomepageCampaignTiles, HomepageSpotlight, HomepageStyleGuide } from './HomepageDiscover';
import styleGuide from '../content/styleGuide.json';

vi.mock('../services/analytics', () => ({ trackEvent: vi.fn() }));

const product: Product = {
  id: 'one', name: 'Crochet flower', publicSlug: 'crochet-flower', category: 'Gifts',
  description: 'A handmade flower.', price: 250, showPrice: true, color: '', inStock: true,
  image: '/flower.webp', publishedAt: '2020-01-01T00:00:00Z',
  variants: [{ id: 'red', name: 'Red', color: '', price: 300, image: '/red.webp',
    imagePath: '', gallery: [], inStock: true, availableQuantity: 1 }],
};

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('HomepageDiscover', () => {
  it('refreshes homepage guide photos and responsive sources from current product images', () => {
    const tiles = styleGuide.tiles;
    const catalogue = (version: string) => tiles.map(tile => ({
      ...product, id: tile.imageSlug, publicSlug: tile.imageSlug,
      image: `https://images.luviacreations.com/products/admin/${tile.imageSlug}-${version}.webp`,
    }));
    const view = render(<HomepageStyleGuide products={catalogue('first')} />);
    for (const version of ['first', 'second']) {
      view.rerender(<HomepageStyleGuide products={catalogue(version)} />);
      for (const tile of tiles) {
        const image = screen.getByRole('img', { name: tile.imageAlt });
        expect(image.getAttribute('src')).toContain(`${tile.imageSlug}-${version}-w480.webp`);
        expect(image.getAttribute('srcset')).toContain(`${tile.imageSlug}-${version}-w960.webp`);
      }
    }
    view.rerender(<HomepageStyleGuide products={[]} />);
    expect(screen.queryAllByRole('img')).toHaveLength(0);
    expect(screen.getAllByText('Product photo unavailable')).toHaveLength(tiles.length);
  });

  it('features the published style guide and tracks homepage guide links', () => {
    vi.mocked(trackEvent).mockClear();
    render(<HomepageStyleGuide products={[]} />);
    const section = screen.getByRole('region', { name: 'Style guide: how to wear handmade' });
    const carousel = within(section).getByRole('group', { name: 'Style guide: how to wear handmade' });
    const cards = carousel.querySelectorAll(':scope > a');
    expect(carousel.className).toContain('overflow-x-auto');
    expect(within(section).getByRole('button', { name: 'Next style guides' })).toBeTruthy();
    expect(cards).toHaveLength(styleGuide.tiles.length);
    expect([...cards].map(card => card.getAttribute('href'))).toEqual(styleGuide.tiles.map(tile => tile.path));
    expect(cards[0].className).toContain('w-[68%]');
    expect(cards[0].className).toContain('sm:w-[calc((100%-12px)/2)]');
    expect(cards[0].className).toContain('lg:w-[calc((100%-24px)/3)]');
    const tile = within(section).getByRole('link', { name: /How to style a crochet gajra/ });
    expect(tile.getAttribute('href')).toBe('/style-guide/how-to-style-crochet-gajra/');
    expect(within(section).getByRole('link', { name: /Crochet keychain ideas/ }).getAttribute('href')).toBe('/style-guide/bag-charm-ideas/');
    expect(within(section).queryByText('Styled image')).toBeNull();
    expect(within(section).queryByText('Product photo')).toBeNull();
    expect(within(section).getByRole('link', { name: /See all guides/ }).getAttribute('href')).toBe('/style-guide/');
    fireEvent.click(tile);
    fireEvent.click(within(section).getByRole('link', { name: /See all guides/ }));
    expect(trackEvent).toHaveBeenNthCalledWith(1, 'homepage_style_guide_click', {
      destination: '/style-guide/how-to-style-crochet-gajra/', link_location: 'guide_tile',
    });
    expect(trackEvent).toHaveBeenNthCalledWith(2, 'homepage_style_guide_click', {
      destination: '/style-guide/', link_location: 'see_all_guides',
    });
  });

  it('links campaign tiles to the gift guide, bulk orders and customisation', () => {
    render(<HomepageCampaignTiles />);
    expect(screen.getByRole('link', { name: /festive & wedding gifts/i }).getAttribute('href')).toBe('/crochet-gift-guide/');
    expect(screen.getByRole('link', { name: /bulk orders & gifting/i }).getAttribute('href')).toBe('/bulk-orders/');
    const url = new URL(screen.getByRole('link', { name: /make it your own/i }).getAttribute('href')!);
    expect(url.hostname).toBe('wa.me');
    expect(url.searchParams.get('text')).toContain('price and dispatch estimate');
  });

  it('opens the latest product', () => {
    const onSelect = vi.fn();
    render(<HomepageSpotlight products={[product]} onSelect={onSelect} onAddToCart={vi.fn()} />);
    const section = screen.getByRole('region', { name: 'Latest from Luvia' });
    expect(section.querySelector('h2')?.textContent).toBe('Latest from Luvia™');
    const mobile = section.querySelector<HTMLElement>('[data-spotlight-mobile]')!;
    const productLink = mobile.querySelectorAll('a')[1];
    expect(within(mobile).getByText('₹300')).toBeTruthy();
    expect(within(mobile).getByText('A handmade flower.')).toBeTruthy();
    expect(productLink.getAttribute('href')).toContain('/p/crochet-flower/');
    fireEvent.click(productLink);
    expect(onSelect).toHaveBeenCalledWith(product);
    fireEvent.click(productLink, { ctrlKey: true });
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('updates responsive spotlight sources when the photo changes', () => {
    const image = 'https://images.luviacreations.com/products/admin';
    const item = { ...product, image: `${image}/flower.webp`, variants: [
      { ...product.variants[0], image: `${image}/red.webp`,
        gallery: [{ id: 'angle', image: `${image}/angle.webp`, imagePath: '' }] },
    ] };
    const { container } = render(<HomepageSpotlight products={[item]} onSelect={vi.fn()} onAddToCart={vi.fn()} />);
    const mobile = within(container.querySelector<HTMLElement>('[data-spotlight-mobile]')!);
    const photo = mobile.getByRole('img', { name: 'Crochet flower' });
    expect(photo.getAttribute('srcset')).toContain('red-w960.webp 960w');
    fireEvent.click(mobile.getByRole('button', { name: 'Next spotlight photo' }));
    expect(photo.getAttribute('srcset')).toContain('angle-w960.webp 960w');
  });

  it('hides private prices and omits the spotlight when no eligible product exists', () => {
    const { rerender } = render(<HomepageSpotlight products={[{ ...product, showPrice: false }]} onSelect={vi.fn()} onAddToCart={vi.fn()} />);
    expect(screen.queryByText('₹300')).toBeNull();
    rerender(<HomepageSpotlight products={[{ ...product, publishedAt: null }]} onSelect={vi.fn()} onAddToCart={vi.fn()} />);
    expect(screen.queryByRole('region', { name: 'Latest from Luvia' })).toBeNull();
  });

  it('uses the selected product and custom wording, falling back safely if it is unavailable', () => {
    const latest = { ...product, id: 'latest', name: 'Latest flower', publishedAt: '2021-01-01' };
    const settings = { productId: product.id, eyebrow: 'Seasonal pick', heading: 'Winter favourite',
      description: 'A warm gift', linkLabel: 'See the gift' };
    const { rerender } = render(<HomepageSpotlight products={[product, latest]} settings={settings} onSelect={vi.fn()} onAddToCart={vi.fn()} />);
    const section = screen.getByRole('region', { name: 'Winter favourite' });
    const mobile = within(section.querySelector<HTMLElement>('[data-spotlight-mobile]')!);
    expect(mobile.getByText('Crochet flower')).toBeTruthy();
    expect(mobile.getByText('A warm gift')).toBeTruthy();
    expect(mobile.getByRole('link', { name: 'See the gift' })).toBeTruthy();
    rerender(<HomepageSpotlight products={[latest]} settings={settings} onSelect={vi.fn()} onAddToCart={vi.fn()} />);
    const fallback = screen.getByRole('region', { name: 'Latest from Luvia' });
    expect(within(fallback.querySelector<HTMLElement>('[data-spotlight-mobile]')!).getByText('Latest flower')).toBeTruthy();
    expect(screen.queryByText('Winter favourite')).toBeNull();
  });

  it('shows saved details and gallery photos and adds the single variant to cart on desktop', async () => {
    const item = { ...product, dimensions: '73 by 3 inches', materials: 'Acrylic yarn',
      variants: [{ ...product.variants[0], gallery: [{ id: 'worn', image: '/worn.webp', imagePath: '' }] }] };
    const onAddToCart = vi.fn().mockResolvedValue(true);
    const { container } = render(<HomepageSpotlight products={[item]} onSelect={vi.fn()} onAddToCart={onAddToCart} />);
    const desktop = within(container.querySelector<HTMLElement>('[data-spotlight-desktop]')!);
    const mobile = within(container.querySelector<HTMLElement>('[data-spotlight-mobile]')!);
    for (const view of [mobile, desktop]) {
      expect(view.getByText('A handmade flower.')).toBeTruthy();
      expect(view.getByText('Handmade')).toBeTruthy();
      expect(view.getByText('73 by 3 inches')).toBeTruthy();
      expect(view.getByText('Acrylic yarn')).toBeTruthy();
      expect(view.getByRole('list', { name: 'Product details' }).children).toHaveLength(3);
      expect(view.getByRole('link', { name: 'Explore this piece' }).getAttribute('href')).toContain('/p/crochet-flower/');
      expect(view.getByRole('button', { name: 'Add to cart — Crochet flower' })).toBeTruthy();
    }
    fireEvent.click(desktop.getByRole('button', { name: 'Show photo 2 of Crochet flower' }));
    expect(desktop.getByRole('img', { name: 'Crochet flower' }).getAttribute('src')).toBe('/worn.webp');
    fireEvent.click(desktop.getByRole('button', { name: 'Add to cart — Crochet flower' }));
    await waitFor(() => expect(onAddToCart).toHaveBeenCalledWith(item, item.variants[0]));
    expect(await desktop.findByRole('button', { name: 'Added! — Crochet flower' })).toBeTruthy();
  });

  it('asks customers to choose among variants instead of adding one silently', () => {
    const item = { ...product, variants: [product.variants[0], { ...product.variants[0], id: 'blue' }] };
    const onSelect = vi.fn();
    const onAddToCart = vi.fn();
    const { container } = render(<HomepageSpotlight products={[item]} onSelect={onSelect} onAddToCart={onAddToCart} />);
    const desktop = within(container.querySelector<HTMLElement>('[data-spotlight-desktop]')!);
    fireEvent.click(desktop.getByRole('button', { name: 'Choose options' }));
    expect(onSelect).toHaveBeenCalledWith(item);
    const mobile = within(container.querySelector<HTMLElement>('[data-spotlight-mobile]')!);
    expect(mobile.getByText('₹300')).toBeTruthy();
    fireEvent.click(mobile.getByRole('button', { name: 'Choose options' }));
    expect(onSelect).toHaveBeenCalledTimes(2);
    expect(onAddToCart).not.toHaveBeenCalled();
  });

  it('shows the public variant price range on mobile and desktop', () => {
    const item = { ...product, variants: [
      product.variants[0], { ...product.variants[0], id: 'blue', price: 600 },
      { ...product.variants[0], id: 'green', price: null, inStock: false, availableQuantity: 0 },
    ] };
    const { container, rerender } = render(<HomepageSpotlight products={[item]} onSelect={vi.fn()} onAddToCart={vi.fn()} />);
    for (const selector of ['[data-spotlight-mobile]', '[data-spotlight-desktop]']) {
      expect(within(container.querySelector<HTMLElement>(selector)!).getByText('₹250–₹600')).toBeTruthy();
    }
    rerender(<HomepageSpotlight products={[{ ...item, showPrice: false }]} onSelect={vi.fn()} onAddToCart={vi.fn()} />);
    expect(screen.queryByText('₹250–₹600')).toBeNull();
    rerender(<HomepageSpotlight products={[{ ...item, price: null }]} onSelect={vi.fn()} onAddToCart={vi.fn()} />);
    expect(within(container.querySelector<HTMLElement>('[data-spotlight-mobile]')!)
      .getByText('₹300–₹600 · Some options on request')).toBeTruthy();
  });

  it('adds the single variant on mobile and reports a failed cart update', async () => {
    const onAddToCart = vi.fn().mockResolvedValue(false);
    const { container } = render(<HomepageSpotlight products={[product]} onSelect={vi.fn()} onAddToCart={onAddToCart} />);
    const mobile = within(container.querySelector<HTMLElement>('[data-spotlight-mobile]')!);
    fireEvent.click(mobile.getByRole('button', { name: 'Add to cart — Crochet flower' }));
    expect((await mobile.findByRole('alert')).textContent).toContain('Unable to add this product to the cart');
    expect(onAddToCart).toHaveBeenCalledWith(product, product.variants[0]);
  });

  it('cycles all distinct product and variant photos on mobile', () => {
    const item = { ...product, variants: [
      { ...product.variants[0], gallery: [{ id: 'one', image: '/angle-one.webp', imagePath: '' }] },
      { ...product.variants[0], id: 'blue', image: '/blue.webp', gallery: [{ id: 'two', image: '/angle-two.webp', imagePath: '' }] },
    ] };
    const { container } = render(<HomepageSpotlight products={[item]} onSelect={vi.fn()} onAddToCart={vi.fn()} />);
    const mobile = within(container.querySelector<HTMLElement>('[data-spotlight-mobile]')!);
    const photo = mobile.getByRole('img', { name: 'Crochet flower' });
    const expected = ['/red.webp', '/angle-one.webp', '/flower.webp', '/blue.webp', '/angle-two.webp'];
    for (const [index, url] of expected.entries()) {
      expect(photo.getAttribute('src')).toBe(url);
      expect(mobile.getByLabelText(`Photo ${index + 1} of ${expected.length}`).textContent).toBe(`${index + 1} / ${expected.length}`);
      if (index < expected.length - 1) fireEvent.click(mobile.getByRole('button', { name: 'Next spotlight photo' }));
    }
    const imageLink = mobile.getByRole('link', { name: 'View Crochet flower' });
    fireEvent.touchStart(imageLink, { touches: [{ clientX: 90, clientY: 40 }] });
    fireEvent.touchEnd(imageLink, { changedTouches: [{ clientX: 30, clientY: 42 }] });
    expect(photo.getAttribute('src')).toBe('/red.webp');
    fireEvent.click(mobile.getByRole('button', { name: 'Previous spotlight photo' }));
    expect(photo.getAttribute('src')).toBe('/angle-two.webp');
  });
});
