import type { ProductPricingInputs } from '../types/product';

export const normalizeVariantPricingInputs = (
  inputs?: Partial<ProductPricingInputs> | null,
): Partial<ProductPricingInputs> => {
  const result: Partial<ProductPricingInputs> = {};
  for (const field of ['timeSpent', 'labourRate', 'materialCost', 'shippingCost',
    'packagingCost', 'gstPercent', 'targetMarginPercent'] as const) {
    const value = inputs?.[field]?.trim();
    if (!value) continue;
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount < 0
      || (field === 'labourRate' && amount > 10000)
      || (field === 'gstPercent' && amount > 100)
      || (field === 'targetMarginPercent' && amount >= 100)) {
      throw new Error('Enter valid non-negative variant price discovery values, or leave them blank to inherit.');
    }
    result[field] = value;
  }
  if (result.timeSpent && inputs?.timeUnit) {
    if (inputs.timeUnit !== 'hours' && inputs.timeUnit !== 'minutes') {
      throw new Error('Choose hours or minutes for variant time spent.');
    }
    result.timeUnit = inputs.timeUnit;
  }
  return result;
};

export const resolveVariantPricingInputs = (
  mainInputs: ProductPricingInputs,
  overrides?: Partial<ProductPricingInputs> | null,
): ProductPricingInputs => {
  const result = { ...mainInputs };
  for (const field of ['timeSpent', 'labourRate', 'materialCost', 'shippingCost',
    'packagingCost', 'gstPercent', 'targetMarginPercent'] as const) {
    if (overrides?.[field]?.trim()) result[field] = overrides[field];
  }
  if (overrides?.timeSpent?.trim() && overrides.timeUnit) result.timeUnit = overrides.timeUnit;
  return result;
};
