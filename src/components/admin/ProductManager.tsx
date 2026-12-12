import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  deleteProduct,
  fetchManagedProducts,
  reorderProducts,
  saveProductPriceDiscoveryInputs,
  saveProductVariantEdits,
  updateProduct,
  VariantSaveUncertainError,
  type ManagedProduct,
  type ProductUpdate,
} from '../../services/products';
import type { Category } from '../../types/product';
import { fetchSellerSales } from '../../services/sellerSales';
import { fetchPatternProductIds } from '../../services/productPatterns';
import { getProductImageUrl } from '../../utils/productImageUrl';
import { toProductUrl } from '../../utils/productLink';
import ProductVariantManager, { type VariantEditorHandle } from './ProductVariantManager';
import ProductDetailsEditor, { type DetailDraft } from './ProductDetailsEditor';
import ProductVideoManager from './ProductVideoManager';
import ProductPatternManager from './ProductPatternManager';
import ProductReferenceVideo from './ProductReferenceVideo';
import BulkDescriptionEditor from './BulkDescriptionEditor';
import BulkPinterestImages from './BulkPinterestImages';
import RichTextEditor from './RichTextEditor';
import { richTextToPlainText } from '../../utils/richText';
import PriceDiscoveryPanel from './PriceDiscoveryPanel';
import AdminDialog from './AdminDialog';
import MarketingSocialPosts from './MarketingSocialPosts';
import RequiredMark from './RequiredMark';
import GoogleProductCategoryEditor from './GoogleProductCategoryEditor';
import MarginLabel from './MarginLabel';
import { ATTENTION_FILTERS, getProductAttention, LOW_STOCK_QUANTITY, type AttentionFilter } from './productAttention';
import {
  calculatePriceAtSellingPrice,
  calculateMinimumOrderQuantity,
  createDefaultPriceInputs,
  DEFAULT_PRICE_DISCOVERY_DEFAULTS,
  GOOD_MARGIN_PERCENT,
  suggestGoodMarginPrice,
  type PriceDiscoveryDefaults,
  type PriceDiscoveryInputs,
} from './priceDiscovery';

interface Props {
  categories: Category[];
  refreshKey: number;
  salesRefreshKey?: number;
  onChanged: () => Promise<void>;
  onPricingChanged?: () => void;
}

interface EditDraft extends DetailDraft {
  googleProductCategory: string;
  name: string;
  category: Category;
  description: string;
  published: boolean;
  featured: boolean;
  price: string;
  minimumOrderQuantity: string;
  profitMarginPercent: number | null;
  gstPercent: number | null;
  showPrice: boolean;
}

const createDraft = (product: ManagedProduct): EditDraft => ({
  name: product.name,
  cardName: product.cardName ?? '',
  seoHeading: product.seoHeading ?? '',
  seoTitle: product.seoTitle ?? '',
  googleProductCategory: product.googleProductCategory ?? '',
  category: product.category,
  description: product.description,
  seoDescription: product.seoDescription ?? '',
  published: product.published,
  featured: product.featured === true,
  price: product.price === null ? '' : String(product.price),
  minimumOrderQuantity: String(product.minimumOrderQuantity ?? 1),
  profitMarginPercent: product.profitMarginPercent ?? null,
  gstPercent: product.gstPercent ?? null,
  showPrice: product.showPrice === true,
  materials: product.materials ?? '',
  dimensions: product.dimensions ?? '',
  includedItems: product.includedItems ?? '',
  careInstructions: product.careInstructions ?? '',
  customFaq: product.customFaq ?? [],
});

/** Returns the rupee amount, or `undefined` when the entry is not a valid price. */
const parsePrice = (value: string): number | null | undefined => {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const amount = Number(trimmed);
  return Number.isInteger(amount) && amount >= 0 ? amount : undefined;
};


const formatRupees = (amount: number) =>
  `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Math.round(amount))}`;

