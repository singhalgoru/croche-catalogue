import type { Product, ProductVariant } from '../types/product';
import type { Cart } from '../types/cart';
import { getCampaignReference } from './campaign';
import { buildWhatsAppCartMessage } from './cartMessage';
import { toProductPageUrl, toPublicVariantSlug } from './productLink';
import bulkOrders from '../content/bulkOrders.json';
import storeContent from '../content/storeContent.json';
import { getSiteIntegrations } from '../services/siteIntegrations';

export const getWhatsAppNumber = () => getSiteIntegrations().whatsappNumber;

export const formatWhatsAppNumber = (number = getWhatsAppNumber()) => {
  const digits = number.replace(/\D/g, '');
  if (/^91\d{10}$/.test(digits)) return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  return `+${digits}`;
};

const whatsappLink = (message: string) => {
  const reference = getCampaignReference();
  const text = reference ? `${message}\n\n(Ref: ${reference})` : message;
  return `https://wa.me/${getWhatsAppNumber()}?text=${encodeURIComponent(text)}`;
};

export const getGeneralWhatsAppLink = () =>
  whatsappLink('Hi Luvia, I would like to know more about your crochet catalogue.');

export const getBulkOrderWhatsAppLink = () => whatsappLink(bulkOrders.message);
export const getHomepageCustomisationWhatsAppLink = () => whatsappLink(storeContent.customisation.message);

export const getInternationalQuoteWhatsAppLink = (message: string) => whatsappLink(message);

export const getCustomerStoryWhatsAppLink = () =>
  whatsappLink("Hi Luvia! I'd love to share my experience with my order.\n\nMy name and city: \nProduct: \nMy experience: \n\nI'll attach a photo if I'm happy for it to be featured.");

export const getCollaborationWhatsAppLink = () =>
  whatsappLink("Hi Luvia! I'd like to explore working with you as a maker, content creator or partner.\n\nMy name / brand: \nInterested in: \nAbout my work: \nPhotos or portfolio link: ");

export const getProductWhatsAppLink = (product: Product, variant?: ProductVariant) => {
  const url = new URL(toProductPageUrl(product));
  if (variant) url.searchParams.set('variant', toPublicVariantSlug(variant));
  return whatsappLink(
    `Hi Luvia, I'm interested in ${product.name}${
      variant?.name.trim()
        ? ` — ${variant.name.trim()}`
        : ''
    }.\n\n${url.href}`,
  );
};

export const getCartWhatsAppLink = (cart: Cart, paymentHelp = false) =>
  whatsappLink(paymentHelp
    ? `${buildWhatsAppCartMessage(cart)}\n\nCart reference: ${cart.reference}\nPlease check any earlier payment before arranging another payment or confirming the order.`
    : buildWhatsAppCartMessage(cart));

export const getConfirmedOrderWhatsAppLink = (cart: Cart, orderReference: string) => {
  const items = cart.items.map(item =>
    `• ${item.productName}${item.variantName ? ` — ${item.variantName}` : ''} × ${item.quantity}`,
  );
  const message = [
    '*Online order paid — Luvia Creations*',
    `Order reference: ${orderReference}`,
    'Payment status: Verified',
    '',
    'Items:',
    ...items,
    '',
    'Please check the order confirmation email for the paid amount and delivery details. Kindly confirm receipt.',
  ].join('\n');
  return whatsappLink(message);
};

export const getCheckoutSupportWhatsAppLink = (cart?: Cart, orderReference?: string) =>
  whatsappLink(cart ? [
    'Hi Luvia, I need help with payment and confirming my order.',
    `Cart reference: ${cart.reference}`,
    ...(orderReference ? [`Checkout reference: ${orderReference}`] : []),
    ...cart.items.map(item => `${item.productName}${item.variantName ? ` — ${item.variantName}` : ''} × ${item.quantity}`),
    'Please check the payment status before arranging another payment.',
  ].join('\n') : 'Hi Luvia, I need help with online checkout.');

export const getCustomisationWhatsAppLink = (product: Product, variant?: ProductVariant) => {
  const url = new URL(toProductPageUrl(product));
  if (variant) url.searchParams.set('variant', toPublicVariantSlug(variant));
  return whatsappLink(
    `Hi Luvia, can I request a different colour or customisation for ${product.name}${
      variant?.name.trim() ? ` — ${variant.name.trim()}` : ''
    }?\n\nMy preferred colour or change: \n\nPlease confirm what is possible, the price and dispatch estimate before I order.\n\n${url.href}`,
  );
};
