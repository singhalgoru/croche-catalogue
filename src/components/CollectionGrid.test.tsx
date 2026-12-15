import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import CollectionGrid from './CollectionGrid';
import { products } from '../data/products';

afterEach(cleanup);

it('deters saving both collection photo layers while preserving collection navigation', () => {
  render(<CollectionGrid categories={[{ name: 'Decor', priority: 1, coverImage: '/scene.webp' }]}
    products={[{ ...products[0], category: 'Decor' }]} />);
  const link = screen.getByRole('link', { name: 'Decor' });
  expect(link.getAttribute('href')).toBe('/collections/decor/');
  const images = link.querySelectorAll('img');
  expect(images).toHaveLength(2);
  for (const image of images) {
    expect(image.draggable).toBe(false);
    expect(fireEvent.contextMenu(image)).toBe(false);
    expect(image.style.userSelect).toBe('none');
  }
});

it('prefers the saved card description and allows it to be blank', () => {
  const product = { ...products[0], category: 'Decor' };
  const { rerender } = render(<CollectionGrid categories={[{ name: 'Decor', priority: 1, shortDescription: 'Fresh handmade details.' }]} products={[product]} />);
  expect(screen.getByText('Fresh handmade details.')).toBeTruthy();
  rerender(<CollectionGrid categories={[{ name: 'Decor', priority: 1, shortDescription: '' }]} products={[product]} />);
  expect(screen.queryByText('Fresh handmade details.')).toBeNull();
  expect(screen.queryByText('Crochet flowers, coasters and home accents.')).toBeNull();
});

it('provides responsive foreground sources without enlarging the blurred backdrop', () => {
  const image = 'https://images.luviacreations.com/products/admin/scene.webp';
  render(<CollectionGrid categories={[{ name: 'Decor', priority: 1, coverImage: image }]}
    products={[{ ...products[0], category: 'Decor' }]} />);
  const [backdrop, foreground] = screen.getByRole('link', { name: 'Decor' }).querySelectorAll('img');
  expect(backdrop.getAttribute('src')).toContain('scene-w160.webp');
  expect(backdrop.getAttribute('srcset')).toBeNull();
  expect(foreground.getAttribute('srcset')).toContain('scene-w960.webp 960w');
  expect(foreground.getAttribute('sizes')).toContain('268px');
});
