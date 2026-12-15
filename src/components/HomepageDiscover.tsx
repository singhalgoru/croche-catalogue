import { useEffect, useRef, useState, type MouseEvent } from 'react';
import type { Product, ProductVariant } from '../types/product';
import storeContent from '../content/storeContent.json';
import { getSpotlightProduct } from '../utils/productCollections.js';
import { defaultSpotlightSettings, type SpotlightSettings } from '../services/spotlightSettings';
import { getHomepageCustomisationWhatsAppLink } from '../utils/whatsapp';
import { getProductCardSrcSet, getProductImageUrl } from '../utils/productImageUrl';
import { toProductPageUrl } from '../utils/productLink';
import { getPublicVariantPrice } from '../utils/productPrice';
import { formatINR } from '../utils/currency';
import { productImageProtection } from '../utils/imageProtection';
import CartIconButton from './CartIconButton';
import RotatingCarousel from './RotatingCarousel';
import { getGuideImageUrl } from '../utils/guideImage';
import { richTextToPlainText } from '../utils/richText';
import styleGuide from '../content/styleGuide.json';
import { trackEvent } from '../services/analytics';

export function HomepageCampaignTiles() {
  const tileClass = 'flex min-h-36 flex-col justify-end rounded-2xl border border-cocoa/15 p-5 text-cocoa transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa';
  return <section aria-label="Explore gifting and customisation" className="grid gap-3 sm:grid-cols-3">
    <a href={storeContent.giftGuide.path} className={`${tileClass} bg-[#f8dcd2]`}>
      <span className="text-xs font-bold uppercase tracking-wider text-cocoa">Gifting</span>
      <span className="font-heading text-xl font-bold">Festive &amp; wedding gifts</span>
      <span className="text-sm font-bold">Browse the gift guide &rarr;</span>
    </a>
    <a id="bulk-orders" href="/bulk-orders/" className={`${tileClass} scroll-mt-24 bg-[#f6e7b5]`}>
      <span className="text-xs font-bold uppercase tracking-wider text-cocoa">Corporate</span>
      <span className="font-heading text-xl font-bold">Bulk orders &amp; gifting</span>
      <span className="text-sm font-bold">Request a quote &rarr;</span>
    </a>
    <a href={getHomepageCustomisationWhatsAppLink()} target="_blank" rel="noopener noreferrer" className={`${tileClass} bg-[#dfe8d2]`}>
      <span className="text-xs font-bold uppercase tracking-wider text-cocoa">Personal</span>
      <span className="font-heading text-xl font-bold">Make it your own</span>
      <span className="text-sm font-bold">Chat on WhatsApp &rarr;</span>
    </a>
  </section>;
}

export function HomepageStyleGuide({ products }: { products: Product[] }) {
  const guides = styleGuide.tiles;
  if (!guides.length) return null;
  const singleGuide = guides.length === 1;
  const heading = singleGuide ? styleGuide.homepage.singleHeading : styleGuide.homepage.multipleHeading;
  const intro = singleGuide ? styleGuide.homepage.singleIntro : styleGuide.homepage.multipleIntro;

  return <RotatingCarousel title={heading} label="style guide"
    description={<p className="text-xs leading-snug sm:text-sm sm:leading-relaxed">{intro}</p>} itemCount={guides.length}
    className="rounded-2xl border border-cocoa/10 bg-white/70 p-3 text-cocoa sm:p-5" headerLayout="stacked-mobile"
    headerAction={<a href={styleGuide.path}
      onClick={() => trackEvent('homepage_style_guide_click', { destination: styleGuide.path, link_location: 'see_all_guides' })}
      className="inline-flex min-h-11 items-center text-xs font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-cocoa sm:text-sm">
      See all guides &rarr;
    </a>}>
      {guides.map(tile => {
        const product = products.find(item => item.publicSlug === tile.imageSlug);
        const image = getGuideImageUrl({ productSlug: tile.imageSlug }, products, 480);
        return <a key={tile.path} href={tile.path}
          onClick={() => trackEvent('homepage_style_guide_click', { destination: tile.path, link_location: 'guide_tile' })}
          className={`group overflow-hidden rounded-xl border border-mustard/40 bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa ${
            singleGuide ? 'grid w-full shrink-0 gap-3 p-3 md:grid-cols-[minmax(12rem,0.3fr)_1fr] md:items-center' : 'flex w-[68%] min-w-0 shrink-0 snap-start flex-col p-2 sm:w-[calc((100%-12px)/2)] sm:p-3 lg:w-[calc((100%-24px)/3)]'
          }`}>
          <figure className="m-0 min-w-0">
            {image ? <img src={image} alt={tile.imageAlt} srcSet={product?.image ? getProductCardSrcSet(product.image) : undefined}
              sizes={singleGuide ? '(min-width: 768px) 25vw, 100vw' : '(min-width: 1024px) 30vw, (min-width: 640px) 45vw, 68vw'}
              width={480} height={480} loading="lazy" decoding="async" {...productImageProtection}
              className="aspect-square w-full rounded-lg bg-cream object-contain" />
              : <span className="flex aspect-square items-center justify-center rounded-lg bg-cream p-3 text-xs text-cocoa/70">Product photo unavailable</span>}
          </figure>
          <span className="block min-w-0">
            <span className="block font-heading text-base font-bold leading-snug group-hover:underline sm:text-lg">{tile.title}</span>
            <span className="mt-1 block text-xs leading-snug sm:text-sm sm:leading-relaxed">{tile.teaser}</span>
            <span className="mt-2 block text-xs font-semibold underline underline-offset-4 sm:mt-3 sm:text-sm">Read the guide &rarr;</span>
          </span>
        </a>;
      })}
  </RotatingCarousel>;
}

