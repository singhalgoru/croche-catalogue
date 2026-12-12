import type { ManagedProduct } from '../../services/products';
import type { ProductPricingInputs } from '../../types/product';
import { resolveVariantPricingInputs } from '../../utils/variantPricing';
import MarginLabel from './MarginLabel';
import PriceDiscoveryPanel from './PriceDiscoveryPanel';
import { calculatePriceAtSellingPrice, type PriceDiscoveryDefaults } from './priceDiscovery';

interface Props {
  product: Pick<ManagedProduct, 'name' | 'category' | 'description' | 'materials' | 'includedItems'>;
  variantName: string;
  mainInputs: ProductPricingInputs;
  overrides?: Partial<ProductPricingInputs> | null;
  defaults: PriceDiscoveryDefaults;
  sellingPrice: string;
  onChange: (inputs: Partial<ProductPricingInputs>) => void;
  onApplyPrice: (price: number) => void;
}

export default function VariantPriceDiscovery({
  product, variantName, mainInputs, overrides, defaults, sellingPrice, onChange, onApplyPrice,
}: Props) {
  const inputs = resolveVariantPricingInputs(mainInputs, overrides);
  const outcome = calculatePriceAtSellingPrice(inputs, defaults, sellingPrice);
  const updateInputs = (next: ProductPricingInputs) => {
    const changes = { ...overrides };
    for (const field of ['timeSpent', 'labourRate', 'materialCost', 'shippingCost',
      'packagingCost', 'gstPercent', 'targetMarginPercent'] as const) {
      if (next[field] !== inputs[field]) {
        if (next[field]?.trim()) changes[field] = next[field];
        else delete changes[field];
      }
    }
    if (next.timeUnit !== inputs.timeUnit) {
      changes.timeSpent = next.timeSpent;
      changes.timeUnit = next.timeUnit;
    } else if (changes.timeSpent?.trim()) {
      changes.timeUnit = inputs.timeUnit;
    } else {
      delete changes.timeUnit;
    }
    onChange(changes);
  };
  return (
    <div className="min-w-0 sm:col-span-2">
      <MarginLabel margin={outcome?.profitMarginPercent ?? null} className="inline-flex flex-wrap text-sm">
        Variant profit margin{outcome?.profitMarginPercent == null ? '' : ` ${outcome.profitMarginPercent.toFixed(1)}%`}
      </MarginLabel>
      <PriceDiscoveryPanel
        product={{ ...product, name: `${product.name} ${variantName}`.trim() }}
        defaults={defaults}
        inputs={inputs}
        onInputsChange={updateInputs}
        onApplyPrice={price => onApplyPrice(price)}
        saveMode="parent"
        heading="Variant price discovery"
        summary={Object.values(overrides ?? {}).some(value => value?.trim())
          ? 'Variant costs customised; blank fields use main product values'
          : 'Using main product costs'}
        intro={<div className="space-y-2 text-xs text-cocoa/60">
          <p>Values are auto-populated from the main product. Clear a field to inherit it.
            Save product changes or publish the draft to store variant values.</p>
          <button type="button" onClick={() => onChange({})}
            className="min-h-11 text-sm font-semibold text-cocoa underline">
            Use main product price discovery values
          </button>
        </div>}
      />
    </div>
  );
}
