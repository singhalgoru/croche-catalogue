import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { Product, Subcollection } from '../types/product';
import SubcollectionTiles from './SubcollectionTiles';

afterEach(cleanup);
it('uses a square collage of product photos unless a dedicated image is set', () => {
  const products = ['a', 'b', 'c'].map(id => ({
    id, name: id, category: 'Hair', image: `/images/${id}.webp`,
  })) as Product[];
  const collection: Subcollection = { id: 'one', slug: 'gajra', title: 'Gajra', description: 'Gajras',
    visible: true, productIds: ['a', 'b', 'c'], metaTitle: '', questions: [], coverImage: '' };
  const view = render(<SubcollectionTiles parent="Hair" collections={[collection]} products={products} />);
  const link = screen.getByRole('link', { name: /Gajra/ });
  expect(link.querySelectorAll('img')).toHaveLength(3);
  expect(link.querySelector('img')?.parentElement?.className).toContain('aspect-square');
  expect(link.querySelectorAll('img')[2].className).toContain('col-span-2');
  view.rerender(<SubcollectionTiles parent="Hair" collections={[{ ...collection, coverImage: '/images/cover.webp' }]} products={products} />);
  expect(link.querySelectorAll('img')).toHaveLength(1);
  expect(link.querySelector('img')?.getAttribute('src')).toContain('cover.webp');
});
