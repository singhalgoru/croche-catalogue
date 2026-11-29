import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: () => ({ rpc, from }),
}));

let handler: (request: Request) => Promise<Response>;
const fetchMock = vi.fn();
const request = (extra: Record<string, unknown> = {}) => new Request('https://example.test/analyze-product', {
  method: 'POST',
  headers: { Authorization: 'Bearer test-admin', 'Content-Type': 'application/json' },
  body: JSON.stringify({ imageBase64: 'aW1hZ2U=', mimeType: 'image/png', ...extra }),
});
const metadata = {
  name: 'Bunny', category: 'Accessories', description: 'A lavender bunny.', color: '#B57EDC',
  seoDescription: 'Handmade lavender crochet bunny keychain.',
  materials: '', dimensions: '', includedItems: '', careInstructions: '',
};
const validOverview = Array(20).fill('Handmade rose crochet charms.').join(' ');
const geminiResponse = (
  value: unknown,
) => new Response(JSON.stringify({
  candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }],
}), { status: 200 });
const gstAcceleratorResponse = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status });
const gstQueryDescription = 'Crocheted bag charm made from cotton yarn.';
const queueGstLookup = (value: unknown, status = 200) => {
  fetchMock.mockResolvedValueOnce(geminiResponse({ description: gstQueryDescription }));
  fetchMock.mockResolvedValueOnce(gstAcceleratorResponse(value, status));
};
let gstAcceleratorApiKey: string | undefined = 'test-provider-key';
let cloudflareEnabled = false;
const gstMatch = {
  hsn_code: '580810',
  description: 'Crocheted textile bag charm articles',
  tax_rates: { igst: 5, cgst: 2.5, sgst: 2.5, cess: 0, total_intrastate: 5 },
  condition_applied: null,
  condition_warning: null,
  confidence: 0.84,
  notification_ref: '09/2025-CT(Rate)',
  needs_review: true,
};

beforeAll(async () => {
  vi.stubGlobal('Deno', {
    env: { get: (name: string) => ({
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'test-public-key',
      GEMINI_API_KEY: 'test-placeholder',
    })[name] ?? (name === 'GST_ACCELERATOR_API_KEY' ? gstAcceleratorApiKey
      : cloudflareEnabled && name === 'CLOUDFLARE_ACCOUNT_ID' ? 'test-account'
        : cloudflareEnabled && name === 'CLOUDFLARE_API_TOKEN' ? 'test-token' : undefined) },
    serve: (callback: typeof handler) => { handler = callback; },
  });
  await import('./index');
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.clearAllMocks();
  fetchMock.mockReset();
  gstAcceleratorApiKey = 'test-provider-key';
  cloudflareEnabled = false;
  vi.stubGlobal('fetch', fetchMock);
  rpc.mockResolvedValue({ data: true, error: null });
  const order = vi.fn();
  order.mockReturnValueOnce({ order })
    .mockResolvedValueOnce({ data: [{ name: 'Accessories' }], error: null });
  from.mockReturnValue({ select: () => ({ order }) });
});

