import { useEffect, useMemo, useRef, useState, type CSSProperties, type TouchEvent } from 'react';
import type { Product, ProductVariant } from '../types/product';
import { trackEvent, trackProductViewed, trackWhatsAppEnquiry } from '../services/analytics';
import { getCustomisationWhatsAppLink, getProductWhatsAppLink } from '../utils/whatsapp';
import { formatINR } from '../utils/currency';
import { productImageProtection } from '../utils/imageProtection';
import ImageZoomViewer from './ImageZoomViewer';
import RedditShareOptions from './RedditShareOptions';
import {
  CopyIcon,
  FacebookIcon,
  InstagramIcon,
  RedditIcon,
  ShareIcon,
  SnapchatIcon,
  WhatsAppIcon,
} from './SocialIcons';
import { isProductNew } from '../utils/productStatus';
import CartIconButton from './CartIconButton';
import ProductQuantityControl from './ProductQuantityControl';
import ProductDetails from './ProductDetails';
import ProductMakingVideo, { WatchMakingVideoLink } from './ProductMakingVideo';
import ProductDeliveryInfo from './ProductDeliveryInfo';
import ProductPurchaseAssurance from './ProductPurchaseAssurance';
import type { CartItem } from '../types/cart';
import { getProductShareDetails } from '../utils/productShare';
import { getProductDiscount, getPublicVariantPrice } from '../utils/productPrice';
import ProductDiscount from './ProductDiscount';
import { getProductImageUrl } from '../utils/productImageUrl';
import { getShareableImageFile, toShareFileName } from '../utils/shareImage';
import { toProductPageUrl, toPublicVariantSlug } from '../utils/productLink';
import { normalizeMinimumOrderQuantity } from '../utils/minimumOrderQuantity';
import RichTextContent from './RichTextContent';
import { richTextToPlainText } from '../utils/richText';
import { getProductFaq } from '../utils/productFaq';
import { productOrderingBullets } from '../utils/productDisclosureBullets';
import { FLAT_SHIPPING_CHARGE, FREE_SHIPPING_THRESHOLD } from '../utils/cartMessage';
import storeContent from '../content/storeContent.json';

interface Props {
  product: Product;
  currentIndex: number;
  totalProducts: number;
  onClose: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onAddToCart?: (product: Product, variant: ProductVariant) => Promise<boolean>;
  isCartBusy?: boolean;
  getCartQuantity?: (productId: string, variantId: string) => number;
  getCartItem?: (productId: string, variantId: string) => CartItem | undefined;
  onUpdateCartItem?: (
    itemId: string,
    quantity: number,
    minimumQuantity?: number,
  ) => Promise<boolean>;
  onRemoveCartItem?: (itemId: string) => Promise<boolean>;
  initialVariantId?: string;
  presentation?: 'modal' | 'page';
  onOpenFullDetails?: (variantId: string) => void;
}

interface GalleryImage {
  id: string;
  image: string;
  variantId?: string;
}

