import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ProductInstagramBytes from './ProductInstagramBytes';

const mocks = vi.hoisted(() => ({ fetchFeed: vi.fn(), trackEvent: vi.fn() }));
vi.mock('../services/instagramFeed', () => ({ fetchInstagramFeed: mocks.fetchFeed }));
vi.mock('../services/analytics', () => ({ trackEvent: mocks.trackEvent }));

const post = {
  id: '123', permalink: 'https://www.instagram.com/reel/abc/',
  previewUrl: 'https://cdninstagram.com/test.jpg', caption: 'Handmade rose',
  mediaType: 'VIDEO' as const, timestamp: new Date().toISOString(),
  productId: 'rose', productMatchStatus: 'matched' as const, productMatchSource: 'manual' as const,
};
const feed = { username: 'luvia', posts: [post], fetchedAt: new Date().toISOString(), stale: false };

beforeEach(() => { mocks.fetchFeed.mockReset(); mocks.trackEvent.mockReset(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('shows up to two curated posts as lightweight Instagram links', async () => {
  mocks.fetchFeed.mockResolvedValue({ ...feed, posts: [
    post, { ...post, id: '124', mediaType: 'IMAGE', permalink: 'https://www.instagram.com/p/def/' },
    { ...post, id: '125' }, { ...post, id: '126', productMatchSource: undefined },
  ] });
  render(<ProductInstagramBytes productId="rose" productName="Crochet Rose" />);
  const section = await screen.findByRole('region', { name: 'Insta Bytes' });
  const links = within(section).getAllByRole('link');
  expect(links).toHaveLength(2);
  expect(links[0].getAttribute('href')).toBe(post.permalink);
  expect(links[0].getAttribute('target')).toBe('_blank');
  expect(links[0].getAttribute('rel')).toContain('noopener');
  expect(links[0].querySelector('img')?.getAttribute('loading')).toBe('lazy');
  expect(links[0].getAttribute('aria-label')).toContain('Handmade rose');
  expect(within(section).getByText('Watch reel')).toBeTruthy();
  expect(within(section).getByText('View post')).toBeTruthy();
  fireEvent.click(links[0]);
  expect(mocks.trackEvent).toHaveBeenCalledWith('instagram_post_click', expect.objectContaining({
    instagram_media_id: '123', item_id: 'rose', location: 'product_page',
  }));
});

it('shows automatically matched posts for their product', async () => {
  mocks.fetchFeed.mockResolvedValue({ ...feed, posts: [{ ...post, productMatchSource: undefined }] });
  render(<ProductInstagramBytes productId="rose" productName="Rose" />);
  expect((await screen.findByRole('link', { name: /View Rose video on Instagram/ })).getAttribute('href')).toBe(post.permalink);
});

it('honours curated IDs and manual overrides over automatic matches', async () => {
  const curated = { ...post, id: '18098446496682883', productId: 'automatic', productMatchSource: undefined };
  mocks.fetchFeed.mockResolvedValue({ ...feed, posts: [curated, { ...post, id: '126', productMatchSource: undefined }] });
  const view = render(<ProductInstagramBytes productId="1012411c-0ac7-434c-a020-095b79b93c11" productName="Scarf" />);
  expect(await screen.findByRole('region', { name: 'Insta Bytes' })).toBeTruthy();
  view.unmount();
  mocks.fetchFeed.mockResolvedValue({ ...feed, posts: [{ ...curated, productId: 'other', productMatchSource: 'manual' }, post] });
  render(<ProductInstagramBytes productId="1012411c-0ac7-434c-a020-095b79b93c11" productName="Scarf" />);
  await waitFor(() => expect(mocks.fetchFeed).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole('region', { name: 'Insta Bytes' })).toBeNull();
});

it('does not show a curated post assigned to a collection', async () => {
  mocks.fetchFeed.mockResolvedValue({ ...feed, posts: [{
    ...post, id: '18098446496682883', productId: null, productMatchStatus: 'unmatched',
    productMatchSource: undefined, collectionName: null,
  }] });
  render(<ProductInstagramBytes productId="1012411c-0ac7-434c-a020-095b79b93c11" productName="Scarf" />);
  await waitFor(() => expect(mocks.fetchFeed).toHaveBeenCalled());
  expect(screen.queryByRole('region', { name: 'Insta Bytes' })).toBeNull();
});

it('hides the section when no product match exists or the feed fails', async () => {
  mocks.fetchFeed.mockResolvedValueOnce({ ...feed, posts: [{ ...post, productId: null, productMatchSource: undefined }] });
  const view = render(<ProductInstagramBytes productId="rose" productName="Rose" />);
  await waitFor(() => expect(mocks.fetchFeed).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('region', { name: 'Insta Bytes' })).toBeNull();
  view.unmount();
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.fetchFeed.mockRejectedValueOnce(new Error('offline'));
  render(<ProductInstagramBytes productId="rose" productName="Rose" />);
  await waitFor(() => expect(error).toHaveBeenCalled());
  expect(screen.queryByRole('region', { name: 'Insta Bytes' })).toBeNull();
});