function SpotlightCarousel({ product, variant, image, onSelect, compact = false }: {
  product: Product; variant: ProductVariant; image: string;
  onSelect: (product: Product) => void; compact?: boolean;
}) {
  const [imageIndex, setImageIndex] = useState(0);
  const [isNearViewport, setIsNearViewport] = useState(false);
  const [paused, setPaused] = useState(false);
  const [chosenPhoto, setChosenPhoto] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const carouselRef = useRef<HTMLDivElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const images = [...new Set([
    image, ...variant.gallery.map(item => item.image), product.image,
    ...product.variants.flatMap(item => [item.image, ...item.gallery.map(photo => photo.image)]),
  ].filter(Boolean))];
  useEffect(() => {
    const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!preference) return;
    const update = () => setReducedMotion(preference.matches);
    update();
    preference.addEventListener('change', update);
    return () => preference.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (!carouselRef.current || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(([entry]) => setIsNearViewport(entry.isIntersecting), { threshold: 0.6 });
    observer.observe(carouselRef.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (images.length < 2 || paused || chosenPhoto || reducedMotion
      || (!isNearViewport && 'IntersectionObserver' in window)) return;
    const timer = window.setInterval(() => setImageIndex(index => (index + 1) % images.length), 3500);
    return () => window.clearInterval(timer);
  }, [images.length, paused, chosenPhoto, reducedMotion, isNearViewport]);
  const openProduct = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); onSelect(product);
  };
  const movePhoto = (direction: number) => {
    setChosenPhoto(true);
    setImageIndex(index => (index + direction + images.length) % images.length);
  };
  return <div ref={carouselRef} role="region" aria-label={`${product.name} photo carousel`} aria-roledescription="carousel"
    onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
    onFocusCapture={() => setPaused(true)} onBlurCapture={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false);
    }} className={compact ? 'min-w-0 w-full' : 'mx-auto w-full max-w-96'}>
    <div className="relative">
      <a href={toProductPageUrl(product)} onClick={openProduct} aria-label={`View ${product.name}`}
        onTouchStart={event => {
          const touch = event.touches[0];
          touchStart.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
        }}
        onTouchEnd={event => {
          const touch = event.changedTouches[0];
          if (images.length > 1 && touchStart.current && touch) {
            const dx = touch.clientX - touchStart.current.x;
            const dy = touch.clientY - touchStart.current.y;
            if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) {
              event.preventDefault();
              movePhoto(dx < 0 ? 1 : -1);
            }
          }
          touchStart.current = null;
        }}
        onTouchCancel={() => { touchStart.current = null; }}
        className="block aspect-square overflow-hidden rounded-xl bg-cream-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa">
        <img src={getProductImageUrl(images[imageIndex] ?? image, 480)} alt={product.cardName?.trim() || product.name} width={480} height={480}
          srcSet={getProductCardSrcSet(images[imageIndex] ?? image)} sizes="(min-width: 384px) 384px, 100vw"
          loading="lazy" className="h-full w-full object-contain" {...productImageProtection} />
      </a>
      {!compact && images.length > 1 && <>
        <button type="button" aria-label="Previous spotlight photo" onClick={() => movePhoto(-1)}
          className="absolute left-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-2xl text-cocoa shadow hover:bg-white">‹</button>
        <button type="button" aria-label="Next spotlight photo" onClick={() => movePhoto(1)}
          className="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-2xl text-cocoa shadow hover:bg-white">›</button>
      </>}
    </div>
    {compact && images.length > 1 && <div className="mt-2 flex justify-center">
      <div role="group" aria-label={`${product.name} photos`}
        className="flex items-center rounded-full border border-cocoa/20 bg-cream text-cocoa">
        <button type="button" aria-label="Previous spotlight photo" onClick={() => movePhoto(-1)}
          className="flex h-11 w-11 items-center justify-center rounded-full text-xl focus-visible:outline-2 focus-visible:outline-cocoa">‹</button>
        <span aria-label={`Photo ${imageIndex + 1} of ${images.length}`} className="min-w-10 text-center text-xs font-semibold tabular-nums">
          {imageIndex + 1} / {images.length}
        </span>
        <button type="button" aria-label="Next spotlight photo" onClick={() => movePhoto(1)}
          className="flex h-11 w-11 items-center justify-center rounded-full text-xl focus-visible:outline-2 focus-visible:outline-cocoa">›</button>
      </div>
    </div>}
    {!compact && images.length > 1 && <div role="group" aria-label={`${product.name} photos`} className="mt-2 flex flex-wrap gap-2">
          {images.map((url, index) => <button key={url} type="button" onClick={() => { setChosenPhoto(true); setImageIndex(index); }}
            aria-label={`Show photo ${index + 1} of ${product.name}`} aria-pressed={imageIndex === index}
            className={`h-11 w-11 overflow-hidden rounded-lg border-2 ${imageIndex === index ? 'border-cocoa' : 'border-transparent'}`}>
            <img src={getProductImageUrl(url, 96)} alt="" loading="lazy" className="h-full w-full object-cover" {...productImageProtection} />
          </button>)}
        </div>}
  </div>;
}

