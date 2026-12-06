import type { Product } from '../types/product';

export const productCollections: { path: string; title: string; metaTitle?: string; description: string; intro: string; metaDescription: string; empty: string }[];
export function getBestsellerProducts(products: Product[], ids: string[]): Product[];
export function getFeaturedProducts(products: Product[]): Product[];
export function getLatestProduct(products: Product[], now?: number): Product | undefined;
export function getSpotlightProduct(products: Product[], productId: string | null, now?: number): Product | undefined;
