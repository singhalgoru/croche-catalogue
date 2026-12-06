import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { collectionDisplayName, collectionPath } from '../utils/collectionLink.js';
import { getGeneralWhatsAppLink } from '../utils/whatsapp';
import SocialFollowLinks from './SocialFollowLinks';
import googleReviews from '../content/googleReviews.json';

interface Props {
  id: string;
  categories: string[];
  seasonalCategories: string[];
  seasonalAnnouncement?: { name: string; text: string };
  accountName?: string | null;
  onOpenAccount?: (mode: 'signin' | 'signup') => void;
  onOpenOrders?: () => void;
  onNavigateCatalogue: (event: MouseEvent<HTMLAnchorElement>) => void;
  onSignOut: () => void;
  isSigningOut: boolean;
  signOutError: string;
  signOutMessage: string;
  showSocialLinks: boolean;
  showCollaborationLink: boolean;
  onClose: (restoreFocus: boolean) => void;
}

export default function DesktopNavigation({
  id, categories, seasonalCategories, seasonalAnnouncement, accountName, onOpenAccount, onOpenOrders,
  onNavigateCatalogue, onSignOut, isSigningOut, signOutError, signOutMessage, showSocialLinks,
  showCollaborationLink, onClose,
}: Props) {
  const drawerRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [showAll, setShowAll] = useState(false);
  const featured = seasonalAnnouncement && categories.includes(seasonalAnnouncement.name)
    ? seasonalAnnouncement.name : categories.find(category => seasonalCategories.includes(category));
  const collections = categories.filter(category => category !== featured);
  const visibleCollections = showAll ? collections : collections.slice(0, 7);

  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose(true);
      } else if (event.key === 'Tab') {
        const controls = Array.from(drawerRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), summary, [tabindex="0"]',
        ) ?? []).filter(element => element.getClientRects().length > 0);
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  const linkClass = 'flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-cocoa transition-colors hover:bg-cocoa/5 focus-visible:outline-2 focus-visible:outline-cocoa';
  return <div className="fixed inset-0 z-[120] bg-cocoa/45" onClick={event => {
    if (event.target === event.currentTarget) onClose(true);
  }}>
    <div ref={drawerRef} id={id} role="dialog" aria-modal="true" aria-label="Main menu"
      className="desktop-navigation-drawer flex h-[100dvh] w-[min(380px,100vw)] flex-col bg-cream text-cocoa shadow-2xl">
      <nav aria-label="Main navigation" className="flex min-h-0 flex-1 flex-col" onClick={event => {
        const link = event.target instanceof Element ? event.target.closest('a') : null;
        if (link && link.target !== '_blank' && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onClose(false);
      }}>
        <div className="flex shrink-0 items-center justify-between border-b border-cocoa/10 px-5 py-3">
          <a href={import.meta.env.BASE_URL} onClick={onNavigateCatalogue} aria-label="Luvia Creations — home"
            className="flex items-center gap-3 rounded-xl focus-visible:outline-2 focus-visible:outline-cocoa">
            <img src="/images/luvia-logo-160.webp" alt="" width={48} height={48} className="h-12 w-12 rounded-full object-cover" />
            <span className="font-heading text-lg font-bold">Luvia<sup aria-hidden="true">™</sup> Creations</span>
          </a>
          <button ref={closeRef} type="button" aria-label="Close menu" onClick={() => onClose(true)}
            className="flex h-11 w-11 items-center justify-center rounded-full text-2xl hover:bg-cocoa/5 focus-visible:outline-2 focus-visible:outline-cocoa">×</button>
        </div>
        {onOpenAccount && accountName && <p className="shrink-0 truncate border-b border-cocoa/10 px-5 py-3 text-sm text-cocoa/70">
          Signed in as <span className="font-semibold text-cocoa">{accountName}</span>
        </p>}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          <form action={`${import.meta.env.BASE_URL}search/`} method="get" role="search" className="flex rounded-xl border border-cocoa/20 bg-white">
            <label htmlFor={`${id}-search`} className="sr-only">Search products</label>
            <input id={`${id}-search`} name="q" type="search" placeholder="Search crochet gifts…"
              className="min-h-11 min-w-0 flex-1 rounded-l-xl px-3 text-sm outline-cocoa" />
            <button type="submit" aria-label="Search" className="h-11 w-11 rounded-r-xl focus-visible:outline-2 focus-visible:outline-cocoa">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="mx-auto h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>
            </button>
          </form>
          <div className="mt-4 grid grid-cols-2 gap-2">
            {featured && <a href={collectionPath(featured)} className="flex min-h-12 items-center rounded-xl bg-mustard px-3 text-sm font-bold text-cocoa hover:bg-mustard/80 focus-visible:outline-2 focus-visible:outline-cocoa">{collectionDisplayName(featured)}</a>}
            <a href="/crochet-gift-guide/" className="flex min-h-12 items-center rounded-xl bg-white px-3 text-sm font-bold text-cocoa hover:bg-cocoa/5 focus-visible:outline-2 focus-visible:outline-cocoa">Gift Ideas</a>
          </div>
          {collections.length > 0 && <section className="mt-5" aria-labelledby={`${id}-collections`}>
            <h2 id={`${id}-collections`} className="px-3 text-xs font-bold uppercase tracking-wider text-cocoa/65">Shop by collection</h2>
            <ul className="mt-2">
              {visibleCollections.map(category => <li key={category}>
                <a href={collectionPath(category)} className={`${linkClass} gap-3`}>
                  <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-cocoa/70">
                    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="12" cy="12" r="8" /><path d="M5 10c5 0 9 2 12 7M7 6c5 1 9 4 11 8M9 19c1-5 5-10 9-11" /></svg>
                  </span>
                  <span className="min-w-0 flex-1">{collectionDisplayName(category)}</span><span aria-hidden="true" className="text-lg font-normal">→</span>
                </a>
              </li>)}
            </ul>
            {collections.length > 7 && <button type="button" onClick={() => setShowAll(value => !value)}
              className="min-h-11 px-3 text-sm font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-cocoa">
              {showAll ? 'Show fewer' : 'View all collections'}
            </button>}
          </section>}
          <section aria-label="Information" className="mt-4 border-t border-cocoa/10 pt-3">
            <a href="/collections/" className={linkClass}>Explore collection pages</a>
            <a href="/customer-love/" className={linkClass}>Customer Love</a>
            <a href={googleReviews.writeReviewUrl} target="_blank" rel="noopener noreferrer" className={`${linkClass} gap-2`}>
              <img src="/images/google-g-192.png" alt="" width="48" height="48" className="h-12 w-12 shrink-0 rounded-lg bg-white" />
              Review us on Google
            </a>
            <a href="/about/" className={linkClass}>Our Story &amp; Contact</a>
            <a href="/faq/#india-shipping" className={linkClass}>Shipping</a>
            <a href="/return-policy/" className={linkClass}>Returns</a>
            <a href="/faq/#track-order" className={linkClass}>Track Order</a>
            <details className="group px-3">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">More links &amp; policies</summary>
              <div className="pb-2">
                <a href="/faq/" className={linkClass}>Ordering FAQ</a>
                <a href="/bulk-orders/" className={linkClass}>Bulk orders &amp; gifting</a>
                <a href="/international-quote/" className={linkClass}>International quotes</a>
                <a href={getGeneralWhatsAppLink()} className={linkClass}>Contact on WhatsApp</a>
                <a href="/return-policy/" className={linkClass}>Return and refund policy</a>
                <a href="/privacy-policy/" className={linkClass}>Privacy policy</a>
                <a href="/terms-and-conditions/" className={linkClass}>Terms &amp; conditions</a>
                {showCollaborationLink && <a href="#collaborate" className={linkClass}>Collaborate with us</a>}
              </div>
            </details>
          </section>
        </div>
        {(onOpenAccount || showSocialLinks || signOutError || signOutMessage) && <div className="shrink-0 border-t border-cocoa/10 bg-cream px-5 py-3">
          {onOpenAccount && (accountName ? <>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => { onClose(true); onOpenAccount('signin'); }} className="min-h-11 px-2 text-sm font-semibold underline">My account</button>
              {onOpenOrders && <button type="button" onClick={() => { onClose(true); onOpenOrders(); }} className="min-h-11 px-2 text-sm font-semibold underline">My orders</button>}
              <button type="button" disabled={isSigningOut} onClick={() => { closeRef.current?.focus(); onSignOut(); }} className="min-h-11 px-2 text-sm font-semibold underline disabled:opacity-50">{isSigningOut ? 'Signing out…' : 'Sign out'}</button>
            </div>
          </> : <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={() => { onClose(true); onOpenAccount('signin'); }} className="min-h-11 px-2 text-sm font-semibold underline">Sign in</button>
            <button type="button" onClick={() => { onClose(true); onOpenAccount('signup'); }} className="min-h-11 rounded-full bg-cocoa px-5 text-sm font-semibold text-white hover:bg-cocoa-dark">Create account</button>
          </div>)}
          {signOutError && <p role="alert" className="text-sm text-red-700">{signOutError}</p>}
          {signOutMessage && <p role="status" className="text-sm text-green-800">{signOutMessage}</p>}
          {showSocialLinks && <SocialFollowLinks variant="drawer" />}
        </div>}
      </nav>
    </div>
  </div>;
}
