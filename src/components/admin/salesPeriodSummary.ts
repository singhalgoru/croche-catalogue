import { EXPENSE_CATEGORIES, type BusinessExpense } from '../../services/businessExpenses';
import type { SellerSale } from '../../services/sellerSales';
import { summarizeSellerSales } from './sellerSalesSummary';
import { localDate } from '../../utils/date';

export const CALENDAR_QUARTERS = [
  { label: 'Q1 · Jan–Mar', startMonth: 1, endMonth: 3 },
  { label: 'Q2 · Apr–Jun', startMonth: 4, endMonth: 6 },
  { label: 'Q3 · Jul–Sep', startMonth: 7, endMonth: 9 },
  { label: 'Q4 · Oct–Dec', startMonth: 10, endMonth: 12 },
] as const;

export const isSnapshotYear = (year: string) => /^(?!0000)\d{4}$/.test(year);

export const isFuturePeriod = (year: string, startMonth: number) =>
  `${year}-${String(startMonth).padStart(2, '0')}` > localDate().slice(0, 7);

export function calendarPeriods(year: string) {
  return [
    { label: `Year ${year} · Jan–Dec`, startMonth: 1, endMonth: 12 },
    ...CALENDAR_QUARTERS.map(quarter => ({ ...quarter, label: `${quarter.label} ${year}` })),
  ];
}

export function previousCalendarPeriod(year: string, index: number) {
  const previousYear = String(Number(year) - 1).padStart(4, '0');
  if ((index === 0 || index === 1) && Number(year) <= 1) return null;
  if (index === 0) return { year: previousYear, startMonth: 1, endMonth: 12, label: `year ${previousYear}` };
  const previousQuarter = CALENDAR_QUARTERS[index === 1 ? 3 : index - 2];
  const comparisonYear = index === 1 ? previousYear : year;
  return { year: comparisonYear, startMonth: previousQuarter.startMonth, endMonth: previousQuarter.endMonth,
    label: `${previousQuarter.label.split(' · ')[0]} ${comparisonYear}` };
}

export function summarizeSalesPeriod(
  sales: SellerSale[],
  expenses: BusinessExpense[],
  year: string,
  startMonth = 1,
  endMonth = 12,
) {
  const inPeriod = (date: string) => {
    const month = Number(date.slice(5, 7));
    return date.startsWith(`${year}-`) && month >= startMonth && month <= endMonth;
  };
  const periodSales = sales.filter(sale => inPeriod(sale.saleDate));
  const summary = summarizeSellerSales(periodSales);
  const saleCosts = periodSales.reduce((totals, sale) => ({
    materialCost: totals.materialCost + sale.materialCost * sale.quantity,
    labourCost: totals.labourCost + sale.labourCost * sale.quantity,
    packagingCost: totals.packagingCost + (sale.order
      ? sale.order.packagingCost * sale.unitPrice * sale.quantity / sale.order.itemRevenue
      : sale.packagingCost * sale.quantity),
    shippingCost: totals.shippingCost + (sale.order
      ? sale.order.shippingCost * sale.unitPrice * sale.quantity / sale.order.itemRevenue
      : sale.shippingCost),
  }), { materialCost: 0, labourCost: 0, packagingCost: 0, shippingCost: 0 });
  const periodExpenses = expenses.filter(expense => inPeriod(expense.expenseDate));
  const overheads = periodExpenses.reduce((total, expense) => total + expense.amount, 0);
  const expensesByCategory = EXPENSE_CATEGORIES.map(category => ({
    category,
    amount: periodExpenses.filter(expense => expense.category === category)
      .reduce((total, expense) => total + expense.amount, 0),
  }));
  const profitAfterOverheads = summary.profit - overheads;
  return {
    ...summary,
    ...saleCosts,
    overheads,
    expensesByCategory,
    profitAfterOverheads,
    marginAfterOverheads: summary.taxableRevenue > 0
      ? profitAfterOverheads / summary.taxableRevenue * 100 : null,
  };
}
