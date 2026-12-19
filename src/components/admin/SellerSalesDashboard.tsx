import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import RequiredMark from './RequiredMark';
import MarginLabel from './MarginLabel';
import {
  createSellerSale,
  createSellerOrder,
  deleteSellerSale,
  fetchSellerSales,
  SALE_CHANNELS,
  updateSellerSale,
  type SaleChannel,
  type SellerSale,
  type SellerSaleInput,
} from '../../services/sellerSales';
import { fetchManagedProducts, type ManagedProduct } from '../../services/products';
import { formatINR } from '../../utils/currency';
import { getVariantPrice } from '../../utils/productPrice';
import { formatDate, localDate } from '../../utils/date';
import DateInput from './DateInput';
import { calculateSaleFinancials, summarizeSellerSales } from './sellerSalesSummary';
import { buildSellerSalesCsv, buildSellerSalesTemplate, parseSellerSalesCsv } from './sellerSalesReport';
import { downloadLedgerCsv } from './financialLedgerCsv';
import BusinessExpensesPanel from './BusinessExpensesPanel';
import { fetchBusinessExpenses, type BusinessExpense } from '../../services/businessExpenses';
import SellerOrderSummary from './SellerOrderSummary';
import { calculateLabourCost, DEFAULT_PRICE_DISCOVERY_DEFAULTS } from './priceDiscovery';

interface Props {
  refreshKey: number;
  onSalesChanged?: () => void;
}

interface SaleDraft {
  productId: string;
  productName: string;
  variantName: string;
  saleDate: string;
  channel: SaleChannel;
  quantity: string;
  unitPrice: string;
  gstPercent: string;
  materialCost: string;
  labourCost: string;
  labourTimeSpent: string;
  labourTimeUnit: 'hours' | 'minutes';
  labourRate: string;
  packagingCost: string;
  shippingCost: string;
  gatewayFeePercent: string;
  gatewayFeeGstPercent: string;
  marketingPercent: string;
  returnsReservePercent: string;
  overheadPercent: string;
  notes: string;
}

const currentMonth = () => localDate().slice(0, 7);

const blankDraft = (): SaleDraft => ({
  productId: '',
  productName: '',
  variantName: '',
  saleDate: localDate(),
  channel: 'offline',
  quantity: '1',
  unitPrice: '',
  gstPercent: '5',
  materialCost: '',
  labourCost: '',
  labourTimeSpent: '',
  labourTimeUnit: 'hours',
  labourRate: '',
  packagingCost: '',
  shippingCost: '',
  gatewayFeePercent: '0',
  gatewayFeeGstPercent: '18',
  marketingPercent: String(DEFAULT_PRICE_DISCOVERY_DEFAULTS.marketingPercent),
  returnsReservePercent: String(DEFAULT_PRICE_DISCOVERY_DEFAULTS.returnsReservePercent),
  overheadPercent: String(DEFAULT_PRICE_DISCOVERY_DEFAULTS.overheadPercent),
  notes: '',
});

const saleToDraft = (sale: SellerSale): SaleDraft => ({
  productId: sale.productId ?? '',
  productName: sale.productName,
  variantName: sale.variantName,
  saleDate: sale.saleDate,
  channel: sale.channel,
  quantity: String(sale.quantity),
  unitPrice: String(sale.unitPrice),
  gstPercent: String(sale.gstPercent),
  materialCost: String(sale.materialCost),
  labourCost: String(sale.labourCost),
  labourTimeSpent: sale.labourTimeSpent == null ? '' : String(sale.labourTimeSpent),
  labourTimeUnit: sale.labourTimeUnit ?? 'hours',
  labourRate: sale.labourRate == null ? '' : String(sale.labourRate),
  packagingCost: String(sale.packagingCost),
  shippingCost: String(sale.shippingCost),
  gatewayFeePercent: String(sale.gatewayFeePercent),
  gatewayFeeGstPercent: String(sale.gatewayFeeGstPercent),
  marketingPercent: String(sale.marketingPercent ?? 0),
  returnsReservePercent: String(sale.returnsReservePercent ?? 0),
  overheadPercent: String(sale.overheadPercent ?? 0),
  notes: sale.notes,
});

const parseAmount = (value: string, label: string) => {
  const amount = Number(value);
  if (value.trim() === '' || !Number.isFinite(amount) || amount < 0) {
    throw new Error(`${label} must be a non-negative number.`);
  }
  return amount;
};