export default function ProductModal({
  product,
  currentIndex,
  totalProducts,
  onClose,
  onPrevious,
  onNext,
  onAddToCart,
  isCartBusy = false,
  getCartQuantity,
  getCartItem,
  onUpdateCartItem,
  onRemoveCartItem,
  initialVariantId,
  presentation = 'modal',
  onOpenFullDetails,
}: Props) {
  const isPage = presentation === 'page';
  const [desktopPage, setDesktopPage] = useState(false);
  useEffect(() => {
    if (!isPage || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(min-width: 768px)');
    const update = () => setDesktopPage(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [isPage]);
  const minimumOrderQuantity = normalizeMinimumOrderQuantity(product.minimumOrderQuantity);
  const productQuestions = getProductFaq(product);
  const imageName = product.cardName?.trim() || product.name;
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const controlsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shareCloseRef = useRef<HTMLButtonElement>(null);
  const sharePanelRef = useRef<HTMLDivElement>(null);
  const [showTouchControls, setShowTouchControls] = useState(false);
  const initialVariant =
    product.variants.find((variant) =>
      variant.id === initialVariantId || toPublicVariantSlug(variant) === initialVariantId)
    ?? product.variants[0];
  const [selectedVariantId, setSelectedVariantId] = useState(
    initialVariant?.id ?? '',
  );
  const [isZoomOpen, setIsZoomOpen] = useState(false);
  const [activeImageId, setActiveImageId] = useState(`variant:${initialVariant?.id ?? ''}`);
  const [cartStatus, setCartStatus] =
    useState<'idle' | 'busy' | 'added' | 'error'>('idle');
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isRedditShareOpen, setIsRedditShareOpen] = useState(false);
  const [hasChosenImage, setHasChosenImage] = useState(Boolean(initialVariantId));
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const hasCarousel = !isPage && totalProducts > 1;
  const selectedVariant =
    product.variants.find((variant) => variant.id === selectedVariantId) ?? product.variants[0];
  const displayedPrice = getPublicVariantPrice(product, selectedVariant);
  const discount = getProductDiscount(product, selectedVariant);
  const selectedCartItem = selectedVariant
    ? getCartItem?.(product.id, selectedVariant.id)
    : undefined;
  // Every variant's main photo followed by its angle photos, so swiping (and
  // the zoom viewer) can reach all variants even when only some have angles.
  const galleryImages = useMemo((): GalleryImage[] => {
    const images = product.variants
      .flatMap((variant): GalleryImage[] => [
        { id: `variant:${variant.id}`, image: variant.image, variantId: variant.id },
        ...variant.gallery.map((item) => ({
          id: `angle:${variant.id}:${item.id}`,
          image: item.image,
          variantId: variant.id,
        })),
      ])
      .filter((item, index, items) =>
        item.image && items.findIndex((candidate) => candidate.image === item.image) === index,
      );

    return images.length
      ? images
      : [{ id: `variant:${selectedVariant?.id ?? ''}`, image: selectedVariant?.image ?? product.image }];
  }, [product.image, product.variants, selectedVariant]);
  const activeImageIndex = (() => {
    const byId = galleryImages.findIndex((item) => item.id === activeImageId);
    if (byId >= 0) return byId;
    // A photo shared by several variants is only listed once.
    return Math.max(galleryImages.findIndex((item) => item.image === selectedVariant?.image), 0);
  })();
  const activeImage =
    galleryImages[activeImageIndex]?.image ?? galleryImages[0].image;
  // The thumbnail strip is only meaningful when the selected variant has its
  // own extra angle photos; one photo per variant would just duplicate the
  // "Choose a variant" picker below.
  const hasAngleThumbnails = Boolean(selectedVariant?.gallery.length);
  const angleThumbnails = useMemo((): GalleryImage[] => selectedVariant
    ? [
        { id: `variant:${selectedVariant.id}`, image: selectedVariant.image, variantId: selectedVariant.id },
        ...selectedVariant.gallery.map((item) => ({
          id: `angle:${selectedVariant.id}:${item.id}`,
          image: item.image,
          variantId: selectedVariant.id,
        })),
      ]
    : [], [selectedVariant]);
  const activeThumbnailId = galleryImages[activeImageIndex]?.id;
  const displayedThumbnails = desktopPage ? galleryImages : angleThumbnails;
  const whatsappOrderLink = getProductWhatsAppLink(product, selectedVariant);
  const isNew = isProductNew(product);
  const openWhatsAppOrder = () => trackWhatsAppEnquiry(product, selectedVariant);
  const openImageZoom = () => {
    trackEvent('zoom_product_image', {
      product_id: product.id,
      product_name: product.name,
      variant_name: selectedVariant?.name,
    });
    setIsZoomOpen(true);
  };
  const shareDetails = getProductShareDetails(product, selectedVariant);

  // Prepare the photo only after the share options are opened; a normal
  // product view no longer downloads a separate 1080px image. Until it is
  // ready, the synchronous native share call shares the link instead.
  const [preparedShareFile, setPreparedShareFile] = useState<{
    image: string;
    file: File;
  } | null>(null);
  useEffect(() => {
    if (!isShareOpen) return;
    if (preparedShareFile?.image === activeImage) return;
    let cancelled = false;
    void getShareableImageFile(
      getProductImageUrl(activeImage, 1080),
      toShareFileName(shareDetails.title),
    ).then((file) => {
      if (!cancelled && file) setPreparedShareFile({ image: activeImage, file });
    });
    return () => {
      cancelled = true;
    };
  }, [activeImage, isShareOpen, preparedShareFile?.image, shareDetails.title]);

  const shareNatively = (method = 'native') => {
    if (!navigator.share) {
      setShareFeedback('Native sharing is not available. Use WhatsApp, Facebook, Reddit, or Copy link.');
      return;
    }

    const file = preparedShareFile?.image === activeImage ? preparedShareFile.file : null;
    // Attach the product photo when the target app supports shared files
    // (Web Share API level 2). Apps like Instagram only show a plain text
    // link otherwise, so this lets the photo come along with the share.
    const canShareImage =
      file !== null &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] });

    navigator
      .share(
        canShareImage
          ? {
              title: shareDetails.title,
              text: `${shareDetails.text}\n${shareDetails.url}`,
              files: [file],
            }
          : {
              title: shareDetails.title,
              text: shareDetails.text,
              url: shareDetails.url,
            },
      )
      .then(() => {
        trackEvent('share_product', {
          method,
          product_id: product.id,
          variant_id: selectedVariant?.id,
          with_image: canShareImage,
        });
        setShareFeedback(
          canShareImage
            ? 'Photo shared. Use Copy link if the app did not include the product link.'
            : 'Share menu opened.',
        );
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setShareFeedback(error instanceof Error ? error.message : 'Unable to open the share menu.');
      });
  };

  const copyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(shareDetails.url);
      trackEvent('share_product', {
        method: 'copy_link',
        product_id: product.id,
        variant_id: selectedVariant?.id,
      });
      setShareFeedback('Product link copied.');
    } catch (error) {
      setShareFeedback(error instanceof Error ? error.message : 'Unable to copy the product link.');
    }
  };

  const viewedProduct = useRef<string | null>(null);
  useEffect(() => {
    if (viewedProduct.current === product.id) return;
    viewedProduct.current = product.id;
    trackProductViewed(product, selectedVariant);
  }, [product, selectedVariant]);

  useEffect(() => {
    // Auto-rotation previews the other photos on open, but it must stop once
    // the shopper picks something: it also switches selectedVariantId, so
    // letting it run would silently change which variant gets ordered.
    if (hasChosenImage || galleryImages.length <= 1 || isZoomOpen) return;
    const timer = window.setInterval(() => {
      setActiveImageId((currentId) => {
        const currentIndex = Math.max(
          galleryImages.findIndex((item) => item.id === currentId),
          0,
        );
        const nextImage = galleryImages[(currentIndex + 1) % galleryImages.length];
        if (nextImage.variantId) setSelectedVariantId(nextImage.variantId);
        return nextImage.id;
      });
    }, 3500);
    return () => window.clearInterval(timer);
  }, [galleryImages, isZoomOpen, hasChosenImage]);

  useEffect(() => {
    if (!isShareOpen) return;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    shareCloseRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.stopPropagation(); setIsShareOpen(false); }
      if (event.key === 'Tab') {
        const controls = sharePanelRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled])');
        if (!controls?.length) return;
        const first = controls[0]!;
        const last = controls[controls.length - 1]!;
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [isShareOpen]);

  const selectVariant = (variantId: string) => {
    setHasChosenImage(true);
    setSelectedVariantId(variantId);
    setActiveImageId(`variant:${variantId}`);
  };

  const selectGalleryImage = (image: GalleryImage) => {
    setHasChosenImage(true);
    if (image.variantId) setSelectedVariantId(image.variantId);
    setActiveImageId(image.id);
  };

  const showGalleryImageByOffset = (offset: number) => {
    if (galleryImages.length <= 1) return;
    const nextIndex = (activeImageIndex + offset + galleryImages.length) % galleryImages.length;
    selectGalleryImage(galleryImages[nextIndex]);
  };

  // Close on Escape and support carousel arrow keys for keyboard accessibility.
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (isZoomOpen) setIsZoomOpen(false);
        else if (!isPage) onClose();
        return;
      }

      if (!hasCarousel || isZoomOpen) return;

      if (event.key === 'ArrowLeft') onPrevious();
      if (event.key === 'ArrowRight') onNext();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [
    hasCarousel,
    isZoomOpen,
    onClose,
    onNext,
    onPrevious,
    isPage,
  ]);

  useEffect(
    () => () => {
      if (controlsTimer.current) clearTimeout(controlsTimer.current);
    },
    [],
  );

  const revealTouchControls = () => {
    setShowTouchControls(true);
    if (controlsTimer.current) clearTimeout(controlsTimer.current);
    controlsTimer.current = setTimeout(() => {
      setShowTouchControls(false);
      controlsTimer.current = null;
    }, 2000);
  };

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    // Swipes inside a horizontally scrollable rail (variants, thumbnails)
    // scroll that rail and must not switch products.
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('[data-swipe-ignore]')) {
      touchStart.current = null;
      return;
    }
    touchStart.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStart.current;
    const touch = event.changedTouches[0];
    touchStart.current = null;
    if (!start || !touch) return;

    const horizontalDistance = touch.clientX - start.x;
    const verticalDistance = touch.clientY - start.y;
    const isHorizontalSwipe =
      Math.abs(horizontalDistance) >= 50 &&
      Math.abs(horizontalDistance) > Math.abs(verticalDistance) * 1.25;

    if (!isHorizontalSwipe) return;
    if (!hasCarousel) return;
    if (horizontalDistance < 0) onNext();
    else onPrevious();
  };

  const shareButton = (
    <button type="button" onClick={() => {
      setHasChosenImage(true);
      setIsShareOpen(current => !current);
      setShareFeedback(null);
    }} aria-label="Share this product" aria-expanded={isShareOpen}
      aria-controls="product-share-options" title="Share this product"
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
        isShareOpen ? 'border-cocoa bg-cocoa text-cream' : 'border-mustard bg-white text-cocoa hover:bg-mustard/20'
      }`}>
      <ShareIcon />
    </button>
  );

  const orderingDisclosure = (
    <details className={desktopPage ? 'border-b border-cocoa/15 py-2 text-sm text-cocoa' : `mt-4 rounded-xl border border-mustard/40 p-3 text-sm text-cocoa ${isPage ? 'md:order-2' : ''}`}>
      <summary className="cursor-pointer font-semibold">{storeContent.orderingDisclosure.title}</summary>
      <ul className="mt-2 list-disc space-y-2 pl-5">
        {productOrderingBullets.map(item => <li key={item}>{item}</li>)}
      </ul>
      <div className="mt-2 flex flex-wrap gap-4">
        <a href="/faq/#faq-delivery" className="inline-block py-2 underline">Shipping information</a>
        <a href="/faq/#payment-options" className="inline-block py-2 underline">Payment information</a>
        <a href="/return-policy/" className="inline-block py-2 underline">Return and refund policy</a>
        <a href="/about/" className="inline-block py-2 underline">About &amp; contact</a>
      </div>
    </details>
  );

  const purchaseActions = (
    <div className={`${isPage ? 'md:contents' : 'sticky bottom-0 z-30 backdrop-blur-sm'} -mx-4 mt-4 flex flex-col gap-2 border-t border-mustard/25 bg-white/95 px-4 py-3 sm:-mx-6 sm:px-6`}>
      <div className={`flex items-center justify-between gap-2 ${isPage ? 'md:mt-3' : ''}`}>
        <span className={selectedVariant?.inStock ? 'font-medium text-green-700' : 'font-medium text-cocoa/60'}>
          {selectedVariant?.inStock ? 'In stock' : 'Out of stock'}
        </span>
        {!isPage && shareButton}
      </div>
      <div aria-label="Product purchase actions" className={`grid items-center gap-2 ${isPage ? 'fixed inset-x-0 bottom-0 z-40 mx-auto max-w-6xl border-t border-mustard/30 bg-white px-4 py-2 shadow-lg sm:px-6 md:static md:my-2 md:w-full md:border-0 md:bg-transparent md:p-0 md:shadow-none' : ''} ${
        isPage ? 'grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_auto_auto]' : 'grid-cols-[minmax(0,1fr)_auto]'
      }`}>
        {!isPage && <div className="col-span-full"><ProductPurchaseAssurance /></div>}
        {selectedCartItem && !selectedVariant?.inStock && (
          <p className="col-span-full justify-self-start rounded-full border border-cocoa/40 bg-cream px-3 py-1 text-xs font-bold text-cocoa">
            Out of stock
          </p>
        )}
        {selectedCartItem && onUpdateCartItem && onRemoveCartItem ? (
          <ProductQuantityControl
            productName={product.name}
            variantName={product.variants.length > 1 ? selectedVariant.name : undefined}
            quantity={selectedCartItem.quantity}
            minimumQuantity={minimumOrderQuantity}
            maximumQuantity={selectedVariant.inStock ? selectedVariant.availableQuantity : 0}
            disabled={isCartBusy}
            onDecrease={() => {
              void onUpdateCartItem(
                selectedCartItem.id,
                Math.min(selectedCartItem.quantity - 1, Math.max(minimumOrderQuantity, selectedVariant.availableQuantity)),
                minimumOrderQuantity,
              );
            }}
            onIncrease={() => {
              if (!onAddToCart) return;
              void onAddToCart(product, selectedVariant);
            }}
            onRemove={() => { void onRemoveCartItem(selectedCartItem.id); }}
            overlay={false}
          />
        ) : onAddToCart && selectedVariant?.inStock ? (
          <CartIconButton
            productName={product.name}
            status={cartStatus}
            onClick={() => {
              setCartStatus('busy');
              void onAddToCart(product, selectedVariant).then((added) => {
                setCartStatus(added ? 'added' : 'error');
                window.setTimeout(() => setCartStatus('idle'), 1800);
              });
            }}
            disabled={isCartBusy}
            quantity={getCartQuantity?.(product.id, selectedVariant.id) ?? 0}
            overlay={false}
            showLabel
            className="w-full min-w-0"
          />
        ) : !selectedVariant?.inStock ? (
          <p className="justify-self-start rounded-full border border-cocoa/40 bg-cream px-3 py-2 text-xs font-bold text-cocoa">
            Out of stock
          </p>
        ) : null}
        <a
          href={whatsappOrderLink}
          target="_blank"
          rel="noopener noreferrer"
          onClick={openWhatsAppOrder}
          className={`flex h-12 min-w-12 items-center justify-center gap-2 rounded-full bg-[#25D366] px-3 text-white transition-colors hover:bg-[#1ebe5d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#25D366] ${isPage ? 'h-11 min-w-11' : ''}`}
          aria-label="Ask on WhatsApp"
          title="Ask on WhatsApp"
        >
          <WhatsAppIcon />
          <span className={`${isPage ? 'sr-only md:not-sr-only' : ''} text-xs font-semibold leading-tight`}>Ask on WhatsApp</span>
        </a>
        {desktopPage && shareButton}
      </div>
      {isPage && <p className="hidden text-sm font-medium text-cocoa md:block">
        India dispatch within 5 days · Free shipping on items ₹500+ after discounts
      </p>}
    </div>
  );

  return (
    <div
      className={isPage ? '-mx-4 w-[calc(100%+2rem)] sm:mx-0 sm:w-full' : 'fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[100]'}
      onClick={isPage ? undefined : onClose}
      onTouchStartCapture={revealTouchControls}
      role={isPage ? undefined : 'dialog'}
      aria-modal={isPage ? undefined : true}
      aria-label={product.name}
    >
      {!isPage && <button
        type="button"
        onClick={(event) => { event.stopPropagation(); onClose(); }}
        className="fixed right-3 top-3 z-[60] flex h-11 w-11 items-center justify-center rounded-full border border-white/60 bg-white/75 text-cocoa shadow-lg backdrop-blur-md transition-opacity duration-200 hover:bg-white/95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:right-5 sm:top-5"
        aria-label="Close product details"
      >
        <span aria-hidden="true" className="text-2xl leading-none">
          ×
        </span>
      </button>}
      <div
        className={isPage
          ? 'touch-pan-y grid grid-cols-1 min-w-0 w-full overflow-hidden rounded-2xl bg-white shadow-sm md:grid-cols-[minmax(0,min(70vh,55%))_minmax(0,1fr)] md:items-start md:overflow-visible'
          : 'touch-pan-y bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-x-hidden overflow-y-auto shadow-xl'}
        onClick={(event) => event.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={() => {
          touchStart.current = null;
        }}
      >
        {/* Whole photo (watermark in its real corner) over a blurred copy of itself. */}
        <div className={isPage ? 'min-w-0 md:sticky md:top-4' : ''}>
        <div className="bg-cream">
          <div className={`relative mx-auto w-full overflow-hidden ${isPage ? '' : 'max-w-[55vh]'}`}>
            <img
              src={getProductImageUrl(activeImage, 960)}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 h-full w-full scale-110 object-cover opacity-70 blur-xl"
              {...productImageProtection}
            />
            <button
              type="button"
              onClick={openImageZoom}
              className="relative block w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cocoa focus-visible:ring-offset-2"
              aria-label="Open zoomed product image"
            >
              <img
                src={getProductImageUrl(activeImage, 960)}
                alt={
                  selectedVariant && product.variants.length > 1
                    ? `${imageName} — ${selectedVariant.name}`
                    : imageName
                }
                className="block aspect-square w-full object-contain"
                {...productImageProtection}
              />
            </button>
            {isPage && <WatchMakingVideoLink product={product} badge />}
            {/* Bottom-left keeps the bottom-right photo watermark visible. */}
            <div className="absolute bottom-3 left-3 flex gap-2">
              <button
                type="button"
                onClick={openImageZoom}
                className="flex h-11 w-11 items-center justify-center rounded-full border border-white/60 bg-black/35 text-white shadow-md backdrop-blur-md transition-colors hover:bg-black/55"
                aria-label="Zoom product image"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-5 w-5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="m16.5 16.5 4 4M8 11h6M11 8v6" />
                </svg>
              </button>
            </div>
            <div className="pointer-events-none absolute left-3 top-3 flex flex-col items-start gap-2">
              {discount && (
                <span className="rounded-full border border-cream/60 bg-cocoa px-4 py-2 text-base font-bold tracking-wide text-cream shadow-md">
                  {discount.percent}% OFF
                </span>
              )}
              {isNew && (
              <span
                className="badge-glow rounded-full bg-mustard px-3 py-1 text-xs font-bold text-cocoa shadow-md"
                style={{ '--badge-glow-color': 'rgb(93 64 55 / 0.55)' } as CSSProperties}
              >
                New
              </span>
              )}
            </div>
            {hasCarousel && (
              <>
                <button
                  type="button"
                  onClick={onPrevious}
                  className="absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-cocoa shadow-md transition-opacity duration-200 hover:bg-mustard/90 sm:h-12 sm:w-12"
                  style={{
                    opacity: showTouchControls ? 1 : 0,
                    pointerEvents: showTouchControls ? 'auto' : 'none',
                  }}
                  aria-label="Show previous product"
                >
                  <span aria-hidden="true" className="text-2xl leading-none">
                    ‹
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  className="absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-cocoa shadow-md transition-opacity duration-200 hover:bg-mustard/90 sm:h-12 sm:w-12"
                  style={{
                    opacity: showTouchControls ? 1 : 0,
                    pointerEvents: showTouchControls ? 'auto' : 'none',
                  }}
                  aria-label="Show next product"
                >
                  <span aria-hidden="true" className="text-2xl leading-none">
                    ›
                  </span>
                </button>
              </>
            )}
          </div>
        </div>
        {(desktopPage ? displayedThumbnails.length > 1 : hasAngleThumbnails && displayedThumbnails.length > 1) && (
          <div
            data-swipe-ignore
            className={`flex gap-2 overflow-x-auto border-b border-mustard/20 bg-cream/40 ${isPage ? 'justify-center p-0 md:justify-start md:p-3' : 'p-3'}`}
            aria-label="Product image angles"
          >
            {displayedThumbnails.map((item, index) => {
              const thumbnailVariant = product.variants.find(variant => variant.id === item.variantId);
              const description = `${imageName}${thumbnailVariant && product.variants.length > 1 ? ` — ${thumbnailVariant.name}` : ''}`;
              return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectGalleryImage(item)}
                aria-pressed={item.id === activeThumbnailId}
                aria-label={index === 0 ? 'Show main product image' : `Show product image ${index + 1}`}
                aria-description={description}
                className={`flex shrink-0 items-center justify-center overflow-hidden transition-colors ${isPage ? 'h-9 w-9 rounded-full md:h-14 md:w-14 md:rounded-lg md:border-2' : 'h-14 w-14 rounded-lg border-2'} ${
                  item.id === activeThumbnailId
                    ? 'border-cocoa'
                    : 'border-mustard/30 hover:border-mustard'
                }`}
              >
                {isPage && <span aria-hidden="true" className={`h-2 w-2 rounded-full md:hidden ${item.id === activeThumbnailId ? 'bg-cocoa' : 'bg-cocoa/30'}`} />}
                <img src={getProductImageUrl(item.image, 160)}
                  alt={`${description}, ${index === 0 ? 'main photo' : `additional photo ${index + 1}`}`}
                  className={`h-full w-full object-cover ${isPage ? 'hidden md:block' : ''}`} {...productImageProtection} />
              </button>
            ); })}
          </div>
        )}
        </div>
        <div className={`p-4 sm:p-6 ${isPage ? 'flex flex-col md:px-8 md:py-4' : ''}`}>
          {product.variants.length > 1 && (
            <section className={`mb-5 ${isPage ? 'mt-4 md:order-first md:mb-3 md:mt-0' : ''}`} aria-label="Product variants">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-cocoa">Choose a variant</h3>
                <span
                  className={`text-xs font-semibold ${
                    selectedVariant?.inStock ? 'text-green-700' : 'text-cocoa/55'
                  }`}
                >
                  {selectedVariant?.inStock ? 'In stock' : 'Out of stock'}
                </span>
              </div>
              <div data-swipe-ignore className={`mt-3 flex gap-3 overflow-x-auto pb-2 ${isPage ? 'md:mt-2' : ''}`}>
                {product.variants.map((variant) => {
                  const isSelected = variant.id === selectedVariant?.id;
                  const cartQuantity = getCartQuantity?.(product.id, variant.id) ?? 0;
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => {
                        trackEvent('select_variant', {
                          product_id: product.id,
                          product_name: product.name,
                          variant_id: variant.id,
                          variant_name: variant.name,
                        });
                        selectVariant(variant.id);
                      }}
                      aria-pressed={isSelected}
                      className={`relative min-w-[5.5rem] rounded-xl border-2 p-1.5 text-left transition-colors ${isPage ? 'w-28 shrink-0 md:min-w-0' : ''} ${
                        isSelected
                          ? 'border-cocoa bg-mustard/20'
                          : 'border-mustard/30 bg-white hover:border-mustard'
                      }`}
                    >
                      <img
                        src={getProductImageUrl(variant.image, 160)}
                        alt=""
                        aria-hidden="true"
                        className={`aspect-square w-full rounded-lg bg-cream object-cover ${isPage ? 'md:h-10 md:w-10' : ''}`}
                        {...productImageProtection}
                      />
                      {cartQuantity > 0 && (
                        <span
                          className="absolute right-0 top-0 flex h-6 min-w-6 -translate-y-1/3 translate-x-1/3 items-center justify-center rounded-full border-2 border-white bg-mustard px-1 text-xs font-extrabold text-cocoa shadow-md"
                          aria-label={`${cartQuantity} of ${variant.name} in cart`}
                        >
                          {cartQuantity > 99 ? '99+' : cartQuantity}
                        </span>
                      )}
                      <span className="mt-1.5 flex items-center gap-1.5 px-0.5 text-xs font-semibold text-cocoa">
                        <span
                          className="h-3 w-3 shrink-0 rounded-full border border-cocoa/20"
                          style={{ backgroundColor: variant.color }}
                        />
                        <span className={isPage ? 'min-w-0 break-words leading-tight' : 'truncate'}>{variant.name}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
          <div className={isPage ? 'order-first md:order-none' : ''}>
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs uppercase tracking-wide text-cocoa/60 font-semibold">
              {product.category}
            </p>
            {hasCarousel && (
              <p className="text-xs font-semibold text-cocoa/60">
                {currentIndex + 1} / {totalProducts}
              </p>
            )}
          </div>
          {isPage
            ? <h1 className="mt-1 font-heading text-2xl font-semibold text-cocoa sm:text-3xl">{product.seoHeading || product.name}</h1>
            : <h2 className="font-heading text-2xl font-semibold text-cocoa mt-1">{product.name}</h2>}
          {displayedPrice !== null && (
            <div className={discount ? 'mt-3 rounded-2xl border-2 border-mustard bg-mustard/10 p-4 text-cocoa' : 'mt-2 text-cocoa'}>
              {discount && <p className="mb-1 text-sm font-bold uppercase tracking-wide">Product offer</p>}
              <p className={`font-heading font-bold ${discount ? 'text-3xl sm:text-4xl' : 'text-2xl'}`}>
                {formatINR(displayedPrice)}
                <ProductDiscount product={product} variant={selectedVariant} />
              </p>
              <p className="mt-2 text-xs">
                {isPage
                  ? `Free shipping at ${formatINR(FREE_SHIPPING_THRESHOLD)}+ after coupon discounts; otherwise flat ${formatINR(FLAT_SHIPPING_CHARGE)}.`
                  : 'Shipping calculated at checkout'}
              </p>
            </div>
          )}
          {desktopPage && purchaseActions}
          {isPage && !desktopPage && <div className="mt-2"><ProductPurchaseAssurance /></div>}
          </div>
          {minimumOrderQuantity > 1 && (
            <p className="mt-1 text-sm font-semibold text-cocoa">
              Minimum order: {minimumOrderQuantity} pieces
            </p>
          )}
          <div className={isPage ? 'md:hidden' : ''}><WatchMakingVideoLink product={product} /></div>
          {isPage && !desktopPage && <div className="mt-2">{shareButton}</div>}
          <RichTextContent value={product.description} className="mt-3 space-y-2 text-cocoa/80" />
          {!desktopPage && product.category.toLowerCase() === 'toys' && (
            <aside aria-labelledby="toy-suitability-title" className={`mt-4 rounded-xl border border-mustard/40 bg-cream/70 p-3 text-sm ${isPage ? 'md:hidden' : ''}`}>
              <h2 id="toy-suitability-title" className="font-semibold">Toy suitability</h2>
              <p className="mt-1">{storeContent.toySafetyNotice}</p>
            </aside>
          )}
          {product.category.toLowerCase() === 'hair accessories' && (
            <a href="/style-guide/how-to-style-crochet-gajra/" className={`mt-3 inline-flex min-h-11 items-center underline underline-offset-4 ${isPage ? 'md:order-2' : ''}`}>
              Read our guide to styling a crochet gajra
            </a>
          )}
          {!desktopPage && <ProductMakingVideo key={`${product.id}:${product.makingVideo?.videoUrl ?? ''}`} product={product} hidePageLinkOnMobile={isPage} />}
          {!desktopPage && <div>
            <ProductDetails product={product} collapsible />
            <ProductDeliveryInfo productId={product.id} />
          </div>}
          {desktopPage && <div className="grid grid-cols-2 gap-x-4 md:order-2">
            <ProductDetails product={product} individual />
            <ProductDeliveryInfo productId={product.id} accordion />
            {product.category.toLowerCase() === 'toys' && <details className="border-b border-cocoa/15 py-2 text-sm text-cocoa">
              <summary className="cursor-pointer font-semibold">Toy suitability</summary>
              <p className="mt-3 text-cocoa/80">{storeContent.toySafetyNotice}</p>
            </details>}
            {orderingDisclosure}
          </div>}
          {!desktopPage && orderingDisclosure}
          {isPage && productQuestions.length > 0 && <section aria-label="Product questions" className="mt-4 space-y-2 text-sm text-cocoa md:order-2">
            <h2 className="font-semibold">Product questions</h2>
            {productQuestions.map(item => <details key={item.question} className="rounded-xl border border-mustard/30 p-3">
              <summary className="cursor-pointer font-semibold">{item.question}</summary>
              <p className="mt-2 whitespace-pre-line">{item.answer}</p>
            </details>)}
          </section>}
          <div className={`mt-4 rounded-xl border border-mustard/40 bg-mustard/15 p-3 text-sm ${isPage ? 'md:order-2' : ''}`}>
            <a href={getCustomisationWhatsAppLink(product, selectedVariant)} target="_blank" rel="noopener noreferrer"
              onClick={() => {
                trackWhatsAppEnquiry(product, selectedVariant);
                trackEvent('customisation_enquiry', { product_id: product.id, variant_id: selectedVariant?.id });
              }}
              className="inline-block py-2 font-semibold text-cocoa underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa">
              Request a different colour or customisation
            </a>
            <p className="text-cocoa/80">Tell us your preferred change on WhatsApp. Options, price and dispatch time must be confirmed before ordering.</p>
          </div>
          {!isPage && (
            <a
              href={`${toProductPageUrl(product)}${selectedVariant ? `?variant=${encodeURIComponent(toPublicVariantSlug(selectedVariant))}` : ''}`}
              onClick={(event) => {
                if (!onOpenFullDetails || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                onOpenFullDetails(selectedVariant?.id ?? '');
              }}
              className="mt-3 inline-block py-2 text-sm font-semibold text-cocoa underline underline-offset-4"
            >
              View full details
            </a>
          )}
          {!desktopPage && purchaseActions}
          {isShareOpen && (
            <div
              data-swipe-ignore
              className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-4"
              onClick={event => { event.stopPropagation(); setIsShareOpen(false); }}
            >
              <div id="product-share-options" ref={sharePanelRef} role="dialog" aria-modal="true" aria-label="Share product"
                onClick={event => event.stopPropagation()}
                className="max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-mustard/30 bg-cream p-4 shadow-xl">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h2 className="font-heading text-lg font-bold">Share this product</h2>
                  <button ref={shareCloseRef} type="button" className="min-h-11 rounded-full border border-cocoa/30 px-4 text-sm font-semibold"
                    onClick={() => setIsShareOpen(false)}>Close sharing</button>
                </div>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  <button
                    type="button"
                    onClick={() => shareNatively()}
                    aria-label="Share to apps"
                    title="Share to apps"
                    className="flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl border border-cocoa/20 bg-white text-xs font-semibold"
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-cocoa text-cream"><ShareIcon /></span>
                    Apps
                  </button>
                  <a
                    href={shareDetails.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      trackEvent('share_product', {
                        method: 'whatsapp',
                        product_id: product.id,
                        variant_id: selectedVariant?.id,
                      })
                    }
                    aria-label="Share on WhatsApp"
                    title="WhatsApp"
                    className="flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl border border-cocoa/20 bg-white text-xs font-semibold"
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#25D366] text-white"><WhatsAppIcon /></span>
                    WhatsApp
                  </a>
                  <a
                    href={shareDetails.facebookUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      trackEvent('share_product', {
                        method: 'facebook',
                        product_id: product.id,
                        variant_id: selectedVariant?.id,
                      })
                    }
                    aria-label="Share on Facebook"
                    title="Facebook"
                    className="flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl border border-cocoa/20 bg-white text-xs font-semibold"
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1877F2] text-white"><FacebookIcon /></span>
                    Facebook
                  </a>
                  <button
                    type="button"
                    onClick={() => shareNatively('instagram')}
                    aria-label="Share on Instagram"
                    title="Instagram"
                    className="flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl border border-cocoa/20 bg-white text-xs font-semibold"
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-[#833AB4] via-[#E1306C] to-[#FCAF45] text-white"><InstagramIcon /></span>
                    Instagram
                  </button>
                  <button
                    type="button"
                    onClick={() => shareNatively('snapchat')}
                    aria-label="Share on Snapchat"
                    title="Snapchat"
                    className="flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl border border-cocoa/20 bg-white text-xs font-semibold"
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#FFFC00] text-black"><SnapchatIcon /></span>
                    Snapchat
                  </button>
                  <button
                    type="button"
                    aria-expanded={isRedditShareOpen}
                    onClick={() => {
                      setIsRedditShareOpen(current => !current);
                      trackEvent('share_product', {
                        method: 'reddit',
                        product_id: product.id,
                        variant_id: selectedVariant?.id,
                      });
                    }}
                    aria-label="Share on Reddit"
                    title="Reddit"
                    className="flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl border border-cocoa/20 bg-white text-xs font-semibold"
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#FF4500] text-white"><RedditIcon /></span>
                    Reddit
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyShareLink()}
                    aria-label="Copy product link"
                    title="Copy link"
                    className="flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl border border-cocoa/20 bg-white text-xs font-semibold"
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-full border border-cocoa/30 bg-white text-cocoa"><CopyIcon /></span>
                    Copy link
                  </button>
                </div>
                {isRedditShareOpen && <RedditShareOptions key={`${activeImage}-${shareDetails.title}`}
                  image={getProductImageUrl(activeImage, 1080)} title={shareDetails.title}
                  description={richTextToPlainText(product.description)}
                  url={shareDetails.redditProductUrl} redditUrl={shareDetails.redditUrl} />}
                <p className="mt-2 text-xs text-cocoa/60">
                  Instagram and Snapchat open your device share menu with the product photo
                  attached where supported. Those apps often drop the link text; use Copy link
                  to paste it separately.
                </p>
                {shareFeedback && (
                  <p className="mt-2 text-xs font-semibold text-cocoa" role="status">
                    {shareFeedback}
                  </p>
                )}
              </div>
            </div>
          )}
          {hasCarousel && (
            <div className="grid grid-cols-2 gap-3 mt-6">
              <button
                type="button"
                onClick={onPrevious}
                className="py-2 rounded-full border-2 border-mustard text-cocoa font-semibold hover:bg-mustard/20 transition-colors"
              >
                Previous
              </button>
              <button
                type="button"
                onClick={onNext}
                className="py-2 rounded-full border-2 border-mustard text-cocoa font-semibold hover:bg-mustard/20 transition-colors"
              >
                Next
              </button>
            </div>
          )}
        </div>
      </div>
      {desktopPage && <div className="mt-6">
        <div aria-label="Shopping benefits" className="grid grid-cols-2 gap-3 rounded-xl border border-mustard/30 bg-white px-5 py-4 text-sm font-semibold text-cocoa lg:grid-cols-4">
          {[
            ['Handmade', 'M12 21s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.6-7 10-7 10Z'],
            ['India dispatch within 5 days', 'M3 6h12v10H3z M15 10h3l3 3v3h-6z M6 18h.01 M18 18h.01'],
            ['Secure payment', 'M12 3 4 6v5c0 5 3.4 8.2 8 10 4.6-1.8 8-5 8-10V6l-8-3Z M9 12l2 2 4-4'],
            ['WhatsApp support', 'M5 19l1-3a8 8 0 1 1 3 3l-4 0Z M9 9c1 3 3 5 6 6'],
          ].map(([label, path]) => <div key={label} className="flex items-center gap-3">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6 shrink-0"><path d={path} /></svg>
            <span>{label}</span>
          </div>)}
        </div>
        <ProductMakingVideo key={`${product.id}:${product.makingVideo?.videoUrl ?? ''}`} product={product} wide />
      </div>}
      {isZoomOpen && (
        <ImageZoomViewer
          image={getProductImageUrl(activeImage, 1600)}
          alt={
            selectedVariant && product.variants.length > 1
              ? `${imageName} — ${selectedVariant.name}`
              : imageName
          }
          onClose={() => setIsZoomOpen(false)}
          hasMultipleImages={galleryImages.length > 1}
          preloadImages={
            galleryImages.length > 1
              ? [1, -1].map((step) =>
                  getProductImageUrl(
                    galleryImages[(activeImageIndex + step + galleryImages.length) % galleryImages.length].image,
                    1600,
                  ),
                )
              : []
          }
          onPreviousImage={() => showGalleryImageByOffset(-1)}
          onNextImage={() => showGalleryImageByOffset(1)}
        />
      )}
    </div>
  );
}