function SpotlightCartAction({ product, variant, onSelect, onAddToCart, isCartBusy }: {
  product: Product; variant: ProductVariant;
  onSelect: (product: Product) => void;
  onAddToCart: (product: Product, variant: ProductVariant) => Promise<boolean>;
  isCartBusy: boolean;
}) {
  const [cartStatus, setCartStatus] = useState<'idle' | 'busy' | 'added' | 'error'>('idle');
  useEffect(() => {
    if (cartStatus !== 'added') return;
    const timer = window.setTimeout(() => setCartStatus('idle'), 1800);
    return () => window.clearTimeout(timer);
  }, [cartStatus]);
  return <div>
    {product.variants.length > 1
      ? <button type="button" onClick={() => onSelect(product)}
          className="min-h-11 w-full rounded-full border border-cocoa px-2 text-xs font-semibold hover:bg-cream-dark min-[360px]:text-sm">Choose options</button>
      : <CartIconButton productName={product.name} status={cartStatus} overlay={false} showLabel
          disabled={isCartBusy || cartStatus === 'busy'} onClick={() => {
            setCartStatus('busy');
            void onAddToCart(product, variant).then(added => setCartStatus(added ? 'added' : 'error'), error => {
              console.error('Unable to add spotlight product to cart:', error);
              setCartStatus('error');
            });
          }} />}
    {cartStatus === 'error' && <p role="alert" className="mt-1 text-sm text-red-700">Unable to add this product to the cart. Please try again.</p>}
  </div>;
}

function SpotlightFacts({ product }: { product: Product }) {
  const facts = [...new Set([product.dimensions, product.materials]
    .map(value => value && richTextToPlainText(value).trim())
    .filter((value): value is string => Boolean(value && value.length <= 60 && !value.includes('\n'))))];
  return <ul aria-label="Product details" className="flex flex-wrap gap-1 text-xs lg:gap-2">
    <li className="max-w-full break-words rounded-full bg-cream-dark px-1.5 py-1.5 lg:px-3">Handmade</li>
    {facts.map(fact => <li key={fact} className="max-w-full break-words rounded-full bg-cream-dark px-1.5 py-1.5 lg:px-3">{fact}</li>)}
  </ul>;
}

function SpotlightDescription({ product, settings }: { product: Product; settings: SpotlightSettings }) {
  const description = richTextToPlainText(settings.description || product.description).replace(/\s+/g, ' ').trim();
  return description ? <p className="line-clamp-3 max-w-xl text-sm leading-relaxed text-cocoa/75">{description}</p> : null;
}

function SpotlightExploreLink({ product, onSelect, label }: {
  product: Product; onSelect: (product: Product) => void; label: string;
}) {
  const openProduct = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); onSelect(product);
  };
  return <a href={toProductPageUrl(product)} onClick={openProduct}
    className="inline-flex min-h-11 w-full items-center justify-center rounded-full border border-cocoa px-2 text-center text-xs font-semibold text-cocoa hover:bg-cream-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa min-[360px]:text-sm">
    {label}
  </a>;
}

