import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Product } from '../types/product';
import ProductCard from './ProductCard';

const getShareableImageFile = vi.hoisted(() => vi.fn());
vi.mock('../utils/shareImage', async (importOriginal) => ({
  ...await importOriginal<typeof import('../utils/shareImage')>(),
  getShareableImageFile,
}));

const product: Product = {
  id: 'rose',
  name: 'Crochet Rose',
  category: 'Flowers',
  price: 200,
  description: 'A handmade rose.',
  color: 'pink',
  inStock: true,
  image: '/rose.jpg',
  variants: [
    {
      id: 'pink',
      name: 'Pink',
      color: 'pink',
      price: null,
      inStock: true,
      availableQuantity: 1,
      image: '/rose.jpg',
      imagePath: 'rose.jpg',
      gallery: [],
    },
    {
      id: 'white',
      name: 'White',
      color: 'white',
      price: null,
      inStock: true,
      availableQuantity: 1,
      image: '/white.jpg',
      imagePath: 'white.jpg',
      gallery: [],
    },
  ],
};

const renderCard = () => render(
  <ProductCard product={product} isFirstProduct onSelect={vi.fn()} onAddToCart={vi.fn()} />,
);

describe('ProductCard share image preparation', () => {
  beforeEach(() => {
    getShareableImageFile.mockReset().mockResolvedValue(null);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('links the product title directly to its full details page', () => {
    renderCard();
    const link = screen.getByRole('link', { name: 'Crochet Rose' });
    expect(link.getAttribute('href')).toBe(`${window.location.origin}/p/crochet-rose/`);
    expect(screen.getByRole('button', { name: 'View Crochet Rose' })).toBeTruthy();
  });

  it('shows the saved card name without changing the product URL', () => {
    render(<ProductCard product={{ ...product, publicSlug: 'original-rose', cardName: 'Handmade Rose Gift' }}
      isFirstProduct onSelect={vi.fn()} onAddToCart={vi.fn()} />);
    expect(screen.getByRole('link', { name: 'Handmade Rose Gift' }).getAttribute('href'))
      .toBe(`${window.location.origin}/p/original-rose/`);
  });

  it('provides dimensions for the main product image', () => {
    renderCard();
    const image = screen.getByRole('img', { name: 'Crochet Rose' });
    expect(image.getAttribute('width')).toBe('480');
    expect(image.getAttribute('height')).toBe('480');
  });

  it('shows unavailable stock beside the share action as well as on the photo', () => {
    render(<ProductCard product={{
      ...product, inStock: false,
      variants: product.variants.map(variant => ({ ...variant, inStock: false, availableQuantity: 0 })),
    }} isFirstProduct onSelect={vi.fn()} onAddToCart={vi.fn()} />);
    expect(screen.getAllByText('Out of stock', { exact: true })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Share Crochet Rose' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Crochet Rose purchase actions' }).textContent).toContain('Out of stock');
    expect(screen.queryByRole('button', { name: 'Add to cart — Crochet Rose' })).toBeNull();
  });

  it('does not show an out-of-stock label for available products', () => {
    renderCard();
    expect(screen.queryByText('Out of stock', { exact: true })).toBeNull();
  });

  it('highlights a genuine discount on the photo as well as beside the price', () => {
    render(<ProductCard product={{
      ...product, showPrice: true, price: 180, regularPrice: 200, discountPercent: 10,
    }} isFirstProduct onSelect={vi.fn()} onAddToCart={vi.fn()} />);
    expect(screen.getByText('10% OFF', { exact: true })).toBeTruthy();
    expect(screen.getByText('10% off', { exact: true }).className).toContain('bg-cocoa');
    expect(screen.getByText('Save ₹20 per piece')).toBeTruthy();
  });

  it('does not download full-size images just because the card is visible or the cart is used', () => {
    renderCard();
    expect(getShareableImageFile).not.toHaveBeenCalled();

    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Add to cart — Crochet Rose' }));
    expect(getShareableImageFile).not.toHaveBeenCalled();
  });

  it('prepares the image only after the share button signals intent', () => {
    renderCard();
    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Share Crochet Rose' }));

    expect(getShareableImageFile).toHaveBeenCalledOnce();
    expect(getShareableImageFile).toHaveBeenCalledWith('/rose.jpg', expect.any(String));
  });

  it('does not fetch every carousel image after share intent', () => {
    vi.useFakeTimers();
    try {
      renderCard();
      fireEvent.pointerEnter(screen.getByRole('button', { name: 'Share Crochet Rose' }));
      expect(getShareableImageFile).toHaveBeenCalledOnce();

      act(() => vi.advanceTimersByTime(3500 * 3));
      expect(getShareableImageFile).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a shopper-selected variant and its price stable across carousel intervals', () => {
    vi.useFakeTimers();
    try {
      render(
        <ProductCard product={{
          ...product,
          showPrice: true,
          variants: product.variants.map((variant) => ({
            ...variant, price: variant.id === 'white' ? 250 : 200,
          })),
        }} isFirstProduct onSelect={vi.fn()} onAddToCart={vi.fn()} />,
      );
      const choice = screen.getByRole('button', { name: 'Show White variant image for Crochet Rose' });
      fireEvent.click(choice);
      act(() => vi.advanceTimersByTime(3500 * 3));
      expect(choice.getAttribute('aria-pressed')).toBe('true');
      expect(screen.getByRole('img', { name: 'Crochet Rose' }).getAttribute('src')).toBe('/white.jpg');
      expect(screen.getByText('₹250')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not add a different variant when the displayed variant is unavailable', () => {
    const onAddToCart = vi.fn().mockResolvedValue(true);
    render(<ProductCard product={{ ...product, showPrice: true, variants: [
      product.variants[0], { ...product.variants[1], price: 250, inStock: false, availableQuantity: 0 },
    ] }} isFirstProduct onSelect={vi.fn()} onAddToCart={onAddToCart} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show White variant image for Crochet Rose' }));
    expect(screen.getByText('₹250')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Crochet Rose purchase actions' }).textContent).toContain('Out of stock');
    expect(screen.queryByRole('button', { name: 'Add to cart — Crochet Rose' })).toBeNull();
    expect(onAddToCart).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Show Pink variant image for Crochet Rose' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to cart — Crochet Rose' }));
    expect(onAddToCart).toHaveBeenCalledWith(expect.anything(), product.variants[0]);
  });

  it('does not rotate photos when reduced motion is requested', () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
    try {
      renderCard();
      act(() => vi.advanceTimersByTime(3500));
      expect(screen.getByRole('img', { name: 'Crochet Rose' }).getAttribute('src')).toBe('/rose.jpg');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shares the link while a requested photo is still loading', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, share, canShare: vi.fn().mockReturnValue(true) });
    getShareableImageFile.mockReturnValue(new Promise(() => {}));
    renderCard();

    fireEvent.touchStart(screen.getByRole('button', { name: 'Share Crochet Rose' }));
    fireEvent.click(screen.getByRole('button', { name: 'Share Crochet Rose' }));

    await waitFor(() => expect(share).toHaveBeenCalledOnce());
    expect(share.mock.calls[0][0]).toHaveProperty('url');
    expect(share.mock.calls[0][0]).not.toHaveProperty('files');
  });

  it('shares the selected photo when it is ready', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, share, canShare: vi.fn().mockReturnValue(true) });
    const file = new File(['image'], 'rose.webp', { type: 'image/webp' });
    getShareableImageFile.mockResolvedValue(file);
    renderCard();

    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Share Crochet Rose' }));
    await waitFor(() => expect(getShareableImageFile).toHaveBeenCalledOnce());
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(screen.getByRole('button', { name: 'Share Crochet Rose' }));

    expect(share.mock.calls[0][0].files).toEqual([file]);
  });
});
