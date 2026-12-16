import { useEffect, useState } from 'react';
import { fetchInstagramFeed } from '../services/instagramFeed';
import { trackEvent } from '../services/analytics';
import { instagramProductIds } from '../../supabase/functions/_shared/instagramProductIds';
import type { InstagramFeed } from '../../supabase/functions/_shared/instagramFeed';
import { instagramCaptionSummary } from '../utils/instagramContent.js';
import { InstagramIcon } from './SocialIcons';

export default function ProductInstagramBytes({ productId, productName }: { productId: string; productName: string }) {
  const [feed, setFeed] = useState<InstagramFeed | null>(null);

  useEffect(() => {
    let active = true;
    void fetchInstagramFeed().then(value => {
      if (active) setFeed(value);
    }).catch(error => {
      console.error('Unable to load Instagram posts for the product:', error);
    });
    return () => { active = false; };
  }, []);

  const posts = (feed?.posts ?? []).filter(post =>
    post.collectionName === undefined && (post.productMatchSource === 'manual' ? post.productId : instagramProductIds[post.id] ?? post.productId) === productId,
  ).slice(0, 2);
  if (!posts.length) return null;

  return <section aria-label="Insta Bytes" className="mt-8 rounded-3xl border border-mustard/40 bg-white p-4 text-cocoa sm:p-6">
    <h2 className="flex items-center gap-2 font-heading text-xl font-bold">
      <InstagramIcon className="h-5 w-5" /> Insta Bytes
    </h2>
    <p className="mt-1 text-sm text-cocoa/75">See {productName} on Instagram</p>
    <div className="mt-4 grid max-w-sm grid-cols-2 gap-3">
      {posts.map(post => {
        const summary = instagramCaptionSummary(post.caption, 100);
        const media = post.mediaType === 'VIDEO' ? 'video' : post.mediaType === 'CAROUSEL_ALBUM' ? 'photo carousel' : 'photo';
        return <a key={post.id} href={post.permalink} target="_blank" rel="noopener noreferrer"
          aria-label={`View ${productName} ${media} on Instagram${summary ? `: ${summary}` : ''}`}
          onClick={() => trackEvent('instagram_post_click', {
            instagram_media_id: post.id, media_type: post.mediaType, item_id: productId, location: 'product_page',
          })}
          className="group min-w-0 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa">
          <div className="relative aspect-square overflow-hidden rounded-xl bg-cream-dark">
            <img src={post.previewUrl} alt="" width="480" height="480" loading="lazy" decoding="async"
              className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
            <span className="absolute bottom-2 left-2 rounded-full bg-cocoa/90 px-3 py-1 text-xs font-semibold text-white">
              {post.mediaType === 'VIDEO' ? 'Watch reel' : 'View post'}
            </span>
          </div>
        </a>;
      })}
    </div>
  </section>;
}
