export type Category = string;
export type CatalogueFilter = Category | 'All' | 'New';

export interface CategoryHotspot {
  productId: string;
  variantId?: string;
  x: number;
  y: number;
}

export interface Subcollection {
  id: string;
  slug: string;
  title: string;
  description: string;
  visible: boolean;
  productIds: string[];
  metaTitle: string;
  questions: [string, string][];
  coverImage: string;
}

export interface CategorySettings {
  name: Category;
  priority: number;
  isSeasonal?: boolean;
  visible?: boolean;
  productIds?: string[];
  overview?: string;
  shortDescription?: string | null;
  featuredTicker?: boolean;
  coverImage?: string;
  imageHotspots?: CategoryHotspot[];
  subcollections?: Subcollection[];
}

export interface ProductVariantImage {
  id: string;
  image: string;
  imagePath: string;
}

export interface ProductVariant {
  id: string;
  publicSlug?: string;
  name: string;
  color: string;
  /** Optional price override in whole rupees. Falls back to the product price. */
  price: number | null;
  regularPrice?: number | null;
  /** Private optional cost overrides. Blank fields inherit the main product inputs. */
  priceDiscoveryInputs?: Partial<ProductPricingInputs> | null;
  inStock: boolean;
  availableQuantity: number;
  image: string;
  imagePath: string;
  /** Additional angle photos (e.g. top view, side view) shown alongside the main image. */
  gallery: ProductVariantImage[];
}

export interface ProductDetails {
  cardName?: string;
  seoHeading?: string;
  seoTitle?: string;
  seoDescription?: string;
  materials?: string;
  dimensions?: string;
  includedItems?: string;
  careInstructions?: string;
  customFaq?: ProductQuestion[];
}

export interface ProductQuestion {
  question: string;
  answer: string;
}

export interface ProductPricingInputs {
  timeSpent: string;
  timeUnit: 'hours' | 'minutes';
  labourRate?: string;
  materialCost: string;
  shippingCost: string;
  packagingCost: string;
  gstPercent: string;
  targetMarginPercent: string;
}

export interface MakingVideo {
  title?: string;
  videoUrl: string;
  posterUrl: string;
  durationSeconds: number;
  width: number;
  height: number;
}

export interface Product extends ProductDetails {
  googleProductCategory?: string;
  makingVideo?: MakingVideo;
  id: string;
  publicSlug?: string;
  sku?: string;
  /** Shared display order used in the full catalogue and category filters. */
  sortOrder?: number;
  name: string;
  category: Category;
  /** Price in whole rupees. `null` when no price has been set yet. */
  price: number | null;
  regularPrice?: number | null;
  discountPercent?: number;
  /** Minimum number of pieces customers must order; defaults to one. */
  minimumOrderQuantity?: number;
  /** Last profit margin calculated when the admin applied a price recommendation. */
  profitMarginPercent?: number | null;
  /** GST rate used for the saved price and profit-margin estimate. */
  gstPercent?: number | null;
  /** Controls whether the price is shown to customers in the catalogue. */
  showPrice?: boolean;
  description: string;
  featured?: boolean;
  publishedAt?: string | null;
  color: string;
  inStock: boolean;
  image: string;
  variants: ProductVariant[];
}