describe('analyze-product endpoint', () => {
  const productId = '8ce989f9-95a8-4d23-945a-a49bed84c0b2';
  const taxonomy = Array.from({ length: 1000 }, (_, index) => `${index + 2000} - Test > Category ${index}`).join('\n')
    + '\n1259 - Toys & Games > Toys > Dolls, Playsets & Toy Figures > Stuffed Animals';
  const mockPublishedProduct = () => {
    const query = { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn().mockResolvedValue({
      data: { name: 'Bunny Toy', category: 'Toys', description: 'Crochet bunny.', materials: 'Yarn and fiber fill', included_items: 'One toy' },
      error: null,
    }) };
    query.select.mockReturnValue(query); query.eq.mockReturnValue(query); from.mockReturnValue(query);
    return query;
  };
  it('suggests a category only for a published product and resolves its ID against Google taxonomy', async () => {
    const query = mockPublishedProduct();
    fetchMock.mockResolvedValueOnce(new Response(taxonomy))
      .mockResolvedValueOnce(geminiResponse({ id: '1259', reason: 'A fiber-filled animal toy.' }));
    const response = await handler(request({ mode: 'google-product-category', productId, imageBase64: undefined }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: '1259', path: 'Toys & Games > Toys > Dolls, Playsets & Toy Figures > Stuffed Animals', reason: 'A fiber-filled animal toy.' });
    expect(query.eq).toHaveBeenCalledWith('published', true);
    expect(fetchMock.mock.calls[0][0]).toContain('taxonomy-with-ids.en-US.txt');
  });
  it('rejects unknown Gemini IDs instead of accepting a hallucinated category', async () => {
    mockPublishedProduct();
    fetchMock.mockResolvedValueOnce(new Response(taxonomy))
      .mockResolvedValueOnce(geminiResponse({ id: '99999999', reason: 'Toy' }));
    const response = await handler(request({ mode: 'google-product-category', productId, imageBase64: undefined }));
    expect(response.status).toBe(502);
    expect((await response.json()).error).toContain('invalid Google category');
  });
  it('does not send unpublished products to Gemini', async () => {
    const query = mockPublishedProduct();
    query.maybeSingle.mockResolvedValue({ data: null, error: null });
    const response = await handler(request({ mode: 'google-product-category', productId, imageBase64: undefined }));
    expect(response.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('rejects incomplete taxonomy rather than trusting a provider result', async () => {
    mockPublishedProduct();
    fetchMock.mockResolvedValueOnce(new Response('1259 - Toys > Stuffed Animals'));
    const response = await handler(request({ mode: 'google-product-category', productId, imageBase64: undefined }));
    expect(response.status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('generates testimonial alt text with Gemini without loading product categories', async () => {
    fetchMock.mockResolvedValue(geminiResponse({ image_alt: 'A handmade crochet flower attached to a bag.' }));
    const response = await handler(request({ mode: 'testimonial-photo-description' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ image_alt: 'A handmade crochet flower attached to a bag.' });
    expect(from).not.toHaveBeenCalled();
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.contents[0].parts[1].inlineData.data).toBe('aW1hZ2U=');
  });
  it('rejects invalid testimonial alt text and denies non-admin generation', async () => {
    fetchMock.mockResolvedValue(geminiResponse({ image_alt: 'a'.repeat(201) }));
    expect((await handler(request({ mode: 'testimonial-photo-description' }))).status).toBe(502);
    rpc.mockResolvedValue({ data: false, error: null });
    expect((await handler(request({ mode: 'testimonial-photo-description' }))).status).toBe(403);
  });
  const mockCategoryOverview = (products: { name: string; description: string }[] = [{ name: 'Rose', description: 'Handmade rose charm.' }]) => {
    const categoryQuery = { select: vi.fn(), eq: vi.fn(), single: vi.fn().mockResolvedValue({
      data: { name: 'Navaratri', is_seasonal: true, seasonal_category_products: [{ product_id: 'rose' }] }, error: null,
    }) };
    categoryQuery.select.mockReturnValue(categoryQuery);
    categoryQuery.eq.mockReturnValue(categoryQuery);
    const productQuery = { select: vi.fn(), eq: vi.fn(), in: vi.fn(), order: vi.fn(), limit: vi.fn().mockResolvedValue({ data: products, error: null }) };
    productQuery.select.mockReturnValue(productQuery); productQuery.eq.mockReturnValue(productQuery);
    productQuery.in.mockReturnValue(productQuery); productQuery.order.mockReturnValue(productQuery);
    from.mockImplementation(table => table === 'categories' ? categoryQuery : productQuery);
    return productQuery;
  };
  it('generates category overviews from server-selected published products using Gemini 3.6 directly', async () => {
    const productsQuery = mockCategoryOverview();
    fetchMock.mockResolvedValue(geminiResponse({ overview: validOverview }));
    const response = await handler(request({ mode: 'category-overview', categoryName: 'Navaratri', imageBase64: undefined, mimeType: undefined }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ overview: validOverview });
    expect(productsQuery.eq).toHaveBeenCalledWith('published', true);
    expect(productsQuery.in).toHaveBeenCalledWith('id', ['rose']);
    expect(fetchMock.mock.calls[0][0]).toContain('/gemini-3.6-flash:generateContent');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).contents[0].parts[0].text).toContain('Handmade rose charm.');
  });
  it('rejects empty collections without making a billable Gemini call', async () => {
    mockCategoryOverview([]);
    const response = await handler(request({ mode: 'category-overview', categoryName: 'Navaratri' }));
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('tries the next configured model when Gemini reports the overview model is unavailable', async () => {
    mockCategoryOverview();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'Model not found' } }), { status: 404 }))
      .mockResolvedValueOnce(geminiResponse({ overview: validOverview }));
    const response = await handler(request({ mode: 'category-overview', categoryName: 'Navaratri' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ overview: validOverview });
    expect(fetchMock.mock.calls[0][0]).toContain('/gemini-3.6-flash:generateContent');
    expect(fetchMock.mock.calls[1][0]).toContain('/gemini-3.7-flash:generateContent');
  });
  it('uses Cloudflare after all Gemini models are busy, sending only published category facts', async () => {
    cloudflareEnabled = true;
    mockCategoryOverview();
    fetchMock.mockImplementation(async (url: string) => url.includes('api.cloudflare.com')
      ? new Response(JSON.stringify({ success: true, result: { response: { overview: validOverview } } }))
      : new Response(JSON.stringify({ error: { message: 'High demand' } }), { status: 503 }));
    const response = await handler(request({ mode: 'category-overview', categoryName: 'Navaratri' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ overview: validOverview });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    const [url, options] = fetchMock.mock.calls[3];
    expect(url).toContain('/ai/run/@cf/meta/llama-3.3-70b-instruct-fp8-fast');
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(options.body).messages[0].content).toContain('Handmade rose charm.');
    expect(options.body).not.toContain('aW1hZ2U=');
  });
  it('reports both-provider failure without returning a fabricated draft', async () => {
    cloudflareEnabled = true;
    mockCategoryOverview();
    fetchMock.mockImplementation(async (url: string) => new Response('{}', { status: url.includes('api.cloudflare.com') ? 403 : 503 }));
    const response = await handler(request({ mode: 'category-overview', categoryName: 'Navaratri' }));
    expect(response.status).toBe(502);
    expect((await response.json()).error).toContain('Gemini is unavailable. Cloudflare overview generation failed (HTTP 403)');
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
  it('uses Cloudflare for a word-count correction without restarting Gemini', async () => {
    cloudflareEnabled = true;
    mockCategoryOverview();
    let cloudflareCalls = 0;
    fetchMock.mockImplementation(async (url: string) => {
      if (!url.includes('api.cloudflare.com')) return new Response('{}', { status: 503 });
      cloudflareCalls++;
      return new Response(JSON.stringify({ success: true, result: { response: JSON.stringify({
        overview: cloudflareCalls === 1 ? 'Too short.' : validOverview,
      }) } }));
    });
    const response = await handler(request({ mode: 'category-overview', categoryName: 'Navaratri' }));
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });
  it('does not retry overview API-key authorization failures', async () => {
    cloudflareEnabled = true;
    mockCategoryOverview();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { message: 'API key not valid' } }), { status: 403 }));
    const response = await handler(request({ mode: 'category-overview', categoryName: 'Navaratri' }));
    expect(response.status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await response.json()).toEqual({ error: 'API key not valid' });
  });
  it('rejects non-admin category overview generation', async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    const response = await handler(request({ mode: 'category-overview', categoryName: 'Navaratri' }));
    expect(response.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it.each([59, 60, 90, 91])('enforces the exact generated overview word count of %s', async words => {
    mockCategoryOverview();
    fetchMock.mockImplementation(async () => geminiResponse({ overview: Array(words).fill('crochet').join(' ') }));
    const response = await handler(request({ mode: 'category-overview', categoryName: 'Navaratri' }));
    expect(response.status).toBe(words >= 60 && words <= 90 ? 200 : 502);
    expect(fetchMock).toHaveBeenCalledTimes(words >= 60 && words <= 90 ? 1 : 2);
  });
  it('accepts a corrected draft after one word-count retry', async () => {
    mockCategoryOverview();
    fetchMock.mockResolvedValueOnce(geminiResponse({ overview: Array(91).fill('crochet').join(' ') }))
      .mockResolvedValueOnce(geminiResponse({ overview: validOverview }));
    const response = await handler(request({ mode: 'category-overview', categoryName: 'Navaratri' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ overview: validOverview });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).contents[0].parts[1].text).toContain('91 words');
    const prompt = JSON.parse(fetchMock.mock.calls[0][1].body).contents[0].parts[0].text;
    expect(prompt).toContain('60-90 words');
    expect(prompt).toContain('category and product keywords');
    expect(prompt).toContain('handmade crochet');
    expect(prompt).toContain('invite shoppers to explore');
  });
  it('reports malformed Gemini overviews without success-shaped fallback content', async () => {
    mockCategoryOverview();
    fetchMock.mockResolvedValue(geminiResponse({ overview: '' }));
    const response = await handler(request({ mode: 'category-overview', categoryName: 'Navaratri' }));
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: 'Gemini returned an invalid category overview.' });
  });
  it('keeps product identity when generating descriptions in bulk mode', async () => {
    fetchMock.mockResolvedValue(geminiResponse(metadata));
    const response = await handler(request({ mode: 'descriptions', context: { name: 'Bunny', category: 'Accessories' } }));
    expect(response.status).toBe(200);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.contents[0].parts[0].text).toContain('descriptions-only edit');
    expect(body.contents[0].parts[0].text).toContain('name and category unchanged');
  });
  it('looks up HSN and current GST rates from the provider using product facts without an image', async () => {
    queueGstLookup([gstMatch]);
    const response = await handler(request({
      mode: 'gst-rate',
      imageBase64: undefined,
      mimeType: undefined,
      context: {
        category: 'Accessories', name: 'Crochet charm',
        description: 'Small handmade crochet bag charm.', materials: 'Cotton yarn',
      },
    }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      source: 'GST Accelerator HSN lookup · CBIC-sourced rates',
      candidates: [{
        hsnCode: '580810',
        hsnDescription: 'Crocheted textile bag charm articles',
        gstRate: 5,
        igstRate: 5,
        cgstRate: 2.5,
        sgstRate: 2.5,
        cessRate: 0,
        confidence: 0.84,
        notificationRef: '09/2025-CT(Rate)',
        conditionApplied: null,
        conditionWarning: null,
        needsReview: true,
      }],
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'https://gstaccelerator.in/api/v1/lookup',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-Key': 'test-provider-key' },
        body: JSON.stringify({
          description: gstQueryDescription,
          branded: false,
          supply_type: 'intrastate',
          top_k: 3,
        }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('generativelanguage.googleapis.com'),
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('Do not choose an HSN/SAC code, tax category, or GST rate'),
      }),
    );
    const queryBody = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(queryBody.contents[0].parts[0].text).toContain(
      JSON.stringify({
        name: 'Crochet charm',
        description: 'Small handmade crochet bag charm.',
        category: 'Accessories',
        materials: 'Cotton yarn',
        includedItems: undefined,
      }),
    );
  });
  it('stops safely when Gemini cannot produce a search description', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      error: { message: 'Gemini quota exceeded.' },
    }), { status: 400 }));
    const response = await handler(request({
      mode: 'gst-rate',
      imageBase64: undefined,
      mimeType: undefined,
      context: { category: 'Accessories', name: 'Crochet charm' },
    }));
    expect(response.status).toBe(502);
    expect(await response.json()).toHaveProperty(
      'error',
      'Gemini could not prepare the HSN search description: Gemini quota exceeded.',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('rejects empty search descriptions from Gemini without calling GST Accelerator', async () => {
    fetchMock.mockResolvedValue(geminiResponse({ description: ' ' }));
    const response = await handler(request({
      mode: 'gst-rate',
      imageBase64: undefined,
      mimeType: undefined,
      context: { category: 'Accessories', name: 'Crochet charm' },
    }));
    expect(response.status).toBe(502);
    expect(await response.json()).toHaveProperty(
      'error',
      'Gemini returned an invalid HSN search description.',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('reports no provider HSN matches as a reviewable result rather than an API error', async () => {
    queueGstLookup([]);
    const response = await handler(request({
      mode: 'gst-rate',
      imageBase64: undefined,
      mimeType: undefined,
      context: {
        category: 'Accessories',
        name: 'Panda Charm',
        description: 'Crochet panda bag charm for keyrings.',
        materials: 'Acrylic wool and fiber fill.',
      },
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      source: 'GST Accelerator HSN lookup · CBIC-sourced rates',
      candidates: [],
      message: expect.stringContaining('found no HSN matches'),
    });
  });
  it('returns manual review when HSN matches have no usable GST rates', async () => {
    queueGstLookup([{
      ...gstMatch,
      tax_rates: { igst: null, cgst: null, sgst: null, cess: null },
    }]);
    const response = await handler(request({
      mode: 'gst-rate',
      imageBase64: undefined,
      mimeType: undefined,
      context: {
        category: 'Accessories',
        name: 'Panda Charm',
        description: 'Crochet panda bag charm for keyrings.',
        materials: 'Acrylic wool and fiber fill.',
      },
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      candidates: [],
      message: expect.stringContaining('did not supply a usable GST rate'),
    });
  });
  it('requires a current category and rejects invalid provider GST matches', async () => {
    const missingCategory = await handler(request({
      mode: 'gst-rate', imageBase64: undefined, mimeType: undefined, context: { name: 'Charm' },
    }));
    expect(missingCategory.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();

    const order = vi.fn();
    order.mockReturnValueOnce({ order })
      .mockResolvedValueOnce({ data: [{ name: 'Accessories' }], error: null });
    from.mockReturnValue({ select: () => ({ order }) });
    queueGstLookup([{
      ...gstMatch, tax_rates: { ...gstMatch.tax_rates, igst: 180 },
    }]);
    const invalidMatch = await handler(request({
      mode: 'gst-rate', imageBase64: undefined, mimeType: undefined,
      context: { category: 'Accessories', name: 'Charm' },
    }));
    expect(invalidMatch.status).toBe(502);
    expect(await invalidMatch.json()).toHaveProperty(
      'error',
      'The HSN provider returned an invalid igst tax rate (number).',
    );
  });
  it('surfaces provider authorization and quota errors without accepting ungrounded model guesses', async () => {
    const order = vi.fn();
    order.mockReturnValueOnce({ order })
      .mockResolvedValueOnce({ data: [{ name: 'Accessories' }], error: null });
    from.mockReturnValue({ select: () => ({ order }) });
    queueGstLookup({ error: 'Invalid API key.' }, 401);

    const response = await handler(request({
      mode: 'gst-rate', imageBase64: undefined, mimeType: undefined,
      context: { category: 'Accessories', name: 'Crochet charm' },
    }));

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: 'GST Accelerator lookup failed (401). Check the server-side API key and account quota.',
    });
  });
  it('returns actionable errors for missing provider credentials and malformed provider JSON', async () => {
    gstAcceleratorApiKey = undefined;
    const missingSecret = await handler(request({
      mode: 'gst-rate', imageBase64: undefined, mimeType: undefined,
      context: { category: 'Accessories', name: 'Crochet charm' },
    }));
    expect(missingSecret.status).toBe(500);
    expect(await missingSecret.json()).toHaveProperty(
      'error',
      'GST_ACCELERATOR_API_KEY is not configured for the analyze-product function.',
    );
    expect(fetchMock).not.toHaveBeenCalled();

    gstAcceleratorApiKey = 'test-provider-key';
    const order = vi.fn();
    order.mockReturnValueOnce({ order })
      .mockResolvedValueOnce({ data: [{ name: 'Accessories' }], error: null });
    from.mockReturnValue({ select: () => ({ order }) });
    fetchMock.mockResolvedValueOnce(geminiResponse({ description: gstQueryDescription }))
      .mockResolvedValueOnce(new Response('not-json', { status: 200 }));
    const malformedResponse = await handler(request({
      mode: 'gst-rate', imageBase64: undefined, mimeType: undefined,
      context: { category: 'Accessories', name: 'Crochet charm' },
    }));
    expect(malformedResponse.status).toBe(502);
    expect(await malformedResponse.json()).toHaveProperty(
      'error',
      'GST Accelerator returned an invalid response.',
    );
  });
  it('reports provider connection timeouts rather than returning a fallback classification', async () => {
    fetchMock.mockResolvedValueOnce(geminiResponse({ description: gstQueryDescription }))
      .mockRejectedValueOnce(new Error('The operation was aborted.'));
    const response = await handler(request({
      mode: 'gst-rate', imageBase64: undefined, mimeType: undefined,
      context: { category: 'Accessories', name: 'Crochet charm' },
    }));
    expect(response.status).toBe(502);
    expect(await response.json()).toHaveProperty(
      'error',
      'Unable to reach GST Accelerator: The operation was aborted.',
    );
  });
  it('keeps image-only analysis working with empty optional fields', async () => {
    fetchMock.mockResolvedValue(geminiResponse(metadata));
    const response = await handler(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(metadata);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.generationConfig.responseSchema.required).toEqual([
      'name', 'category', 'description', 'seoDescription', 'color', 'materials', 'dimensions', 'includedItems', 'careInstructions',
    ]);
    expect(body.contents[0].parts[0].text).toContain('Never infer materials');
  });

  it('returns an explicit error for an overlong SEO summary', async () => {
    fetchMock.mockResolvedValue(geminiResponse({ ...metadata, seoDescription: `${'x'.repeat(161)}.` }));
    const response = await handler(request());
    expect(response.status).toBe(502);
    expect(await response.json()).toHaveProperty('error', expect.stringContaining('invalid SEO description'));
  });

  it('passes notes/current facts to Gemini and filters commercial metadata from its response', async () => {
    const context = { notes: 'Cotton, 10 cm, 1 keychain, spot clean', materials: 'Cotton' };
    const details = { materials: 'Cotton', dimensions: '10 cm', includedItems: '1 keychain', careInstructions: 'Spot clean' };
    fetchMock.mockResolvedValue(geminiResponse({ ...metadata, ...details, price: 999, in_stock: false, dispatch: 'Today' }));
    const response = await handler(request({ context }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...metadata, ...details });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.contents[0].parts[0].text).toContain(JSON.stringify(context));
  });

  it.each([{ notes: 'x'.repeat(2001) }, { notes: 42 }, { dimensions: 'x'.repeat(1001) }, null])(
    'returns 400 for invalid context without calling Gemini', async (context) => {
      const response = await handler(request({ context }));
      expect(response.status).toBe(400);
      expect(await response.json()).toHaveProperty('error');
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('returns 502 instead of serving photo-inferred facts', async () => {
    fetchMock.mockResolvedValue(geminiResponse({ ...metadata, materials: 'Cotton' }));
    const response = await handler(request());
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: 'Gemini suggested product specifications without supplied facts.' });
  });

  it('keeps variant naming and its duplicate-name retry independent of product context', async () => {
    fetchMock.mockResolvedValueOnce(geminiResponse({ name: 'Lavender', color: '#B57EDC' }))
      .mockResolvedValueOnce(geminiResponse({ name: 'Lavender Stripes', color: '#B57EDC' }));
    const response = await handler(request({
      mode: 'variant-name', productName: 'Bunny', existingVariantNames: ['Lavender'],
      context: { notes: 'x'.repeat(2001) },
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ name: 'Lavender Stripes', color: '#B57EDC' });
    expect(from).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(body.generationConfig.responseSchema.required).toEqual(['name', 'color']);
    expect(body.contents[0].parts[0].text).toContain('These names are already taken');
  });
});
