import type { CategorySettings, Product, Subcollection } from '../types/product';

export const subcollectionPath = (collection: Pick<Subcollection, 'slug'>) => `/collections/${collection.slug}/`;

export function subcollectionProducts(collection: Subcollection, parent: string, products: Product[]) {
  return products.filter(product => product.category === parent && collection.productIds.includes(product.id));
}

export function subcollectionTileImages(collection: Subcollection, items: Product[]) {
  if (collection.coverImage) return [collection.coverImage];
  return [...new Set(items.map(product => product.image).filter(Boolean))].slice(0, 4);
}

export function publicSubcollections(category: CategorySettings, products: Product[]) {
  if (category.visible === false) return [];
  return (category.subcollections ?? []).filter(collection =>
    collection.visible && subcollectionProducts(collection, category.name, products).length > 0);
}
