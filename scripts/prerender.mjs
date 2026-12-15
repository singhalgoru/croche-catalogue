/**
 * Renders the published catalogue into the built HTML.
 *
 * The catalogue is a client-rendered SPA, so without this step the only thing
 * a crawler receives is an empty shell: every product name, price and
 * description arrives later over the Supabase API. AI crawlers such as GPTBot,
 * ClaudeBot and PerplexityBot do not run JavaScript, so none of the catalogue
 * was visible to them.
 *
 * After `vite build` this script:
 *   - replaces the shell markers in dist/index.html with the real catalogue,
 *   - writes a standalone static page per product under dist/p/<reference>/,
 *   - regenerates dist/sitemap.xml so those pages are discoverable.
 *
 * React replaces the injected markup when it mounts, so visitors still get the
 * interactive app and the rendered text always matches what a person sees.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import storeContent from '../src/content/storeContent.json' with { type: 'json' };
import bulkOrders from '../src/content/bulkOrders.json' with { type: 'json' };
import styleGuide from '../src/content/styleGuide.json' with { type: 'json' };
import { getProductMetaTitle } from '../src/utils/productMetaTitle.js';
import { collectionDisplayName, collectionPath } from '../src/utils/collectionLink.js';
import { publicSubcollections, subcollectionPath } from '../src/utils/focusedCollections.ts';
import { getCategoryImage } from '../src/utils/categoryImage.js';
import { getBestsellerProducts, getFeaturedProducts, getSpotlightProduct } from '../src/utils/productCollections.js';
import { testimonialPath } from '../src/utils/testimonialLink.js';
import googleReviews from '../src/content/googleReviews.json' with { type: 'json' };
import { fetchVideoUploadDate, renderVideoPage, videoPath, videoPlayer, videoSchema, videoSitemapEntry } from './video-pages.mjs';
import { instagramHomepagePostLimit } from '../supabase/functions/_shared/instagramFeed.ts';
import { getProductFaq } from '../src/utils/productFaq.ts';
import { getGiftBandItems, getGiftPairingSuggestions } from '../src/utils/giftPicks.ts';
import { getProductDeliveryBullets, productOrderingBullets } from '../src/utils/productDisclosureBullets.ts';
import { parseRichTextBlocks, parseRichTextInline, richTextToPlainText } from '../src/utils/richText.ts';
import { getGuideImageUrl } from '../src/utils/guideImage.ts';
import { getVariantMetaDescription } from '../src/utils/metaDescription.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const ORIGIN = 'https://luviacreations.com';
const FALLBACK_WHATSAPP_NUMBER = '919205907350';

export const injectHomepageInstagramSnapshot = (html, snapshot) => snapshot
  ? html.replace('</head>', `<script id="instagram-snapshot" type="application/json">${JSON.stringify({
    ...snapshot, posts: snapshot.posts.slice(0, instagramHomepagePostLimit),
  }).replace(/</g, '\\u003c')}</script></head>`)
  : html;

const PRODUCT_SELECT =
  'id,public_slug,name,card_name,seo_heading,seo_title,category,description,seo_description,materials,dimensions,included_items,care_instructions,custom_faq,google_product_category,price,regular_price,discount_percent,show_price,color,in_stock,featured,image_url,image_path,published,published_at,updated_at,sort_order,created_at,' +
  'product_variants(id,public_slug,name,color,price,regular_price,in_stock,available_quantity,image_url,image_path,sort_order,product_variant_images(id,image_url,image_path,sort_order)),product_making_videos(video_url,poster_url,duration_seconds,width,height,title)';

// --- helpers mirrored from src/ (scripts/prerender.test.ts asserts parity) ---

export const getProductMetaDescription = (product) => {
  if (product.seoDescription?.trim()) return product.seoDescription.trim();
  const text = richTextToPlainText(product.description).replace(/\s+/g, ' ').trim();
  if (/[.!?]$/.test(text) && text.length <= 160) return text;
  const first = text.match(/^.+?[.!?](?=\s|$)/)?.[0];
  if (first && first.length <= 160) return first;
  const name = product.name.replace(/\s+/g, ' ').trim();
  const category = product.category.replace(/\s+/g, ' ').trim();
  return `${name}: handmade crochet from Luvia Creations' ${category} collection. Shipped across India.`;
};

export const toProductSlug = (product) =>
  product.publicSlug || product.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `product-${String(product.id).replace(/-/g, '').slice(0, 8)}`;

export const toProductReference = (product) => {
  const slug = product.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || product.id;
  const id = product.id.toLowerCase();
  return slug === id ? id : `${slug}--${id}`;
};

export const toVariantSlug = (variant) => !variant ? 'standard' : variant.publicSlug || variant.name
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '') || `variant-${String(variant.id).toLowerCase().replace(/-/g, '').slice(0, 8)}`;

export const variantShareProduct = (product, variant) => ({
  ...product,
  seoTitle: undefined,
  seoHeading: undefined,
  seoDescription: getVariantMetaDescription(product.name, variant.name, getProductMetaDescription(product)),
  name: product.variants.length > 1 ? `${product.name} — ${variant.name}` : product.name,
  image: variant.image || product.image,
  price: product.price === null ? null : variant.price ?? product.price,
  regularPrice: variant.price !== null ? variant.regularPrice : product.regularPrice,
  inStock: variant.inStock,
  variants: [variant],
  catalogueReference: toProductSlug(product),
  url: `${ORIGIN}/p/${toProductSlug(product)}/variant/${toVariantSlug(variant)}/`,
});

const PUBLIC_IMAGE_PATH = '/storage/v1/object/public/product-images/';
const RENDER_IMAGE_PATH = '/storage/v1/render/image/public/product-images/';
const LEGACY_CATALOGUE_IMAGE_PATH = '/croche-catalogue/images/';

export const getProductImageUrl = (source, width) => {
  let url;
  try {
    url = new URL(source);
  } catch {
    return source;
  }

  if (
    url.protocol === 'https:' &&
    url.hostname.endsWith('.supabase.co') &&
    url.pathname.startsWith(PUBLIC_IMAGE_PATH)
  ) {
    url.pathname = url.pathname.replace(PUBLIC_IMAGE_PATH, RENDER_IMAGE_PATH);
    url.searchParams.set('width', String(width));
    url.searchParams.set('quality', '75');
    url.searchParams.set('resize', 'contain');
    return url.toString();
  }

  const R2_IMAGE_WIDTHS = [160, 480, 960];
  if (
    url.protocol === 'https:' &&
    (url.hostname === 'images.luviacreations.com' || url.hostname.endsWith('.r2.dev')) &&
    /^\/products\/(?:[^/]+\/)+[^/]+\.webp$/.test(url.pathname)
  ) {
    const size = R2_IMAGE_WIDTHS.find((candidate) => candidate >= width);
    if (size) url.pathname = url.pathname.replace(/\.webp$/, `-w${size}.webp`);
    return url.toString();
  }

  if (
    url.hostname === 'singhalgoru.github.io' &&
    url.pathname.startsWith(LEGACY_CATALOGUE_IMAGE_PATH)
  ) {
    return `${ORIGIN}${url.pathname.replace('/croche-catalogue', '')}${url.search}`;
  }

  return source;
};

// --- rendering ---

export const escapeHtml = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const renderInlineRichText = tokens => tokens.map(token => token.type === 'text'
  ? escapeHtml(token.value)
  : `<${token.type}>${renderInlineRichText(token.children)}</${token.type}>`).join('');

const renderRichText = value => parseRichTextBlocks(value).map(block => {
  const lines = block.lines.map(line => renderInlineRichText(parseRichTextInline(line)));
  return block.type === 'paragraph'
    ? `<p>${lines.join('<br>')}</p>`
    : `<${block.type}>${lines.map(line => `<li>${line}</li>`).join('')}</${block.type}>`;
}).join('');

export const renderGoogleReviewLink = (review = googleReviews) =>
  `<a href="${escapeHtml(review.writeReviewUrl)}" target="_blank" rel="noopener noreferrer"><img src="/images/google-g-192.png" alt="" width="48" height="48" loading="lazy" style="width:48px;height:48px;background:#fff;border-radius:8px;vertical-align:middle"> Review us on Google</a>`;

/** Keeps meta descriptions within the ~160 characters search engines show. */
export const truncate = (value, limit) => {
  const text = String(value).replace(/\s+/g, ' ').trim();
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > limit * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
};

const formatPrice = (value) => `₹${value.toLocaleString('en-IN')}`;