export default function ProductManager({ categories, refreshKey, salesRefreshKey = 0, onChanged, onPricingChanged }: Props) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [products, setProducts] = useState<ManagedProduct[]>([]);
  const [soldQuantities, setSoldQuantities] = useState<Map<string, number> | null>(null);
  const [salesError, setSalesError] = useState<string | null>(null);
  const [salesReloadKey, setSalesReloadKey] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [draft, setDraft] = useState<EditDraft | null>(null);
  const [savedDraft, setSavedDraft] = useState<EditDraft | null>(null);
  const [hasVariantChanges, setHasVariantChanges] = useState(false);
  const [variantBusy, setVariantBusy] = useState(false);
  const [addingVariant, setAddingVariant] = useState(false);
  const [saveBlocked, setSaveBlocked] = useState(false);
  const variantEditor = useRef<VariantEditorHandle>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [productView, setProductView] = useState<'all' | 'featured'>('all');
  const [attentionFilter, setAttentionFilter] = useState<AttentionFilter | null>(null);
  const [patternFilter, setPatternFilter] = useState<'attached' | 'missing' | null>(null);
  const [patternIds, setPatternIds] = useState<Set<string> | null>(null);
  const [patternError, setPatternError] = useState('');
  const [patternRefresh, setPatternRefresh] = useState(0);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [showPriceDefaults, setShowPriceDefaults] = useState(false);
  const [priceDefaults, setPriceDefaults] = useState<PriceDiscoveryDefaults>(
    DEFAULT_PRICE_DISCOVERY_DEFAULTS,
  );
  const [priceInputs, setPriceInputs] = useState<Record<string, PriceDiscoveryInputs>>({});
  const attention = useMemo(() => new Map(products.map(product =>
    [product.id, getProductAttention(product, priceDefaults)])), [products, priceDefaults]);
  const attentionCounts = ATTENTION_FILTERS.map(filter => ({
    ...filter,
    count: products.filter(product => attention.get(product.id)?.[filter.id]).length,
  }));

  const filteredProducts = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    return products.filter((product) => product.id === editingId || (
      (productView !== 'featured' || product.featured === true) &&
      (!patternFilter || (patternIds !== null && patternIds.has(product.id) === (patternFilter === 'attached'))) &&
      (!attentionFilter || attention.get(product.id)?.[attentionFilter]) && (!query || [
        product.name,
        product.sku ?? '',
        product.category,
        richTextToPlainText(product.description),
        ...product.variants.map((variant) => variant.name),
      ].some((value) => value.toLocaleLowerCase().includes(query)))),
    );
  }, [products, productView, searchQuery, attentionFilter, attention, patternFilter, patternIds, editingId]);

  const copyProductLink = async (product: ManagedProduct) => {
    const url = toProductUrl(product);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(product.id);
      setError(null);
      setMessage(`Link copied for “${product.name}”.`);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setMessage(null);
      setError(`Unable to copy automatically. Link: ${url}`);
    }
  };

  const loadProducts = useCallback(async () => {
    setIsLoading(true);
    try {
      setProducts(await fetchManagedProducts());
      setLoadError(null);
    } catch (loadError) {
      setLoadError(loadError instanceof Error ? loadError.message : 'Unable to load products.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => void loadProducts());
  }, [loadProducts, refreshKey]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setPatternIds(null); setPatternError('');
      void fetchPatternProductIds().then(ids => { if (active) setPatternIds(ids); })
        .catch(failure => { if (active) setPatternError(failure instanceof Error ? failure.message : 'Unable to load pattern status.'); });
    });
    return () => { active = false; };
  }, [refreshKey, patternRefresh]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setSoldQuantities(null);
      setSalesError(null);
      void fetchSellerSales().then(sales => {
        if (!active) return;
        const totals = new Map<string, number>();
        for (const sale of sales) {
          if (sale.productId) {
            totals.set(sale.productId, (totals.get(sale.productId) ?? 0) + sale.quantity);
          }
        }
        setSoldQuantities(totals);
      }, (loadError: unknown) => {
        if (active) setSalesError(loadError instanceof Error ? loadError.message : 'Unable to load pieces sold.');
      });
    });
    return () => { active = false; };
  }, [salesRefreshKey, salesReloadKey]);

  const startEditing = (
    product: ManagedProduct,
    suggestedPrice?: number,
    profitMarginPercent?: number,
    gstPercent?: number,
    minimumOrderQuantity?: number | null,
  ) => {
    if (isAnalyzing) return;
    setEditingId(product.id);
    setHasVariantChanges(false);
    setAddingVariant(false);
    setSaveBlocked(false);
    setDeleteId(null);
    setSavedDraft(createDraft(product));
    setDraft({
      ...createDraft(product),
      ...(suggestedPrice === undefined ? {} : { price: String(suggestedPrice) }),
      ...(profitMarginPercent === undefined ? {} : { profitMarginPercent }),
      ...(gstPercent === undefined ? {} : { gstPercent }),
      ...(minimumOrderQuantity === undefined || minimumOrderQuantity === null
        ? {}
        : { minimumOrderQuantity: String(minimumOrderQuantity) }),
    });
    setMessage(null);
    setError(null);
  };

  const saveProduct = async (event: FormEvent<HTMLFormElement>, product: ManagedProduct) => {
    event.preventDefault();
    if (!draft || isAnalyzing || variantBusy || addingVariant || saveBlocked) return;

    let variantChanges;
    try {
      variantChanges = variantEditor.current?.prepare() ?? [];
    } catch (validationError) {
      setError(validationError instanceof Error ? validationError.message : 'Check the variant changes.');
      return;
    }
    const productChanged = Boolean(savedDraft && JSON.stringify(draft) !== JSON.stringify(savedDraft));
    if (!productChanged && variantChanges.length === 0) return;

    const price = parsePrice(draft.price);
    if (price === undefined) {
      setError('Enter the price as a whole number of rupees, or leave it blank.');
      return;
    }
    if (draft.showPrice && price === null) {
      setError('Add a price before showing it in the catalogue.');
      return;
    }
    const minimumOrderQuantity = Number(draft.minimumOrderQuantity);
    if (
      !Number.isInteger(minimumOrderQuantity)
      || minimumOrderQuantity < 1
      || minimumOrderQuantity > 99
    ) {
      setError('Minimum order quantity must be a whole number between 1 and 99.');
      return;
    }

    setBusyId(product.id);
    setError(null);
    setMessage(null);
    let savedProduct = product;
    let productSaved = false;
    try {
      const currentPriceInputs =
        priceInputs[product.id] ?? product.priceDiscoveryInputs ?? createDefaultPriceInputs(product, priceDefaults);
      const currentPriceOutcome = calculatePriceAtSellingPrice(
        currentPriceInputs,
        priceDefaults,
        draft.price,
      );
      const update: ProductUpdate = {
        ...draft,
        price,
        minimumOrderQuantity,
        ...(currentPriceOutcome
          ? {
              priceDiscoveryInputs: currentPriceInputs,
              profitMarginPercent: currentPriceOutcome.profitMarginPercent,
              gstPercent: Number(currentPriceInputs.gstPercent),
            }
          : {}),
      };
      if (productChanged) {
        savedProduct = await updateProduct(product, update);
        productSaved = true;
        setProducts((current) => current.map((item) => (item.id === savedProduct.id ? savedProduct : item)));
        setDraft(createDraft(savedProduct));
        setSavedDraft(createDraft(savedProduct));
      }
    } catch (saveError) {
      setError(`${saveError instanceof Error ? saveError.message : 'Unable to update the product.'} Product save was not fully confirmed; close and reopen the editor before retrying.`);
      setSaveBlocked(true);
      await loadProducts();
      setBusyId(null);
      return;
    }
    if (variantChanges.length > 0) {
      try {
        const result = await saveProductVariantEdits(savedProduct, variantChanges);
        variantEditor.current?.clearSaved();
        setHasVariantChanges(false);
        if (result.product) {
          savedProduct = result.product;
          setProducts((current) => current.map((item) => (item.id === savedProduct.id ? savedProduct : item)));
        } else {
          setSaveBlocked(true);
          setError(result.warning);
        }
      } catch (saveError) {
        if (saveError instanceof VariantSaveUncertainError) setSaveBlocked(true);
        const variantMessage = `${productSaved ? 'Product changes were saved. ' : ''}${saveError instanceof Error ? saveError.message : 'Unable to save variant changes.'}`;
        setError(variantMessage);
        if (productSaved) {
          try { await onChanged(); }
          catch (refreshError) {
            setError(`${variantMessage} Catalogue refresh also failed: ${refreshError instanceof Error ? refreshError.message : 'Refresh failed.'}`);
          }
        }
        setBusyId(null);
        return;
      }
    }
    setMessage(`${savedProduct.name} was updated.`);
    try {
      await onChanged();
    } catch (refreshError) {
      setError(`Product saved, but catalogue refresh failed: ${refreshError instanceof Error ? refreshError.message : 'Please refresh.'}`);
    } finally {
      setBusyId(null);
    }
  };

  const removeProduct = async (product: ManagedProduct) => {
    setBusyId(product.id);
    setError(null);
    setMessage(null);
    try {
      await deleteProduct(product);
      setProducts((current) => current.filter((item) => item.id !== product.id));
      setDeleteId(null);
      setMessage(`${product.name} was removed from the catalogue.`);
      await onChanged();
    } catch (deleteError) {
      setError(
        deleteError instanceof Error ? deleteError.message : 'Unable to remove the product.',
      );
      await loadProducts();
      await onChanged();
    } finally {
      setBusyId(null);
    }
  };

  const moveProduct = async (product: ManagedProduct, direction: -1 | 1) => {
    const currentIndex = products.findIndex((item) => item.id === product.id);
    const targetIndex = currentIndex + direction;
    if (currentIndex < 0 || targetIndex < 0 || targetIndex >= products.length) return;

    const reordered = [...products];
    [reordered[currentIndex], reordered[targetIndex]] = [
      reordered[targetIndex],
      reordered[currentIndex],
    ];
    setBusyId(product.id);
    setError(null);
    setMessage(null);
    try {
      await reorderProducts(reordered.map((item) => item.id));
      setProducts(
        reordered.map((item, sortOrder) => ({
          ...item,
          sortOrder,
        })),
      );
      setMessage(`Display order updated for ${product.name}.`);
      await onChanged();
    } catch (reorderError) {
      setError(
        reorderError instanceof Error
          ? reorderError.message
          : 'Unable to save the product display order.',
      );
      await loadProducts();
    } finally {
      setBusyId(null);
    }
  };

  const handleVariantSaved = async (saved: ManagedProduct, successMessage: string) => {
    setProducts((current) => current.map((item) => (item.id === saved.id ? saved : item)));
    setMessage(successMessage);
    setError(null);
    await onChanged();
  };

  return (
    <section className="mt-4 rounded-2xl border border-mustard/40 bg-white shadow-sm sm:mt-6">
      <div className="flex items-center gap-2 p-4 sm:p-5">
        <button
          type="button"
          onClick={() => setIsExpanded((current) => !current)}
          disabled={isAnalyzing}
          aria-expanded={isExpanded}
          aria-controls="manage-products-panel"
          className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
        >
          <span className="min-w-0">
            <span className="block font-heading text-xl font-bold text-cocoa sm:text-2xl">
              Manage products
            </span>
            <span className="mt-0.5 block text-xs text-cocoa/60 sm:text-sm">
              {isLoading
                ? 'Loading products…'
                : `${products.length} product${products.length === 1 ? '' : 's'} · Search, edit, stock, or remove`}
            </span>
          </span>
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-mustard/25 text-xl font-bold text-cocoa"
            aria-hidden="true"
          >
            {isExpanded ? '−' : '+'}
          </span>
        </button>
        {isExpanded && (
          <button
            type="button"
            onClick={() => {
              void loadProducts();
              setSalesReloadKey(current => current + 1);
            }}
            disabled={isLoading || busyId !== null || isAnalyzing}
            className="shrink-0 rounded-full border-2 border-mustard px-3 py-2 text-xs font-semibold text-cocoa disabled:opacity-60 sm:px-4 sm:text-sm"
          >
            Refresh
          </button>
        )}
      </div>

      {!isLoading && products.length > 0 && (
        <section aria-label="Products needing attention" className="mx-3 mb-4 rounded-xl border border-mustard/40 bg-cream/40 p-3 sm:mx-5">
          <h3 className="font-heading text-lg font-bold text-cocoa">Needs attention</h3>
          <p className="mt-1 text-xs text-cocoa/65">
            Counts are products, including hidden products. Low stock: fewer than {LOW_STOCK_QUANTITY} pieces per variant.
            {' '}Margin counts use saved margins; pricing checks use saved cost inputs. Save changes to update them.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {attentionCounts.filter(({ count }) => count > 0).map(({ id, label, count }) => (
              <button
                key={id}
                type="button"
                aria-pressed={attentionFilter === id}
                aria-controls="manage-products-panel"
                disabled={isAnalyzing || busyId !== null || editingId !== null}
                onClick={() => {
                  setAttentionFilter(id);
                  setPatternFilter(null);
                  setProductView('all');
                  setSearchQuery('');
                  setIsExpanded(true);
                }}
                className={`min-w-0 flex-[1_1_12rem] rounded-xl border-2 p-3 text-left text-sm font-semibold disabled:opacity-60 ${
                  attentionFilter === id ? 'border-cocoa bg-white text-cocoa' : 'border-mustard/30 bg-white text-cocoa'
                }`}
              >
                <span className="mr-2 font-heading text-2xl font-bold">{count}</span>{' '}
                {label}
              </button>
            ))}
          </div>
          {patternError && <p role="alert" className="mt-2 text-sm text-red-700">{patternError} <button type="button" className="underline" onClick={() => setPatternRefresh(value => value + 1)}>Retry patterns</button></p>}
          {!patternError && !patternIds && <p role="status" className="mt-2 text-sm">Loading pattern status…</p>}
          {patternIds && <div className="mt-2 flex flex-wrap gap-2">
            {(['attached', 'missing'] as const).map(filter => ({
              filter,
              count: products.filter(product => patternIds.has(product.id) === (filter === 'attached')).length,
            })).filter(({ count }) => count > 0).map(({ filter, count }) => <button key={filter} type="button"
              disabled={isAnalyzing || busyId !== null || editingId !== null}
              aria-pressed={patternFilter === filter} aria-controls="manage-products-panel"
              onClick={() => { setPatternFilter(filter); setAttentionFilter(null); setProductView('all'); setSearchQuery(''); setIsExpanded(true); }}
              className={`min-w-[min(100%,12rem)] flex-1 rounded-xl border-2 p-3 text-left text-sm font-semibold disabled:opacity-60 ${patternFilter === filter ? 'border-cocoa' : 'border-mustard/30'} bg-white text-cocoa`}>
              <span className="mr-2 font-heading text-2xl font-bold">{count}</span>
              {' '}{filter === 'attached' ? 'Pattern attached' : 'No pattern attached'}
            </button>)}
          </div>}
          {(attentionFilter || patternFilter) && (
            <button
              type="button"
              disabled={isAnalyzing || busyId !== null || editingId !== null}
              onClick={() => {
                setAttentionFilter(null);
                setPatternFilter(null);
                setProductView('all');
              }}
              className="mt-3 text-sm font-semibold text-cocoa underline underline-offset-2 disabled:opacity-60"
            >
              Show all products
            </button>
          )}
        </section>
      )}
      {(error || loadError) && !editingId && (
        <p className="mx-4 mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 sm:mx-5">
          {error || loadError}
        </p>
      )}
      {salesError && <p role="alert" className="mx-4 mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 sm:mx-5">{salesError}</p>}
      {isExpanded && (
        <div id="manage-products-panel" className="border-t border-mustard/30 p-3 sm:p-5">
      <nav aria-label="Product views" className="mb-4 flex flex-wrap gap-2">
        {([
          ['all', 'All products', products.length],
          ['featured', 'Featured products', products.filter(product => product.featured === true).length],
        ] as const).map(([view, label, count]) => (
          <button key={view} type="button" aria-pressed={productView === view}
            disabled={isAnalyzing || busyId !== null || editingId !== null}
            onClick={() => {
              setProductView(view);
              setAttentionFilter(null);
              setPatternFilter(null);
            }}
            className={`min-h-11 rounded-full border-2 px-4 py-2 text-sm font-semibold disabled:opacity-60 ${
              productView === view ? 'border-cocoa bg-cocoa text-white' : 'border-mustard bg-white text-cocoa'
            }`}>
            {label} ({count})
          </button>
        ))}
      </nav>
      {productView === 'featured' && <p className="mb-4 text-sm text-cocoa/70">
        Products marked Featured, including hidden products. Use Edit to change their featured status.
      </p>}
      <BulkDescriptionEditor products={filteredProducts} categories={categories}
        disabled={busyId !== null || editingId !== null || isLoading || isAnalyzing}
        disabledReason={editingId !== null
          ? 'Save or cancel the open product edit first, then generate bulk descriptions and SEO summaries.'
          : isLoading ? 'Products are loading. Bulk actions will be available when loading finishes.'
          : 'Wait for the current product operation to finish.'}
        onBusyChange={setIsAnalyzing}
        onSaved={async () => {
          setProducts(await fetchManagedProducts());
          await onChanged();
        }} />
      <BulkPinterestImages products={products} shownProducts={filteredProducts}
        disabled={busyId !== null || editingId !== null || isLoading || isAnalyzing}
        onBusyChange={setIsAnalyzing} />
      <section className="my-4 rounded-xl border border-mustard/50 bg-cream/40 p-4">
        <button
          type="button"
          aria-expanded={showPriceDefaults}
          onClick={() => setShowPriceDefaults((open) => !open)}
          className="flex w-full items-center justify-between gap-3 text-left font-semibold text-cocoa"
        >
          <span>Price discovery defaults</span>
          <span aria-hidden="true">{showPriceDefaults ? '−' : '+'}</span>
        </button>
        {showPriceDefaults && (
          <div className="mt-3">
            <p className="mb-3 text-xs text-cocoa/65">
              Shared by every product calculator during this admin session. The payment gateway
              charges GST on its fee; this estimate includes that fee GST.
              Default product GST prefills calculators without a saved GST rate; saved product rates and edited inputs stay unchanged.
              Marketing, returns and overhead reserves are percentages of selling revenue excluding GST.
              Target margin is after these reserves. Defaults prefill new estimates; saved product inputs stay unchanged.
              Gateway fee is charged on the GST-inclusive customer total, with fee GST added separately.
              These are pricing estimates; actual sales and business expenses remain separate.
            </p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {([
                ['labourRate', 'Labour rate (₹/hour)', 0, 10000, 1],
                ['gatewayFeePercent', 'Gateway fee (%)', 0, 100, 0.1],
                ['gatewayFeeGstPercent', 'GST on gateway fee (%)', 0, 100, 0.1],
                ['gstPercent', 'Default product GST (%)', 0, 100, 0.1],
                ['marketingPercent', 'Marketing reserve (% of net sales)', 0, 100, 0.1],
                ['returnsReservePercent', 'Returns / damage reserve (%)', 0, 100, 0.1],
                ['overheadPercent', 'Overhead allocation (%)', 0, 100, 0.1],
                ['targetMarginPercent', 'Default target profit margin (%)', 0, 95, 0.5],
              ] as const).map(([field, label, min, max, step]) => (
                <label key={field} className="text-sm font-semibold text-cocoa">
                  {label}
                  <input
                    aria-label={label}
                    type="number"
                    min={min}
                    max={max}
                    step={step}
                    value={priceDefaults[field]}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      if (Number.isFinite(value) && value >= min && value <= max) {
                        setPriceDefaults((current) => ({ ...current, [field]: value }));
                      }
                    }}
                    className="mt-1 w-full rounded-lg border border-mustard/60 px-3 py-2"
                  />
                </label>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setPriceDefaults(DEFAULT_PRICE_DISCOVERY_DEFAULTS)}
              className="mt-3 text-sm font-semibold text-cocoa underline underline-offset-2"
            >
              Reset defaults
            </button>
          </div>
        )}
      </section>
      {message && !editingId && (
        <p className="rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
          {message}
        </p>
      )}

      {products.length > 0 && (
        <div className="mt-5">
          <label className="block text-sm font-semibold text-cocoa" htmlFor="admin-product-search">
            Search products
          </label>
          <div className="mt-1 flex flex-col gap-2 sm:flex-row">
            <input
              id="admin-product-search"
              disabled={isAnalyzing}
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search by product, category, description, or variant"
              className="min-w-0 flex-1 rounded-xl border border-mustard/60 px-3 py-2"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                disabled={isAnalyzing}
                className="self-start rounded-full border border-cocoa/30 px-4 py-2 text-sm font-semibold text-cocoa"
              >
                Clear search
              </button>
            )}
          </div>
          <p className="mt-2 text-xs text-cocoa/55" aria-live="polite">
            Showing {filteredProducts.length} of {products.length} product
            {products.length === 1 ? '' : 's'}
            {productView === 'featured' && ' · Featured products'}
            {attentionFilter && ` · ${ATTENTION_FILTERS.find(filter => filter.id === attentionFilter)?.label}`}
            {patternFilter && ` · ${patternFilter === 'attached' ? 'Pattern attached' : 'No pattern attached'}`}
            {(searchQuery.trim() || attentionFilter || patternFilter || productView === 'featured') && ' · Show all products and clear filters to change display order'}
          </p>
        </div>
      )}

      {isLoading && products.length === 0 ? (
        <p className="py-10 text-center text-cocoa/60">Loading products…</p>
      ) : products.length === 0 ? (
        <p className="py-10 text-center text-cocoa/60">No products have been published yet.</p>
      ) : filteredProducts.length === 0 ? (
        <p className="py-10 text-center text-cocoa/60">
          {productView === 'featured'
            ? searchQuery.trim() ? `No featured products match “${searchQuery.trim()}”.` : 'No featured products yet. Edit a product and mark it Featured to include it here.'
            : patternFilter
            ? `No products ${patternFilter === 'attached' ? 'with' : 'without'} an attached pattern${searchQuery.trim() ? ` matching “${searchQuery.trim()}”` : ''}.`
            : attentionFilter
            ? attentionFilter === 'hidden' || attentionFilter === 'goodMargin'
              ? `No products match ${ATTENTION_FILTERS.find(filter => filter.id === attentionFilter)?.label.toLowerCase()}${searchQuery.trim() ? ` and “${searchQuery.trim()}”` : ''}.`
              : `No products need attention for ${ATTENTION_FILTERS.find(filter => filter.id === attentionFilter)?.label.toLowerCase()}${searchQuery.trim() ? ` matching “${searchQuery.trim()}”` : ''}.`
            : `No products match “${searchQuery.trim()}”.`}
        </p>
      ) : (
        <div className="mt-4 space-y-3 sm:mt-5 sm:space-y-4">
          {filteredProducts.map((product) => {
            const isEditing = editingId === product.id && draft;
            const isDeleting = deleteId === product.id;
            const isBusy = busyId === product.id;
            const hasChanges = Boolean(isEditing && ((savedDraft && JSON.stringify(draft) !== JSON.stringify(savedDraft)) || hasVariantChanges));
            const inputsForProduct = priceInputs[product.id] ?? createDefaultPriceInputs(product, priceDefaults);
            const goodMarginPrice = suggestGoodMarginPrice(inputsForProduct, priceDefaults);
            const editorPriceOutcome = isEditing
              ? calculatePriceAtSellingPrice(inputsForProduct, priceDefaults, draft.price)
              : null;
            const editorMinimumOrderQuantity = isEditing
              ? calculateMinimumOrderQuantity(inputsForProduct, priceDefaults, draft.price)
              : null;
            const priceDiscovery = <PriceDiscoveryPanel
              product={isEditing ? { ...product, ...draft } : product}
              defaults={priceDefaults}
              inputs={inputsForProduct}
              onInputsChange={inputs => setPriceInputs(current => ({ ...current, [product.id]: inputs }))}
              onSaveInputs={async inputs => {
                const saved = await saveProductPriceDiscoveryInputs(product, inputs);
                setProducts(current => current.map(item => item.id === saved.id ? saved : item));
                onPricingChanged?.();
              }}
              onApplyPrice={(price, profitMarginPercent, gstPercent, minimumOrderQuantity) => {
                if (isEditing) {
                  setDraft(current => current ? {
                    ...current, price: String(price), profitMarginPercent, gstPercent,
                    minimumOrderQuantity: String(minimumOrderQuantity ?? Number(current.minimumOrderQuantity)),
                  } : current);
                } else {
                  startEditing(product, price, profitMarginPercent, gstPercent, minimumOrderQuantity);
                }
                setMessage(`Suggested price for “${product.name}” is ready to review. Save changes to publish it.`);
              }}
            />;

            return (
              <article
                key={product.id}
                className="min-w-0 rounded-2xl border border-mustard/30 bg-cream/50 p-3 sm:p-4"
              >
                <div className="flex gap-3 sm:gap-4">
                  <img
                    src={getProductImageUrl(product.image, 160)}
                    alt={product.name}
                    loading="lazy"
                    decoding="async"
                    className="h-20 w-20 shrink-0 rounded-xl bg-cream object-cover sm:h-24 sm:w-24"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <h3 className="font-heading text-lg font-bold text-cocoa">{product.name}</h3>
                        <p className="text-sm text-cocoa/60">{product.category}</p>
                        {product.sku && <p className="text-sm text-cocoa/70">SKU: {product.sku}</p>}
                        <p aria-label={`${product.name} pieces sold`} className="mt-1 text-sm font-semibold text-cocoa">
                          Pieces sold (all time): {soldQuantities === null
                            ? salesError ? 'Unavailable' : 'Loading…'
                            : (soldQuantities.get(product.id) ?? 0).toLocaleString('en-IN')}
                        </p>
                        <div className="mt-2 rounded-xl border-2 border-mustard/50 bg-white p-3 shadow-sm">
                        {product.profitMarginPercent !== null
                          && product.profitMarginPercent !== undefined && (
                          <p
                            aria-label={`${product.name} profit margin`}
                            className="mt-1 text-sm font-semibold text-cocoa"
                          >
                            <MarginLabel margin={product.profitMarginPercent} className="inline-block text-base font-bold sm:text-lg">
                              Profit margin: {product.profitMarginPercent.toFixed(1)}%
                            </MarginLabel>
                            {product.gstPercent !== null
                              && product.gstPercent !== undefined
                              && product.price !== null && (
                              <> · GST {product.gstPercent}% ({formatRupees(
                                product.price * product.gstPercent / (100 + product.gstPercent),
                              )} included)</>
                            )}
                          </p>
                        )}
                        <p
                          aria-label={`${product.name} suggested price for minimum ${GOOD_MARGIN_PERCENT}% margin`}
                          className="mt-2 text-sm font-bold text-cocoa"
                        >
                          Suggested price for minimum {GOOD_MARGIN_PERCENT}% margin:
                          {goodMarginPrice === null ? (
                            <span className="mt-1 block text-xs font-medium text-cocoa/70">
                              Complete valid time, cost and GST inputs in Price discovery to calculate.
                            </span>
                          ) : (
                            <>
                              <span className="ml-2 inline-block rounded-lg bg-mustard/25 px-2 py-1 text-lg">
                                {formatRupees(goodMarginPrice)}
                              </span>
                              <span className="mt-1 block text-xs font-medium text-cocoa/70">
                                GST included · Estimate for 1 piece
                              </span>
                            </>
                          )}
                        </p>
                        </div>
                        <p className="mt-1 text-xs font-semibold text-cocoa/55">
                          {product.variants.length} variant{product.variants.length === 1 ? '' : 's'}
                        </p>
                        {attentionFilter === 'stock' && (
                          <p className="mt-1 text-xs font-semibold text-red-800">
                            {!product.inStock && 'Product marked out of stock. '}
                            {attention.get(product.id)?.lowStockCount ?? 0} low-stock variant(s) ·
                            {' '}{attention.get(product.id)?.outOfStockCount ?? 0} out-of-stock variant(s).
                            {' '}Open Edit to review variant stock.
                          </p>
                        )}
                        {!product.published && (
                          <span className="mt-1 inline-block rounded-full bg-cocoa/10 px-2 py-0.5 text-xs font-semibold text-cocoa">
                            Hidden
                          </span>
                        )}
                        {product.featured && (
                          <span className="ml-2 mt-1 inline-block rounded-full bg-cocoa px-2 py-0.5 text-xs font-bold text-cream">
                            ★ Featured
                          </span>
                        )}
                        {product.price !== null && (
                          <span className="ml-2 mt-1 inline-block rounded-full bg-mustard/40 px-2 py-0.5 text-xs font-semibold text-cocoa">
                            ₹{product.price}
                            {product.showPrice ? '' : ' (hidden)'}
                          </span>
                        )}
                        <span
                          aria-label={`${product.name} minimum order: ${product.minimumOrderQuantity ?? 1} piece${(product.minimumOrderQuantity ?? 1) === 1 ? '' : 's'}`}
                          className="ml-2 mt-1 inline-block rounded-full border border-cocoa/15 bg-white px-2 py-0.5 text-xs font-semibold text-cocoa"
                        >
                          Min. order: {product.minimumOrderQuantity ?? 1} piece{(product.minimumOrderQuantity ?? 1) === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 min-[430px]:grid-cols-3 sm:flex sm:flex-wrap sm:justify-end">
                        <button
                          type="button"
                          onClick={() => void moveProduct(product, -1)}
                          disabled={
                            busyId !== null ||
                            isAnalyzing ||
                            Boolean(searchQuery.trim()) ||
                            attentionFilter !== null || patternFilter !== null ||
                            productView === 'featured' ||
                            products.findIndex((item) => item.id === product.id) === 0
                          }
                          aria-label={`Move ${product.name} up`}
                          className="min-h-11 rounded-full border-2 border-cocoa/30 px-3 py-2 text-sm font-semibold text-cocoa disabled:opacity-40 sm:px-4"
                        >
                          Move up
                        </button>
                        <button
                          type="button"
                          onClick={() => void moveProduct(product, 1)}
                          disabled={
                            busyId !== null ||
                            isAnalyzing ||
                            Boolean(searchQuery.trim()) ||
                            attentionFilter !== null || patternFilter !== null ||
                            productView === 'featured' ||
                            products.findIndex((item) => item.id === product.id) ===
                              products.length - 1
                          }
                          aria-label={`Move ${product.name} down`}
                          className="min-h-11 rounded-full border-2 border-cocoa/30 px-3 py-2 text-sm font-semibold text-cocoa disabled:opacity-40 sm:px-4"
                        >
                          Move down
                        </button>
                        <button
                          type="button"
                          onClick={() => void copyProductLink(product)}
                          disabled={isBusy || isAnalyzing}
                          className="min-h-11 rounded-full border-2 border-cocoa/30 px-3 py-2 text-sm font-semibold text-cocoa disabled:opacity-60 sm:px-4"
                        >
                          {copiedId === product.id ? 'Copied!' : 'Copy link'}
                        </button>
                        {product.published && <MarketingSocialPosts initialProduct={product} disabled={isBusy || isAnalyzing} />}
                        <ProductPatternManager product={product} disabled={isBusy || isAnalyzing} onClose={() => setPatternRefresh(value => value + 1)} />
                        <ProductReferenceVideo product={product} disabled={isBusy || isAnalyzing} />
                        <button
                          type="button"
                          onClick={() => startEditing(product)}
                          disabled={isBusy || isAnalyzing}
                          className="min-h-11 rounded-full border-2 border-mustard px-3 py-2 text-sm font-semibold text-cocoa disabled:opacity-60 sm:px-4"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteId(product.id);
                            setEditingId(null);
                            setDraft(null);
                          }}
                          disabled={isBusy || isAnalyzing}
                          className="min-h-11 rounded-full border-2 border-red-300 px-3 py-2 text-sm font-semibold text-red-700 disabled:opacity-60 sm:px-4"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {!isEditing && priceDiscovery}

                {isDeleting && (
                  <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4">
                    <p className="text-sm font-semibold text-red-800">
                      Remove “{product.name}” permanently? This cannot be undone.
                    </p>
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() => void removeProduct(product)}
                        disabled={isBusy}
                        className="rounded-full bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                      >
                        {isBusy ? 'Removing…' : 'Yes, remove'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteId(null)}
                        disabled={isBusy}
                        className="rounded-full border border-cocoa/30 px-4 py-2 text-sm font-semibold text-cocoa"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {isEditing && (
                  <AdminDialog title={`Edit ${product.name}`} busy={isBusy || isAnalyzing || variantBusy} headerAction={
                    <span title={saveBlocked ? 'Reopen the editor before saving' : addingVariant ? 'Finish or cancel the new variant first' : !hasChanges ? 'No changes to save' : undefined}
                      tabIndex={!hasChanges || saveBlocked || addingVariant ? 0 : undefined} role={!hasChanges || saveBlocked || addingVariant ? 'note' : undefined}
                      aria-label={saveBlocked ? 'Reopen the editor before saving' : addingVariant ? 'Finish or cancel the new variant first' : !hasChanges ? 'No changes to save' : undefined}>
                      <button type="submit" form={`edit-product-${product.id}`} disabled={isBusy || isAnalyzing || variantBusy || addingVariant || saveBlocked || !hasChanges}
                        className="min-h-11 rounded-full bg-cocoa px-4 py-2 text-sm font-semibold text-cream disabled:opacity-60">
                        {isBusy ? 'Saving…' : 'Save changes'}
                      </button>
                    </span>
                  } onClose={() => {
                    if ((hasChanges || addingVariant) && !window.confirm('Discard unsaved product and variant changes?')) return;
                    setEditingId(null);
                    setDraft(null);
                    setSavedDraft(null);
                    setHasVariantChanges(false);
                    setSaveBlocked(false);
                  }}>
                  <div className="p-4">
                  {(error || loadError) && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error || loadError}</p>}
                  {message && <p role="status" className="mb-4 rounded-xl bg-green-50 p-3 text-sm text-green-800">{message}</p>}
                  <fieldset disabled={isBusy || isAnalyzing}>{priceDiscovery}</fieldset>
                  <form
                    id={`edit-product-${product.id}`}
                    className="mt-4 grid gap-4 border-t border-mustard/30 pt-4 sm:grid-cols-2"
                    onSubmit={(event) => void saveProduct(event, product)}
                  >
                    <fieldset disabled={isBusy || isAnalyzing || saveBlocked} className="contents">
                    <label className="text-sm font-semibold text-cocoa">
                      Product name <RequiredMark />
                      <input
                        value={draft.name}
                        onChange={(event) =>
                          setDraft((current) =>
                            current ? { ...current, name: event.target.value } : current,
                          )
                        }
                        required
                        minLength={2}
                        maxLength={100}
                        className="mt-1 w-full rounded-xl border border-mustard/60 px-3 py-2"
                      />
                    </label>
                    <label className="text-sm font-semibold text-cocoa">
                      Category <RequiredMark />
                      <select
                        required
                        value={draft.category}
                        onChange={(event) =>
                          setDraft((current) =>
                            current
                              ? { ...current, category: event.target.value as Category }
                              : current,
                          )
                        }
                        className="mt-1 w-full rounded-xl border border-mustard/60 bg-white px-3 py-2"
                      >
                        {categories.map((category) => (
                          <option key={category}>{category}</option>
                        ))}
                      </select>
                    </label>
                    <div className="text-sm font-semibold text-cocoa sm:col-span-2">
                      <label htmlFor={`product-description-${product.id}`}>Description <RequiredMark /></label>
                      <RichTextEditor
                        label="Description"
                        id={`product-description-${product.id}`}
                        value={draft.description}
                        onChange={description => setDraft(current =>
                          current ? { ...current, description } : current)}
                        required
                        maxLength={1000}
                        className="mt-1"
                      />
                    </div>
                    <label className="text-sm font-semibold text-cocoa">
                      Price (₹) {draft.showPrice && <RequiredMark />}
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        required={draft.showPrice}
                        step={1}
                        value={draft.price}
                        aria-describedby={`product-price-help-${product.id}`}
                        onChange={(event) => {
                          const price = event.target.value;
                          const outcome = calculatePriceAtSellingPrice(
                            inputsForProduct,
                            priceDefaults,
                            price,
                          );
                          setDraft((current) => current
                            ? {
                                ...current,
                                price,
                                profitMarginPercent: outcome?.profitMarginPercent ?? null,
                                gstPercent: outcome ? Number(inputsForProduct.gstPercent) : null,
                              }
                            : current);
                        }}
                        placeholder="e.g. 349"
                        className="mt-1 w-full rounded-xl border border-mustard/60 px-3 py-2"
                      />
                    </label>
                    <p id={`product-price-help-${product.id}`} className="text-xs text-cocoa/70">
                      Click Save changes to publish this price. Saving price discovery inputs only saves costs.
                      Variants with their own price keep that price; leave the variant price blank to use this product price.
                    </p>
                    {editorPriceOutcome && (
                      <p
                        aria-live="polite"
                        aria-label={`${product.name} price override GST and margin`}
                        className="rounded-lg bg-cream p-3 text-sm text-cocoa sm:col-span-2"
                      >
                        At the selected {inputsForProduct.gstPercent}% GST rate,
                        {' '}{formatRupees(editorPriceOutcome.gstAmount)} GST is included in this price.
                        {' '}Estimated gateway fee: {formatRupees(editorPriceOutcome.gatewayFee)}.
                        {' '}<MarginLabel margin={editorPriceOutcome.profitMarginPercent} className="inline-block">
                          Estimated profit margin: {editorPriceOutcome.profitMarginPercent?.toFixed(1)}%.
                        </MarginLabel>
                        {' '}GST amount and fee update automatically with the price; the GST rate stays unchanged.
                      </p>
                    )}
                    <label className="text-sm font-semibold text-cocoa">
                      Minimum pieces per order <RequiredMark />
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={99}
                        required
                        step={1}
                        value={draft.minimumOrderQuantity}
                        onChange={(event) =>
                          setDraft((current) => current
                            ? { ...current, minimumOrderQuantity: event.target.value }
                            : current)
                        }
                        className="mt-1 w-full rounded-xl border border-mustard/60 px-3 py-2"
                      />
                      <span className="mt-1 block text-xs font-normal text-cocoa/60">
                        {editorMinimumOrderQuantity === null
                          ? 'Current price and costs cannot reach the target margin at any order quantity.'
                          : editorMinimumOrderQuantity > 99
                            ? `At least ${editorMinimumOrderQuantity} pieces are needed, beyond the 99-piece cart limit.`
                            : `Price discovery recommends ${editorMinimumOrderQuantity} piece${editorMinimumOrderQuantity === 1 ? '' : 's'} for the target margin.`}
                      </span>
                    </label>
                    {editorMinimumOrderQuantity !== null && editorMinimumOrderQuantity <= 99
                      && editorMinimumOrderQuantity !== Number(draft.minimumOrderQuantity) && (
                      <button
                        type="button"
                        onClick={() => setDraft((current) => current
                          ? { ...current, minimumOrderQuantity: String(editorMinimumOrderQuantity) }
                          : current)}
                        className="self-end rounded-full border border-cocoa/30 px-4 py-2 text-sm font-semibold text-cocoa"
                      >
                        Use recommended minimum
                      </button>
                    )}
                    <div className="sm:col-span-2">
                      <ProductDetailsEditor
                        key={product.id}
                        value={draft}
                        categories={categories}
                        imageUrl={product.variants[0]?.image || product.image}
                        disabled={isBusy}
                        requirePublishDetails={!product.published && draft.published}
                        onBusyChange={setIsAnalyzing}
                        onChange={(patch) => setDraft((current) => current ? { ...current, ...patch } : current)}
                      />
                    </div>
                    <GoogleProductCategoryEditor key={`google-category-${product.id}`} product={product}
                      disabled={isBusy} value={draft.googleProductCategory}
                      changed={draft.name !== product.name || draft.category !== product.category ||
                        draft.description !== product.description || draft.materials !== (product.materials ?? '') ||
                        draft.includedItems !== (product.includedItems ?? '')}
                      onChange={googleProductCategory => setDraft(current => current ? { ...current, googleProductCategory } : current)} />
                    <ProductVideoManager key={`video-${product.id}`} product={product} />
                    <div className="flex flex-wrap items-center gap-5 sm:col-span-2">
                      <label className="flex items-center gap-2 text-sm font-semibold text-cocoa">
                        <input
                          type="checkbox"
                          checked={draft.showPrice}
                          onChange={(event) =>
                            setDraft((current) =>
                              current ? { ...current, showPrice: event.target.checked } : current,
                            )
                          }
                          className="h-4 w-4 accent-cocoa"
                        />
                        Show price in catalogue
                      </label>
                      <label className="flex items-center gap-2 text-sm font-semibold text-cocoa">
                        <input
                          type="checkbox"
                          checked={draft.featured}
                          onChange={(event) =>
                            setDraft((current) =>
                              current
                                ? { ...current, featured: event.target.checked }
                                : current,
                            )
                          }
                          className="h-4 w-4 accent-cocoa"
                        />
                        Featured product
                      </label>
                      <label className="flex items-center gap-2 text-sm font-semibold text-cocoa">
                        <input
                          type="checkbox"
                          checked={draft.published}
                          onChange={(event) =>
                            setDraft((current) =>
                              current ? { ...current, published: event.target.checked } : current,
                            )
                          }
                          className="h-4 w-4 accent-cocoa"
                        />
                        Visible in catalogue
                      </label>
                    </div>
                    <div className="flex gap-2 sm:col-span-2">
                      <button
                        type="button"
                        onClick={() => {
                          if ((hasChanges || addingVariant) && !window.confirm('Discard unsaved product and variant changes?')) return;
                          setEditingId(null);
                          setDraft(null);
                          setSavedDraft(null);
                          setHasVariantChanges(false);
                          setSaveBlocked(false);
                        }}
                        disabled={isBusy || isAnalyzing || variantBusy}
                        className="rounded-full border border-cocoa/30 px-5 py-2 text-sm font-semibold text-cocoa"
                      >
                        Cancel
                      </button>
                    </div>
                    </fieldset>
                  </form>
                  <fieldset disabled={isBusy || isAnalyzing || saveBlocked}>
                    <ProductVariantManager ref={variantEditor} product={product} onSaved={handleVariantSaved}
                      mainPriceInputs={inputsForProduct} mainPrice={draft.price} priceDefaults={priceDefaults}
                      onPendingChange={setHasVariantChanges} onBusyChange={setVariantBusy} onAddingChange={setAddingVariant} />
                  </fieldset>
                  </div>
                  </AdminDialog>
                )}
              </article>
            );
          })}
        </div>
      )}
        </div>
      )}
    </section>
  );
}
