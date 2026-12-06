import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import ProductDeliveryInfo from './ProductDeliveryInfo';

afterEach(cleanup);
it('shows a decorative leaf and a packaging FAQ link outside the delivery disclosure', () => {
  render(<ProductDeliveryInfo />);
  const link = screen.getByRole('link', { name: 'Thoughtfully packaged' });
  expect(link.getAttribute('href')).toBe('/faq/#packaging');
  expect(link.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  expect(link.closest('details')).toBeNull();
  expect(screen.getByText('Packaging varies by product.')).toBeTruthy();
});
it('uses a native collapsed disclosure containing the delivery text and policy links', () => {
  render(<ProductDeliveryInfo />);
  const section = screen.getByRole('region', { name: 'Delivery and returns' });
  const details = section.querySelector('details');
  expect(details?.open).toBe(false);
  expect(details?.querySelector('summary')?.textContent).toBe('Delivery and returns');
  expect(within(details!).getByRole('list').querySelectorAll('li')).toHaveLength(6);
  expect(within(details!).getByText(/India orders dispatch within 5 days/)).toBeTruthy();
  expect(details?.querySelectorAll('a')).toHaveLength(2);
});
it('separates preparation from transit and links to existing policies', () => {
  render(<ProductDeliveryInfo />);
  expect(screen.getByText(/delivery time after dispatch depends on the destination/i)).toBeTruthy();
  expect(screen.getByText(/Returns are accepted for defective, damaged or incorrect items, not change of mind/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Full return and refund policy' }).getAttribute('href')).toBe('/return-policy/');
  expect(screen.getByRole('link', { name: 'Delivery FAQ' }).getAttribute('href')).toBe('/faq/#faq-delivery');
  expect(screen.getByRole('link', { name: 'Request an international quote' }).getAttribute('href')).toBe('/international-quote/');
  expect(screen.getByText(/India shipping offers do not apply/)).toBeTruthy();
  expect(screen.getByText(/Import duties, taxes and clearance charges/)).toBeTruthy();
});
it('links to the quote page with the current product preselected', () => {
  render(<ProductDeliveryInfo productId="product & one" />);
  expect(screen.getByRole('link', { name: 'Request an international quote' }).getAttribute('href')).toBe('/international-quote/?product=product%20%26%20one');
});
it('keeps the international quote link inside the desktop accordion', () => {
  const { container } = render(<ProductDeliveryInfo productId="one" accordion />);
  const details = container.querySelector('details');
  expect(details?.querySelector('a[href="/international-quote/?product=one"]')).toBeTruthy();
});