const toSaleInput = (draft: SaleDraft): SellerSaleInput => {
  const allocation = (value: string, label: string) => {
    const percent = parseAmount(value, label);
    if (percent > 100) throw new Error(`${label} cannot exceed 100%.`);
    return percent;
  };
  const calculatedLabour = draft.labourTimeSpent.trim() ? calculateLabourCost({
    timeSpent: draft.labourTimeSpent, timeUnit: draft.labourTimeUnit, labourRate: draft.labourRate,
  }) : null;
  if (draft.labourTimeSpent.trim() && calculatedLabour === null) {
    throw new Error('Enter valid labour time and an hourly rate from 0 to 10,000.');
  }
  const quantity = Number(draft.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) {
    throw new Error('Quantity must be a whole number between 1 and 100,000.');
  }
  return {
    productId: draft.productId || null,
    productName: draft.productName.trim(),
    variantName: draft.variantName,
    saleDate: draft.saleDate,
    channel: draft.channel,
    quantity,
    unitPrice: parseAmount(draft.unitPrice, 'Selling price'),
    gstPercent: parseAmount(draft.gstPercent, 'GST rate'),
    materialCost: parseAmount(draft.materialCost, 'Material cost per piece'),
    labourCost: parseAmount(draft.labourCost, 'Labour cost per piece'),
    ...(calculatedLabour === null ? {} : {
      labourTimeSpent: Number(draft.labourTimeSpent), labourTimeUnit: draft.labourTimeUnit,
      labourRate: draft.labourRate.trim() ? Number(draft.labourRate) : DEFAULT_PRICE_DISCOVERY_DEFAULTS.labourRate,
    }),
    packagingCost: parseAmount(draft.packagingCost, 'Packaging cost per piece'),
    shippingCost: parseAmount(draft.shippingCost, 'Shipping cost for this sale'),
    gatewayFeePercent: parseAmount(draft.gatewayFeePercent, 'Payment fee rate'),
    gatewayFeeGstPercent: parseAmount(draft.gatewayFeeGstPercent, 'GST on payment fee'),
    marketingPercent: allocation(draft.marketingPercent, 'Marketing allocation'),
    returnsReservePercent: allocation(draft.returnsReservePercent, 'Returns / damage allocation'),
    overheadPercent: allocation(draft.overheadPercent, 'Overhead allocation'),
    notes: draft.notes,
  };
};

const channelLabel = (channel: SaleChannel) => ({
  online: 'Online',
  offline: 'Offline / cash',
  whatsapp: 'WhatsApp / UPI',
  instagram: 'Instagram / social',
  other: 'Other',
})[channel];

const formatMargin = (margin: number | null) =>
  margin === null ? '—' : `${margin.toFixed(1)}%`;

const toWholeRupees = (value: number | string | null | undefined) => {
  if (value === null || value === undefined || value === '') return '';
  const amount = Number(value);
  return Number.isFinite(amount) ? String(Math.round(amount)) : '';
};