const toProduct = (row) => {
  const video = Array.isArray(row.product_making_videos) ? row.product_making_videos[0] : row.product_making_videos;
  const variants = [...(row.product_variants ?? [])].sort(
    (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0),
  );
  return {
    id: row.id,
    publicSlug: row.public_slug ?? undefined,
    name: row.name.trim(),
    cardName: row.card_name?.trim() || undefined,
    seoHeading: row.seo_heading?.trim() || undefined,
    seoTitle: row.seo_title?.trim() || undefined,
    category: row.category ?? 'Crochet',
    description: row.description ?? '',
    seoDescription: row.seo_description?.trim() || undefined,
    googleProductCategory: row.google_product_category ?? undefined,
    materials: row.materials?.trim() || undefined,
    dimensions: row.dimensions?.trim() || undefined,
    includedItems: row.included_items?.trim() || undefined,
    careInstructions: row.care_instructions?.trim() || undefined,
    customFaq: row.custom_faq ?? [],
    makingVideo: video ? {
      title: video.title,
      videoUrl: video.video_url,
      posterUrl: video.poster_url,
      durationSeconds: Number(video.duration_seconds),
      width: video.width,
      height: video.height,
    } : undefined,
    price: row.show_price === false ? null : (row.price ?? null),
    showPrice: row.show_price !== false,
    regularPrice: row.regular_price ?? null,
    discountPercent: row.discount_percent ?? 0,
    featured: row.featured === true,
    sortOrder: row.sort_order ?? undefined,
    inStock: variants.length > 0
      ? variants.some((variant) => variant.in_stock !== false && variant.available_quantity > 0)
      : row.in_stock !== false,
    image: row.image_url ?? '',
    publishedAt: row.published_at ?? null,
    updatedAt: row.updated_at ?? null,
    createdAt: row.created_at ?? null,
    variants: variants.map((variant) => ({
      id: variant.id,
      publicSlug: variant.public_slug ?? undefined,
      name: variant.name ?? variant.color ?? '',
      image: variant.image_url ?? '',
      images: [...(variant.product_variant_images ?? [])]
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
        .map((image) => image.image_url).filter(Boolean),
      price: variant.price ?? null,
      regularPrice: variant.regular_price ?? null,
      inStock: variant.in_stock !== false && variant.available_quantity > 0,
      availableQuantity: variant.available_quantity ?? 0,
    })),
  };
};

/** Lowest and highest asking price across variants, for schema.org offers. */
const priceRange = (product) => {
  if (product.price === null || product.showPrice === false) return null;
  const prices = product.variants
    .map((variant) => variant.price ?? product.price)
    .filter((price) => typeof price === 'number');
  const all = prices.length > 0 ? prices : [product.price];
  return { low: Math.min(...all), high: Math.max(...all) };
};

const whatsappLink = (product, number) =>
  `https://wa.me/${number}?text=${encodeURIComponent(
    `Hi Luvia, I'm interested in ${product.name}.\n\n${productUrl(product)}`,
  )}`;

const productUrl = (product) => product.url ?? `${ORIGIN}/p/${toProductSlug(product)}/`;

const availability = (product) =>
  product.inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock';

const productJsonLd = (product, showCategoryLink = true) => {
  const range = priceRange(product);
  const url = productUrl(product);
  const shippingDetails = {
    '@type': 'OfferShippingDetails',
    hasShippingService: { '@id': `${ORIGIN}/#india-shipping` },
  };
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': `${url}#product`,
    name: product.name,
    description: richTextToPlainText(product.description),
    category: product.category,
    url,
    image: product.image ? getProductImageUrl(product.image, 960) : undefined,
    brand: { '@type': 'Brand', name: 'Luvia Creations' },
    material: product.materials?.trim() || undefined,
    additionalProperty: {
      '@type': 'PropertyValue',
      name: 'Handmade',
      value: 'Yes',
    },
  };

  if (product.variants.length > 1) {
    data.hasVariant = product.variants.map((variant) => ({
      '@type': 'Product',
      name: `${product.name} — ${variant.name}`,
    }));
  }

  if (range) {
    data.offers =
      range.low === range.high
        ? {
            '@type': 'Offer',
            price: String(range.low),
            priceCurrency: 'INR',
            availability: availability(product),
            itemCondition: 'https://schema.org/NewCondition',
            url,
            seller: { '@id': `${ORIGIN}/#store` },
            hasMerchantReturnPolicy: { '@id': `${ORIGIN}/#return-policy` },
            shippingDetails,
          }
        : {
            '@type': 'AggregateOffer',
            lowPrice: String(range.low),
            highPrice: String(range.high),
            offerCount: String(product.variants.length),
            priceCurrency: 'INR',
            availability: availability(product),
            itemCondition: 'https://schema.org/NewCondition',
            url,
            seller: { '@id': `${ORIGIN}/#store` },
            hasMerchantReturnPolicy: { '@id': `${ORIGIN}/#return-policy` },
            shippingDetails,
          };
  }

  return {
    '@context': 'https://schema.org',
    '@graph': [
      data,
      {
        '@type': 'MerchantReturnPolicy',
        '@id': `${ORIGIN}/#return-policy`,
        description: 'In India, returns are accepted only for confirmed defective, damaged or incorrect items. Contact Luvia within 2 days of delivery and return the item within 7 days.',
        applicableCountry: 'IN',
        merchantReturnLink: `${ORIGIN}/return-policy/`,
      },
      {
        '@type': 'ShippingService',
        '@id': `${ORIGIN}/#india-shipping`,
        name: 'India online checkout shipping',
        description: 'Free shipping when the items subtotal after coupon discounts is at least ₹500. Below ₹500, shipping depends on the current courier estimate or the checkout fallback.',
        handlingTime: {
          '@type': 'ServicePeriod',
          duration: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 5, unitCode: 'DAY' },
        },
        shippingConditions: {
          '@type': 'ShippingConditions',
          shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'IN' },
          orderValue: { '@type': 'MonetaryAmount', currency: 'INR', minValue: 500 },
          shippingRate: { '@type': 'MonetaryAmount', currency: 'INR', value: 0 },
        },
      },
      ...(product.makingVideo ? [videoSchema(product)] : []),
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${ORIGIN}/` },
          ...(showCategoryLink ? [{ '@type': 'ListItem', position: 2, name: product.category, item: `${ORIGIN}${collectionPath(product.category)}` }] : []),
          { '@type': 'ListItem', position: showCategoryLink ? 3 : 2, name: product.name, item: url },
        ],
      },
    ],
  };
};

/**
 * JSON-LD is embedded in a <script> element, so `<` and the closing sequence
 * must not be able to terminate it early.
 */
const jsonLdScript = (data) =>
  `<script type="application/ld+json">${JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/\u2028|\u2029/g, '')}</script>`;

const groupByCategory = (products) => {
  const groups = new Map();
  for (const product of products) {
    const list = groups.get(product.category);
    if (list) list.push(product);
    else groups.set(product.category, [product]);
  }
  return [...groups];
};

const catalogueDescription = () =>
  storeContent.homepage.description;

const stockLabel = (product) => product.inStock ? 'In stock' : 'Out of stock';

const priceLabel = (product) => {
  const range = priceRange(product);
  return !range
    ? 'Price on request'
    : range.low === range.high
      ? formatPrice(range.low)
      : `${formatPrice(range.low)} – ${formatPrice(range.high)}`;
};

const discountMarkup = (product) => {
  if (!product.discountPercent || product.price === null || !product.regularPrice || product.regularPrice <= product.price) return '';
  const regular = {
    ...product, price: product.regularPrice,
    variants: product.variants.map(variant => ({ ...variant, price: variant.regularPrice ?? null })),
  };
  return `<p><del>${escapeHtml(priceLabel(regular))}</del> <strong>${product.discountPercent}% off</strong></p>`;
};

const markdownText = (value) =>
  String(value).replace(/\s+/g, ' ').trim().replace(/[\\`*_[\]<>#]/g, '\\$&');

const whatsappContactDetails = (number) => {
  const digits = String(number).replace(/\D/g, '');
  if (!digits) throw new Error('WhatsApp contact number must contain digits.');
  const display = /^91\d{10}$/.test(digits)
    ? `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`
    : `+${digits}`;
  return { digits, display };
};