function SpotlightActions({ product, variant, onSelect, onAddToCart, isCartBusy, settings }: {
  product: Product; variant: ProductVariant;
  onSelect: (product: Product) => void;
  onAddToCart: (product: Product, variant: ProductVariant) => Promise<boolean>;
  isCartBusy: boolean; settings: SpotlightSettings;
}) {
  return <div className="grid w-full max-w-md grid-cols-2 items-start gap-2">
    <SpotlightExploreLink product={product} onSelect={onSelect} label={settings.linkLabel || 'Explore this piece'} />
    <SpotlightCartAction product={product} variant={variant} onSelect={onSelect} onAddToCart={onAddToCart} isCartBusy={isCartBusy} />
  </div>;
}

function DesktopSpotlight({ product, variant, image, price, onSelect, onAddToCart, isCartBusy, settings }: {
  product: Product; variant: ProductVariant; image: string; price: string | null;
  onSelect: (product: Product) => void;
  onAddToCart: (product: Product, variant: ProductVariant) => Promise<boolean>;
  isCartBusy: boolean; settings: SpotlightSettings;
}) {
  return <div data-spotlight-desktop className="hidden gap-10 p-8 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(240px,42%)] lg:items-center">
    <div className="min-w-0 space-y-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider">{settings.eyebrow || 'Product spotlight'}</p>
        <h2 className="mt-1 font-heading text-2xl font-bold">{settings.heading || <>Latest from Luvia<sup aria-hidden="true">™</sup></>}</h2>
      </div>
      <div>
        <h3 className="break-words font-heading text-3xl font-bold">{product.name}</h3>
        {price !== null && <p className="mt-2 text-base font-bold">{price}</p>}
      </div>
      <SpotlightDescription product={product} settings={settings} />
      <SpotlightFacts product={product} />
      <SpotlightActions product={product} variant={variant} onSelect={onSelect} onAddToCart={onAddToCart} isCartBusy={isCartBusy} settings={settings} />
    </div>
    <SpotlightCarousel product={product} variant={variant} image={image} onSelect={onSelect} />
  </div>;
}

export function HomepageSpotlight({ products, onSelect, onAddToCart, isCartBusy = false, settings = defaultSpotlightSettings }: {
  products: Product[]; onSelect: (product: Product) => void;
  onAddToCart: (product: Product, variant: ProductVariant) => Promise<boolean>; isCartBusy?: boolean;
  settings?: SpotlightSettings;
}) {
  const product = getSpotlightProduct(products, settings.productId);
  const effectiveSettings = settings.productId && product?.id !== settings.productId ? defaultSpotlightSettings : settings;
  const variant = product?.variants.find(item => item.inStock && item.availableQuantity > 0);
  const variantPrices = product?.variants.map(item => getPublicVariantPrice(product, item)) ?? [];
  const prices = variantPrices.filter((value): value is number => value !== null);
  const minimum = prices.length ? Math.min(...prices) : null;
  const maximum = prices.length ? Math.max(...prices) : null;
  const price = minimum !== null && maximum !== null
    ? `${formatINR(minimum)}${minimum !== maximum ? `–${formatINR(maximum)}` : ''}${variantPrices.includes(null) ? ' · Some options on request' : ''}`
    : null;
  const image = variant?.image || product?.image;
  if (!product || !variant || !image) return null;
  const openProduct = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); onSelect(product);
  };
  return <section aria-label={effectiveSettings.heading || 'Latest from Luvia'} className="overflow-hidden rounded-2xl border border-mustard/40 bg-white text-cocoa">
      <div data-spotlight-mobile className="space-y-3 rounded-2xl p-5 sm:p-7 lg:hidden">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider">{effectiveSettings.eyebrow || 'Product spotlight'}</p>
          <h2 className="mt-1 font-heading text-xl font-bold">{effectiveSettings.heading || <>Latest from Luvia<sup aria-hidden="true">™</sup></>}</h2>
        </div>
        <SpotlightCarousel key={product.id} product={product} variant={variant} image={image} onSelect={onSelect} compact />
        <a href={toProductPageUrl(product)} onClick={openProduct} className="block space-y-1">
          <h3 className="break-words font-heading text-2xl font-bold">{product.name}</h3>
          {price !== null && <span className="block text-base font-bold">{price}</span>}
        </a>
        <SpotlightFacts product={product} />
        <SpotlightDescription product={product} settings={effectiveSettings} />
        <SpotlightActions product={product} variant={variant} onSelect={onSelect} onAddToCart={onAddToCart} isCartBusy={isCartBusy} settings={effectiveSettings} />
      </div>
      <DesktopSpotlight key={product.id} product={product} variant={variant} image={image} price={price}
        onSelect={onSelect} onAddToCart={onAddToCart} isCartBusy={isCartBusy} settings={effectiveSettings} />
    </section>;
}
