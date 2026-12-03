import { calculateLabourCost, DEFAULT_PRICE_DISCOVERY_DEFAULTS } from './priceDiscovery';
import type { ManagedProduct } from '../../services/products';
import type { HamperPricing } from '../../services/hamperDrafts';

export const DEFAULT_HAMPER_PRICING: HamperPricing = {
  labourCost: null, materialCost: null, packagingCost: null, shippingCost: 150,
  gstPercent: DEFAULT_PRICE_DISCOVERY_DEFAULTS.gstPercent,
  gatewayFeePercent: DEFAULT_PRICE_DISCOVERY_DEFAULTS.gatewayFeePercent,
  gatewayFeeGstPercent: DEFAULT_PRICE_DISCOVERY_DEFAULTS.gatewayFeeGstPercent,
  marketingPercent: DEFAULT_PRICE_DISCOVERY_DEFAULTS.marketingPercent,
  returnsReservePercent: DEFAULT_PRICE_DISCOVERY_DEFAULTS.returnsReservePercent,
  overheadPercent: DEFAULT_PRICE_DISCOVERY_DEFAULTS.overheadPercent,
};

export function productCosts(lines: { product: ManagedProduct | undefined; quantity: number }[]) {
  let labourCost = 0;
  let materialCost = 0;
  for (const { product, quantity } of lines) {
    const inputs = product?.priceDiscoveryInputs;
    if (!inputs || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) return null;
    const labour = calculateLabourCost(inputs);
    const material = inputs.materialCost.trim() ? Number(inputs.materialCost) : NaN;
    if (labour === null || !Number.isFinite(material) || material < 0) return null;
    labourCost += labour * quantity;
    materialCost += Math.round(material) * quantity;
  }
  return { labourCost, materialCost };
}

export function calculateHamperMargin(total: number, pricing: HamperPricing, costs: ReturnType<typeof productCosts>) {
  const labour = pricing.labourCost ?? costs?.labourCost;
  const material = pricing.materialCost ?? costs?.materialCost;
  if (total <= 0 || !Number.isFinite(total) || labour === undefined || material === undefined || pricing.packagingCost === null) return null;
  const netSales = total / (1 + pricing.gstPercent / 100);
  const gst = total - netSales;
  const gateway = total * pricing.gatewayFeePercent / 100 * (1 + pricing.gatewayFeeGstPercent / 100);
  const allowances = netSales * (pricing.marketingPercent + pricing.returnsReservePercent + pricing.overheadPercent) / 100;
  const cost = labour + material + pricing.packagingCost + pricing.shippingCost + gateway + allowances;
  const profit = netSales - cost;
  return { labour, material, gst, gateway, allowances, cost, profit, margin: profit / netSales * 100 };
}