const renderLlms = (template, products, whatsappNumber = FALLBACK_WHATSAPP_NUMBER, categorySettings = [], publicPages = [],
  customerLove = { testimonials: [], lastmod: null }) => {
  const marker = /<!--catalogue-->[\s\S]*?<!--\/catalogue-->/;
  if (!marker.test(template)) throw new Error('llms.txt is missing the <!--catalogue--> markers');
  const orderingMarker = /<!--india-ordering-->[\s\S]*?<!--\/india-ordering-->/;
  if (!orderingMarker.test(template)) throw new Error('llms.txt is missing the <!--india-ordering--> markers');
  // Seasonal collections hold products by membership, not by product.category.
  const seasonal = categorySettings
    .filter(category => category.isSeasonal && category.visible !== false)
    .sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name))
    .map(category => [category.name, products.filter(product => category.productIds?.includes(product.id))])
    .filter(([, items]) => items.length > 0);
  const seasonalNames = new Set(seasonal.map(([name]) => name));
  const hiddenNames = new Set(categorySettings.filter(category => category.visible === false).map(category => category.name));
  const categories = [...seasonal, ...groupByCategory(products).filter(([name]) => !seasonalNames.has(name))];
  const listing = [
    'Prices are in INR. Variant prices may differ; confirm current price and availability on the linked product page.',
    ...categories.map(([category, items]) => {
      const image = getCategoryImage(items, categorySettings.find(settings => settings.name === category));
      return [
      `## ${markdownText(category)}`,
      ...(hiddenNames.has(category) ? [] : [`Collection: [${markdownText(category)}](${ORIGIN}${collectionPath(category)}).`]),
      ...(categorySettings.find(settings => settings.name === category)
        ? publicSubcollections(categorySettings.find(settings => settings.name === category), products)
          .map(item => `Sub-collection: [${markdownText(item.title)}](${ORIGIN}${subcollectionPath(item)}).`)
        : []),
      ...(() => {
        const priced = hiddenNames.has(category) ? [] : getGiftBandItems(items, 0, null);
        if (!priced.length) return [];
        const low = Math.min(...priced.map(item => item.low));
        const high = Math.max(...priced.map(item => item.high));
        return [`Price range: ${formatPrice(low)}${low !== high ? ` – ${formatPrice(high)}` : ''}. Prices and options may change.`];
      })(),
      ...(!hiddenNames.has(category) && /^https:\/\//.test(image) ? [`Collection image: ${getProductImageUrl(image, 960)}`] : []),
      ...(seasonalNames.has(category)
        ? [`Seasonal collection: [${markdownText(category)}](${ORIGIN}${collectionPath(category)}). Products also appear under their regular categories.`]
        : []),
      ...items.map((product) =>
        `- [${markdownText(product.name)}](${productUrl(product)}): ${priceLabel(product)}. ${stockLabel(product)}.${product.makingVideo
          ? ` [Making video](${ORIGIN}${videoPath(product)}).` : ''}`,
      ),
      ].join('\n');
    }),
  ].join('\n\n');
  const contact = whatsappContactDetails(whatsappNumber);
  const pagesMarker = /<!--public-pages-->[\s\S]*?<!--\/public-pages-->/;
  if (!pagesMarker.test(template)) throw new Error('llms.txt is missing the <!--public-pages--> markers');
  const links = publicPages.map(({ pathname, title }) =>
    `- [${markdownText(title)}](${ORIGIN}${pathname})`).join('\n');
  const storiesMarker = /<!--customer-love-->[\s\S]*?<!--\/customer-love-->/;
  if (!storiesMarker.test(template)) throw new Error('llms.txt is missing the <!--customer-love--> markers');
  const stories = customerLove.testimonials;
  const storyText = text => {
    const characters = Array.from(text.replace(/\s+/g, ' ').trim());
    return characters.length > 200 ? `${characters.slice(0, 200).join('').trimEnd()}...` : characters.join('');
  };
  const storyListing = stories.length ? [
    `${stories.length} customer ${stories.length === 1 ? 'story is' : 'stories are'} published on [Customer Love](${ORIGIN}/customer-love/)${
      customerLove.lastmod ? ` (last updated ${customerLove.lastmod})` : ''}. Stories are shared with permission; they are not star ratings or verified-purchase reviews.`,
    ...stories.map(entry => {
      const tagged = products.filter(product => entry.product_ids.includes(product.id));
      return `- [${markdownText(entry.display_name)}](${ORIGIN}${testimonialPath(entry)}): "${
        markdownText(storyText(entry.quote))}"${tagged.length
        ? ` Related: ${tagged.map(product => `[${markdownText(product.name)}](${productUrl(product)})`).join(', ')}.` : ''}`;
    }),
  ].join('\n') : `Customer stories shared with permission will appear on [Customer Love](${ORIGIN}/customer-love/).`;
  return template
    .replace(orderingMarker, () => `Q: When is shipping free in India?\nA: ${storeContent.shipping}\n\nQ: When will my order be dispatched?\nA: ${storeContent.dispatch}`)
    .replace(pagesMarker, () => links)
    .replace(storiesMarker, () => storyListing)
    .replace(marker, () => listing)
    .replaceAll('{{WHATSAPP_DISPLAY_NUMBER}}', contact.display)
    .replaceAll('{{WHATSAPP_NUMBER}}', contact.digits);
};

const INITIAL_NEW_PRODUCT_DURATION_MS = 3 * 24 * 60 * 60 * 1000;

const compareInitialProducts = (left, right, now = Date.now()) => {
  const isNew = (product) => {
    const publishedAt = Date.parse(product.publishedAt);
    const age = now - publishedAt;
    return Number.isFinite(publishedAt) && age >= 0 && age < INITIAL_NEW_PRODUCT_DURATION_MS;
  };
  return Number(Boolean(right.featured)) - Number(Boolean(left.featured))
    || Number(isNew(right)) - Number(isNew(left))
    || (left.sortOrder ?? 0) - (right.sortOrder ?? 0);
};

const SHELL_STYLE = `<style>
.catalogue-shell{background:#fffaf0;color:#5d4037;font-family:"Quicksand Variable","Segoe UI",sans-serif;line-height:1.55}
.catalogue-shell *{box-sizing:border-box}
.catalogue-shell h1,.catalogue-shell h2,.catalogue-shell h3,.catalogue-shell h4{font-family:"Baloo 2 Variable","Segoe UI",sans-serif;font-weight:700;line-height:1.2}
.catalogue-shell h1{font-size:clamp(1.35rem,3vw,2rem);margin:1rem 0 .75rem}
.catalogue-shell h2{font-size:1.45rem;margin:0 0 .75rem}
.catalogue-shell h3{font-size:1.25rem;margin:0 0 .75rem}
.catalogue-shell h4{font-size:1.1rem;margin:0 0 .5rem}
.catalogue-shell p{margin:0 0 .75rem}
.catalogue-shell a{color:inherit;text-decoration:underline;text-underline-offset:3px}
.catalogue-shell a:focus-visible,.catalogue-shell summary:focus-visible{outline:3px solid #5d4037;outline-offset:3px}
.catalogue-shell .shell-announcement{background:#5d4037;color:#fffaf0;text-align:center;padding:.5rem 1rem;font-size:.875rem;font-weight:700}
.catalogue-shell header{text-align:center;border-bottom:4px solid #f6c453;padding:1.25rem 1rem 1.5rem}
.catalogue-shell header img{width:7rem;height:7rem;border-radius:50%;object-fit:cover;margin:0 auto}
.catalogue-shell .shell-logo{position:relative;display:inline-block}
.catalogue-shell .shell-logo-mark{position:absolute;right:0;top:0;transform:translate(50%,-25%);border-radius:9999px;background:#fffaf0;color:#5d4037;padding:0 2px;font-size:.75rem;font-weight:bold;line-height:1}
.catalogue-shell header p{max-width:38rem;margin:0 auto}
.catalogue-shell .shell-navigation,.catalogue-shell main,.catalogue-shell footer{max-width:72rem;margin:0 auto;padding:1rem}
.catalogue-shell summary{cursor:pointer;font-weight:700;padding:.5rem 0}
.catalogue-shell nav{line-height:2}
.catalogue-shell .shell-desktop-collections{display:none}
.catalogue-shell main>section{margin:1.5rem 0}
.catalogue-shell #brand-story-teaser-title{margin-top:.25rem}
.catalogue-shell section[aria-labelledby="brand-story-teaser-title"]{min-height:12rem;border:1px solid #f6c45366;border-radius:1rem;background:#fff;padding:1rem;overflow:auto}
.catalogue-shell section[aria-labelledby="brand-story-teaser-title"] img{float:left;width:6rem;height:8rem;object-fit:cover;border-radius:.75rem;margin:0 1rem .5rem 0}
.catalogue-shell ul{list-style:none;padding:0}
.catalogue-shell .disclosure-list{list-style:disc;padding-left:1.25rem;margin:.5rem 0}
.catalogue-shell .disclosure-list li+li{margin-top:.5rem}
.catalogue-shell nav ul{display:flex;flex-wrap:wrap;gap:.5rem}
.catalogue-shell nav ul a{display:inline-block;background:#fff;border:1px solid #f6c453;border-radius:999px;padding:.3rem .8rem}
.catalogue-shell main>section>ul{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));gap:1rem}
.catalogue-shell article{height:100%;border:1px solid #f6c45366;border-radius:1rem;background:#fff;padding:1rem}
.catalogue-shell article img{width:100%;height:auto;max-width:30rem;border-radius:.75rem}
.catalogue-shell section[aria-labelledby="latest-product-title"] img{width:10rem;height:10rem;object-fit:contain}
.catalogue-shell main>section>ul.homepage-style-guide-list{display:flex;gap:.75rem;overflow-x:auto;overscroll-behavior-x:contain;padding-bottom:.5rem}
.catalogue-shell .homepage-style-guide-list li{min-width:0;flex:0 0 68%}
.catalogue-shell .homepage-style-guide-list.single li{flex-basis:100%}
.catalogue-shell .homepage-style-guide-list a{display:grid;grid-template-columns:minmax(0,1fr);gap:1rem;border:1px solid #f6c45366;border-radius:.75rem;background:#fff;padding:.75rem;text-decoration:none}
.catalogue-shell .homepage-style-guide-list a:hover strong{text-decoration:underline}
.catalogue-shell .homepage-style-guide-list img{width:100%;height:auto;max-height:14rem;aspect-ratio:1;object-fit:contain;border-radius:.5rem}
.catalogue-shell .homepage-style-guide-list figure{margin:0;min-width:0}
.catalogue-shell .homepage-style-guide-list .guide-copy{min-width:0}
.catalogue-shell footer{border-top:1px solid #f6c453;line-height:2}
@media(min-width:640px){.catalogue-shell header{padding:1.5rem 1rem 2rem}.catalogue-shell header img{width:9rem;height:9rem}.catalogue-shell .shell-navigation,.catalogue-shell main,.catalogue-shell footer{padding:1rem 2rem}.catalogue-shell section[aria-labelledby="brand-story-teaser-title"]{padding:1.5rem}.catalogue-shell .shell-desktop-collections{display:inline}.catalogue-shell .homepage-style-guide-list.single a{display:grid;grid-template-columns:minmax(9rem,.36fr) 1fr}.catalogue-shell .homepage-style-guide-list.multiple li{flex-basis:calc((100% - .75rem)/2)}.catalogue-shell .homepage-style-guide-list.multiple a{display:flex;flex-direction:column;align-items:stretch}}
@media(min-width:1024px){.catalogue-shell .homepage-style-guide-list.multiple li{flex-basis:calc((100% - 1.5rem)/3)}}
</style>`;

