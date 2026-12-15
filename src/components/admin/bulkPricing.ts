export type BulkCostBasis = 'unit' | 'order' | 'netPercent' | 'grossPercent';
export type BulkCost = {
  name: string;
  amount: number;
  basis: BulkCostBasis;
  allocation: 'variable' | 'overhead';
};

export type BulkRules = {
  goodContribution: number;
  acceptableContribution: number;
  minimumMargin: number;
  minimumProfit: number;
  maximumRetailGap: number;
};

export const DEFAULT_BULK_RULES: BulkRules = {
  goodContribution: 25, acceptableContribution: 15, minimumMargin: 8,
  minimumProfit: 2000, maximumRetailGap: 15,
};

export function evaluateBulkPricing(
  quantity: number,
  price: number,
  priceIncludesGst: boolean,
  gstPercent: number,
  costs: BulkCost[],
  rules: BulkRules,
  retailMargin: number | null,
) {
  if (!Number.isSafeInteger(quantity) || quantity <= 0 || !Number.isFinite(price) || price <= 0
    || !Number.isFinite(gstPercent) || gstPercent < 0 || gstPercent > 100
    || costs.some(cost => !cost.name.trim() || !Number.isFinite(cost.amount) || cost.amount < 0
      || !['unit', 'order', 'netPercent', 'grossPercent'].includes(cost.basis)
      || !['variable', 'overhead'].includes(cost.allocation))
    || Object.values(rules).some(value => !Number.isFinite(value) || value < 0)
    || rules.goodContribution >= 100 || rules.acceptableContribution > rules.goodContribution
    || rules.minimumMargin >= 100 || rules.maximumRetailGap > 100
    || (retailMargin !== null && !Number.isFinite(retailMargin))) return null;

  const gstFactor = 1 + gstPercent / 100;
  const netUnit = priceIncludesGst ? price / gstFactor : price;
  const revenue = netUnit * quantity;
  const gross = revenue * gstFactor;
  const amounts = costs.map(cost => {
    switch (cost.basis) {
      case 'unit': return cost.amount * quantity;
      case 'order': return cost.amount;
      case 'netPercent': return revenue * cost.amount / 100;
      case 'grossPercent': return gross * cost.amount / 100;
    }
  });
  if (!Number.isFinite(revenue) || revenue <= 0 || !Number.isFinite(gross) || amounts.some(amount => !Number.isFinite(amount))) return null;
  const variable = amounts.reduce((sum, amount, index) => sum + (costs[index].allocation === 'variable' ? amount : 0), 0);
  const overhead = amounts.reduce((sum, amount, index) => sum + (costs[index].allocation === 'overhead' ? amount : 0), 0);
  if (!Number.isFinite(variable) || !Number.isFinite(overhead)) return null;
  const contribution = revenue - variable;
  const profit = contribution - overhead;
  const contributionMargin = contribution / revenue * 100;
  const margin = profit / revenue * 100;
  const gap = retailMargin === null ? null : retailMargin - margin;
  if (!Number.isFinite(contributionMargin) || !Number.isFinite(margin) || (gap !== null && !Number.isFinite(gap))) return null;
  const meets = (value: number, target: number) => value >= target
    || target - value <= Number.EPSILON * 16 * Math.max(1, Math.abs(value), Math.abs(target));
  const reasons: string[] = [];
  if (contribution <= 0) reasons.push('Contribution is not positive.');
  if (!meets(contributionMargin, rules.goodContribution)) reasons.push(`Contribution is below ${rules.goodContribution}%.`);
  if (!meets(margin, rules.minimumMargin)) reasons.push(`Fully loaded margin is below ${rules.minimumMargin}%.`);
  if (!meets(profit, rules.minimumProfit)) reasons.push(`Profit is below ₹${rules.minimumProfit}.`);
  if (gap !== null && !meets(rules.maximumRetailGap, gap)) reasons.push(`Margin is more than ${rules.maximumRetailGap} points below retail.`);
  const verdict = reasons.length === 0 ? 'GOOD'
    : contribution > 0 && meets(contributionMargin, rules.acceptableContribution) && profit >= 0 ? 'NEGOTIATE' : 'REJECT';

  // Every head is linear in revenue, so solve each threshold directly for ex-GST revenue.
  const fixed = (allocation?: BulkCost['allocation']) => costs.reduce((sum, cost) => {
    if (allocation && cost.allocation !== allocation) return sum;
    return sum + (cost.basis === 'unit' ? cost.amount * quantity : cost.basis === 'order' ? cost.amount : 0);
  }, 0);
  const rate = (allocation?: BulkCost['allocation']) => costs.reduce((sum, cost) => {
    if (allocation && cost.allocation !== allocation) return sum;
    return sum + (cost.basis === 'netPercent' ? cost.amount / 100
      : cost.basis === 'grossPercent' ? cost.amount * gstFactor / 100 : 0);
  }, 0);
  const floor = (numerator: number, denominator: number) => {
    if (denominator === 0 && numerator === 0) return 1;
    if (denominator <= 0) return null;
    const netPrice = numerator / denominator / quantity;
    const result = Math.max(1, Math.ceil(netPrice * (priceIncludesGst ? gstFactor : 1) - 1e-9));
    return Number.isSafeInteger(result) ? result : null;
  };
  const contributionFloor = floor(fixed('variable'), 1 - rate('variable'));
  const loadedFloor = floor(fixed(), 1 - rate());
  const goodFloors = [
    floor(fixed('variable'), 1 - rate('variable') - rules.goodContribution / 100),
    floor(fixed(), 1 - rate() - rules.minimumMargin / 100),
    floor(fixed() + rules.minimumProfit, 1 - rate()),
    ...(retailMargin === null ? [] : [floor(fixed(), 1 - rate() - (retailMargin - rules.maximumRetailGap) / 100)]),
  ];
  const contributionDenominator = 1 - rate('variable');
  const strictContributionPrice = contributionDenominator > 0
    ? Math.max(1, Math.floor(fixed('variable') / contributionDenominator / quantity * (priceIncludesGst ? gstFactor : 1)) + 1)
    : null;
  const strictFloor = strictContributionPrice !== null && Number.isSafeInteger(strictContributionPrice) ? strictContributionPrice : null;
  const acceptableFloors = [
    floor(fixed('variable'), 1 - rate('variable') - rules.acceptableContribution / 100),
    loadedFloor,
    strictFloor,
  ];
  const acceptablePrice = acceptableFloors.every(value => value !== null) ? Math.max(...acceptableFloors.filter(value => value !== null)) : null;
  goodFloors.push(strictFloor);
  const goodPrice = goodFloors.every(value => value !== null) ? Math.max(...goodFloors.filter(value => value !== null)) : null;
  return {
    revenue, gross, amounts, variable, overhead, contribution, profit,
    contributionMargin, margin, gap, verdict, reasons,
    contributionFloor, loadedFloor, acceptablePrice, goodPrice,
  };
}
