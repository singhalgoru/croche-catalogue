import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import MobileNavigation from './MobileNavigation';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });
it('offers five destinations, current collection and working cart, account and more actions', () => {
  window.history.replaceState(null, '', '/collections/toys/');
  const cart = vi.fn(), account = vi.fn(), more = vi.fn();
  render(<MobileNavigation cartItemCount={2} accountName="Tanushree" onOpenCart={cart} onOpenAccount={account} onOpenMore={more} moreOpen={false} moreControls="menu" />);
  expect(screen.getByRole('link', { name: 'Collections' }).getAttribute('aria-current')).toBe('page');
  expect(screen.getByRole('link', { name: 'Home' }).getAttribute('href')).toBe('/');
  fireEvent.click(screen.getByRole('button', { name: 'Open cart with 2 items' }));
  fireEvent.click(screen.getByRole('button', { name: 'My account, signed in as Tanushree' }));
  fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
  expect(cart).toHaveBeenCalledOnce();
  expect(account).toHaveBeenCalledWith('signin');
  expect(more).toHaveBeenCalledOnce();
});
it('shows a sign-in action when signed out and account after signing in', () => {
  const account = vi.fn();
  const props = { cartItemCount: 0, onOpenAccount: account, onOpenMore: vi.fn(), moreOpen: false, moreControls: 'menu' };
  const view = render(<MobileNavigation {...props} />);
  const signIn = screen.getByRole('button', { name: 'Sign in or create account' });
  expect(signIn.textContent).toBe('Sign in');
  fireEvent.click(signIn);
  expect(account).toHaveBeenCalledWith('signin');
  view.rerender(<MobileNavigation {...props} accountName="Asha" />);
  expect(screen.getByRole('button', { name: 'My account, signed in as Asha' }).textContent).toBe('AAccount');
  view.rerender(<MobileNavigation {...props} accountName={null} />);
  expect(screen.getByRole('button', { name: 'Sign in or create account' }).textContent).toBe('Sign in');
});
it.each(['delivery', 'review', 'confirmation'])('keeps %s checkout free of bottom navigation', step => {
  window.history.replaceState(null, '', `/?checkout=${step}`);
  render(<MobileNavigation cartItemCount={0} onOpenMore={vi.fn()} moreOpen={false} moreControls="menu" />);
  expect(screen.queryByRole('navigation')).toBeNull();
});
it('retains bottom navigation on the cart with the Cart destination selected', () => {
  window.history.replaceState(null, '', '/collections/toys/?checkout=cart');
  render(<MobileNavigation cartItemCount={0} onOpenMore={vi.fn()} moreOpen={false} moreControls="menu" />);
  expect(screen.getByRole('navigation', { name: 'Mobile navigation' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Open cart with 0 items' }).getAttribute('aria-current')).toBe('page');
  expect(screen.getByRole('link', { name: 'Home' }).hasAttribute('aria-current')).toBe(false);
  expect(screen.getByRole('link', { name: 'Collections' }).hasAttribute('aria-current')).toBe(false);
});
it('clearly marks the More destination while its menu is open', () => {
  window.history.replaceState(null, '', '/collections/toys/');
  render(<MobileNavigation cartItemCount={0} onOpenMore={vi.fn()} moreOpen moreControls="menu" />);
  const more = screen.getByRole('button', { name: 'Close navigation' });
  expect(more.getAttribute('aria-expanded')).toBe('true');
  expect(more.className).toContain('bg-cocoa');
  expect(more.className).toContain('text-cream');
  expect(screen.getByRole('link', { name: 'Collections' }).hasAttribute('aria-current')).toBe(false);
});
it('hides for a focused on-screen keyboard, including browsers resizing the layout viewport', () => {
  vi.stubGlobal('innerHeight', 800);
  render(<><input aria-label="Search" /><MobileNavigation cartItemCount={0} onOpenMore={vi.fn()} moreOpen={false} moreControls="menu" /></>);
  const navigation = screen.getByRole('navigation');
  expect(navigation.hidden).toBe(false);
  screen.getByRole('textbox').focus();
  vi.stubGlobal('innerHeight', 450);
  fireEvent(window, new Event('resize'));
  expect(navigation.hidden).toBe(true);
  vi.stubGlobal('innerHeight', 800);
  fireEvent(window, new Event('resize'));
  expect(navigation.hidden).toBe(false);
});
it('does not treat ordinary browser chrome resizing as an open keyboard', () => {
  vi.stubGlobal('innerHeight', 800);
  render(<MobileNavigation cartItemCount={0} onOpenMore={vi.fn()} moreOpen moreControls="menu" />);
  vi.stubGlobal('innerHeight', 600);
  fireEvent(window, new Event('resize'));
  expect(screen.getByRole('navigation').hidden).toBe(false);
  expect(screen.getByRole('button', { name: 'Close navigation' }).getAttribute('aria-controls')).toBe('menu');
});