const renderShell = (products, categorySettings = [], whatsappNumber = FALLBACK_WHATSAPP_NUMBER, spotlight = null) => {
  const orderedProducts = [...products].sort(compareInitialProducts);
  const latest = getSpotlightProduct(products, spotlight?.product_id ?? null);
  const wording = spotlight?.product_id && spotlight.product_id !== latest?.id ? null : spotlight;
  const latestVariant = latest?.variants.find(item => item.inStock && item.availableQuantity > 0);
  const latestImage = latestVariant?.image || latest?.image;
  const customisationUrl = `https://wa.me/${whatsappContactDetails(whatsappNumber).digits}?text=${encodeURIComponent(storeContent.customisation.message)}`;
  const collaborationUrl = `https://wa.me/${whatsappContactDetails(whatsappNumber).digits}?text=${encodeURIComponent(storeContent.collaborationMessage)}`;
  const firstProductId = orderedProducts[0]?.id;
  const groups = groupByCategory(orderedProducts);
  const categories = groups.map(([category]) => category);
  const collectionNames = [...new Set([
    ...[...categorySettings]
      .sort((a, b) => Number(Boolean(b.isSeasonal)) - Number(Boolean(a.isSeasonal)) || a.priority - b.priority)
      .map(category => category.name),
    ...categories,
  ])].filter(name => {
    const settings = categorySettings.find(category => category.name === name);
    return settings?.visible !== false && (settings?.isSeasonal
      ? products.some(product => settings.productIds?.includes(product.id))
      : categories.includes(name));
  });
  const homepageGuides = styleGuide.tiles;
  const homepageGuideSection = homepageGuides.length ? `<section aria-labelledby="homepage-style-guide-title">
    <h2 id="homepage-style-guide-title">${escapeHtml(homepageGuides.length === 1
      ? styleGuide.homepage.singleHeading : styleGuide.homepage.multipleHeading)}</h2>
    <p>${escapeHtml(homepageGuides.length === 1
      ? styleGuide.homepage.singleIntro : styleGuide.homepage.multipleIntro)}</p>
    <ul class="homepage-style-guide-list ${homepageGuides.length === 1 ? 'single' : 'multiple'}">${homepageGuides.map(tile => {
      const image = getGuideImageUrl({ productSlug: tile.imageSlug }, products, 480);
      return `<li><a href="${escapeHtml(tile.path)}"><figure>${image ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(tile.imageAlt)}" width="480" height="480" loading="lazy" decoding="async">` : '<span>Product photo unavailable</span>'}</figure>
        <span class="guide-copy"><strong>${escapeHtml(tile.title)}</strong><span> ${escapeHtml(tile.teaser)}</span><span><br><b>Read the guide &rarr;</b></span></span></a></li>`;
    }).join('')}</ul><p><a href="${escapeHtml(styleGuide.path)}">See all guides &rarr;</a></p></section>` : '';

  const sections = groups
    .map(([category, items]) => {
      const rows = items
        .map((product) => {
          const price = ` ${priceLabel(product)}.`;
          const stock = `${stockLabel(product)}.`;
          const image = product.id === firstProductId && product.image
            ? `<img src="${escapeHtml(getProductImageUrl(product.image, 480))}" width="480" height="480" loading="lazy" decoding="async" alt="${escapeHtml(product.cardName?.trim() || product.name)}" />`
            : '';
          return [
            '<li>',
            `<article>${image}<h4><a href="/p/${toProductSlug(product)}/">${escapeHtml(product.cardName || product.name)}</a></h4>`,
            `<p>${escapeHtml(truncate(richTextToPlainText(product.description), 150))}</p>`,
            `<p>${escapeHtml(`${price.trim()} ${stock}`)}</p>`,
            discountMarkup(product),
            '</article></li>',
          ].join('');
        })
        .join('');
      return `<section><h3>Handmade Crochet ${escapeHtml(category)}</h3><ul>${rows}</ul></section>`;
    })
    .join('');

  return [
    SHELL_STYLE,
    '<div class="catalogue-shell">',
    `<div class="shell-announcement">${escapeHtml(storeContent.international.announcement)}</div>`,
    '<header>',
    '<span class="shell-logo"><img src="/images/luvia-logo-320.webp" width="144" height="144" alt="Luvia Creations" /><span class="shell-logo-mark" aria-hidden="true">™</span></span>',
    `<h1>${escapeHtml(storeContent.homepage.headline)}</h1>`,
    "<p>Discover thoughtfully crafted crochet accessories, gifts, toys and decor by Luvia<sup>™</sup>. Handmade in India and shipped nationwide and internationally.</p>",
    `<nav aria-label="Shop and gift ideas"><a href="/#products">${escapeHtml(storeContent.homepage.shopLabel)}</a><span class="shell-desktop-collections"> · <a href="/collections/">Browse collections</a></span> · <a href="${storeContent.giftGuide.path}">${escapeHtml(storeContent.homepage.giftLabel)}</a></nav>`,
    '</header>',
    '<details class="shell-navigation"><summary>Browse Luvia</summary><nav aria-label="Main navigation"><a href="/">Shop all</a> · <a href="/search/">Search products</a> · <a href="/collections/">Collections</a> · <a href="/style-guide/">Guides</a> · <a href="/customer-love/">Customer Love</a> · <a href="/about/">About &amp; contact</a> · <a href="/faq/">Ordering FAQ</a> · <a href="/bulk-orders/">Bulk orders &amp; corporate gifting</a></nav></details>',
    '<main>',
    `<h2 id="products">Explore the Luvia Crochet Collection</h2><p>${escapeHtml(
      `The catalogue has ${products.length} handmade crochet products across ${categories.length} categories: ${categories.join(', ')}. Add your favourites to the cart, review delivery and pay securely online.`,
    )}</p>`,
    `<section aria-labelledby="brand-story-teaser-title"><img src="${escapeHtml(storeContent.brandStory.portrait.thumbnail)}" srcset="${escapeHtml(storeContent.brandStory.portrait.thumbnail)} 150w, ${escapeHtml(storeContent.brandStory.portrait.src)} 450w" sizes="(min-width: 640px) 128px, 80px" alt="${escapeHtml(storeContent.brandStory.portrait.alt)}" width="150" height="200" draggable="false" style="pointer-events:none;user-select:none;-webkit-touch-callout:none"><h2 id="brand-story-teaser-title">${escapeHtml(storeContent.brandStory.teaser.title)}<sup aria-hidden="true">™</sup></h2>`,
    `<p>${escapeHtml(storeContent.brandStory.teaser.text)}</p><p>${escapeHtml(storeContent.brandStory.teaser.communityLabel)}</p><a href="/about/">${escapeHtml(storeContent.brandStory.teaser.linkLabel)}</a> · <a href="#collaborate">Create with Luvia</a></section>`,
    '<section aria-labelledby="collections-heading"><h2 id="collections-heading">Explore collections</h2>',
    `<nav aria-label="Explore collections"><ul>${collectionNames.map(name =>
      `<li><a href="${collectionPath(name)}">${escapeHtml(collectionDisplayName(name))}</a></li>`).join('')}</ul></nav></section>`,
    latest && latestImage ? `<section aria-labelledby="latest-product-title"><p>${escapeHtml(wording?.eyebrow || 'Product spotlight')}</p><h2 id="latest-product-title">${wording?.heading ? escapeHtml(wording.heading) : 'Latest from Luvia<sup aria-hidden="true">™</sup>'}</h2><a href="/p/${escapeHtml(toProductSlug(latest))}/"><img src="${escapeHtml(getProductImageUrl(latestImage, 480))}" alt="${escapeHtml(latest.cardName?.trim() || latest.name)}" width="160" height="160" loading="lazy"><span>${escapeHtml(latest.name)}</span></a>${wording?.description ? `<p>${escapeHtml(wording.description)}</p>` : ''}<a href="/p/${escapeHtml(toProductSlug(latest))}/">${escapeHtml(wording?.link_label || 'Explore this piece')}</a></section>` : '',
    `<section aria-label="Explore gifting and customisation"><p><a href="${escapeHtml(storeContent.giftGuide.path)}">Festive &amp; wedding gifts — Browse the gift guide</a></p><p><a id="bulk-orders" href="${escapeHtml(bulkOrders.path)}">Bulk orders &amp; gifting — Request a quote</a></p><p><a href="${escapeHtml(customisationUrl)}">Make it your own — Chat on WhatsApp</a></p></section>`,
    sections,
    homepageGuideSection,
    '<section aria-labelledby="ordering-guide-title">',
    '<h2 id="ordering-guide-title">How ordering and delivery work</h2>',
    '<ol><li>Choose your items: select an available product and colour or variant, then add it to your cart.</li>',
    '<li>Review your order: save your delivery address and review items, coupons, shipping and the total. Adding items to your cart or sending a message does not confirm an order.</li>',
    '<li>Proceed to payment: pay securely online. Your online order is confirmed after payment verification. Use WhatsApp for help or assisted ordering if checkout is unavailable.</li></ol>',
    `<p>${escapeHtml(storeContent.dispatch)}</p>`,
    `<p>${escapeHtml(storeContent.shipping)}</p>`,
    `<p>${escapeHtml(storeContent.international.checkout)}</p><p><a href="/international-quote/">Request an international quote</a></p><p>${escapeHtml(storeContent.international.details)}</p><p>${escapeHtml(storeContent.international.customs)}</p>`,
    `<p>${escapeHtml(storeContent.orderingDisclosure.request)}</p>`,
    `<p>${escapeHtml(storeContent.orderingDisclosure.price)}</p>`,
    '<p><a href="mailto:orders@luviacreations.com">Email about an order</a></p>',
    '</section>',
    `<section id="collaborate"><h2>Create with Luvia<sup aria-hidden="true">™</sup></h2><p>We welcome expressions of interest from crochet makers, content creators and brands who would like to grow with Luvia.</p><a href="${escapeHtml(collaborationUrl)}">Introduce yourself</a></section>`,
    '</main>',
    `<footer><p>${escapeHtml(storeContent.footerLocation)}</p><a href="/collections/">Explore collections</a> · <a href="/about/">About &amp; contact</a> · <a href="/faq/">Ordering FAQ</a> · <a href="/return-policy/">Return and refund policy</a> · <a href="/terms-and-conditions/">Terms &amp; Conditions</a> · <a href="/privacy-policy/">Privacy Policy</a> · <a href="/bulk-orders/">Bulk orders &amp; corporate gifting</a> · <a href="/international-quote/">International quotes</a> · ${renderGoogleReviewLink()}</footer>`,
    '</div>',
  ].join('');
};

