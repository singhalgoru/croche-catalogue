export interface ProductFaqSource {
  name: string;
  dimensions?: string | null;
  careInstructions?: string | null;
  variants: { name: string }[];
}

export function getProductFaq(product: ProductFaqSource) {
  const dimensions = product.dimensions?.trim();
  const care = product.careInstructions?.trim();
  const names = product.variants.map(variant => variant.name.trim()).filter(Boolean);
  return [
    {
      question: `What size is ${product.name}?`,
      answer: dimensions || 'Please contact Luvia to confirm the dimensions before ordering.',
    },
    {
      question: `What options are available for ${product.name}?`,
      answer: names.length > 1
        ? `Options listed: ${names.join(', ')}. Check the selected option for current availability.`
        : 'Check the product page for the current option and availability, or contact Luvia for details.',
    },
    {
      question: `How should I care for ${product.name}?`,
      answer: care || 'Please contact Luvia to confirm care instructions before ordering.',
    },
  ];
}
