import { useState, type ChangeEvent } from 'react';
import ImageGenerationPanel from './ImageGenerationPanel';
import ImageFilePicker from './ImageFilePicker';
import ImageAssetPicker from './ImageAssetPicker';
import VariantNameSuggestButton from './VariantNameSuggestButton';
import { suggestVariantColor } from './variantColor';
import { createEmptyVariant, type VariantDraft } from './variantDraft';
import { MAX_PRODUCT_IMAGE_SOURCE_SIZE, PRODUCT_IMAGE_SOURCE_LIMIT_MB } from '../../utils/imageUploadLimits';
import VariantPriceDiscovery from './VariantPriceDiscovery';
import { createDefaultPriceInputs, DEFAULT_PRICE_DISCOVERY_DEFAULTS } from './priceDiscovery';
import type { ProductDraft } from './productDraftStore';

interface Props {
  variants: VariantDraft[];
  onChange: (variants: VariantDraft[]) => void;
  disabled?: boolean;
  productName?: string;
  product?: ProductDraft;
}

const MAX_IMAGE_SIZE = MAX_PRODUCT_IMAGE_SOURCE_SIZE;
const MAX_GALLERY_IMAGES = 6;

const moveItem = <T,>(items: T[], fromIndex: number, toIndex: number) => {
  if (toIndex < 0 || toIndex >= items.length) return items;
  const next = [...items];
  const [item] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, item);
  return next;
};