const catalogueJsonLd = (products) => ({
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  '@id': `${ORIGIN}/#catalogue`,
  name: 'Luvia Creations handmade crochet catalogue',
  numberOfItems: products.length,
  itemListElement: products.map((product, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    name: product.name,
    url: productUrl(product),
  })),
});

const PAGE_STYLE = `:root{color-scheme:light}
*{box-sizing:border-box}
img,video{pointer-events:none;-webkit-user-drag:none;-webkit-touch-callout:none;user-select:none}
body{margin:0;font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#fdf6ec;color:#4a2c1d;line-height:1.6}
a{color:#8a4f2d}
.bar{padding:16px 20px;border-bottom:1px solid #ecd9c6}
.bar a{display:inline-flex;align-items:center;gap:10px;font-weight:700;text-decoration:none;color:#5f3825}
.bar img{width:36px;height:36px;border-radius:50%}
.bar nav{display:flex;flex-wrap:wrap;gap:12px 24px;margin-top:12px}
.skip{position:absolute;left:-10000px}.skip:focus{left:16px;top:8px;background:white;padding:8px}
a:focus-visible,summary:focus-visible{outline:3px solid #5f3825;outline-offset:4px}
.wrap{max-width:860px;margin:0 auto;padding:28px 20px 56px}
.crumb{font-size:.85rem;margin:0 0 18px}
h1{font-size:1.7rem;margin:0 0 6px;color:#5f3825}
.cat{margin:0 0 18px;font-size:.95rem;color:#8a6b57}
.hero{width:100%;max-width:460px;height:auto;border-radius:16px;border:1px solid #ecd9c6;background:#fff}
.gallery{display:flex;flex-wrap:wrap;gap:12px;margin-top:12px}.gallery img{width:160px;height:160px;object-fit:contain;border-radius:12px}
.price{font-size:1.35rem;font-weight:700;margin:20px 0 4px;color:#5f3825}
.stock{margin:0 0 18px;font-size:.95rem}
.cta{display:inline-block;margin:6px 10px 6px 0;padding:11px 20px;border-radius:999px;background:#5f3825;color:#fff;text-decoration:none;font-weight:600}
.cta.alt{background:#fff;color:#5f3825;border:1px solid #d8bfa8}
ul.variants{padding-left:20px}
.disclosure-list{list-style:disc;padding-left:20px;margin:12px 0}
.disclosure-list li+li{margin-top:8px}
footer{margin-top:40px;padding-top:18px;border-top:1px solid #ecd9c6;font-size:.85rem;color:#8a6b57}`;

/**
 * People who open a shared link belong in the app's product view, while
 * crawlers (which mostly skip JavaScript, and are matched by user agent when
 * they do run it) keep the static page so it can be indexed and previewed.
 */
const appRedirectScript = (reference) =>
  `if(!/bot|crawl|spider|slurp|facebookexternalhit|whatsapp|lighthouse|headless/i.test(navigator.userAgent))location.replace(${JSON.stringify(
    `/#product=${encodeURIComponent(reference)}`,
  )})`;

const scriptHash = (source) => `'sha256-${createHash('sha256').update(source).digest('base64')}'`;

const renderProductPage = (product, whatsappNumber = FALLBACK_WHATSAPP_NUMBER, socialImage = null, redirectToApp = true, showCategoryLink = true, products = []) => {
  const url = productUrl(product);
  const title = getProductMetaTitle(product);
  const description = getProductMetaDescription(product);
  const image = product.image ? getProductImageUrl(product.image, 960) : `${ORIGIN}/images/luvia-logo.jpg`;
  // Keep JPEG social previews for WhatsApp; use the sized image in the page.
  const shareImage = socialImage?.url ?? image;
  const redirect = appRedirectScript(toProductSlug(product));
  const variantNames = product.variants.map((variant) => variant.name).filter(Boolean);
  const productQuestions = getProductFaq(product);
  const pairingSuggestions = getGiftPairingSuggestions(product, products);
  const imageName = product.cardName?.trim() || product.name;
  const gallery = product.variants.flatMap(variant => [
    { image: variant.image, alt: `${imageName}${product.variants.length > 1 ? ` — ${variant.name}` : ''}` },
    ...(variant.images ?? []).map((image, index) => ({ image, alt: `${imageName}${product.variants.length > 1 ? ` — ${variant.name}` : ''}, photo ${index + 2}` })),
  ]).filter((photo, index, photos) =>
    photo.image && photo.image !== product.image && photos.findIndex(item => item.image === photo.image) === index,
  ).slice(0, 5);
  const details = [
    ['Materials', product.materials],
    ['Dimensions', product.dimensions],
    ["What's included", product.includedItems],
    ['Care instructions', product.careInstructions],
  ]
    .filter(([, value]) => typeof value === 'string' && value.trim())
    .map(([label, value]) =>
      `<section><h2>${escapeHtml(label)}</h2><p style="white-space:pre-line">${escapeHtml(value.trim())}</p></section>`,
    )
    .join('');

  const priceLine = priceLabel(product);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <!-- Static page: the only script is the hash-pinned app redirect below. -->
    <meta
      http-equiv="Content-Security-Policy"
      content="default-src 'none'; script-src ${scriptHash(redirect)}; img-src 'self' https://luviacreations.com https://singhalgoru.github.io https://*.supabase.co https://images.luviacreations.com https://*.r2.dev; style-src 'unsafe-inline'; base-uri 'self'; form-action 'none'"
    />
    ${redirectToApp ? `<script>${redirect}</script>` : ''}
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="referrer" content="strict-origin-when-cross-origin" />
    <meta name="robots" content="index, follow, max-image-preview:large" />
    <meta name="theme-color" content="#5f3825" />
    <link rel="icon" href="/favicon.ico" sizes="48x48" />
    <link rel="icon" type="image/png" sizes="192x192" href="/images/favicon-192.png" />
    <link rel="apple-touch-icon" href="/images/apple-touch-icon.png" />
    <link rel="canonical" href="${url}" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <meta property="og:type" content="product" />
    <meta property="og:site_name" content="Luvia Creations" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:image" content="${escapeHtml(shareImage)}" />
    ${
      socialImage
        ? `<meta property="og:image:type" content="image/jpeg" />
    <meta property="og:image:width" content="${socialImage.width}" />
    <meta property="og:image:height" content="${socialImage.height}" />
    `
        : ''
    }<meta property="og:image:alt" content="${escapeHtml(imageName)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(title)}" />
    <meta name="twitter:description" content="${escapeHtml(description)}" />
    <meta name="twitter:image" content="${escapeHtml(shareImage)}" />
    ${jsonLdScript(productJsonLd(product, showCategoryLink))}
    <style>${PAGE_STYLE}</style>
  </head>
  <body>
    <a class="skip" href="#main">Skip to content</a>
    <header class="bar">
      <a href="/"><img src="/images/favicon-96.png" width="36" height="36" alt="" aria-hidden="true" />Luvia Creations</a>
      <nav aria-label="Main navigation"><a href="/">Shop all</a><a href="/collections/">Collections</a><a href="/customer-love/">Customer Love</a><a href="/about/">About &amp; contact</a><a href="/faq/">Ordering FAQ</a></nav>
    </header>
    <main id="main" class="wrap">
      <nav class="crumb" aria-label="Breadcrumb"><a href="/">Home</a> › ${showCategoryLink ? `<a href="${collectionPath(product.category)}">${escapeHtml(product.category)}</a>` : escapeHtml(product.category)} › <span aria-current="page">${escapeHtml(product.name)}</span></nav>
      <h1>${escapeHtml(product.seoHeading || product.name)}</h1>
      <p class="cat">Handmade crochet from the ${escapeHtml(product.category)} collection by Luvia Creations</p>
      <img class="hero" src="${escapeHtml(image)}" alt="${escapeHtml(imageName)}" width="460" height="460" fetchpriority="high" decoding="async" />
      ${gallery.length ? `<div class="gallery" aria-label="Product photos">${gallery.map(photo =>
        `<img src="${escapeHtml(getProductImageUrl(photo.image, 480))}" alt="${escapeHtml(photo.alt)}" width="160" height="160" loading="lazy" decoding="async" />`,
      ).join('')}</div>` : ''}
      <p class="price">${escapeHtml(priceLine)}</p>
      ${discountMarkup(product)}
      ${product.price !== null ? '<p>Shipping calculated at checkout</p>' : ''}
      <p class="stock">${stockLabel(product)}.</p>
      <p>Free shipping on items worth ₹500 or more after coupon discounts.</p>
      ${renderRichText(product.description)}
      ${product.category.toLowerCase() === 'toys' ? `<aside aria-labelledby="toy-suitability-title"><h2 id="toy-suitability-title">Toy suitability</h2><p>${escapeHtml(storeContent.toySafetyNotice)}</p></aside>` : ''}
      ${product.category.toLowerCase() === 'hair accessories' ? `<p><a href="/style-guide/how-to-style-crochet-gajra/">Read our guide to styling a crochet gajra</a></p>` : ''}
      ${details}
      ${productQuestions.length ? `<section aria-labelledby="product-questions-title"><h2 id="product-questions-title">Product questions</h2>
        ${productQuestions.map(item => `<details><summary>${escapeHtml(item.question)}</summary><p style="white-space:pre-line">${escapeHtml(item.answer)}</p></details>`).join('')}
      </section>` : ''}
      ${product.makingVideo ? `<section id="making-video"><h2>See how it is made</h2>${videoPlayer(product)}<p><a href="${videoPath(product)}">Open making video page</a></p></section>` : ''}
      ${
        variantNames.length > 1
          ? `<h2>Available colours and variants</h2><ul class="variants">${variantNames
              .map((name) => `<li>${escapeHtml(name)}</li>`)
              .join('')}</ul>`
          : ''
      }
      <p>
        <a class="cta" href="/#product=${encodeURIComponent(product.catalogueReference ?? toProductSlug(product))}">Choose options in the catalogue</a>
        <a class="cta alt" href="${escapeHtml(whatsappLink(product, whatsappNumber))}" rel="nofollow">Ask on WhatsApp</a>
      </p>
      <p>Shopping without JavaScript? Contact Luvia for assisted ordering.</p>
      ${showCategoryLink ? `<p><a href="${collectionPath(product.category)}">More from ${escapeHtml(product.category)}</a></p>` : ''}
      ${pairingSuggestions.length ? `<section><h2>Pairs well with</h2><p>Suggested items are sold separately.</p><ul>${pairingSuggestions.map(({ product: paired, low, high }) =>
        `<li><a href="/p/${toProductSlug(paired)}/">${escapeHtml(paired.cardName || paired.name)}</a> — ${low !== high ? 'from ' : ''}${formatPrice(low)}</li>`).join('')}</ul></section>` : ''}
      <p><a href="/faq/#packaging"><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#15803d" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle"><path d="M20 4C11 4 5 7 5 14a5 5 0 0 0 5 5c7 0 10-6 10-15Z"/><path d="M4 21c3-5 6-8 12-11"/></svg> ${escapeHtml(storeContent.packaging.label)}</a> ${escapeHtml(storeContent.packaging.note)}</p>
      <p>${escapeHtml(storeContent.international.invitation)} <a href="/international-quote/?product=${encodeURIComponent(product.id)}">Request an international quote</a></p>
      <details><summary>Delivery and shipping</summary><ul class="disclosure-list">${getProductDeliveryBullets().map(({ text }) => `<li>${escapeHtml(text)}</li>`).join('')}</ul></details>
      <section aria-labelledby="order-information-title">
        <h2 id="order-information-title">${escapeHtml(storeContent.orderingDisclosure.title)}</h2>
        <ul class="disclosure-list">${productOrderingBullets.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
        <p><a href="/faq/#faq-delivery">Shipping information</a> · <a href="/faq/#payment-options">Payment information</a> · <a href="/about/">About &amp; contact</a></p>
      </section>
      <footer>
        <p>${escapeHtml(storeContent.footerLocation)}</p>
        <p><a href="/return-policy/">Return and refund policy</a> · <a href="/terms-and-conditions/">Terms &amp; Conditions</a> · <a href="/privacy-policy/">Privacy Policy</a> · <a href="/bulk-orders/">Bulk orders &amp; corporate gifting</a> · <a href="/international-quote/">International quotes</a> · <a href="mailto:orders@luviacreations.com">Contact us</a></p>
        <p>${renderGoogleReviewLink()}</p>
        <p>Luvia Creations makes handmade crochet accessories, gifts, toys and decor, shipped across India.
        <a href="/">Browse the full catalogue</a> or follow
        <a href="https://www.instagram.com/luvia.craftedwithlove/" rel="noopener">@luvia.craftedwithlove</a>.</p>
      </footer>
    </main>
  </body>
</html>
`;
};

