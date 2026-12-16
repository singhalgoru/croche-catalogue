import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchInstagramFeed, readInstagramSnapshot } from '../services/instagramFeed';
import { formatINR } from '../utils/currency';
import { instagramHomepagePostLimit, type InstagramFeed as InstagramFeedData } from '../../supabase/functions/_shared/instagramFeed';
import { instagramProductIds } from '../../supabase/functions/_shared/instagramProductIds';
import { trackEvent } from '../services/analytics';
import type { Product } from '../types/product';
import { toProductPageUrl } from '../utils/productLink';
import { InstagramIcon, ShareIcon } from './SocialIcons';
import RotatingCarousel from './RotatingCarousel';
import { cleanInstagramCaption, instagramCaptionSummary } from '../utils/instagramContent.js';
import { collectionPath } from '../utils/collectionLink.js';

const compactCount = (value: number) => new Intl.NumberFormat('en-IN', {
  notation: 'compact', maximumFractionDigits: 1,
}).format(value);

const fullCount = (value: number) => new Intl.NumberFormat('en-IN').format(value);

export default function InstagramFeed({ products = [], presentation = 'carousel' }: {
  products?: Product[];
  presentation?: 'carousel' | 'gallery';
}) {
  const [feed, setFeed] = useState<InstagramFeedData | null>(readInstagramSnapshot);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [sharingPostId, setSharingPostId] = useState<string | null>(null);
  const [shareFeedback, setShareFeedback] = useState<{ postId: string; message: string; error?: boolean } | null>(null);
  const gallerySection = useRef<HTMLElement>(null);
  const galleryViewTracked = useRef(false);

  useEffect(() => {
    let active = true;
    void fetchInstagramFeed().then(value => {
      if (active) setFeed(current => {
        if (value.stale && current?.posts.length) return current;
        if (!current?.stale) return value;
        return {
          ...value,
          posts: value.posts.map(post => {
            const saved = current.posts.find(item => item.id === post.id && item.permalink === post.permalink);
            return saved ? { ...post, previewUrl: saved.previewUrl } : post;
          }),
        };
      });
    }).catch(() => {
      if (active) setError(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const profileUrl = feed
    ? `https://www.instagram.com/${feed.username}/`
    : 'https://www.instagram.com/luviacreations/';
  const posts = presentation === 'gallery'
    ? feed?.posts ?? []
    : feed?.posts.slice(0, instagramHomepagePostLimit) ?? [];
  const trackFeedView = useCallback((location: 'homepage' | 'instagram_page') => {
    if (feed?.posts.length) {
      trackEvent('instagram_feed_view', {
        post_count: posts.length,
        instagram_username: feed.username,
        stale: feed.stale,
        location,
      });
    }
  }, [feed, posts.length]);
  const onHomepageView = useCallback(() => trackFeedView('homepage'), [trackFeedView]);
  useEffect(() => {
    if (presentation !== 'gallery' || !posts.length || galleryViewTracked.current
      || typeof IntersectionObserver === 'undefined') return;
    const section = gallerySection.current;
    if (!section) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        galleryViewTracked.current = true;
        trackFeedView('instagram_page');
        observer.disconnect();
      }
    }, { threshold: 0.2 });
    observer.observe(section);
    return () => observer.disconnect();
  }, [presentation, posts.length, trackFeedView]);

  const status = feed?.stale
    ? <p role="status">{loading ? 'Showing saved posts while loading the latest from Instagram.' : 'Showing saved posts while Instagram is temporarily unavailable.'}</p>
    : loading
      ? <p role="status">Loading recent Instagram posts…</p>
      : error
        ? <p role="alert">Recent posts are temporarily unavailable. You can still visit Luvia on Instagram.</p>
        : feed?.posts.length === 0
          ? <p>No posts from the last 30 days yet. Follow along on Instagram for new handmade pieces.</p>
          : null;

  const cards = posts.map((post, index) => {
        const mediaDescription = post.mediaType === 'VIDEO' ? 'video' : post.mediaType === 'CAROUSEL_ALBUM' ? 'photo carousel' : 'photo';
        const caption = cleanInstagramCaption(post.caption);
        const summary = instagramCaptionSummary(post.caption, presentation === 'gallery' ? 90 : 180);
        const productId = post.collectionName !== undefined ? null
          : post.productMatchSource === 'manual' ? post.productId : instagramProductIds[post.id] ?? post.productId;
        const collectionUrl = !productId ? (post.collectionName ? collectionPath(post.collectionName) : '/collections/') : null;
        const product = productId
          ? products.find(item => item.id === productId && item.inStock)
          : undefined;
        const engagement = [
          post.likesCount !== undefined ? `${fullCount(post.likesCount)} likes` : '',
          post.viewsCount !== undefined ? `${fullCount(post.viewsCount)} views` : '',
        ].filter(Boolean).join(', ');
        const alt = presentation === 'gallery' && product ? `Handmade crochet ${product.name}` : summary
          ? `Instagram ${mediaDescription} from @${feed?.username ?? 'luviacreations'}: ${summary}`
          : `Instagram ${mediaDescription} from @${feed?.username ?? 'luviacreations'}`;
        const sharePost = async (button: HTMLButtonElement, releaseFocus: boolean) => {
          setShareFeedback(null);
          setSharingPostId(post.id);
          let method: 'native' | 'copy_link' | undefined;
          try {
            if (typeof navigator.share === 'function') {
              try {
                await navigator.share({
                  title: `${feed?.username ?? 'luviacreations'} on Instagram`,
                  text: `See this post from @${feed?.username ?? 'luviacreations'} on Instagram.`,
                  url: post.permalink,
                });
                method = 'native';
              } catch (failure) {
                if (failure && typeof failure === 'object' && 'name' in failure && failure.name === 'AbortError') return;
                if (!navigator.clipboard?.writeText) throw failure;
                await navigator.clipboard.writeText(post.permalink);
                method = 'copy_link';
              }
            } else if (navigator.clipboard?.writeText) {
              await navigator.clipboard.writeText(post.permalink);
              method = 'copy_link';
            } else {
              setShareFeedback({
                postId: post.id,
                message: 'Sharing is unavailable in this browser. Open the post and copy its address to share.',
                error: true,
              });
              return;
            }
            if (method) {
              trackEvent('instagram_post_share', { instagram_media_id: post.id, method });
              setShareFeedback({
                postId: post.id,
                message: method === 'copy_link' ? 'Instagram post link copied.' : 'Instagram post shared.',
              });
            }
          } catch {
            setShareFeedback({
              postId: post.id,
              message: 'Unable to share this post. Open it and copy its address to share.',
              error: true,
            });
          } finally {
            setSharingPostId(null);
            if (releaseFocus && document.activeElement === button) button.blur();
          }
        };
        return <div key={post.id} className={`relative min-w-0 ${presentation === 'carousel' ? 'w-[82%] shrink-0 snap-start sm:w-[calc((100%-24px)/3)] lg:w-[calc((100%-36px)/4)]' : ''}`}>
          <a href={post.permalink} target="_blank" rel="noopener noreferrer"
            aria-label={`View ${mediaDescription} from @${feed?.username ?? 'luviacreations'} on Instagram${summary ? `: ${summary}` : ''}${engagement ? `, ${engagement}` : ''}`}
            onClick={() => trackEvent('instagram_post_click', {
              instagram_media_id: post.id,
              media_type: post.mediaType,
              has_shop_link: Boolean(product || collectionUrl),
              ...(post.likesCount !== undefined ? { like_count: post.likesCount } : {}),
              ...(post.viewsCount !== undefined ? { view_count: post.viewsCount } : {}),
            })}
            className={`group relative block aspect-[4/5] overflow-hidden rounded-xl ${post.mediaType === 'CAROUSEL_ALBUM' ? 'bg-cocoa' : 'bg-cream-dark'} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa`}>
            <img src={post.previewUrl}
              srcSet={post.previewUrl === `/instagram-snapshot/${post.id}.webp`
                ? `/instagram-snapshot/${post.id}-w480.webp 480w, ${post.previewUrl} 960w` : undefined}
              sizes={presentation === 'gallery' ? '(min-width: 1024px) 270px, (min-width: 640px) 32vw, 46vw' : '(min-width: 1024px) 270px, (min-width: 640px) 32vw, 82vw'}
              alt={alt} width="480" height="600" loading={presentation === 'gallery' && index === 0 ? 'eager' : 'lazy'} fetchPriority={presentation === 'gallery' && index === 0 ? 'high' : undefined} decoding="async"
              className="h-full w-full object-cover transition duration-300 group-hover:scale-105 group-hover:brightness-75 group-focus-visible:brightness-75" />
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-cocoa/45 text-center text-sm font-semibold text-white opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
              <span className="flex items-center gap-2"><InstagramIcon className="h-5 w-5" /> View post</span>
            </span>
            {post.mediaType !== 'IMAGE' && <span className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-cocoa/85 text-cream shadow" aria-hidden="true">
              {post.mediaType === 'VIDEO'
                ? <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current"><path d="M8 5.5v13l10-6.5z" /></svg>
                : <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current" strokeWidth="1.8"><rect x="7" y="7" width="13" height="13" rx="2" /><path d="M16 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h2" /></svg>}
            </span>}
            {post.likesCount !== undefined && <span
              className="absolute bottom-2 left-2 z-10 inline-flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-1.5 text-[11px] font-semibold leading-none text-white shadow backdrop-blur-sm"
              aria-hidden="true">
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current text-rose-400" aria-hidden="true">
                <path d="M12 21.35 10.55 20C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09A5.97 5.97 0 0 1 16.5 3C19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.51L12 21.35z" />
              </svg>
              {compactCount(post.likesCount)}
            </span>}
            {post.viewsCount !== undefined && <span
              className="absolute bottom-2 right-2 z-10 inline-flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-1.5 text-[11px] font-semibold leading-none text-white shadow backdrop-blur-sm"
              aria-hidden="true">
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-none stroke-current text-amber-100" strokeWidth="1.8" aria-hidden="true">
                <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
              {compactCount(post.viewsCount)}
            </span>}
          </a>
          {presentation === 'gallery' && post.caption.trim()
            ? <details className="mt-2 text-sm leading-snug text-cocoa">
                <summary className="min-h-11 cursor-pointer list-none font-semibold">
                  <span className="line-clamp-2 break-words">{summary || post.caption.trim()}</span>
                  <span className="underline">Read more</span>
                </summary>
                <p className="mt-2 whitespace-pre-line">{post.caption.trim()}</p>
              </details>
            : presentation === 'carousel' && caption && <div className="mt-2 line-clamp-2 text-sm leading-snug text-cocoa"><p className="font-semibold">{caption}</p></div>}
          <div className="flex items-center justify-between gap-2">
            <time dateTime={post.timestamp} className={`mt-1 block ${presentation === 'gallery' ? 'text-[11px] text-cocoa/70' : 'text-xs font-medium text-cocoa/85'}`}>
              {new Date(post.timestamp).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(presentation === 'gallery' ? { year: 'numeric', timeZone: 'UTC' } : {}) })}
            </time>
            <button type="button" aria-label="Share this Instagram post" title="Share this Instagram post"
              disabled={sharingPostId === post.id} onClick={event => void sharePost(event.currentTarget, event.detail > 0)}
              className={`group flex h-11 w-11 shrink-0 items-center justify-center disabled:opacity-50 ${presentation === 'carousel' ? 'sm:absolute sm:left-0 sm:top-0 sm:z-20' : 'absolute left-0 top-0 z-20'}`}>
              <span className={`flex items-center justify-center rounded-full border transition-colors ${presentation === 'carousel' ? 'h-9 w-9 border-cocoa/40 bg-cream text-cocoa group-hover:bg-cream-dark sm:h-7 sm:w-7 sm:border-white/70 sm:bg-cocoa/95 sm:text-white sm:shadow-lg sm:backdrop-blur-md sm:group-hover:bg-cocoa-dark' : 'h-7 w-7 border-white/70 bg-cocoa/95 text-white shadow-lg backdrop-blur-md group-hover:bg-cocoa-dark'}`}>
                <ShareIcon className={presentation === 'carousel' ? 'h-5 w-5 sm:h-4 sm:w-4' : 'h-4 w-4'} />
              </span>
            </button>
          </div>
          {product && <a href={toProductPageUrl(product)}
            aria-label={presentation === 'gallery' ? `Shop ${product.name}${product.showPrice !== false && product.price !== null ? ` · ${formatINR(product.price)}` : ''}` : undefined}
            onClick={() => trackEvent('instagram_shop_click', {
            instagram_media_id: post.id,
            item_id: product.id,
            item_name: product.name,
            item_category: product.category,
            ...(product.showPrice !== false && product.price !== null ? { currency: 'INR', value: product.price } : {}),
          })} className={`inline-flex min-h-11 items-center rounded-full px-4 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa ${presentation === 'gallery'
            ? 'mt-2 gap-1 border border-cocoa/80 bg-cocoa/10 text-cocoa hover:bg-cocoa/20'
            : 'mt-1 bg-cocoa text-cream hover:bg-cocoa-dark'}`}>
            {`Shop this${product.showPrice !== false && product.price !== null ? ` · ${formatINR(product.price)}` : ''}`}
            {presentation === 'gallery' && <span aria-hidden="true">→</span>}
          </a>}
          {collectionUrl && <a href={collectionUrl}
            className={`inline-flex min-h-11 items-center rounded-full px-4 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa ${presentation === 'gallery'
              ? 'mt-2 gap-1 border border-cocoa/80 bg-cocoa/10 text-cocoa hover:bg-cocoa/20'
              : 'mt-1 bg-cocoa text-cream hover:bg-cocoa-dark'}`}>
            Shop collection{presentation === 'gallery' && <span aria-hidden="true">→</span>}
          </a>}
          {shareFeedback?.postId === post.id && <p role={shareFeedback.error ? 'alert' : 'status'} className="mt-1 text-[11px] text-cocoa/80">
            {shareFeedback.message}
          </p>}
        </div>;
      });

  const followLink = <a href={profileUrl} target="_blank" rel="noopener noreferrer"
    onClick={() => trackEvent('instagram_follow_click', {
      instagram_username: feed?.username ?? 'luviacreations',
      location: presentation === 'gallery' ? 'instagram_page' : 'homepage_instagram_feed',
    })}
    className="inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-cocoa px-4 py-2 text-sm font-semibold text-cream hover:bg-cocoa-dark">
    <InstagramIcon className="h-4 w-4 shrink-0" /> Follow Luvia
  </a>;
  const accountDetails = <>
    <p className="break-words text-xs text-cocoa sm:text-sm">@{feed?.username ?? 'luviacreations'}</p>
    {feed?.followerCount !== undefined && <p className="text-sm font-semibold text-cocoa/75">
      {compactCount(feed.followerCount)} followers
    </p>}
  </>;

  if (presentation === 'gallery') {
    return <section ref={gallerySection} aria-label="Instagram post gallery" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="font-semibold text-sm text-cocoa">{accountDetails}</div>
          <p className="text-sm text-cocoa/75">Recent posts from the last 30 days</p>
          {status}
        </div>
        {followLink}
      </div>
      {cards.length > 0 && <div role="group" aria-label="Recent Instagram posts" className="grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-3 sm:gap-x-4 lg:grid-cols-4">
        {cards}
      </div>}
      {followLink}
    </section>;
  }

  return <RotatingCarousel
    title="From Instagram"
    titleIcon={<span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[linear-gradient(45deg,#feda75_0%,#fa7e1e_25%,#d62976_50%,#962fbf_75%,#4f5bd5_100%)] text-white shadow-sm" aria-hidden="true">
      <InstagramIcon className="h-4 w-4" />
    </span>}
    onView={posts.length ? onHomepageView : undefined}
    label="Instagram post"
    itemCount={posts.length}
    description={<div className="space-y-1">
      {accountDetails}
      {status}
    </div>}
    className="z-[51] mt-10 rounded-3xl border border-mustard/40 bg-white p-4 sm:z-auto sm:mt-14 sm:p-7"
    headerAction={followLink}
    headerLayout="stacked-mobile"
    viewAll="/from-instagram/"
  >
    {cards}
  </RotatingCarousel>;
}
