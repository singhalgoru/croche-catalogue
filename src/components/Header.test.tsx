import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import Header from './Header';
import { signOutCustomer } from '../services/customer';
import * as analytics from '../services/analytics';
vi.mock('../services/customer', () => ({ signOutCustomer: vi.fn() }));
vi.mock('./MobileNavigation', () => ({ default: () => null }));

afterEach(cleanup);
const originalWidth = window.innerWidth;
beforeEach(() => { window.innerWidth = 390; });
beforeAll(() => vi.stubGlobal('ResizeObserver', class {
  observe() {}
  disconnect() {}
}));
afterAll(() => { window.innerWidth = originalWidth; vi.unstubAllGlobals(); });

describe('Header', () => {
  it('shows a desktop drawer with expandable collections and accessible dismissal', () => {
    window.innerWidth = 1280;
    const categories = ['Winter Special', 'Bags', 'Decor', 'Anklets', 'Hair Accessories', 'Brooches', 'Charms & Keychains', 'Toys', 'Wearables'];
    render(<Header showInstallPrompt={false} categories={categories} seasonalCategories={['Winter Special']} />);
    const trigger = screen.getByRole('button', { name: 'Open navigation' });
    fireEvent.click(trigger);
    const drawer = screen.getByRole('dialog', { name: 'Main menu' });
    const navigation = within(drawer).getByRole('navigation', { name: 'Main navigation' });
    expect(drawer.getAttribute('aria-modal')).toBe('true');
    expect(document.body.style.overflow).toBe('hidden');
    expect(within(navigation).getByRole('link', { name: 'Winter Special' }).getAttribute('href')).toBe('/collections/winter-special/');
    expect(within(navigation).getByRole('link', { name: 'Guides' }).getAttribute('href')).toBe('/style-guide/');
    expect(within(navigation).queryByRole('link', { name: 'Wearables' })).toBeNull();
    fireEvent.click(within(navigation).getByRole('button', { name: 'View all collections' }));
    expect(within(navigation).getByRole('link', { name: 'Wearables' })).toBeTruthy();
    expect(within(navigation).getByRole('searchbox', { name: 'Search products' }).getAttribute('name')).toBe('q');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Main menu' })).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(document.body.style.overflow).toBe('');
  });
  it('keeps desktop signed-in account controls and sign-out errors available', async () => {
    window.innerWidth = 1280;
    const account = vi.fn();
    const orders = vi.fn();
    vi.mocked(signOutCustomer).mockReset().mockRejectedValue(new Error('offline'));
    render(<Header showInstallPrompt={false} accountName="Asha" onOpenAccount={account} onOpenOrders={orders} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    const menu = screen.getByRole('navigation', { name: 'Main navigation' });
    const signedIn = within(menu).getByText(/Signed in as/);
    expect(signedIn.compareDocumentPosition(within(menu).getByRole('searchbox')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(within(menu).getByRole('button', { name: 'Sign out' }));
    expect((await within(menu).findByRole('alert')).textContent).toContain('offline');
    fireEvent.click(within(menu).getByRole('button', { name: 'My orders' }));
    expect(orders).toHaveBeenCalledOnce();
    expect(account).not.toHaveBeenCalled();
  });
  it('attributes desktop drawer social clicks to the desktop menu', () => {
    window.innerWidth = 1280;
    const track = vi.spyOn(analytics, 'trackContactClick').mockImplementation(() => {});
    render(<Header showInstallPrompt={false} />);
    const trigger = screen.getByRole('button', { name: 'Open navigation' });
    fireEvent.click(trigger);
    const link = within(screen.getByRole('dialog', { name: 'Main menu' })).getByRole('link', { name: 'Pinterest' });
    link.addEventListener('click', event => event.preventDefault());
    fireEvent.click(link);
    expect(track).toHaveBeenCalledWith('pinterest', 'desktop_menu');
    expect(link.isConnected).toBe(true);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Main menu' })).getByRole('button', { name: 'Close menu' }));
    expect(document.activeElement).toBe(trigger);
    track.mockRestore();
  });
  it('shows a separate desktop greeting for signed-in customers and removes it after logout', () => {
    const view = render(<Header accountName="Asha" showInstallPrompt={false} />);
    const greeting = screen.getByText('Hello, Asha');
    expect(greeting.parentElement?.className).toContain('hidden');
    expect(greeting.parentElement?.className).toContain('lg:flex');
    expect(greeting.className).toContain('truncate');
    view.rerender(<Header accountName={null} showInstallPrompt={false} />);
    expect(screen.queryByText('Hello, Asha')).toBeNull();
  });
  it('offers an accessible search link without opening the navigation menu', () => {
    render(<Header showInstallPrompt={false} />);
    expect(screen.getByRole('link', { name: 'Search products' }).getAttribute('href')).toBe('/search/');
  });
  it('links directly to collections from the homepage actions', () => {
    render(<Header showInstallPrompt={false} />);
    const actions = screen.getByRole('navigation', { name: 'Shop and gift ideas' });
    expect(within(actions).getByRole('link', { name: 'Browse collections' }).getAttribute('href')).toBe('/collections/');
  });
  it('links to Customer Love from the navigation menu', () => {
    render(<Header showInstallPrompt={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    expect(screen.getByRole('link', { name: 'Customer Love' }).getAttribute('href')).toBe('/customer-love/');
  });
  it('makes social profiles available in the desktop header and mobile menu', () => {
    render(<Header showInstallPrompt={false} />);
    const desktopSocialGroup = screen.getByRole('group', { name: 'Follow Luvia on social media' });
    expect(within(desktopSocialGroup).getAllByRole('link').map(link => link.getAttribute('aria-label')))
      .toEqual(['Follow Luvia on Instagram', 'Follow Luvia on Facebook', 'Follow Luvia on Pinterest']);
    expect(desktopSocialGroup.textContent).toBe('');
    expect(screen.getByRole('link', { name: 'Follow Luvia on Instagram' }).getAttribute('href'))
      .toBe('https://www.instagram.com/luvia.craftedwithlove?stkn=c3ZvM2pxMWw0Mnhl');
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    const socialGroups = screen.getAllByRole('group', { name: 'Follow Luvia on social media' });
    expect(socialGroups).toHaveLength(2);
    const menuSocialGroup = within(screen.getByRole('navigation', { name: 'Main navigation' }))
      .getByRole('group', { name: 'Follow Luvia on social media' });
    expect(menuSocialGroup.textContent).toBe('');
    expect(within(menuSocialGroup).getByRole('link', { name: 'Instagram' }).getAttribute('href'))
      .toBe('https://www.instagram.com/luvia.craftedwithlove?stkn=c3ZvM2pxMWw0Mnhl');
    expect(within(menuSocialGroup).getByRole('link', { name: 'Pinterest' }).getAttribute('href'))
      .toBe('https://in.pinterest.com/luviacreations/');
  });
  it('can hide social profiles in both header and navigation', () => {
    render(<Header showSocialLinks={false} showInstallPrompt={false} />);
    expect(screen.queryByRole('group', { name: 'Follow Luvia on social media' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    expect(screen.queryByRole('group', { name: 'Follow Luvia on social media' })).toBeNull();
  });
  it('keeps new-tab links mounted while closing the mobile menu for same-tab links', () => {
    render(<Header showInstallPrompt={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    const menu = screen.getByRole('navigation', { name: 'Main navigation' });
    fireEvent.blur(within(menu).getByRole('link', { name: 'Customer Love' }), { relatedTarget: null });
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).toBeTruthy();
    for (const name of ['Instagram', 'Facebook']) {
      const link = within(menu).getByRole('link', { name });
      link.addEventListener('click', event => event.preventDefault());
      fireEvent.click(link);
      expect(link.isConnected).toBe(true);
    }
    const link = within(menu).getByRole('link', { name: 'Customer Love' });
    link.addEventListener('click', event => event.preventDefault());
    fireEvent.click(link);
    expect(screen.queryByRole('navigation', { name: 'Main navigation' })).toBeNull();
  });
  it('opens My orders from the main menu for signed-in customers', () => {
    const orders = vi.fn();
    const account = vi.fn();
    render(<Header showInstallPrompt={false} accountName="Asha" onOpenAccount={account} onOpenOrders={orders} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'My orders' }));
    expect(orders).toHaveBeenCalledOnce();
    expect(account).not.toHaveBeenCalled();
  });
  it('puts the featured seasonal collection ahead of the other mobile collections', () => {
    render(<Header showInstallPrompt={false} categories={['Navratri', 'Diwali', 'Toys']} seasonalCategories={['Navratri', 'Diwali']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    const menu = screen.getByRole('navigation', { name: 'Main navigation' });
    expect(within(menu).getAllByRole('link')[0].textContent).toContain('Navratri');
    expect(within(menu).getByRole('link', { name: 'Navratri' }).classList.contains('bg-cocoa')).toBe(true);
    expect(within(menu).getByRole('link', { name: 'Diwali' })).toBeTruthy();
    expect(within(menu).getByRole('link', { name: 'Toys' })).toBeTruthy();
  });
  it('links the featured seasonal announcement to the collection page', () => {
    render(<Header showInstallPrompt={false} seasonalAnnouncement={{ name: 'Navaratri', text: 'Check out our Navaratri collection' }} />);
    expect(screen.getByRole('link', { name: 'Check out our Navaratri collection' }).getAttribute('href')).toBe('/collections/navaratri/');
    const duplicate = screen.getByRole('link', { hidden: true, name: '' });
    expect(duplicate.getAttribute('tabindex')).toBe('-1');
  });
  it('signs out from the menu and shows explicit confirmation', async () => {
    vi.mocked(signOutCustomer).mockReset().mockResolvedValue(undefined);
    const view = render(<Header showInstallPrompt={false} onOpenAccount={vi.fn()} accountName="Asha" />);
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(signOutCustomer).toHaveBeenCalledTimes(1));
    expect((await screen.findByRole('status')).textContent).toContain('Signed out successfully.');
    view.rerender(<Header showInstallPrompt={false} onOpenAccount={vi.fn()} accountName={null} />);
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
  });
  it('reports sign-out failure without removing account controls', async () => {
    vi.mocked(signOutCustomer).mockReset().mockRejectedValue(new Error('Unable to sign out: offline'));
    render(<Header showInstallPrompt={false} onOpenAccount={vi.fn()} accountName="Asha" />);
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect((await screen.findByRole('alert')).textContent).toContain('offline');
    expect(screen.getByRole('button', { name: 'My account' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' }).hasAttribute('disabled')).toBe(false);
  });
  it('offers sign in in the header and keeps account options in the menu', () => {
    const onOpenAccount = vi.fn();
    render(<Header showInstallPrompt={false} onOpenCart={vi.fn()} onOpenAccount={onOpenAccount} />);
    const signIn = screen.getByRole('button', { name: 'Sign in to your account' });
    expect(signIn.textContent).toBe('Sign in');
    expect(signIn.className).toContain('sm:inline-flex');
    fireEvent.click(signIn);
    expect(onOpenAccount).toHaveBeenLastCalledWith('signin');
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(onOpenAccount).toHaveBeenLastCalledWith('signin');
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(onOpenAccount).toHaveBeenLastCalledWith('signup');
    expect(screen.queryByRole('navigation', { name: 'Main navigation' })).toBeNull();
  });
  it('shows the signed-in customer name and an account entry instead of sign-in buttons', () => {
    const onOpenAccount = vi.fn();
    render(<Header showInstallPrompt={false} onOpenCart={vi.fn()} onOpenAccount={onOpenAccount} accountName="Asha" />);
    const menu = screen.getByRole('button', { name: 'Open navigation', description: 'Signed in as Asha' });
    expect(menu.querySelector('span[aria-hidden="true"]')?.textContent).toBe('A');
    expect(screen.queryByRole('button', { name: 'My account, signed in as Asha' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    const navigation = screen.getByRole('navigation', { name: 'Main navigation' });
    expect(navigation.firstElementChild?.textContent).toBe('Signed in as Asha');
    expect(screen.queryByRole('button', { name: 'Create account' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'My account' }));
    expect(onOpenAccount).toHaveBeenCalledWith('signin');
  });
  it('keeps account controls opt-in', () => {
    render(<Header showInstallPrompt={false} />);
    expect(screen.queryByRole('button', { name: 'Sign in to your account' })).toBeNull();
  });
  it('adds an initial badge after login and removes it after logout in compact headers', () => {
    const props = { compact: true, showInstallPrompt: false, onOpenAccount: vi.fn() };
    const view = render(<Header {...props} accountName={null} />);
    expect(screen.getByRole('button', { name: 'Sign in to your account' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /My account, signed in as/ })).toBeNull();
    view.rerender(<Header {...props} accountName="Tanushree" />);
    expect(screen.queryByRole('button', { name: 'Sign in to your account' })).toBeNull();
    const menu = screen.getByRole('button', { name: 'Open navigation', description: 'Signed in as Tanushree' });
    expect(menu.querySelector('span[aria-hidden="true"]')?.textContent).toBe('T');
    view.rerender(<Header {...props} accountName={null} />);
    expect(screen.getByRole('button', { name: 'Sign in to your account' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open navigation' }).getAttribute('aria-describedby')).toBeNull();
    expect(screen.getByRole('button', { name: 'Open navigation' }).querySelector('span')).toBeNull();
    expect(screen.queryByRole('button', { name: /My account, signed in as/ })).toBeNull();
  });
  it('never floats the header cart on mobile', () => {
    render(<Header showInstallPrompt={false} cartItemCount={1} onOpenCart={vi.fn()} />);
    const button = screen.getByRole('button', { name: 'Open cart with 1 item' });
    expect(button.className.split(/\s+/)).not.toContain('fixed');
    expect(button.className).toContain('sm:fixed');
  });
  it('keeps the top cart for desktop rather than duplicating the mobile bottom cart', () => {
    render(<Header cartItemCount={1} onOpenCart={vi.fn()} showInstallPrompt={false} />);
    const button = screen.getByRole('button', { name: 'Open cart with 1 item' });
    expect(button.className).toContain('absolute top-3 sm:fixed');
    expect(button.parentElement?.classList.contains('hidden')).toBe(true);
    expect(button.parentElement?.classList.contains('sm:block')).toBe(true);
  });
  it('uses in-app home navigation but leaves collection page links to the browser', () => {
    const onNavigateCatalogue = vi.fn();
    render(<Header showInstallPrompt={false} categories={['Toys']} onNavigateCatalogue={onNavigateCatalogue} />);
    fireEvent.click(screen.getByRole('link', { name: 'Luvia Creations — home' }));
    expect(onNavigateCatalogue).toHaveBeenCalledWith(undefined);
    onNavigateCatalogue.mockClear();
    fireEvent.click(screen.getByRole('link', { name: 'Luvia Creations — home' }), { ctrlKey: true });
    expect(onNavigateCatalogue).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    const collection = screen.getByRole('link', { name: 'Toys' });
    expect(collection.getAttribute('href')).toBe('/collections/toys/');
    fireEvent.click(collection, { ctrlKey: true });
    expect(onNavigateCatalogue).not.toHaveBeenCalled();
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: 'Toys' }));
    expect(onNavigateCatalogue).not.toHaveBeenCalled();
    expect(screen.queryByRole('navigation', { name: 'Main navigation' })).toBeNull();
  });
  it('opens navigation with real homepage, collection and policy links', () => {
    render(<Header categories={['Charms & Keychains', 'Toys']} showInstallPrompt={false} />);
    const button = screen.getByRole('button', { name: 'Open navigation' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('navigation', { name: 'Main navigation' })).toBeNull();
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('link', { name: 'Crochet Keychains & Bag Charms' }).getAttribute('href'))
      .toBe('/collections/charms-keychains/');
    fireEvent.click(screen.getByText('More links & policies'));
    expect(screen.getByRole('link', { name: 'Return and refund policy' }).getAttribute('href'))
      .toBe('/return-policy/');
    expect(screen.getByRole('link', { name: 'Collaborate with us' }).getAttribute('href'))
      .toBe('#collaborate');
    fireEvent.click(screen.getByRole('link', { name: 'Collaborate with us' }));
    expect(screen.queryByRole('navigation', { name: 'Main navigation' })).toBeNull();
    fireEvent.click(button);
    fireEvent.click(screen.getByRole('button', { name: 'Close navigation' }));
    expect(screen.queryByRole('navigation', { name: 'Main navigation' })).toBeNull();
  });
  it('can hide the collaboration link when its section is unavailable', () => {
    render(<Header showCollaborationLink={false} showInstallPrompt={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    expect(screen.queryByRole('link', { name: 'Collaborate with us' })).toBeNull();
  });

  it('closes on Escape with focus restored and on an outside pointer click', () => {
    render(<Header showInstallPrompt={false} />);
    const button = screen.getByRole('button', { name: 'Open navigation' });
    fireEvent.click(button);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(button);
    fireEvent.pointerDown(document.body);
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes navigation when opening the cart', () => {
    const onOpenCart = vi.fn();
    render(<Header showInstallPrompt={false} onOpenCart={onOpenCart} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open cart with 0 items' }));
    expect(onOpenCart).toHaveBeenCalledOnce();
    expect(screen.queryByRole('navigation', { name: 'Main navigation' })).toBeNull();
  });

  it.each([false, true])('links the logo to the homepage with compact=%s', (compact) => {
    render(<Header compact={compact} showInstallPrompt={false} />);
    const link = screen.getByRole('link', { name: 'Luvia Creations — home' });
    expect(link.getAttribute('href')).toBe(import.meta.env.BASE_URL);
    expect(link.contains(screen.getByRole('img', { name: /Luvia/ }))).toBe(true);
    expect(link.querySelector('[aria-hidden="true"]')?.textContent).toBe('™');
  });

  it('uses compact mobile copy while preserving the full desktop introduction', () => {
    const onOpenCart = vi.fn();
    render(<Header showInstallPrompt={false} onOpenCart={onOpenCart} cartItemCount={2} />);
    expect(screen.queryByText('Luvia Creations')).toBeNull();
    const logo = screen.getByRole('img', { name: /Luvia/ });
    expect(logo.className).toContain('h-20 w-20');
    expect(logo.getAttribute('sizes')).toBe('(min-width: 768px) 176px, (min-width: 640px) 144px, 80px');
    const introduction = screen.getByText(/Discover thoughtfully crafted crochet accessories/);
    expect(introduction.className).toBe('hidden sm:inline');
    expect(introduction.textContent).toContain('Luvia™.');
    const mobileIntroduction = screen.getByText(/Handmade crochet accessories, gifts, toys & decor by Luvia/);
    expect(mobileIntroduction.className).toBe('sm:hidden');
    expect(mobileIntroduction.textContent).toContain('Luvia™.');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Premium Handmade Crochet Gifts, Accessories & Cute Creations');
    expect(screen.getByRole('link', { name: 'Shop Handmade Collection' }).getAttribute('href')).toBe(`${import.meta.env.BASE_URL}#products`);
    expect(screen.getByRole('link', { name: 'Explore Gift Ideas' }).getAttribute('href')).toBe(`${import.meta.env.BASE_URL}crochet-gift-guide/`);
    fireEvent.click(screen.getByRole('button', { name: 'Open cart with 2 items' }));
    expect(onOpenCart).toHaveBeenCalledOnce();
  });

  it('preserves the compact header without adding the mobile introduction', () => {
    render(<Header compact showInstallPrompt={false} />);
    expect(screen.getByRole('img', { name: /Luvia/ }).getAttribute('sizes')).toBe('48px');
    expect(screen.getByRole('link', { name: 'Luvia Creations — home' }).textContent).toContain('Luvia™ Creations');
    expect(screen.queryByText(/Discover thoughtfully crafted crochet accessories/)).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Shop and gift ideas' })).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('uses a small left-aligned product-page logo on mobile and desktop', () => {
    render(<Header compact alignLogoLeft showHeading={false} showInstallPrompt={false}
      onOpenCart={vi.fn()} />);
    const logo = screen.getByRole('img', { name: /Luvia/ });
    const row = logo.closest('a')?.parentElement?.parentElement;
    expect(row?.className).toContain('flex-row justify-start');
    expect(row?.className).toContain('items-center');
    expect(row?.className).toContain('text-left sm:pl-20 sm:pr-44 sm:justify-start');
    expect(logo.className).toContain('h-12 w-12');
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    expect(screen.getByRole('button', { name: 'Open cart with 0 items' })).toBeTruthy();
  });
  it('left-aligns compact mobile branding even without a cart', () => {
    render(<Header compact alignLogoLeft showHeading={false} showInstallPrompt={false} />);
    const logo = screen.getByRole('img', { name: /Luvia/ });
    const row = logo.closest('a')?.parentElement?.parentElement;
    expect(row?.className).toContain('flex-row justify-start');
    expect(row?.className).toContain('items-center');
    expect(row?.className).toContain('sm:justify-start');
  });
});
