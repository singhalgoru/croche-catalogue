import { describe, expect, it } from 'vitest';
import { DEFAULT_BULK_RULES, evaluateBulkPricing, type BulkCost } from './bulkPricing';

const costs: BulkCost[] = [
  { name: 'Production', amount: 400, basis: 'unit', allocation: 'variable' },
  { name: 'Packaging', amount: 10, basis: 'unit', allocation: 'variable' },
  { name: 'Shipping', amount: 2000, basis: 'order', allocation: 'variable' },
  { name: 'Overheads', amount: 30, basis: 'unit', allocation: 'overhead' },
];

describe('bulk pricing', () => {
  it('calculates contribution, fully loaded margin and minimum good price on ex-GST sales', () => {
    const result = evaluateBulkPricing(100, 700, true, 5, costs, DEFAULT_BULK_RULES, null)!;
    expect(result.revenue).toBeCloseTo(70000 / 1.05);
    expect(result.contribution).toBeCloseTo(23666.6667);
    expect(result.profit).toBeCloseTo(20666.6667);
    expect(result.margin).toBeCloseTo(31);
    expect(result.goodPrice).toBe(602);
    expect(result.acceptablePrice).toBe(532);
    expect(evaluateBulkPricing(100, result.acceptablePrice!, true, 5, costs, DEFAULT_BULK_RULES, null)?.verdict).not.toBe('REJECT');
    expect(evaluateBulkPricing(100, result.acceptablePrice! - 1, true, 5, costs, DEFAULT_BULK_RULES, null)?.verdict).toBe('REJECT');
    expect(evaluateBulkPricing(100, result.goodPrice!, true, 5, costs, DEFAULT_BULK_RULES, null)?.verdict).toBe('GOOD');
    expect(evaluateBulkPricing(100, result.goodPrice! - 1, true, 5, costs, DEFAULT_BULK_RULES, null)?.verdict).not.toBe('GOOD');
  });

  it('includes percentage heads, retail gap and minimum order profit in the suggested price', () => {
    const allCosts: BulkCost[] = [...costs,
      { name: 'Gateway including fee GST', amount: 2.95, basis: 'grossPercent', allocation: 'variable' },
      { name: 'Marketing', amount: 3, basis: 'netPercent', allocation: 'variable' },
    ];
    const result = evaluateBulkPricing(100, 700, true, 5, allCosts, DEFAULT_BULK_RULES, 45)!;
    expect(result.amounts[4]).toBeCloseTo(2065);
    expect(result.amounts[5]).toBeCloseTo(2000);
    expect(result.verdict).toBe('NEGOTIATE');
    expect(result.goodPrice).not.toBeNull();
    expect(evaluateBulkPricing(100, result.goodPrice!, true, 5, allCosts, DEFAULT_BULK_RULES, 45)?.verdict).toBe('GOOD');
    expect(evaluateBulkPricing(100, result.goodPrice! - 1, true, 5, allCosts, DEFAULT_BULK_RULES, 45)?.verdict).not.toBe('GOOD');
    const smallOrder = evaluateBulkPricing(1, 1000, false, 0, [], DEFAULT_BULK_RULES, null)!;
    expect(smallOrder.goodPrice).toBe(2000);
  });

  it('handles impossible targets, zero cost and invalid inputs without false results', () => {
    const excessive: BulkCost[] = [{ name: 'Fee', amount: 100, basis: 'netPercent', allocation: 'variable' }];
    expect(evaluateBulkPricing(1, 100, false, 0, excessive, DEFAULT_BULK_RULES, null)?.goodPrice).toBeNull();
    const fullOverhead: BulkCost[] = [{ name: 'Overhead', amount: 100, basis: 'netPercent', allocation: 'overhead' }];
    expect(evaluateBulkPricing(1, 100, false, 0, fullOverhead, DEFAULT_BULK_RULES, null)?.loadedFloor).toBe(1);
    const noThresholds = { ...DEFAULT_BULK_RULES, goodContribution: 0, acceptableContribution: 0, minimumMargin: 0, minimumProfit: 0 };
    const breakEven: BulkCost[] = [{ name: 'Cost', amount: 100, basis: 'unit', allocation: 'variable' }];
    expect(evaluateBulkPricing(1, 100, false, 0, breakEven, noThresholds, null)?.goodPrice).toBe(101);
    expect(evaluateBulkPricing(0, 100, false, 0, costs, DEFAULT_BULK_RULES, null)).toBeNull();
    expect(evaluateBulkPricing(1.5, 100, false, 0, costs, DEFAULT_BULK_RULES, null)).toBeNull();
    expect(evaluateBulkPricing(1, 100, false, 0, [{ ...costs[0], amount: NaN }], DEFAULT_BULK_RULES, null)).toBeNull();
    expect(evaluateBulkPricing(1, 100, false, 0, [], { ...DEFAULT_BULK_RULES, acceptableContribution: 30 }, null)).toBeNull();
  });
});
