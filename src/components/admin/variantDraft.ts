import type { ProductPricingInputs } from '../../types/product';
import type { AdminImageAsset } from '../../services/adminImageAssets';

export interface VariantDraft {
  key: string;
  name: string;
  color: string;
  price: string;
  priceDiscoveryInputs?: Partial<ProductPricingInputs>;
  inStock: boolean;
  availableQuantity: number;
  imageFile: File | null;
  imageAsset?: AdminImageAsset | null;
  previewUrl: string | null;
  galleryFiles: Array<File | AdminImageAsset>;
  galleryPreviewUrls: string[];
}

export const createEmptyVariant = (name = ''): VariantDraft => ({
  key: crypto.randomUUID(),
  name,
  color: '#f6c453',
  price: '',
  inStock: true,
  availableQuantity: 1,
  imageFile: null,
  imageAsset: null,
  previewUrl: null,
  galleryFiles: [],
  galleryPreviewUrls: [],
});

export const releaseVariantPreviews = (variants: VariantDraft[]) => {
  for (const variant of variants) {
    if (variant.imageFile && variant.previewUrl) URL.revokeObjectURL(variant.previewUrl);
    variant.galleryFiles.forEach((image, index) => {
      if (image instanceof File) URL.revokeObjectURL(variant.galleryPreviewUrls[index]);
    });
  }
};