export default function VariantDraftFields({
  variants,
  onChange,
  disabled = false,
  productName,
  product,
}: Props) {
  const [activeGalleryEditor, setActiveGalleryEditor] = useState<{
    variantKey: string;
    index: number;
  } | null>(null);
  const [galleryMessage, setGalleryMessage] = useState<{ variantKey: string; error: boolean; text: string } | null>(null);
  const [assetPickerKey, setAssetPickerKey] = useState<string | null>(null);
  const [galleryAssetPickerKey, setGalleryAssetPickerKey] = useState<string | null>(null);

  const updateVariant = (key: string, changes: Partial<VariantDraft>) => {
    onChange(
      variants.map((variant) => (variant.key === key ? { ...variant, ...changes } : variant)),
    );
  };

  const selectImage = (
    event: ChangeEvent<HTMLInputElement>,
    variant: VariantDraft,
  ) => {
    const file = event.target.files?.[0] ?? null;
    if (file && !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      event.target.setCustomValidity('Please choose a JPG, PNG, or WebP image.');
      event.target.reportValidity();
      event.target.value = '';
      return;
    }
    if (file && file.size > MAX_IMAGE_SIZE) {
      event.target.setCustomValidity('Please choose an image no larger than 20 MB.');
      event.target.reportValidity();
      event.target.value = '';
      return;
    }
    event.target.setCustomValidity('');
    if (variant.imageFile && variant.previewUrl) URL.revokeObjectURL(variant.previewUrl);
    updateVariant(variant.key, {
      imageFile: file,
      imageAsset: null,
      previewUrl: file ? URL.createObjectURL(file) : null,
    });
  };

  const addGalleryImages = (event: ChangeEvent<HTMLInputElement>, variant: VariantDraft) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = '';
    if (files.length === 0) return;
    if (files.some(file => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size || file.size > MAX_IMAGE_SIZE)) {
      setGalleryMessage({ variantKey: variant.key, error: true, text: 'Choose non-empty JPG, PNG or WebP images no larger than 20 MB each.' });
      return;
    }
    const remainingSlots = MAX_GALLERY_IMAGES - variant.galleryFiles.length;
    if (files.length > remainingSlots) {
      setGalleryMessage({ variantKey: variant.key, error: true, text: `Only ${remainingSlots} more angle photo${remainingSlots === 1 ? '' : 's'} can be added. Select fewer files.` });
      return;
    }
    setGalleryMessage({ variantKey: variant.key, error: false, text: `${files.length} angle photo${files.length === 1 ? '' : 's'} selected. Save the draft or publish the product to upload.` });

    updateVariant(variant.key, {
      galleryFiles: [...variant.galleryFiles, ...files],
      galleryPreviewUrls: [
        ...variant.galleryPreviewUrls,
        ...files.map((file) => URL.createObjectURL(file)),
      ],
    });
  };

  const removeGalleryImage = (variant: VariantDraft, index: number) => {
    if (variant.galleryFiles[index] instanceof File) URL.revokeObjectURL(variant.galleryPreviewUrls[index]);
    setGalleryMessage(null);
    setActiveGalleryEditor((current) =>
      current?.variantKey !== variant.key ? current
        : current.index === index ? null : current.index > index ? { ...current, index: current.index - 1 } : current,
    );
    updateVariant(variant.key, {
      galleryFiles: variant.galleryFiles.filter((_, i) => i !== index),
      galleryPreviewUrls: variant.galleryPreviewUrls.filter((_, i) => i !== index),
    });
  };

  const replaceGalleryImage = (variant: VariantDraft, index: number, file: File) => {
    if (variant.galleryFiles[index] instanceof File) URL.revokeObjectURL(variant.galleryPreviewUrls[index]);
    updateVariant(variant.key, {
      galleryFiles: variant.galleryFiles.map((currentFile, i) => (i === index ? file : currentFile)),
      galleryPreviewUrls: variant.galleryPreviewUrls.map((url, i) =>
        i === index ? URL.createObjectURL(file) : url,
      ),
    });
  };

  const moveVariant = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= variants.length) return;
    onChange(moveItem(variants, index, targetIndex));
  };

  const moveGalleryImage = (variant: VariantDraft, index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= variant.galleryFiles.length) return;
    updateVariant(variant.key, {
      galleryFiles: moveItem(variant.galleryFiles, index, targetIndex),
      galleryPreviewUrls: moveItem(variant.galleryPreviewUrls, index, targetIndex),
    });
    setActiveGalleryEditor((current) => {
      if (current?.variantKey !== variant.key) return current;
      if (current.index === index) return { ...current, index: targetIndex };
      if (current.index === targetIndex) return { ...current, index };
      return current;
    });
  };

  const removeVariant = (variant: VariantDraft) => {
    if (variant.imageFile && variant.previewUrl) URL.revokeObjectURL(variant.previewUrl);
    variant.galleryFiles.forEach((image, index) => {
      if (image instanceof File) URL.revokeObjectURL(variant.galleryPreviewUrls[index]);
    });
    onChange(variants.filter((item) => item.key !== variant.key));
  };

  return (
    <div className="space-y-4">
      {variants.map((variant, index) => (
        <fieldset
          key={variant.key}
          className="min-w-0 rounded-2xl border border-mustard/40 bg-cream/50 p-4"
        >
          <div className="flex items-center justify-between gap-3">
            <legend className="font-heading font-bold text-cocoa">
              {index === 0 ? 'Main variant' : `Variant ${index + 1}`}
            </legend>
            <div className="flex items-center gap-3">
              {variants.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => moveVariant(index, -1)}
                    disabled={disabled || index === 0}
                    className="text-sm font-semibold text-cocoa underline disabled:opacity-35"
                  >
                    Up
                  </button>
                  <button
                    type="button"
                    onClick={() => moveVariant(index, 1)}
                    disabled={disabled || index === variants.length - 1}
                    className="text-sm font-semibold text-cocoa underline disabled:opacity-35"
                  >
                    Down
                  </button>
                </>
              )}
              {variants.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeVariant(variant)}
                  disabled={disabled}
                  className="text-sm font-semibold text-red-700 underline disabled:opacity-50"
                >
                  Remove
                </button>
              )}
            </div>
          </div>

          <div className="mt-3 grid min-w-0 gap-4 sm:grid-cols-[7rem_minmax(0,1fr)]">
            <div className="min-w-0">
              {variant.previewUrl ? (
                <img
                  src={variant.previewUrl}
                  alt=""
                  className="aspect-square w-full rounded-xl bg-white object-cover"
                />
              ) : (
                <div className="flex aspect-square items-center justify-center rounded-xl bg-cream-dark px-2 text-center text-xs text-cocoa/50">
                  Add photo
                </div>
              )}
            </div>

            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
              <label className="block min-w-0 text-sm font-semibold text-cocoa">
                Variant name <RequiredMark />
                <input
                  value={variant.name}
                  onChange={(event) => {
                    const name = event.target.value;
                    const suggestedColor = suggestVariantColor(name);
                    updateVariant(variant.key, {
                      name,
                      ...(suggestedColor ? { color: suggestedColor } : {}),
                    });
                  }}
                  required
                  maxLength={60}
                  placeholder="e.g. Lavender"
                  disabled={disabled}
                  className="mt-1 w-full rounded-xl border border-mustard/60 px-3 py-2"
                />
              </label>
              <VariantNameSuggestButton
                getImageFile={() => variant.imageFile}
                productName={productName}
                existingVariantNames={variants
                  .filter((item) => item.key !== variant.key)
                  .map((item) => item.name)}
                onSuggest={({ name, color }) => updateVariant(variant.key, { name, color })}
                disabled={disabled}
              />
              </div>
              <div>
              <ImageFilePicker key={variant.imageAsset?.id ?? 'file'} maxSizeMB={PRODUCT_IMAGE_SOURCE_LIMIT_MB}
                label="Variant image"
                file={variant.imageFile}
                onChange={(event) => selectImage(event, variant)}
                required={!variant.imageFile && !variant.imageAsset}
                showRequiredMark
                disabled={disabled}
              />
              {variant.imageAsset && <p className="mt-1 break-all text-xs text-cocoa/75">Library: {variant.imageAsset.filename}</p>}
              <button type="button" disabled={disabled} onClick={() => setAssetPickerKey(variant.key)}
                className="mt-2 min-h-11 w-full rounded-xl border-2 border-cocoa/60 bg-mustard/20 px-4 py-2 text-sm font-semibold text-cocoa hover:bg-mustard/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa disabled:opacity-50">
                Choose from asset library
              </button>
              {assetPickerKey === variant.key && <ImageAssetPicker maxSelection={1}
                onClose={() => setAssetPickerKey(null)}
                onSelect={([asset]) => {
                  if (!asset) return;
                  if (variant.imageFile && variant.previewUrl) URL.revokeObjectURL(variant.previewUrl);
                  updateVariant(variant.key, { imageFile: null, imageAsset: asset, previewUrl: asset.image_url });
                  setAssetPickerKey(null);
                }} />}
              </div>
              <label className="min-w-0 text-sm font-semibold text-cocoa">
                Colour <RequiredMark />
                <div className="mt-1 flex gap-2">
                  <input
                    value={variant.color}
                    onChange={(event) => updateVariant(variant.key, { color: event.target.value })}
                    required
                    pattern="#[0-9a-fA-F]{6}"
                    disabled={disabled}
                    className="min-w-0 flex-1 rounded-xl border border-mustard/60 px-3 py-2"
                  />
                  <input
                    type="color"
                    value={variant.color}
                    onChange={(event) => updateVariant(variant.key, { color: event.target.value })}
                    aria-label={`Choose colour for variant ${index + 1}`}
                    disabled={disabled}
                    className="h-10 w-12 rounded-lg border border-mustard/60 bg-white p-1"
                  />
                </div>
              </label>
              <label className="min-w-0 text-sm font-semibold text-cocoa">
                Variant price (₹)
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  step="1"
                  value={variant.price}
                  onChange={(event) => updateVariant(variant.key, { price: event.target.value })}
                  placeholder="Use product price"
                  disabled={disabled}
                  className="mt-1 w-full rounded-xl border border-mustard/60 px-3 py-2"
                />
                <span className="mt-1 block text-xs font-normal text-cocoa/55">
                  Leave blank to use the product price.
                </span>
              </label>
              <label className="min-w-0 text-sm font-semibold text-cocoa">
                Stock status
                <select
                  value={variant.inStock ? 'in-stock' : 'out-of-stock'}
                  onChange={(event) =>
                    updateVariant(variant.key, {
                      inStock: event.target.value === 'in-stock',
                      ...(event.target.value === 'in-stock' && variant.availableQuantity === 0
                        ? { availableQuantity: 1 }
                        : {}),
                    })
                  }
                  disabled={disabled}
                  className="mt-1 w-full rounded-xl border border-mustard/60 bg-white px-3 py-2"
                >
                  <option value="in-stock">In stock</option>
                  <option value="out-of-stock">Out of stock</option>
                </select>
              </label>
              {product && <VariantPriceDiscovery
                product={product}
                variantName={variant.name}
                mainInputs={product.priceDiscoveryInputs ?? createDefaultPriceInputs()}
                overrides={variant.priceDiscoveryInputs}
                defaults={DEFAULT_PRICE_DISCOVERY_DEFAULTS}
                sellingPrice={variant.price.trim() || product.price}
                onChange={priceDiscoveryInputs => updateVariant(variant.key, { priceDiscoveryInputs })}
                onApplyPrice={price => updateVariant(variant.key, { price: String(price) })}
              />}
              <label className="min-w-0 text-sm font-semibold text-cocoa">
                Available quantity
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={variant.availableQuantity}
                  onChange={(event) => {
                    const availableQuantity = Math.max(0, Math.round(event.target.valueAsNumber || 0));
                    updateVariant(variant.key, {
                      availableQuantity,
                      inStock: availableQuantity > 0 && variant.inStock,
                    });
                  }}
                  disabled={disabled}
                  className="mt-1 w-full rounded-xl border border-mustard/60 px-3 py-2"
                />
              </label>
              {variant.imageFile && (
                <ImageGenerationPanel
                  sourceFile={variant.imageFile}
                  sourceUrl={variant.previewUrl!}
                  disabled={disabled}
                  onUseImage={(file) => {
                    if (variant.previewUrl) URL.revokeObjectURL(variant.previewUrl);
                    updateVariant(variant.key, {
                      imageFile: file,
                      imageAsset: null,
                      previewUrl: URL.createObjectURL(file),
                    });
                  }}
                />
              )}
            </div>
          </div>

          <div className="mt-4 border-t border-mustard/20 pt-3">
            <span className="text-sm font-semibold text-cocoa">
              Additional angles (optional)
            </span>
            <p className="mt-0.5 text-xs text-cocoa/55">
              Add top, side, or back views — up to {MAX_GALLERY_IMAGES} JPG, PNG or WebP photos, 20 MB each.
            </p>
            {galleryMessage?.variantKey === variant.key && (
              <p role={galleryMessage.error ? 'alert' : 'status'} className={`mt-2 text-sm ${galleryMessage.error ? 'text-red-700' : 'text-cocoa'}`}>{galleryMessage.text}</p>
            )}
            {variant.galleryPreviewUrls.length > 0 && (
              <>
                <div className="mt-2 flex flex-wrap gap-2">
                  {variant.galleryPreviewUrls.map((url, galleryIndex) => {
                    const isEditing =
                      activeGalleryEditor?.variantKey === variant.key
                      && activeGalleryEditor.index === galleryIndex;
                    return (
                      <div key={`${url}-${galleryIndex}`} className="relative">
                        <img
                          src={url}
                          alt=""
                          className="h-16 w-16 rounded-lg border border-mustard/40 object-cover"
                        />
                        {variant.galleryFiles[galleryIndex] instanceof File && <button
                          type="button"
                          onClick={() => setActiveGalleryEditor(
                            isEditing ? null : { variantKey: variant.key, index: galleryIndex },
                          )}
                          disabled={disabled}
                          aria-pressed={isEditing}
                          aria-label={`Improve additional photo ${galleryIndex + 1} with AI`}
                          className={`absolute -left-1.5 -top-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold disabled:opacity-50 ${
                            isEditing ? 'bg-cocoa text-cream' : 'bg-mustard text-cocoa'
                          }`}
                        >
                          AI
                        </button>}
                        <button
                          type="button"
                          onClick={() => removeGalleryImage(variant, galleryIndex)}
                          disabled={disabled}
                          aria-label={`Remove additional photo ${galleryIndex + 1}`}
                          className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-cocoa text-xs font-bold text-cream disabled:opacity-50"
                        >
                          ×
                        </button>
                        <div className="absolute bottom-1 right-1 flex gap-0.5">
                          <button
                            type="button"
                            onClick={() => moveGalleryImage(variant, galleryIndex, -1)}
                            disabled={disabled || galleryIndex === 0}
                            title="Move angle photo left"
                            aria-label={`Move additional photo ${galleryIndex + 1} left for variant ${index + 1}`}
                            className="flex h-5 w-5 items-center justify-center rounded-full bg-white/95 text-[11px] font-bold text-cocoa shadow ring-1 ring-mustard/50 disabled:opacity-35"
                          >
                            ‹
                          </button>
                          <button
                            type="button"
                            onClick={() => moveGalleryImage(variant, galleryIndex, 1)}
                            disabled={disabled || galleryIndex === variant.galleryFiles.length - 1}
                            title="Move angle photo right"
                            aria-label={`Move additional photo ${galleryIndex + 1} right for variant ${index + 1}`}
                            className="flex h-5 w-5 items-center justify-center rounded-full bg-white/95 text-[11px] font-bold text-cocoa shadow ring-1 ring-mustard/50 disabled:opacity-35"
                          >
                            ›
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {activeGalleryEditor?.variantKey === variant.key
                  && variant.galleryPreviewUrls[activeGalleryEditor.index] && ((file) => file instanceof File ? (
                    <ImageGenerationPanel
                      sourceFile={file}
                      sourceUrl={variant.galleryPreviewUrls[activeGalleryEditor.index]}
                      disabled={disabled}
                      onUseImage={(file) => replaceGalleryImage(
                        variant,
                        activeGalleryEditor.index,
                        file,
                      )}
                    />
                  ) : null)(variant.galleryFiles[activeGalleryEditor.index])}
              </>
            )}
            {variant.galleryFiles.length < MAX_GALLERY_IMAGES && (
              <>
              <label className="mt-2 flex h-10 w-fit cursor-pointer items-center gap-2 rounded-full border-2 border-dashed border-mustard/70 px-3 text-xs font-semibold text-cocoa hover:border-mustard hover:bg-mustard/10">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={(event) => addGalleryImages(event, variant)}
                  disabled={disabled}
                  aria-label="Add additional angle photos"
                  className="sr-only"
                />
                + Add photos
              </label>
              <button type="button" disabled={disabled} onClick={() => setGalleryAssetPickerKey(variant.key)}
                className="mt-2 min-h-11 rounded-xl border-2 border-cocoa/60 bg-mustard/20 px-4 py-2 text-sm font-semibold text-cocoa hover:bg-mustard/30 disabled:opacity-50">
                Choose angles from asset library
              </button>
              </>
            )}
            {galleryAssetPickerKey === variant.key && <ImageAssetPicker
              maxSelection={MAX_GALLERY_IMAGES - variant.galleryFiles.length}
              onClose={() => setGalleryAssetPickerKey(null)}
              onSelect={assets => {
                const existing = new Set(variant.galleryFiles.flatMap(image => image instanceof File ? [] : [image.image_path]));
                const added = assets.filter(asset => !existing.has(asset.image_path));
                if (added.length) {
                  updateVariant(variant.key, {
                    galleryFiles: [...variant.galleryFiles, ...added],
                    galleryPreviewUrls: [...variant.galleryPreviewUrls, ...added.map(asset => asset.image_url)],
                  });
                }
                setGalleryMessage({ variantKey: variant.key, error: added.length === 0,
                  text: added.length ? `${added.length} library photo${added.length === 1 ? '' : 's'} selected.`
                    : 'Those library photos are already in this gallery.' });
                setGalleryAssetPickerKey(null);
              }} />}
          </div>
        </fieldset>
      ))}

      <button
        type="button"
        onClick={() => onChange([...variants, createEmptyVariant()])}
        disabled={disabled}
        className="w-full rounded-full border-2 border-dashed border-mustard py-2.5 font-semibold text-cocoa hover:bg-mustard/10 disabled:opacity-50"
      >
        + Add another variant
      </button>
    </div>
  );
}
import RequiredMark from './RequiredMark';