export default function SellerSalesDashboard({ refreshKey, onSalesChanged }: Props) {
  const [isExpanded, setIsExpanded] = useState(true);
  const [sales, setSales] = useState<SellerSale[]>([]);
  const [expenses, setExpenses] = useState<BusinessExpense[]>([]);
  const [financialsLoaded, setFinancialsLoaded] = useState(false);
  const [expenseBusy, setExpenseBusy] = useState(false);
  const [products, setProducts] = useState<ManagedProduct[]>([]);
  const [month, setMonth] = useState(currentMonth);
  const [draft, setDraft] = useState<SaleDraft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const reportFileInput = useRef<HTMLInputElement>(null);
  const saleFormRef = useRef<HTMLFormElement>(null);
  const [recordSaleRequest, setRecordSaleRequest] = useState(0);
  const [orderItems,setOrderItems] = useState<SellerSaleInput[]>([]);
  const [orderPackaging,setOrderPackaging] = useState('0');
  const [orderShipping,setOrderShipping] = useState('0');

  const loadDashboard = useCallback(async () => {
    setIsLoading(true);
    setFinancialsLoaded(false);
    try {
      const [loadedSales, loadedProducts, loadedExpenses] = await Promise.all([
        fetchSellerSales(),
        fetchManagedProducts(),
        fetchBusinessExpenses(),
      ]);
      setSales(loadedSales);
      setProducts(loadedProducts);
      setExpenses(loadedExpenses);
      setFinancialsLoaded(true);
      setError(null);
      return true;
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load the sales dashboard.');
      return false;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => void loadDashboard());
  }, [loadDashboard, refreshKey]);

  const monthSales = useMemo(
    () => sales.filter((sale) => sale.saleDate.startsWith(`${month}-`)),
    [month, sales],
  );
  const editingSaleVisible = !isLoading && editingId !== null && monthSales.some((sale) => sale.id === editingId);
  const editingOrderId = sales.find(sale => sale.id === editingId)?.order?.id;
  const editingMultiOrder = Boolean(editingOrderId && sales.filter(sale => sale.order?.id === editingOrderId).length > 1);

  useEffect(() => {
    if (!editingId && !recordSaleRequest) return;
    const form = saleFormRef.current;
    if (!form) return;
    form.scrollIntoView?.({ behavior: 'smooth', block: editingId ? 'nearest' : 'start' });
    form.querySelector<HTMLElement>('select, input')?.focus({ preventScroll: true });
  }, [editingId, recordSaleRequest]);
  const revenueSales = useMemo(() => monthSales.filter(sale => !sale.excludedFromRevenue), [monthSales]);
  const summary = useMemo(() => summarizeSellerSales(revenueSales), [revenueSales]);
  const orderGroups = useMemo(() => {
    const groups = new Map<string,SellerSale[]>();
    for (const sale of monthSales) {
      const key = sale.order?.id ?? sale.id;
      groups.set(key,[...(groups.get(key) ?? []),sale]);
    }
    return [...groups.values()];
  },[monthSales]);
  const monthExpenses = useMemo(
    () => expenses.filter(expense => expense.expenseDate.startsWith(`${month}-`)),
    [expenses, month],
  );
  const overheads = monthExpenses.reduce((total, expense) => total + expense.amount, 0);
  const profitAfterOverheads = summary.profit - overheads;
  const marginAfterOverheads = summary.taxableRevenue > 0
    ? profitAfterOverheads / summary.taxableRevenue * 100 : null;
  const salesByChannel = useMemo(
    () => SALE_CHANNELS.map((channel) => ({
      channel,
      count: revenueSales.filter((sale) => sale.channel === channel).length,
    })),
    [revenueSales],
  );

  const updateDraft = (patch: Partial<SaleDraft>) =>
    setDraft((current) => current ? { ...current, ...patch } : current);

  const updateLabour = (patch: Partial<Pick<SaleDraft, 'labourTimeSpent' | 'labourTimeUnit' | 'labourRate'>>) => {
    setDraft(current => {
      if (!current) return current;
      const next = { ...current, ...patch };
      const cost = calculateLabourCost({ timeSpent: next.labourTimeSpent, timeUnit: next.labourTimeUnit, labourRate: next.labourRate });
      return { ...next, labourCost: cost === null ? '' : String(cost) };
    });
  };

  const selectProduct = (productId: string) => {
    const selectedProduct = products.find((product) => product.id === productId);
    if (!selectedProduct) {
      updateDraft({
        productId: '',
        productName: '',
        variantName: '',
        unitPrice: '',
        gstPercent: '5',
        materialCost: '',
        labourCost: '',
        labourTimeSpent: '', labourTimeUnit: 'hours', labourRate: '',
        packagingCost: '',
        shippingCost: '',
      });
      return;
    }
    const priceInputs = selectedProduct.priceDiscoveryInputs;
    const selectedVariant = selectedProduct.variants[0];
    const labourCost = priceInputs ? calculateLabourCost(priceInputs) : null;
    updateDraft({
      productId: selectedProduct.id,
      productName: selectedProduct.name,
      variantName: selectedVariant?.name ?? '',
      unitPrice: toWholeRupees(selectedVariant
        ? getVariantPrice(selectedProduct, selectedVariant)
        : selectedProduct.price),
      gstPercent: String(
        selectedProduct.gstPercent ?? priceInputs?.gstPercent ?? 5,
      ),
      materialCost: toWholeRupees(priceInputs?.materialCost),
      labourCost: toWholeRupees(labourCost),
      labourTimeSpent: priceInputs?.timeSpent ?? '',
      labourTimeUnit: priceInputs?.timeUnit ?? 'hours',
      labourRate: priceInputs?.labourRate ?? '',
      packagingCost: toWholeRupees(priceInputs?.packagingCost),
      shippingCost: toWholeRupees(priceInputs?.shippingCost),
    });
  };

  const selectVariant = (product: ManagedProduct, variantId: string) => {
    const variant = product.variants.find((item) => item.id === variantId);
    if (!variant) return;
    updateDraft({
      variantName: product.variants.length > 1 ? variant.name : '',
      unitPrice: toWholeRupees(getVariantPrice(product, variant)),
    });
  };

  const saveSale = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const input = editingId || draft.productName.trim() || draft.productId || draft.unitPrice.trim() || !orderItems.length
        ? toSaleInput(editingId ? draft : { ...draft,packagingCost: '0',shippingCost: '0' }) : null;
      if (editingId && input) {
        await updateSellerSale(editingId,input);
      } else {
        await createSellerOrder([...orderItems,...(input ? [input] : [])],
          parseAmount(orderPackaging,'Whole-order packaging'),parseAmount(orderShipping,'Whole-order shipping'));
      }
      setOrderItems([]);
      setDraft(null);
      setEditingId(null);
      onSalesChanged?.();
      try { setSales(await fetchSellerSales()); }
      catch (refreshError) {
        setFinancialsLoaded(false);
        throw new Error(`Sale saved, but refresh failed. Do not record it again; refresh the dashboard. ${refreshError instanceof Error ? refreshError.message : ''}`);
      }
      setMessage(editingId ? 'Sale updated.' : 'Sale recorded.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save this sale.');
    } finally {
      setBusy(false);
    }
  };

  const removeSale = async (sale: SellerSale) => {
    setBusy(true);
    setError(null);
    try {
      await deleteSellerSale(sale.id);
      setSales((current) => current.filter((item) => item.id !== sale.id));
      setDeleteId(null);
      if (editingId === sale.id) {
        setDraft(null);
        setEditingId(null);
      }
      setMessage('Sale deleted.');
      onSalesChanged?.();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Unable to delete this sale.');
    } finally {
      setBusy(false);
    }
  };

  const downloadReport = () => {
    downloadLedgerCsv(`luvia-sales-${month}.csv`, buildSellerSalesCsv(month, monthSales));
  };

  const importReport = async (file: File) => {
    setIsImporting(true);
    setError(null);
    setMessage(null);
    let savedCount = 0;
    try {
      if (!file.name.toLocaleLowerCase().endsWith('.csv')) {
        throw new Error('Upload an Excel-compatible CSV file. Download the monthly report to get the required template.');
      }
      if (file.size > 5 * 1024 * 1024) {
        throw new Error('The sales CSV must be smaller than 5 MB.');
      }
      const parsed = parseSellerSalesCsv(
        await file.text(),
        month,
        new Set(products.map((product) => product.id)),
      );
      for (let index = 0; index < parsed.sales.length; index++) {
        const existing = sales.find(sale => sale.id === parsed.existingIds[index]);
        if (parsed.orderIds[index] && existing?.order?.id !== parsed.orderIds[index]) {
          throw new Error('Order-linked rows must retain their existing record and order IDs. Add new multi-product orders using Record sale.');
        }
        const multiOrder = existing?.order && sales.filter(sale => sale.order?.id === existing.order?.id).length > 1;
        if (existing?.order && (parsed.sales[index].packagingCost !== 0 || parsed.sales[index].shippingCost !== 0
          || (multiOrder && (parsed.sales[index].saleDate !== existing.saleDate || parsed.sales[index].channel !== existing.channel)))) {
          throw new Error('For order-linked rows keep item packaging/shipping at zero and date/channel unchanged. Edit whole-order costs in the dashboard.');
        }
      }
      for (let index = 0; index < parsed.sales.length; index += 1) {
        const saleId = parsed.existingIds[index];
        if (saleId && sales.some((existing) => existing.id === saleId)) {
          await updateSellerSale(saleId, parsed.sales[index]);
        } else {
          await createSellerSale(parsed.sales[index]);
        }
        savedCount += 1;
      }
      await loadDashboard();
      setMessage(`Imported ${savedCount} sale${savedCount === 1 ? '' : 's'} for ${month}. Rows with existing record IDs were updated.`);
    } catch (importError) {
      const reason = importError instanceof Error
        ? importError.message
        : 'Unable to import the sales report.';
      const refreshed = await loadDashboard();
      setError(`${savedCount > 0
        ? `${reason} ${savedCount} earlier row${savedCount === 1 ? ' was' : 's were'} already saved; refresh to verify.`
        : reason}${refreshed ? '' : ' Unable to reload the dashboard; refresh and verify before retrying.'}`);
    } finally {
      if (savedCount > 0) onSalesChanged?.();
      setIsImporting(false);
      if (reportFileInput.current) reportFileInput.current.value = '';
    }
  };

  const renderSaleForm = (draft: SaleDraft) => (
      <form
        noValidate
        ref={saleFormRef}
        aria-label={editingId ? 'Edit sale' : 'Record a sale'}
        onSubmit={(event) => void saveSale(event)}
        className={`${editingId ? 'mt-4' : 'mt-5'} scroll-mt-24 rounded-2xl border border-mustard/40 bg-cream/35 p-4`}
      >
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-heading text-xl font-bold text-cocoa">
            {editingId ? 'Edit sale' : 'Record a sale'}
          </h3>
          <button
            type="button"
            onClick={() => { setDraft(null); setEditingId(null); setOrderItems([]); }}
            className="rounded-full border border-cocoa/20 px-3 py-1 text-sm font-semibold text-cocoa"
          >
            Cancel
          </button>
        </div>
        <p className="mt-2 text-xs text-cocoa/70">
          <RequiredMark /> Required fields. Enter 0 for costs or fees that do not apply.
        </p>
        {!editingId && <>
          <p className="mt-2 text-sm">Add one or more products to a single order. Packaging and shipping are entered once for the entire order.</p>
          {orderItems.map((item,index) => <p key={index} className="mt-2 text-sm">
            {item.productName}{item.variantName ? ` · ${item.variantName}` : ''} · Qty {item.quantity} · {formatINR(item.unitPrice)} each
            <button type="button" className="ml-3 min-h-11 underline" onClick={() => setOrderItems(current => current.filter((_,i) => i !== index))}>Remove product {index+1}</button>
          </p>)}
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label>Packaging for entire order (₹) <RequiredMark /><input aria-label="Whole-order packaging" required type="number" min="0" max="1000000" step="0.01"
              className="mt-1 block w-full rounded-lg border p-2" value={orderPackaging} onChange={event => setOrderPackaging(event.target.value)} /></label>
            <label>Shipping for entire order (₹) <RequiredMark /><input aria-label="Whole-order shipping" required type="number" min="0" max="1000000" step="0.01"
              className="mt-1 block w-full rounded-lg border p-2" value={orderShipping} onChange={event => setOrderShipping(event.target.value)} /></label>
          </div>
        </>}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-sm font-semibold text-cocoa">
            Product
            <select
              aria-label="Sale product"
              value={draft.productId}
              onChange={(event) => selectProduct(event.target.value)}
              className="mt-1 w-full rounded-lg border border-mustard/60 bg-white px-3 py-2"
            >
              <option value="">Custom / unlisted item</option>
              {products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold text-cocoa">
            Product name <RequiredMark />
            <input
              aria-label="Sale product name"
              value={draft.productName}
              onChange={(event) => updateDraft({ productName: event.target.value })}
              maxLength={150}
              required
              className="mt-1 w-full rounded-lg border border-mustard/60 bg-white px-3 py-2"
            />
          </label>
          {draft.productId && (products.find((product) => product.id === draft.productId)?.variants.length ?? 0) > 1 && (
            <label className="text-sm font-semibold text-cocoa">
              Variant
              <select
                aria-label="Sale variant"
                value={products.find((product) => product.id === draft.productId)?.variants.find((variant) => variant.name === draft.variantName)?.id ?? ''}
                onChange={(event) => {
                  const product = products.find((item) => item.id === draft.productId);
                  if (product) selectVariant(product, event.target.value);
                }}
                className="mt-1 w-full rounded-lg border border-mustard/60 bg-white px-3 py-2"
              >
                {products.find((product) => product.id === draft.productId)?.variants.map((variant) => (
                  <option key={variant.id} value={variant.id}>{variant.name}</option>
                ))}
              </select>
            </label>
          )}
          <label className="text-sm font-semibold text-cocoa">
            Sale date <RequiredMark />
            <DateInput
              aria-label="Sale date"
              disabled={editingMultiOrder || orderItems.length > 0}
              value={draft.saleDate}
              onChange={(saleDate) => updateDraft({ saleDate })}
              required
              className="mt-1 w-full rounded-lg border border-mustard/60 bg-white px-3 py-2"
            />
          </label>
          <label className="text-sm font-semibold text-cocoa">
            Sales channel <RequiredMark />
            <select
              aria-label="Sales channel"
              disabled={editingMultiOrder || orderItems.length > 0}
              value={draft.channel}
              onChange={(event) => {
                const channel = event.target.value as SaleChannel;
                updateDraft({
                  channel,
                  gatewayFeePercent: channel === 'online' ? '2' : '0',
                });
              }}
              className="mt-1 w-full rounded-lg border border-mustard/60 bg-white px-3 py-2"
            >
              {SALE_CHANNELS.map((channel) => <option key={channel} value={channel}>{channelLabel(channel)}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold text-cocoa">
            Quantity <RequiredMark />
            <input
              aria-label="Sale quantity"
              type="number"
              min={1}
              step={1}
              value={draft.quantity}
              onChange={(event) => updateDraft({ quantity: event.target.value })}
              required
              className="mt-1 w-full rounded-lg border border-mustard/60 bg-white px-3 py-2"
            />
          </label>
          <label className="text-sm font-semibold text-cocoa">
            Unit selling price (₹, incl. GST) <RequiredMark />
            <input
              aria-label="Unit selling price"
              type="number"
              min="0.01"
              step="0.01"
              value={draft.unitPrice}
              onChange={(event) => updateDraft({ unitPrice: event.target.value })}
              required
              className="mt-1 w-full rounded-lg border border-mustard/60 bg-white px-3 py-2"
            />
          </label>
          <label className="text-sm font-semibold text-cocoa">
            GST (%) <RequiredMark />
            <input
              aria-label="Sale GST rate"
              type="number"
              min={0}
              max={100}
              step="0.01"
              value={draft.gstPercent}
              onChange={(event) => updateDraft({ gstPercent: event.target.value })}
              required
              className="mt-1 w-full rounded-lg border border-mustard/60 bg-white px-3 py-2"
            />
          </label>
          <div className="text-sm text-cocoa">
            <label className="font-semibold">Time spent per piece
              <input aria-label="Sale labour time" type="number" min="0" step="any"
                value={draft.labourTimeSpent} onChange={event => updateLabour({ labourTimeSpent: event.target.value })}
                className="mt-1 w-full rounded-lg border border-mustard/60 px-3 py-2" />
            </label>
            <select aria-label="Sale labour time unit" value={draft.labourTimeUnit}
              onChange={event => updateLabour({ labourTimeUnit: event.target.value === 'minutes' ? 'minutes' : 'hours' })}
              className="mt-1 min-h-11 w-full rounded-lg border border-mustard/60 bg-white px-3 py-2">
              <option value="hours">Hours</option><option value="minutes">Minutes</option>
            </select>
          </div>
          <label className="text-sm font-semibold text-cocoa">Labour rate (₹/hour)
            <input aria-label="Sale labour rate per hour" type="number" min="0" max="10000" step="0.01"
              value={draft.labourRate} placeholder={String(DEFAULT_PRICE_DISCOVERY_DEFAULTS.labourRate)}
              onChange={event => updateLabour({ labourRate: event.target.value })}
              className="mt-1 w-full rounded-lg border border-mustard/60 px-3 py-2" />
            <span className="mt-1 block text-xs font-normal">Blank uses ₹100/hour. A saved product rate prefills here; edits apply only to this sale.</span>
          </label>
          {([
            ['materialCost', 'Materials per piece (₹)'],
            ['labourCost', 'Labour per piece (₹)'],
            ['gatewayFeePercent', 'Payment processing fee (%)'],
            ['gatewayFeeGstPercent', 'GST on payment fee (%)'],
          ] as const).map(([field, label]) => (
            <label key={field} className="text-sm font-semibold text-cocoa">
              {label} <RequiredMark />
              <input
                aria-label={label}
                type="number"
                min={0}
                max={1000000}
                step="0.01"
                value={draft[field]}
                onChange={(event) => updateDraft({ [field]: event.target.value,
                  ...(field === 'labourCost' ? { labourTimeSpent: '', labourRate: '' } : {}) })}
                required
                className="mt-1 w-full rounded-lg border border-mustard/60 bg-white px-3 py-2"
              />
            </label>
          ))}
          <div className="sm:col-span-2 lg:col-span-3">
            <h4 className="font-semibold text-cocoa">Planning allocations for this sale</h4>
            <p className="mt-1 text-xs text-cocoa/65">
              Percentages of this sale&apos;s revenue excluding GST. Set 0% to disable an allocation.
              These reduce profit after allocations, not profit after actual business expenses.
              They are reserves, not recorded spending or actual CAC.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {([
                ['marketingPercent', 'Marketing allocation (%)'],
                ['returnsReservePercent', 'Returns / damage allocation (%)'],
                ['overheadPercent', 'Overhead allocation (%)'],
              ] as const).map(([field, label]) => (
                <label key={field} className="text-sm font-semibold text-cocoa">
                  {label}
                  <input aria-label={label} type="number" min="0" max="100" step="0.01"
                    value={draft[field]} onChange={event => updateDraft({ [field]: event.target.value })}
                    className="mt-1 w-full rounded-lg border border-mustard/60 bg-white px-3 py-2" />
                </label>
              ))}
            </div>
          </div>
          <label className="text-sm font-semibold text-cocoa sm:col-span-2 lg:col-span-3">
            Notes (optional)
            <textarea
              aria-label="Sale notes"
              value={draft.notes}
              onChange={(event) => updateDraft({ notes: event.target.value })}
              maxLength={1000}
              rows={2}
              className="mt-1 w-full rounded-lg border border-mustard/60 bg-white px-3 py-2"
            />
          </label>
        </div>
        <p className="mt-3 text-xs text-cocoa/65">
          Materials and labour are per piece. Time and hourly rate calculate labour automatically, rounded to whole rupees. Editing labour cost directly clears the time/rate calculation and keeps a manual amount. Existing sales keep their recorded costs unless edited. Item packaging and shipping are zero; edit those costs on the whole order. Online payment fees default to 2%. Order date and channel are shared by all products.
        </p>
        {!editingId && <button type="button" disabled={busy || orderItems.length >= 99} className="mt-3 mr-3 min-h-11 rounded-full border px-4 font-semibold"
          onClick={() => {
          try {
            const item = toSaleInput({ ...draft,packagingCost: '0',shippingCost: '0' });
            if (!item.productName || item.unitPrice <= 0) throw new Error('Enter a product name and selling price.');
            setOrderItems(current => [...current,item]);
            setDraft({ ...blankDraft(),saleDate: draft.saleDate,channel: draft.channel,gatewayFeePercent: draft.gatewayFeePercent });
            setError(null);
          } catch (failure) { setError(failure instanceof Error ? failure.message : 'Unable to add product.'); }
          }}>Add product to order</button>}
        <button
          type="submit"
          disabled={busy}
          className="mt-4 rounded-full bg-cocoa px-5 py-2 font-semibold text-cream disabled:opacity-60"
        >
          {busy ? 'Saving…' : editingId ? 'Save sale changes' : 'Save sale'}
        </button>
      </form>
  );

  return (
    <section className="mb-8 rounded-2xl border border-mustard/40 bg-white p-4 shadow-sm sm:p-5">
      <button
        type="button"
        aria-expanded={isExpanded}
        aria-controls="seller-sales-dashboard-content"
        onClick={() => setIsExpanded((current) => !current)}
        className="flex w-full items-center justify-between gap-4 text-left"
      >
        <span>
          <span className="block text-sm font-semibold uppercase tracking-widest text-mustard-dark">
            Seller tools
          </span>
          <span className="block font-heading text-2xl font-bold text-cocoa sm:text-3xl">
            Sales dashboard
          </span>
          <span className="mt-1 block text-sm text-cocoa/65">
            Track monthly sales by product and channel. Profit is an estimate using each sale&apos;s saved cost and GST values.
          </span>
        </span>
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-mustard/20 text-xl text-cocoa"
        >
          {isExpanded ? '−' : '+'}
        </span>
      </button>
      <div id="seller-sales-dashboard-content" hidden={!isExpanded}>
      <div className="mt-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-sm font-semibold text-cocoa">
            Month
            <input
              aria-label="Sales month"
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value || currentMonth())}
              className="ml-2 rounded-lg border border-mustard/50 px-2 py-2"
            />
          </label>
          <button
            type="button"
            disabled={isLoading || busy || isImporting || expenseBusy}
            onClick={() => void loadDashboard()}
            className="rounded-full border border-cocoa/25 px-4 py-2 text-sm font-semibold text-cocoa disabled:opacity-50"
          >
            Refresh dashboard
          </button>
          <button
            type="button"
            onClick={downloadReport}
            className="rounded-full border border-cocoa/25 px-4 py-2 text-sm font-semibold text-cocoa"
          >
            Download Excel CSV
          </button>
          <button type="button" onClick={() => downloadLedgerCsv('luvia-sales-template.csv', buildSellerSalesTemplate(month))}
            className="rounded-full border border-cocoa/25 px-4 py-2 text-sm font-semibold text-cocoa">
            Download sales CSV template
          </button>
          <button
            type="button"
            onClick={() => reportFileInput.current?.click()}
            disabled={isImporting || isLoading || expenseBusy}
            className="rounded-full border border-cocoa/25 px-4 py-2 text-sm font-semibold text-cocoa disabled:opacity-50"
          >
            {isImporting ? 'Importing…' : 'Upload CSV'}
          </button>
          <input
            ref={reportFileInput}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            aria-label="Upload monthly sales CSV"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) void importReport(file);
            }}
          />
          <button
            type="button"
            onClick={() => {
              setDraft(blankDraft());
              setOrderItems([]); setOrderPackaging('0'); setOrderShipping('0');
              setRecordSaleRequest(current => current + 1);
              setEditingId(null);
              setError(null);
              setMessage(null);
            }}
            className="self-end rounded-full bg-cocoa px-4 py-2 text-sm font-semibold text-cream"
          >
            Record sale
          </button>
        </div>
        <p className="mt-2 text-xs text-cocoa/55">
          Download an Excel-compatible sales CSV for the selected month. Business expenses are separate and are not included in this CSV.
          You can edit it in Excel and upload it again; matching record IDs update existing sales.
          Replace or delete the example row before uploading. For new sales, leave Record ID blank. Reuploading new rows without IDs can create duplicates.
          Dates must be in the selected month (YYYY-MM-DD or DD/MM/YYYY); channel must be online, offline, whatsapp, instagram or other.
          Enter costs and rates, using 0 where not applicable; allocation percentages must be between 0 and 100.
        </p>
      </div>

      {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="mt-4 rounded-xl bg-green-50 px-3 py-2 text-sm text-green-800">{message}</p>}

      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[
          ['Sales revenue', formatINR(summary.revenue), 'GST-inclusive'],
          ['Estimated sales profit', formatINR(summary.profitAfterAllocations), 'After sale costs, fees and saved planning allocations; before actual business expenses'],
          ['Profit margin', formatMargin(summary.marginAfterAllocations), 'After allocations, on revenue before GST'],
          ['Sales / pieces', `${summary.salesCount} / ${summary.piecesSold}`, 'Transactions / units'],
          ['GST collected', formatINR(summary.gst), 'Calculated from recorded GST rate'],
        ].map(([label, value, description]) => (
          <article key={label} className="rounded-xl bg-cream/70 p-3">
            {label === 'Profit margin' ? (
              <MarginLabel margin={financialsLoaded ? summary.marginAfterAllocations : null} className="block">
                <span className="block text-xs font-semibold">{label}</span>
                <span className="mt-1 block font-heading text-xl font-bold">{financialsLoaded ? value : '—'}</span>
              </MarginLabel>
            ) : (
              <>
            <p className="text-xs font-semibold text-cocoa/60">{label}</p>
            <p className="mt-1 font-heading text-xl font-bold text-cocoa">{financialsLoaded ? value : '—'}</p>
              </>
            )}
            <p className="mt-1 text-xs text-cocoa/55">{description}</p>
          </article>
        ))}
      </div>
      <div className="mt-3 rounded-xl bg-cream/70 p-3 text-sm text-cocoa">
        <p>Planning allocations: marketing {financialsLoaded ? formatINR(summary.marketingAllocation) : '—'} · returns / damage {financialsLoaded ? formatINR(summary.returnsAllocation) : '—'} · overhead {financialsLoaded ? formatINR(summary.overheadAllocation) : '—'}</p>
        <p className="mt-1">Profit before allocations: {financialsLoaded ? formatINR(summary.profit) : '—'} · {financialsLoaded ? formatMargin(summary.marginPercent) : '—'}</p>
        <p className="mt-1 text-xs text-cocoa/65">Planning view before actual business expenses. The actual-expense view below does not deduct these reserves again.</p>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <article className="rounded-xl bg-cream/70 p-3">
          <p className="text-xs font-semibold text-cocoa/60">Business expenses</p>
          <p className="mt-1 font-heading text-xl font-bold text-cocoa">{financialsLoaded ? formatINR(overheads) : '—'}</p>
          <p className="mt-1 text-xs text-cocoa/55">Overheads recorded for {month}</p>
        </article>
        <article className="rounded-xl bg-cream/70 p-3">
          <p className="text-xs font-semibold text-cocoa/60">Profit after business expenses</p>
          <p className={`mt-1 font-heading text-xl font-bold ${financialsLoaded && profitAfterOverheads < 0 ? 'text-red-800' : 'text-cocoa'}`}>
            {financialsLoaded ? formatINR(profitAfterOverheads) : '—'}
          </p>
          <p className="mt-1 text-xs text-cocoa/55">Profit before allocations minus recorded business expenses; planning allowances are not deducted again</p>
        </article>
        <article className="rounded-xl bg-cream/70 p-3">
          <MarginLabel margin={financialsLoaded ? marginAfterOverheads : null} className="block">
            <span className="block text-xs font-semibold">Margin after business expenses</span>
            <span className="mt-1 block font-heading text-xl font-bold">{financialsLoaded ? formatMargin(marginAfterOverheads) : '—'}</span>
          </MarginLabel>
          <p className="mt-1 text-xs text-cocoa/55">On revenue before GST; no margin without sales revenue</p>
        </article>
      </div>
      <BusinessExpensesPanel month={month} expenses={monthExpenses} loading={!financialsLoaded || isImporting || busy}
        onBusyChange={setExpenseBusy}
        onExpensesChanged={loadDashboard}
        onSaved={expense => {
          setExpenses(current => [...current.filter(item => item.id !== expense.id), expense]);
          setMonth(expense.expenseDate.slice(0, 7));
        }}
        onDeleted={id => setExpenses(current => current.filter(expense => expense.id !== id))}
      />
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-cocoa/65">
        <span className="font-semibold">Sales by channel:</span>
        {salesByChannel.map(({ channel, count }) => (
          <span key={channel}>{channelLabel(channel)}: {financialsLoaded ? count : '—'}</span>
        ))}
      </div>

      {draft && !editingSaleVisible && renderSaleForm(draft)}

      <div className="mt-5 flex items-center justify-between gap-3">
        <h3 className="font-heading text-xl font-bold text-cocoa">
          Sales in {month}
        </h3>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          disabled={isLoading || isImporting || busy || expenseBusy}
          className="rounded-full border border-cocoa/25 px-4 py-2 text-sm font-semibold text-cocoa disabled:opacity-50"
        >
          {isLoading ? 'Loading…' : 'Refresh'}
        </button>
      </div>
      {isLoading ? (
        <p className="py-8 text-center text-sm text-cocoa/60">Loading sales…</p>
      ) : monthSales.length === 0 ? (
        <p className="mt-3 rounded-xl bg-cream/60 p-4 text-sm text-cocoa/65">
          No sales recorded for this month. Record a sale to start tracking revenue and profit.
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          {orderGroups.map(group => <section key={group[0].order?.id ?? group[0].id} className="space-y-3 rounded-xl border border-mustard/30 p-2">
            {group[0].excludedFromRevenue && <p className="text-sm text-cocoa/70">Test account sale — excluded from sales totals.</p>}
            {group[0].order && <SellerOrderSummary key={JSON.stringify(group[0].order)} sales={group} onChanged={async () => {
              if (!await loadDashboard()) throw new Error('Order saved, but refresh failed. Refresh the dashboard to check saved totals.');
              onSalesChanged?.();
            }} />}
          {group.map((sale) => {
            const financials = calculateSaleFinancials(sale);
            const deleting = deleteId === sale.id;
            const editing = editingSaleVisible && editingId === sale.id;
            return (
              <article key={sale.id} data-testid={`sale-record-${sale.id}`} className="rounded-xl border border-mustard/25 bg-white p-3 sm:p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="font-semibold text-cocoa">
                      {sale.productName}{sale.variantName ? ` · ${sale.variantName}` : ''}
                    </h4>
                    <p className="mt-1 text-xs text-cocoa/60">
                      {formatDate(sale.saleDate)} · {channelLabel(sale.channel)} · Qty {sale.quantity} · {formatINR(sale.unitPrice)} each
                    </p>
                    {sale.notes && <p className="mt-1 text-sm text-cocoa/70">{sale.notes}</p>}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (editing) {
                          setDraft(null);
                          setEditingId(null);
                          return;
                        }
                        setDraft(saleToDraft(sale));
                        setEditingId(sale.id);
                        setDeleteId(null);
                        setError(null);
                      }}
                      disabled={busy}
                      aria-expanded={editing}
                      className="rounded-full border border-cocoa/25 px-3 py-1.5 text-xs font-semibold text-cocoa disabled:opacity-50"
                    >
                      {editing ? 'Close edit' : 'Edit'}
                    </button>
                    {!sale.order && <button
                      type="button"
                      onClick={() => setDeleteId(deleting ? null : sale.id)}
                      className="rounded-full border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700"
                    >
                      {deleting ? 'Cancel delete' : 'Delete'}
                    </button>}
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 border-t border-cocoa/10 pt-3 text-sm sm:grid-cols-4">
                  <p><span className="text-cocoa/60">Revenue</span><br /><strong>{formatINR(financials.revenue)}</strong></p>
                  <p><span className="text-cocoa/60">GST</span><br /><strong>{formatINR(financials.gst)}</strong></p>
                  <p><span className="text-cocoa/60">Costs + fees + allocations</span><br /><strong>{formatINR(financials.costs + financials.gatewayFee + financials.allocations)}</strong></p>
                  <p><MarginLabel margin={financials.marginAfterAllocations} className="inline-block"><span>Est. profit · margin (after allocations)</span><br /><strong>{formatINR(financials.profitAfterAllocations)} · {formatMargin(financials.marginAfterAllocations)}</strong></MarginLabel></p>
                </div>
                <p className="mt-2 text-xs text-cocoa/70">
                  Planning allocations: marketing {formatINR(financials.marketingAllocation)} · returns / damage {formatINR(financials.returnsAllocation)} · overhead {formatINR(financials.overheadAllocation)}.
                  {' '}Before allocations: costs + fees {formatINR(financials.costs + financials.gatewayFee)} · profit {formatINR(financials.profit)} · margin {formatMargin(financials.marginPercent)}. Estimates are before actual business expenses.
                </p>
                {deleting && (
                  <div className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">
                    <p>Delete this sale record? Its amounts will be removed from your monthly totals.</p>
                    <button
                      type="button"
                      onClick={() => void removeSale(sale)}
                      disabled={busy}
                      className="mt-2 rounded-full bg-red-700 px-4 py-2 font-semibold text-white disabled:opacity-60"
                    >
                      {busy ? 'Deleting…' : 'Confirm delete'}
                    </button>
                  </div>
                )}
                {editing && draft && renderSaleForm(draft)}
              </article>
            );
          })}</section>)}
        </div>
      )}
      <p className="mt-4 text-xs text-cocoa/55">
        Estimates subtract GST included in the selling price, payment fees (plus GST on those fees), recorded product costs and shipping paid. Keep original invoices and verify actual tax obligations separately.
      </p>
      </div>
    </section>
  );
}