const sitemapImages = (product) => [
  product.image,
  ...product.variants.flatMap(variant => [variant.image, ...(variant.images ?? [])]),
].filter((image, index, images) => image && images.indexOf(image) === index)
  .map(image => getProductImageUrl(image, 960))
  .filter((image, index, images) => /^https:\/\//.test(image) && images.indexOf(image) === index);

const renderSitemap = (products, _today, additionalPaths = []) => {
  const entry = (loc, lastmod, images = []) =>
    `  <url>\n    <loc>${escapeHtml(loc)}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ''}${images
      .map(image => `\n    <image:image>\n      <image:loc>${escapeHtml(image)}</image:loc>\n    </image:image>`).join('')}\n  </url>`;
  const productLastmod = (product) => {
    for (const value of [product.updatedAt, product.publishedAt]) {
      if (typeof value === 'string' && value.trim() && Number.isFinite(Date.parse(value))) {
        return new Date(value).toISOString().slice(0, 10);
      }
    }
    console.warn(`[prerender] Omitting sitemap lastmod for ${product.name}: no valid modification or publication date.`);
    return null;
  };

  const urls = [
    entry(`${ORIGIN}/`, null),
    ...products.map((product) =>
      entry(
        productUrl(product),
        productLastmod(product),
        sitemapImages(product),
      ),
    ),
    ...products.filter(product => product.makingVideo).map(product =>
      `  <url><loc>${ORIGIN}${videoPath(product)}</loc>${videoSitemapEntry(product)}</url>`),
    ...additionalPaths.map(page => typeof page === 'string'
      ? entry(`${ORIGIN}${page}`, null)
      : entry(`${ORIGIN}${page.pathname}`, page.lastmod ?? null, page.images)),
  ];

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">\n${urls.join('\n')}\n</urlset>\n`;
};

// --- build step ---

const fetchProductRows = async (supabaseUrl, anonKey) => {
  const endpoint = new URL('/rest/v1/products', supabaseUrl);
  endpoint.searchParams.set('select', PRODUCT_SELECT);
  endpoint.searchParams.set('published', 'eq.true');
  endpoint.searchParams.set('order', 'sort_order.asc,created_at.desc,id.asc');
  const pageSize = 1000;
  const products = [];
  for (let offset = 0; ; offset += pageSize) {
    endpoint.searchParams.set('limit', String(pageSize));
    endpoint.searchParams.set('offset', String(offset));
    const response = await fetch(endpoint.toString(), {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
    });
    if (!response.ok) {
      throw new Error(`Supabase responded ${response.status} ${response.statusText}`);
    }
    const page = await response.json();
    if (!Array.isArray(page)) throw new Error('Supabase returned an invalid products response');
    products.push(...page);
    if (page.length < pageSize) return products;
  }
};

const fetchProducts = async (supabaseUrl, anonKey) =>
  (await fetchProductRows(supabaseUrl, anonKey)).map(toProduct);

export const fetchBootstrapCategories = async (supabaseUrl, anonKey) => {
  const endpoint = new URL('/rest/v1/categories', supabaseUrl);
  endpoint.searchParams.set('select', '*,seasonal_category_products(product_id),subcollections(id,slug,title,description,visible,meta_title,questions,cover_image_url,subcollection_products(product_id))');
  endpoint.searchParams.set('order', 'sort_order.asc,name.asc');
  const response = await fetch(endpoint, { headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` } });
  if (!response.ok) throw new Error(`Unable to load bootstrap categories: ${response.status} ${response.statusText}`);
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error('Supabase returned invalid bootstrap categories');
  return rows.map(row => ({ name: row.name, priority: row.sort_order,
    isSeasonal: row.is_seasonal ?? false, visible: row.visible ?? true,
    productIds: row.seasonal_category_products?.map(item => item.product_id) ?? [],
    overview: row.overview ?? '', shortDescription: row.short_description ?? null, featuredTicker: row.featured_ticker ?? false, coverImage: row.cover_image_url ?? '', imageHotspots: row.image_hotspots ?? [],
    subcollections: (row.subcollections ?? []).map(item => ({ id: item.id, slug: item.slug, title: item.title, description: item.description,
      visible: item.visible, metaTitle: item.meta_title, questions: item.questions, coverImage: item.cover_image_url,
      productIds: (item.subcollection_products ?? []).map(product => product.product_id) })) }))
    .sort((a, b) => Number(b.isSeasonal) - Number(a.isSeasonal) || a.priority - b.priority || a.name.localeCompare(b.name));
};

export const fetchSiteWhatsAppNumber = async (supabaseUrl, anonKey, fallbackNumber = FALLBACK_WHATSAPP_NUMBER) => {
  const endpoint = new URL('/rest/v1/site_integrations', supabaseUrl);
  endpoint.searchParams.set('select', 'whatsapp_number');
  endpoint.searchParams.set('id', 'eq.true');
  const response = await fetch(endpoint, {
    headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Unable to load site WhatsApp settings: HTTP ${response.status}. Apply the site integrations migration before deployment.`);
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length !== 1) throw new Error('Supabase returned invalid site WhatsApp settings.');
  const saved = rows[0]?.whatsapp_number;
  if (typeof saved !== 'string' && saved !== null && saved !== undefined) {
    throw new Error('Supabase returned an invalid site WhatsApp number.');
  }
  const number = (saved === null || saved === undefined ? fallbackNumber : saved).replace(/\D/g, '');
  if (!/^[0-9]{8,15}$/.test(number)) throw new Error('Supabase returned an invalid site WhatsApp number.');
  return number;
};

export const fetchPublicSpotlight = async (supabaseUrl, anonKey) => {
  const endpoint = new URL('/rest/v1/homepage_spotlight_settings', supabaseUrl);
  endpoint.searchParams.set('select', 'product_id,eyebrow,heading,description,link_label');
  endpoint.searchParams.set('id', 'eq.true');
  const response = await fetch(endpoint, {
    headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` }, signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Unable to load homepage spotlight: HTTP ${response.status}. Apply the spotlight migration before deployment.`);
  const rows = await response.json();
  const row = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  if (!row || ['product_id', 'eyebrow', 'heading', 'description', 'link_label']
    .some(key => row[key] !== null && typeof row[key] !== 'string')) {
    throw new Error('Supabase returned invalid homepage spotlight settings.');
  }
  return row;
};

export const fetchBootstrapBestsellers = async (supabaseUrl, anonKey) => {
  try {
    const response = await fetch(new URL('/rest/v1/rpc/get_catalogue_bestsellers', supabaseUrl), {
      method: 'POST',
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.some(row => !row || typeof row.product_id !== 'string')) {
      throw new Error('invalid response');
    }
    return [...new Set(rows.map(row => row.product_id))].slice(0, 6);
  } catch (error) {
    // Bestsellers are an enhancement: the app still fetches them at runtime.
    console.warn(`[prerender] Bestseller snapshot unavailable (${error instanceof Error ? error.message : error}).`);
    return [];
  }
};

export const injectCatalogueBootstrap = (html, rows, categories, homepage, bestsellers = [], spotlight = undefined) =>
  html.replace('</head>', `<script id="catalogue-bootstrap" type="application/json">${
    JSON.stringify({ products: rows, categories, homepage, bestsellers, spotlight }).replace(/</g, '\\u003c')
  }</script></head>`);

export const updateShellCacheRevision = (worker, html) => {
  const entry = /(\burl:\s*["']index\.html["']\s*,\s*revision:\s*["'])[^"']+(["'])/g;
  if ([...worker.matchAll(entry)].length !== 1) {
    throw new Error('Unable to update service worker: expected one precached index.html entry.');
  }
  const revision = createHash('sha256').update(html).digest('hex');
  return worker.replace(entry, (_, before, after) => `${before}${revision}${after}`);
};

export const prioritizeAppStyles = (html, stylesheets) => {
  const stylesheetTags = [...html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/g)].map(match => match[0]);
  if (stylesheetTags.length === 0) throw new Error('Unable to prioritize app styles: no stylesheet link was emitted.');

  const fontHrefs = new Set();
  for (const tag of stylesheetTags) {
    const href = tag.match(/\bhref="([^"]+)"/)?.[1];
    if (!href) throw new Error('Unable to prioritize app styles: a stylesheet has no href.');
    const stylesheet = stylesheets.find(asset => asset.href === href);
    if (!stylesheet) throw new Error(`Unable to prioritize app styles: stylesheet ${href} is unavailable.`);
    for (const match of stylesheet.css.matchAll(/url\((["']?)([^"')]+\.woff2)\1\)/g)) {
      fontHrefs.add(new URL(match[2], `https://build.invalid${href}`).pathname);
    }
  }

  if (fontHrefs.size === 0) throw new Error('Unable to prioritize app styles: no local WOFF2 fonts were found.');
  const cspMeta = html.match(/<meta\s+http-equiv="Content-Security-Policy"[\s\S]*?\/>/)?.[0];
  if (!cspMeta) throw new Error('Unable to prioritize app styles: Content Security Policy meta tag is missing.');

  const earlyStyles = [
    ...[...fontHrefs].map(href => `<link rel="preload" href="${href}" as="font" type="font/woff2" crossorigin>`),
    ...stylesheetTags,
  ].join('\n    ');
  return html
    .replace(/<link\b[^>]*rel="stylesheet"[^>]*>\s*/g, '')
    .replace(cspMeta, `${cspMeta}\n    ${earlyStyles}`);
};

const SOCIAL_IMAGE_SIZE = 800;

/**
 * Writes dist/p/<reference>/og.jpg from the product photo. Chat apps fetch
 * og:image themselves, and WhatsApp in particular skips WebP. Any failure
 * leaves the page on the WebP image rather than failing the deploy.
 */
export const writeSocialImage = async (product, dir, pathname) => {
  if (!product.image) return null;
  try {
    const response = await fetch(getProductImageUrl(product.image, 960));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { default: sharp } = await import('sharp');
    const output = sharp(Buffer.from(await response.arrayBuffer()))
      .rotate()
      .resize(SOCIAL_IMAGE_SIZE, SOCIAL_IMAGE_SIZE, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' });
    const { data, info } = await output.jpeg({ quality: 80, mozjpeg: true }).toBuffer({ resolveWithObject: true });
    const filename = !pathname.startsWith('/p/')
      ? `og-${createHash('sha256').update(data).digest('hex').slice(0, 12)}.jpg` : 'og.jpg';
    await writeFile(path.join(dir, filename), data);
    return { url: `${ORIGIN}${pathname}${filename}`, width: info.width, height: info.height };
  } catch (error) {
    console.warn(`[prerender] No JPEG share image for ${product.name}: ${error.message}`);
    return null;
  }
};

export const getHomepageSpotlightShareProduct = (products, spotlight) => {
  const product = getSpotlightProduct(products, spotlight?.product_id ?? null);
  if (!product || (spotlight?.product_id && product.id !== spotlight.product_id)) return undefined;
  const variant = product.variants.find(item => item.inStock && item.availableQuantity > 0);
  return { ...product, image: variant?.image || product.image };
};

export const injectHomepageSpotlightShareImage = (html, product, socialImage) => {
  if (!product?.image || !socialImage?.url) return html;
  return html.replace(
    /(<meta\s+(?:property="og:image"|name="twitter:image")\s+content=")[^"]*(")/g,
    (_, before, after) => `${before}${escapeHtml(socialImage.url)}${after}`,
  ).replace(/(<meta property="og:image:alt" content=")[^"]*(")/,
    (_, before, after) => `${before}${escapeHtml(product.cardName?.trim() || product.name)}${after}`);
};

const injectShell = (html, products, whatsappNumber = FALLBACK_WHATSAPP_NUMBER, categories = [], spotlight = null) => {
  const shell = /<!--shell-->[\s\S]*?<!--\/shell-->/;
  if (!shell.test(html)) {
    throw new Error('index.html is missing the <!--shell--> markers');
  }
  const description = catalogueDescription(products);
  const { display } = whatsappContactDetails(whatsappNumber);
  return html
    .replace(/(<meta\s+(?:name="(?:description|twitter:description)"|property="og:description")\s+content=")[^"]*(")/g,
      (_, before, after) => `${before}${escapeHtml(description)}${after}`)
    .replace(/("description":\s*")[^"]*(")/,
      () => `"description":${JSON.stringify(description).replace(/</g, '\\u003c')}`)
    .replace(shell, () => `<!--shell-->${renderShell(products, categories, whatsappNumber, spotlight)}<!--/shell-->`)
    .replaceAll('{{WHATSAPP_PHONE}}', display)
    .replace('</head>', `${jsonLdScript(catalogueJsonLd(products))}</head>`);
};

const attachProductApp = (page, template) => {
  const bootstrap = template.match(/<script id="catalogue-bootstrap" type="application\/json">[\s\S]*?<\/script>/)?.[0] ?? '';
  const cspPattern = /<meta\s+http-equiv="Content-Security-Policy"[\s\S]*?\/>/;
  const csp = template.match(cspPattern)?.[0];
  const scripts = template.match(/<script\b[^>]*type="module"[^>]*>[\s\S]*?<\/script>/g) ?? [];
  const prefetch = template.match(/<script\b[^>]*src="[^"]*catalogue-prefetch\.js"[^>]*><\/script>/)?.[0]
    ?.replace('<script ', '<script data-settings-only="true" ') ?? '';
  const links = (template.match(/<link\b[^>]*>/g) ?? [])
    .filter((link) => /rel="(?:stylesheet|modulepreload|manifest)"/.test(link)
      || /rel="preload"[^>]*as="font"/.test(link));
  if (!csp || scripts.length === 0 || links.length === 0) {
    throw new Error('Built template is missing the product app assets or CSP.');
  }
  return page
    .replace(cspPattern, csp)
    .replace('<style>', '<style id="product-fallback-style">')
    .replace('</head>', `${bootstrap}\n${prefetch}\n${links.join('\n')}\n${scripts.join('\n')}\n</head>`)
    .replace('<body>', '<body><div id="root">')
    .replace('</body>', '</div></body>');
};

export async function fetchPublicTestimonials(supabaseUrl, anonKey) {
  const response = await fetch(new URL('/rest/v1/rpc/list_customer_love', supabaseUrl), {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ admin_view: false }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Unable to prerender Customer Love: HTTP ${response.status}. Apply the Customer Love migration before deployment.`);
  const entries = await response.json();
  if (!Array.isArray(entries) || entries.some(entry => !entry || typeof entry.id !== 'string'
    || typeof entry.display_name !== 'string' || typeof entry.quote !== 'string'
    || typeof entry.has_image !== 'boolean' || typeof entry.image_alt !== 'string'
    || !(entry.image_url === null || (typeof entry.image_url === 'string' && entry.image_url.startsWith('https://')))
    || !Array.isArray(entry.product_ids) || entry.product_ids.some(id => typeof id !== 'string')
    || !(entry.updated_on === undefined || (typeof entry.updated_on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.updated_on))))) {
    throw new Error('Invalid public Customer Love snapshot.');
  }
  return entries;
}

export async function fetchCustomerLoveLastChanged(supabaseUrl, anonKey) {
  const response = await fetch(new URL('/rest/v1/rpc/customer_love_last_changed', supabaseUrl), {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Unable to read Customer Love discovery date: HTTP ${response.status}. Apply the Customer Love discovery migration before deployment.`);
  const value = await response.json();
  if (value !== null && !(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value))) {
    throw new Error('Invalid Customer Love discovery date.');
  }
  return value;
}

const main = async () => {
  const env = { ...loadEnv('production', ROOT, 'VITE_'), ...process.env };
  const supabaseUrl = env.VITE_SUPABASE_URL;
  const anonKey = env.VITE_SUPABASE_ANON_KEY;
  let whatsappNumber = env.VITE_WHATSAPP_NUMBER?.trim() || FALLBACK_WHATSAPP_NUMBER;

  if (!supabaseUrl || !anonKey) {
    if (process.env.CI) {
      throw new Error('Supabase is not configured; refusing to deploy an outdated catalogue and sitemap.');
    }
    console.warn('[prerender] Supabase is not configured — leaving the built shell as is.');
    return;
  }

  const [rows, categories, bestsellers, testimonials, customerLoveLastmod, configuredWhatsAppNumber, spotlight] = await Promise.all([
    fetchProductRows(supabaseUrl, anonKey),
    fetchBootstrapCategories(supabaseUrl, anonKey),
    fetchBootstrapBestsellers(supabaseUrl, anonKey),
    fetchPublicTestimonials(supabaseUrl, anonKey),
    fetchCustomerLoveLastChanged(supabaseUrl, anonKey),
    fetchSiteWhatsAppNumber(supabaseUrl, anonKey, whatsappNumber),
    fetchPublicSpotlight(supabaseUrl, anonKey).catch(error => {
      if (process.env.CI) throw error;
      console.warn(`[prerender] Spotlight settings unavailable: ${error.message}`);
      return undefined;
    }),
  ]);
  whatsappNumber = configuredWhatsAppNumber;
  const products = rows.map(toProduct);
  const visibleProducts = products.filter(product => !categories.some(category => category.name === product.category && category.visible === false));
  await Promise.all(products.filter(product => product.makingVideo).map(async product => {
    product.makingVideo.uploadDate = await fetchVideoUploadDate(product);
  }));
  const homepage = {
    title: storeContent.homepage.title,
    description: catalogueDescription(products),
    canonical: `${ORIGIN}/`,
  };

  const indexPath = path.join(DIST, 'index.html');
  let template = await readFile(indexPath, 'utf8');
  const stylesheetTags = [...template.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/g)].map(match => match[0]);
  const stylesheets = await Promise.all(stylesheetTags.map(async tag => {
    const href = tag.match(/\bhref="([^"]+)"/)?.[1];
    if (!href) throw new Error('Built stylesheet link has no href.');
    const assetPath = decodeURIComponent(new URL(href, 'https://build.invalid').pathname.slice(1));
    return { href, css: await readFile(path.join(DIST, assetPath), 'utf8') };
  }));
  template = prioritizeAppStyles(template, stylesheets);
  template = injectCatalogueBootstrap(template, rows, categories, homepage, bestsellers, spotlight);
  let indexHtml = injectShell(template, products, whatsappNumber, categories, spotlight);

  const socialImages = new Map();
  for (const product of products) {
    const showCategoryLink = !categories.some(category => category.name === product.category && category.visible === false);
    const slug = toProductSlug(product);
    const dir = path.join(DIST, 'p', slug);
    await mkdir(dir, { recursive: true });
    if (product.makingVideo) {
      const watchDir = path.join(DIST, 'watch', slug);
      await mkdir(watchDir, { recursive: true });
      await writeFile(path.join(watchDir, 'index.html'), attachProductApp(renderVideoPage(product), template));
    }
    const socialImage = await writeSocialImage(product, dir, `/p/${slug}/`);
    if (socialImage) socialImages.set(product.id, socialImage);
    await writeFile(
      path.join(dir, 'index.html'),
      attachProductApp(renderProductPage(product, whatsappNumber, socialImage, false, showCategoryLink, visibleProducts), template),
    );
    for (const variant of product.variants) {
      const reference = `${slug}/variant/${toVariantSlug(variant)}`;
      const variantDir = path.join(dir, 'variant', toVariantSlug(variant));
      await mkdir(variantDir, { recursive: true });
      const shareProduct = variantShareProduct(product, variant);
      const variantImage = await writeSocialImage(shareProduct, variantDir, `/p/${reference}/`);
      await writeFile(
        path.join(variantDir, 'index.html'),
        attachProductApp(renderProductPage(shareProduct, whatsappNumber, variantImage, false, showCategoryLink, visibleProducts), template),
      );
    }
    const legacyDir = path.join(DIST, 'p', toProductReference(product));
    if (legacyDir !== dir) {
      await mkdir(legacyDir, { recursive: true });
      await writeFile(
        path.join(legacyDir, 'index.html'),
        attachProductApp(renderProductPage(product, whatsappNumber, socialImage, false, showCategoryLink, visibleProducts), template),
      );
    }
  }

  const homeProduct = getHomepageSpotlightShareProduct(products, spotlight);
  if (homeProduct) {
    const image = await writeSocialImage(homeProduct, DIST, '/');
    indexHtml = injectHomepageSpotlightShareImage(indexHtml, homeProduct, image);
  }
  const today = new Date().toISOString().slice(0, 10);
  const { buildContentPages, renderContentSitemap, renderMovedPageStub } = await import('./content-pages.mjs');
  const { buildInstagramSnapshot } = await import('./instagram-snapshot.mjs');
  const instagramSnapshot = await buildInstagramSnapshot(supabaseUrl, anonKey, DIST);
  indexHtml = injectHomepageInstagramSnapshot(indexHtml, instagramSnapshot);
  await writeFile(indexPath, indexHtml);
  const contentPages = buildContentPages([...products].sort(compareInitialProducts), whatsappNumber, categories, bestsellers, testimonials, instagramSnapshot, socialImages);
  for (const [pathname, html] of contentPages) {
    const dir = path.join(DIST, ...pathname.split('/').filter(Boolean).map(decodeURIComponent));
    await mkdir(dir, { recursive: true });
    let content = html;
    const category = categories.find(item => collectionPath(item.name) === pathname && item.visible !== false);
    if (pathname === '/about/') {
      const socialImage = await writeSocialImage({ name: storeContent.brandStory.title,
        image: `${ORIGIN}${storeContent.brandStory.portrait.src}` }, dir, pathname);
      if (socialImage) content = content.replace(
        /(<meta (?:property="og:image"|name="twitter:image") content=")[^"]*(")/g,
        (_, before, after) => `${before}${escapeHtml(socialImage.url)}${after}`,
      );
    } else if (category || pathname === '/featured/' || pathname === '/bestsellers/') {
      const items = category
        ? products.filter(product => category.isSeasonal ? category.productIds?.includes(product.id) : product.category === category.name)
        : pathname === '/bestsellers/' ? getBestsellerProducts(products, bestsellers) : getFeaturedProducts(products);
      const image = category ? getCategoryImage(items, category) : items.find(product => product.image)?.image;
      const socialImage = items.length && image ? await writeSocialImage(
        { name: category?.name ?? pathname, image }, dir, pathname,
      ) : null;
      if (socialImage) content = content.replace(
        /(<meta (?:property="og:image"|name="twitter:image") content=")[^"]*(")/g,
        (_, before, after) => `${before}${escapeHtml(socialImage.url)}${after}`,
      ).replace('</head>', `<meta property="og:image:type" content="image/jpeg"><meta property="og:image:width" content="${socialImage.width}"><meta property="og:image:height" content="${socialImage.height}"></head>`);
    }
    await writeFile(path.join(dir, 'index.html'), attachProductApp(content, template));
  }
  const legacyGajraPath = '/how-to-style-crochet-gajra/';
  const legacyGajraDir = path.join(DIST, ...legacyGajraPath.split('/').filter(Boolean));
  await mkdir(legacyGajraDir, { recursive: true });
  await writeFile(path.join(legacyGajraDir, 'index.html'), renderMovedPageStub('/style-guide/how-to-style-crochet-gajra/'));
  const customerLove = { testimonials, lastmod: customerLoveLastmod };
  await writeFile(path.join(DIST, 'sitemap.xml'), renderContentSitemap(products, today, contentPages, categories, customerLove));
  const { discoveryPageLinks } = await import('./public-discovery.mjs');
  await writeFile(
    path.join(DIST, 'llms.txt'),
    renderLlms(await readFile(path.join(ROOT, 'public', 'llms.txt'), 'utf8'), products, whatsappNumber, categories,
      discoveryPageLinks(contentPages), customerLove),
  );

  const workerPath = path.join(DIST, 'sw.js');
  const worker = await readFile(workerPath, 'utf8');
  await writeFile(workerPath, updateShellCacheRevision(worker, indexHtml));
  console.log(`[prerender] Rendered ${products.length} products into the initial HTML.`);
};

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main().catch((error) => {
    console.error(`[prerender] Failed: ${error.message}`);
    process.exit(1);
  });
}

export { attachProductApp, fetchProducts, injectShell, renderLlms, renderProductPage, renderShell, renderSitemap, toProduct, priceRange };
