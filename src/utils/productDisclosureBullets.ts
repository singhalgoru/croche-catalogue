export interface ProductDisclosureBullet {
  text: string;
  link?: { label: string; href: string };
}

export const getProductDeliveryBullets = (quoteUrl?: string): ProductDisclosureBullet[] => [
  {
    text: 'India orders dispatch within 5 days of receipt, or earlier. Dispatch means courier handoff; delivery time after dispatch depends on the destination.',
  },
  {
    text: 'Shipping is free when the items subtotal after coupon discounts is at least ₹500. Below ₹500, the saved courier estimate rounded up to the next ₹10 applies, or ₹100 if no current estimate is available. Review the charge at checkout.',
  },
  {
    text: 'For international orders, share your destination country, postal code, product links and quantity. Availability, payment, shipping, tracking and estimated timelines are confirmed before payment; India shipping offers do not apply.',
    link: quoteUrl ? { label: 'Request an international quote', href: quoteUrl } : undefined,
  },
  {
    text: 'Import duties, taxes and clearance charges may apply. The quote explains who pays. Customs can delay delivery, so dates are estimates, not guarantees.',
  },
  {
    text: 'International cancellation, return and refund terms, including return-shipping costs, are explained before payment. Contact Luvia before sending a return.',
  },
  {
    text: 'Returns are accepted for defective, damaged or incorrect items, not change of mind. Customised items remain eligible for remedies if defective, damaged or incorrectly fulfilled.',
  },
];

export const productOrderingBullets = [
  'Choose your items, save your delivery address, review your coupon, shipping and total, then pay securely online.',
  'Your online order is confirmed after payment verification. Adding items to a cart or sending a WhatsApp message does not take payment or confirm an order.',
  'Prices are in Indian rupees. Shipping charges, if applicable, are shown before payment. Review the selected variant, quantity, availability and final total, including shipping, before paying.',
  'Use WhatsApp for help, customisation or assisted ordering. If online checkout is unavailable, contact Luvia to confirm availability, the total and payment instructions.',
  'Never share your card PIN, OTP or passwords in a message.',
];
