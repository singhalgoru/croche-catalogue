import { expect, test } from '@playwright/test';
import { installMockSupabase } from './mockSupabase';

test('shows compact matched Instagram posts on product pages', async ({ page }) => {
  await installMockSupabase(page);
  await page.route('**/functions/v1/instagram-feed', route => route.fulfill({
    json: {
      username: 'luvia', fetchedAt: new Date().toISOString(), stale: false,
      posts: ['123', '456'].map((id, index) => ({
        id, permalink: `https://www.instagram.com/p/post${id}/`,
        previewUrl: 'https://cdninstagram.com/test.jpg', caption: 'Handmade crochet',
        mediaType: index ? 'IMAGE' : 'VIDEO', timestamp: new Date().toISOString(),
        productId: 'product-1', productMatchStatus: 'matched', ...(index ? { productMatchSource: 'manual' } : {}),
      })),
    },
  }));
  await page.goto('/p/rose-charm/');
  const section = page.getByRole('region', { name: 'Insta Bytes' });
  await expect(section).toBeVisible();
  const links = section.getByRole('link');
  await expect(links).toHaveCount(2);
  await expect(links.first()).toHaveAttribute('href', 'https://www.instagram.com/p/post123/');
  const bounds = await section.boundingBox();
  const first = await links.nth(0).boundingBox();
  const second = await links.nth(1).boundingBox();
  expect(bounds).not.toBeNull();
  expect(first).not.toBeNull();
  expect(second).not.toBeNull();
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(Math.abs(first!.y - second!.y)).toBeLessThan(2);
  expect(first!.width).toBeGreaterThan(100);
});
