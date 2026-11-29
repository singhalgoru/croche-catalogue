import { useCallback, useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import InstallAppButton from './InstallAppButton';
import CartMenuButton from './CartMenuButton';
import { collectionPath } from '../utils/collectionLink.js';
import MobileNavigation from './MobileNavigation';
import SocialFollowLinks from './SocialFollowLinks';
import { getGeneralWhatsAppLink } from '../utils/whatsapp';
import storeContent from '../content/storeContent.json';

const DEFAULT_TICKER_MESSAGES = [storeContent.international.announcement];

interface Props {
  showShippingTicker?: boolean;
  showInstallPrompt?: boolean;
  compact?: boolean;
  showHeading?: boolean;
  alignLogoLeft?: boolean;
  cartItemCount?: number;
  cartUpdateCount?: number;
  onOpenCart?: () => void;
  tickerMessages?: string[];
  seasonalAnnouncement?: { name: string; text: string };
  categories?: string[];
  seasonalCategories?: string[];
  onNavigateCatalogue?: (category?: string) => void;
  onOpenAccount?: (mode: 'signin' | 'signup') => void;
  onOpenOrders?: () => void;
  accountName?: string | null;
  showCollaborationLink?: boolean;
  showSocialLinks?: boolean;
  mobileSearchAction?: ReactNode;
}

export default function Header({
  showShippingTicker = true,
  showInstallPrompt = true,
  compact = false,
  showHeading = true,
  alignLogoLeft = false,
  cartItemCount = 0,
  cartUpdateCount = 0,
  onOpenCart,
  tickerMessages = DEFAULT_TICKER_MESSAGES,
  seasonalAnnouncement,
  categories = [],
  seasonalCategories = [],
  onNavigateCatalogue,
  onOpenAccount,
  onOpenOrders,
  accountName,
  showCollaborationLink = true,
  showSocialLinks = true,
  mobileSearchAction,
}: Props) {
  const checkoutStep = new URLSearchParams(window.location.search).get('checkout');
  const isCheckout = Boolean(checkoutStep && checkoutStep !== 'cart');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const [signOutMessage, setSignOutMessage] = useState('');
  const signOutPending = useRef(false);
  const signOut = async () => {
    if (signOutPending.current) return;
    signOutPending.current = true;
    setIsMenuOpen(true);
    focusMenuTrigger();
    setIsSigningOut(true); setSignOutError(''); setSignOutMessage('');
    try {
      const { signOutCustomer } = await import('../services/customer');
      await signOutCustomer();
      setSignOutMessage('Signed out successfully.');
    } catch (failure) {
      setSignOutError(failure instanceof Error ? failure.message : 'Unable to sign out. Please retry.');
    } finally {
      signOutPending.current = false;
      setIsSigningOut(false);
    }
  };
  const menuId = useId();
  const menuRef = useRef<HTMLDivElement>(null);
  const mobileNavRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const focusMenuTrigger = useCallback(() => {
    const trigger = window.innerWidth < 640 && !isCheckout
      ? mobileNavRef.current?.querySelector<HTMLButtonElement>('button[aria-controls]')
      : menuButtonRef.current;
    trigger?.focus({ preventScroll: true });
  }, [isCheckout]);
  const [tickerIndex, setTickerIndex] = useState(0);
  const [tickerFocused, setTickerFocused] = useState(false);
  const [tickerHovered, setTickerHovered] = useState(false);
  const tickerTrackRef = useRef<HTMLDivElement>(null);
  const [tickerDuration, setTickerDuration] = useState(16);
  const baseMessages = tickerMessages.length > 0 ? tickerMessages : DEFAULT_TICKER_MESSAGES;
  const messages = seasonalAnnouncement ? [seasonalAnnouncement.text, ...baseMessages] : baseMessages;
  const tickerMessage = messages[tickerIndex % messages.length];
  const isSeasonalMessage = Boolean(seasonalAnnouncement && tickerMessage === seasonalAnnouncement.text);
  useEffect(() => {
    const track = tickerTrackRef.current;
    if (!track) return;
    const measure = () => {
      if (track.scrollWidth > 0) setTickerDuration(track.scrollWidth / 2 / 50);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    measure();
    return () => observer.disconnect();
  }, [tickerMessage, showShippingTicker]);
  const navigateCatalogue = (event: MouseEvent<HTMLAnchorElement>, category?: string) => {
    if (!onNavigateCatalogue || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    setIsMenuOpen(false);
    onNavigateCatalogue(category);
  };

  useEffect(() => {
    if (!isMenuOpen) return;
    if (window.innerWidth < 640 && !isCheckout) {
      menuRef.current?.querySelector<HTMLAnchorElement>('nav a')?.focus({ preventScroll: true });
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setIsMenuOpen(false);
      focusMenuTrigger();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target) && !mobileNavRef.current?.contains(event.target)) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [isMenuOpen, isCheckout, focusMenuTrigger]);

  useEffect(() => {
    if (messages.length < 2 || tickerFocused || tickerHovered) return;
    const timer = window.setInterval(
      () => setTickerIndex((current) => (current + 1) % messages.length),
      tickerDuration * 1000,
    );
    return () => window.clearInterval(timer);
  }, [messages.length, tickerFocused, tickerHovered, tickerDuration]);

  return (
    <><header className="bg-cream border-b-4 border-mustard">
      {showShippingTicker && (
        <div
          className="shipping-ticker overflow-hidden bg-cocoa py-2 text-sm font-bold text-cream"
          aria-label="Store announcements"
          onFocus={() => setTickerFocused(true)}
          onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setTickerFocused(false); }}
          onMouseEnter={() => setTickerHovered(true)}
          onMouseLeave={() => setTickerHovered(false)}
        >
          <div ref={tickerTrackRef} style={{ animationDuration: `${tickerDuration}s` }}
            className={`shipping-ticker-track ${isSeasonalMessage ? 'shipping-ticker-featured' : ''}`} key={`${tickerIndex}-${tickerMessage}`}>
            {seasonalAnnouncement && tickerMessage === seasonalAnnouncement.text
              ? <a href={collectionPath(seasonalAnnouncement.name)} className="underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-cream">{tickerMessage}</a>
              : <span>{tickerMessage}</span>}
            {seasonalAnnouncement && tickerMessage === seasonalAnnouncement.text
              ? <a href={collectionPath(seasonalAnnouncement.name)} aria-hidden="true" tabIndex={-1} className="underline underline-offset-4">{tickerMessage}</a>
              : <span aria-hidden="true">{tickerMessage}</span>}
          </div>
        </div>
      )}
      <div className="relative z-[80] mx-auto h-0 w-full max-w-6xl">
        {accountName && <p title={`Hello, ${accountName}`}
          className={`absolute top-3 hidden h-12 max-w-40 items-center text-sm font-semibold text-cocoa lg:flex ${onOpenCart ? 'right-48' : 'right-36'}`}>
          <span className="truncate">Hello, {accountName}</span>
        </p>}
        <div ref={menuRef}>
          <a href={`${import.meta.env.BASE_URL}search/`} aria-label="Search products" title="Search products"
            className={`absolute top-3 hidden h-12 w-12 items-center justify-center rounded-xl text-cocoa transition-colors hover:bg-mustard/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa sm:inline-flex ${onOpenCart ? 'right-[7.5rem] sm:right-32' : 'right-[4.25rem] sm:right-[4.75rem]'}`}>
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" />
            </svg>
          </a>
          <button
            ref={menuButtonRef}
            type="button"
            aria-label={isMenuOpen ? 'Close navigation' : 'Open navigation'}
            aria-describedby={accountName && onOpenAccount ? `${menuId}-account` : undefined}
            title={accountName && onOpenAccount ? `Signed in as ${accountName}` : undefined}
            aria-expanded={isMenuOpen}
            aria-controls={menuId}
            onClick={() => setIsMenuOpen(open => !open)}
            className="absolute left-4 top-3 hidden h-12 w-12 items-center justify-center rounded-xl text-cocoa transition-colors hover:bg-mustard/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa sm:left-6 sm:flex"
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              {isMenuOpen ? <path d="m6 6 12 12M6 18 18 6" /> : <path d="M4 6h16M4 12h16M4 18h16" />}
            </svg>
            {accountName && onOpenAccount && <>
              <span aria-hidden="true" className="absolute right-0 top-0 flex h-5 w-5 items-center justify-center rounded-full border-2 border-cream bg-mustard text-[10px] font-bold uppercase text-cocoa">{accountName.trim().charAt(0)}</span>
              <span id={`${menuId}-account`} className="sr-only">Signed in as {accountName}</span>
            </>}
          </button>
          {isMenuOpen && (
            <nav
              id={menuId}
              aria-label="Main navigation"
              onClick={(event) => {
                if (event.target instanceof Element && event.target.closest('a')) setIsMenuOpen(false);
              }}
              onBlur={(event) => {
                if (!event.currentTarget.parentElement?.contains(event.relatedTarget) && !mobileNavRef.current?.contains(event.relatedTarget)) setIsMenuOpen(false);
              }}
              className="fixed inset-x-2 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] max-h-[72vh] overflow-y-auto rounded-2xl border border-mustard/40 bg-white p-3 text-cocoa shadow-2xl sm:absolute sm:inset-x-auto sm:bottom-auto sm:left-6 sm:top-16 sm:max-h-[70vh] sm:w-80"
            >
              <div className="mb-3 rounded-xl border border-mustard/30 bg-cream p-3">
                <p className="font-heading text-base font-bold text-cocoa">Explore Luvia<sup aria-hidden="true">™</sup></p>
                <p className="text-xs text-cocoa/65">Shop handmade. Follow along.</p>
              </div>
              <a href={import.meta.env.BASE_URL} onClick={event => navigateCatalogue(event)}
                className="mb-3 flex min-h-11 items-center rounded-xl bg-cocoa px-3 font-semibold text-cream hover:bg-cocoa-dark focus-visible:outline-2 focus-visible:outline-cocoa">Home</a>
              {showSocialLinks && <div className="mb-3 rounded-xl border border-mustard/30 p-3 sm:hidden">
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-cocoa/70">Follow Luvia</p>
                <SocialFollowLinks variant="menu" />
              </div>}
              {onOpenAccount && (accountName ? <div className="px-1 py-2">
                <p className="truncate px-2 text-sm text-cocoa/70">Signed in as <span className="font-semibold text-cocoa">{accountName}</span></p>
                <button type="button" onClick={() => { setIsMenuOpen(false); onOpenAccount('signin'); }}
                  className="mt-2 min-h-11 w-full rounded-full border border-cocoa px-3 font-semibold hover:bg-cream">My account</button>
                {onOpenOrders && <button type="button" onClick={() => { setIsMenuOpen(false); onOpenOrders(); }}
                  className="mt-2 min-h-11 w-full rounded-full border border-cocoa px-3 font-semibold hover:bg-cream">My orders</button>}
                <button type="button" disabled={isSigningOut} onClick={() => { void signOut(); }}
                  className="mt-2 min-h-11 w-full rounded-full border border-cocoa/30 px-3 font-semibold hover:bg-cream disabled:opacity-50">
                  {isSigningOut ? 'Signing out…' : 'Sign out'}
                </button>
              </div> : <div className="grid grid-cols-2 gap-2 px-1 py-2">
                <button type="button" onClick={() => { setIsMenuOpen(false); onOpenAccount('signin'); }}
                  className="min-h-11 rounded-full border border-cocoa px-3 font-semibold hover:bg-cream">Sign in</button>
                <button type="button" onClick={() => { setIsMenuOpen(false); onOpenAccount('signup'); }}
                  className="min-h-11 rounded-full bg-cocoa px-3 font-semibold text-white">Create account</button>
              </div>)}
              {signOutError && <p role="alert" className="px-3 py-2 text-sm text-red-700">{signOutError}</p>}
              {signOutMessage && <p role="status" className="px-3 py-2 text-sm text-green-800">{signOutMessage}</p>}
              {categories.length > 0 && <p className="border-t border-mustard/20 px-2 pb-1 pt-3 text-xs font-bold uppercase tracking-wide text-cocoa/70">Shop by collection</p>}
              <div className="grid grid-cols-2 gap-1">
              {categories.map((category) => (
                <a key={category} href={collectionPath(category)}
                  className={`flex min-h-11 items-center rounded-lg px-2.5 py-2 text-sm focus-visible:outline-cocoa ${seasonalCategories.includes(category) ? 'bg-mustard text-cocoa font-semibold hover:bg-mustard/80' : 'bg-cream/60 hover:bg-cream'}`}>
                  {category}
                </a>
              ))}
              </div>
              <p className="border-t border-mustard/20 px-2 pb-1 pt-3 text-xs font-bold uppercase tracking-wide text-cocoa/70">Explore</p>
              <div className="grid grid-cols-2 gap-1">
                <a href={`${import.meta.env.BASE_URL}collections/`} className="flex min-h-11 items-center rounded-lg bg-cream/60 px-2.5 py-2 text-sm hover:bg-cream">Explore collection pages</a>
                <a href={`${import.meta.env.BASE_URL}crochet-gift-guide/`} className="flex min-h-11 items-center rounded-lg bg-cream/60 px-2.5 py-2 text-sm hover:bg-cream">Crochet gift guide</a>
                <a href={`${import.meta.env.BASE_URL}customer-love/`} className="flex min-h-11 items-center rounded-lg bg-cream/60 px-2.5 py-2 text-sm hover:bg-cream">Customer Love</a>
                <a href={`${import.meta.env.BASE_URL}about/`} className="flex min-h-11 items-center rounded-lg bg-cream/60 px-2.5 py-2 text-sm hover:bg-cream">About &amp; contact</a>
              </div>
              <details className="group mt-2 border-t border-mustard/20 pt-1" onToggle={event => {
                const details = event.currentTarget;
                if (!details.open || window.innerWidth >= 640) return;
                const nav = details.closest('nav');
                const summary = details.querySelector('summary');
                if (nav && summary) {
                  nav.scrollTo({ top: nav.scrollTop + summary.getBoundingClientRect().top - nav.getBoundingClientRect().top - 12 });
                }
              }}>
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-2 text-sm font-semibold text-cocoa hover:text-cocoa-dark focus-visible:outline-2 focus-visible:outline-cocoa">
                  More links &amp; policies
                  <svg aria-hidden="true" className="h-4 w-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </summary>
                <div className="grid grid-cols-2 gap-1 pb-1">
                <a href={`${import.meta.env.BASE_URL}faq/`} className="flex min-h-11 items-center rounded-lg bg-cream/60 px-2.5 py-2 text-sm hover:bg-cream">Ordering FAQ</a>
                <a href="/bulk-orders/" className="flex min-h-11 items-center rounded-lg bg-cream/60 px-2.5 py-2 text-sm hover:bg-cream">Bulk orders &amp; gifting</a>
                <a href="/international-quote/" className="flex min-h-11 items-center rounded-lg bg-cream/60 px-2.5 py-2 text-sm hover:bg-cream">International quotes</a>
                <a href={getGeneralWhatsAppLink()} className="flex min-h-11 items-center rounded-lg bg-cream/60 px-2.5 py-2 text-sm hover:bg-cream">Contact on WhatsApp</a>
                <a href={`${import.meta.env.BASE_URL}return-policy/`} className="flex min-h-11 items-center rounded-lg bg-cream/60 px-2.5 py-2 text-sm hover:bg-cream">Return and refund policy</a>
                <a href="/privacy-policy/" className="flex min-h-11 items-center rounded-lg bg-cream/60 px-2.5 py-2 text-sm hover:bg-cream">Privacy policy</a>
                <a href="/terms-and-conditions/" className="flex min-h-11 items-center rounded-lg bg-cream/60 px-2.5 py-2 text-sm hover:bg-cream">Terms &amp; conditions</a>
                {showCollaborationLink && <a href="#collaborate" className="flex min-h-11 items-center rounded-lg bg-cream/60 px-2.5 py-2 text-sm hover:bg-cream focus-visible:outline-cocoa">Collaborate with us</a>}
                </div>
              </details>
            </nav>
          )}
        </div>
      </div>
      {onOpenCart && (
        <div className="relative z-50 mx-auto hidden h-0 max-w-6xl sm:block">
          <CartMenuButton itemCount={cartItemCount} updateCount={cartUpdateCount}
            onClick={() => {
              setIsMenuOpen(false);
              onOpenCart();
            }}
            className={`${cartItemCount > 0
              ? 'right-[4.25rem] sm:right-[max(4.75rem,calc((100vw-72rem)/2+4.75rem))]'
              : 'right-[4.25rem] sm:right-[4.75rem]'} ${
              cartItemCount > 0
                ? 'absolute top-3 sm:fixed sm:top-12 sm:z-[70]'
                : 'absolute top-3'
            }`}
          />
        </div>
      )}
      <div
        className={`max-w-6xl mx-auto px-4 flex items-center text-center ${
          compact
            ? `flex-row justify-start gap-3 py-3 text-left sm:pl-20 sm:pr-44 ${alignLogoLeft ? 'sm:justify-start' : 'sm:justify-center sm:text-center'}`
            : 'flex-col gap-3 py-3 sm:py-8'
        }`}
      >
        <div className={compact ? 'contents' : 'flex w-full items-center justify-center gap-3 sm:contents'}>
          <a
            href={import.meta.env.BASE_URL}
            onClick={event => navigateCatalogue(event)}
            aria-label="Luvia Creations — home"
            className={`shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cocoa ${compact ? 'flex items-center gap-3 rounded-lg' : 'rounded-full'}`}
          >
            <span className="relative inline-block shrink-0">
              <img
                src={`${import.meta.env.BASE_URL}images/luvia-logo-320.webp`}
                srcSet={[160, 320, 480]
                  .map((width) => `${import.meta.env.BASE_URL}images/luvia-logo-${width}.webp ${width}w`)
                  .join(', ')}
                sizes={compact ? '48px' : '(min-width: 768px) 176px, (min-width: 640px) 144px, 80px'}
                width={320}
                height={320}
                alt="Luvia — Crochet, Accessories & More, made with love"
                className={`rounded-full object-cover shadow-lg ring-white ${
                  compact
                    ? 'h-12 w-12 ring-2 ring-inset'
                    : 'h-20 w-20 shrink-0 ring-2 ring-inset sm:h-36 sm:w-36 sm:ring-4 sm:ring-outset md:h-44 md:w-44'
                }`}
              />
              <span aria-hidden="true" className="absolute right-0 top-0 translate-x-1/2 -translate-y-1/4 rounded-full bg-cream px-0.5 text-xs font-bold leading-none text-cocoa">™</span>
            </span>
            {compact && <span className="font-heading text-lg font-bold text-cocoa">Luvia<sup className="text-xs">™</sup> Creations</span>}
          </a>
        </div>
        {showHeading && <h1
          className={`min-w-0 font-heading font-extrabold text-cocoa ${
            compact ? 'text-lg sm:text-xl' : 'text-lg leading-snug sm:text-3xl'
          }`}
        >
          {storeContent.homepage.headline}
        </h1>}
        {!compact && (
          <p className="text-cocoa/80 text-sm max-w-md font-medium px-2">
            <span className="sm:hidden">
              Handmade crochet accessories, gifts, toys &amp; decor by Luvia<sup>™</sup>. Crafted in India, shipped nationwide and internationally.
            </span>
            <span className="hidden sm:inline">
              Discover thoughtfully crafted crochet accessories, gifts, toys and decor by Luvia<sup>™</sup>.
              Handmade in India and shipped nationwide and internationally.
            </span>
          </p>
        )}
        {!compact && showHeading && <nav aria-label="Shop and gift ideas" className="flex flex-wrap justify-center gap-3 px-2">
          <a href={`${import.meta.env.BASE_URL}#products`}
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-cocoa px-5 py-3 text-sm font-semibold text-cream hover:bg-cocoa-dark">
            {storeContent.homepage.shopLabel}
          </a>
          <a href={`${import.meta.env.BASE_URL}crochet-gift-guide/`}
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-cocoa px-5 py-3 text-sm font-semibold text-cocoa hover:bg-cream-dark">
            {storeContent.homepage.giftLabel}
          </a>
        </nav>}
        {showInstallPrompt && <InstallAppButton />}
      </div>
      {showSocialLinks && <div className="mx-auto hidden max-w-6xl items-center justify-end gap-2 px-6 pb-3 lg:flex">
        <span className="text-xs font-semibold text-cocoa/70">Follow</span>
        <SocialFollowLinks variant="header" />
      </div>}
    </header>
    {window.location.pathname.replace(/\/?$/, '/') !== '/search/' && !new URLSearchParams(window.location.search).has('checkout') &&
      <div className="mobile-search sticky top-0 z-50 flex items-center gap-2 border-b border-mustard/30 bg-cream px-4 py-2 sm:hidden">
        <a href="/search/" className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-full border border-mustard bg-white px-4 text-sm text-cocoa">
          <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>
          <span className="truncate">Search handmade favourites</span>
        </a>
        {mobileSearchAction}
      </div>}
    <div ref={mobileNavRef}><MobileNavigation cartItemCount={cartItemCount} accountName={accountName}
      onOpenCart={onOpenCart ? () => { setIsMenuOpen(false); onOpenCart(); } : undefined}
      onOpenAccount={onOpenAccount ? mode => { setIsMenuOpen(false); onOpenAccount(mode); } : undefined}
      moreOpen={isMenuOpen} moreControls={menuId}
      onOpenMore={() => setIsMenuOpen(open => !open)} /></div>
    </>
  );
}
