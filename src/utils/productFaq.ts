export interface ProductFaqSource {
  name: string;
  cardName?: string | null;
  dimensions?: string | null;
  careInstructions?: string | null;
  customFaq?: { question: string; answer: string }[];
  variants: { name: string }[];
}

export function getProductFaq(product: ProductFaqSource) {
  if (product.customFaq?.length) return product.customFaq;
  const dimensions = product.dimensions?.trim();
  const care = product.careInstructions?.trim();
  const names = product.variants.map(variant => variant.name.trim()).filter(Boolean);
  const name = product.cardName?.trim() || product.name;
  return [
    ...(dimensions ? [{
      question: `What size is ${name}?`,
      answer: dimensions,
    }] : []),
    ...(names.length > 1 ? [{
      question: `What options are available for ${name}?`,
      answer: `Options listed: ${names.join(', ')}. Check the selected option for current availability.`,
    }] : []),
    ...(care ? [{
      question: `How should I care for ${name}?`,
      answer: care,
    }] : []),
  ];
}
