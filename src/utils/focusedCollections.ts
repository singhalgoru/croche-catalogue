import type { Product } from '../types/product';

export const focusedCollections = [
  {
    path: '/collections/crochet-gajra/', parent: 'Hair Accessories', slugPart: 'gajra',
    title: 'Crochet Gajra', metaTitle: 'Crochet Gajra for Hair | Luvia',
    intro: 'Explore handmade crochet gajras for buns and festive hairstyles. Compare the floral designs, available colours and listed dimensions before choosing.',
    questions: [
      ['How do I style a crochet gajra?', 'Arrange it around a bun or alongside a braid and secure it with suitable hair pins. Check the individual design and its attachment before styling.'],
      ['Are colours and sizes the same for every gajra?', 'No. See each product for its available options and dimensions, and contact Luvia if a detail is missing.'],
    ],
  },
  {
    path: '/collections/crochet-scrunchies/', parent: 'Hair Accessories', slugPart: 'scrunchie',
    title: 'Crochet Scrunchies', metaTitle: 'Crochet Scrunchies | Luvia',
    intro: 'Find handmade crochet scrunchies in different colours for everyday ponytails, buns and small gifts. Open a design to check its current options and care.',
    questions: [
      ['Which colours are available?', 'Colours vary by design. Open a scrunchie to see its current options and availability.'],
      ['How should I care for a crochet scrunchie?', 'Follow the care instructions on the individual product page; contact Luvia if no instructions are listed.'],
    ],
  },
  {
    path: '/collections/crochet-keychains/', parent: 'Charms & Keychains', slugPart: 'keychain',
    title: 'Crochet Keychains', metaTitle: 'Crochet Keychains | Luvia',
    intro: 'Browse handmade crochet keychains, from small motifs to playful designs. Check the product details for the attachment and available options.',
    questions: [
      ['Can these be used on bags as well as keys?', 'Uses and attachments vary. Check the description and photos of the individual charm before ordering.'],
      ['Can I request a different colour?', 'Customisation may be possible for some designs. Contact Luvia to confirm the colour, price and timing before ordering.'],
    ],
  },
] as const;

export type FocusedCollection = (typeof focusedCollections)[number];

export function matchesFocusedCollection(product: Pick<Product, 'category' | 'publicSlug' | 'name' | 'cardName'>, collection: FocusedCollection) {
  const searchText = `${product.publicSlug ?? ''} ${product.cardName ?? product.name}`.toLowerCase();
  return product.category === collection.parent && searchText.includes(collection.slugPart);
}
