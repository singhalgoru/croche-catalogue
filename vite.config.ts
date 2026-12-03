import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { PRODUCT_COLUMNS } from './src/services/productColumns.js'
import { readFileSync } from 'node:fs'
import { parseBrowserMonitoringConfig } from './src/services/browserMonitoringConfig.js'

const browserMonitoring = (): Plugin => {
  let enabled = false
  return {
    name: 'browser-monitoring-csp',
    configResolved(config) {
      enabled = config.env.VITE_NEW_RELIC_ENABLED === 'true'
      if (enabled) parseBrowserMonitoringConfig(config.env.VITE_NEW_RELIC_BROWSER_CONFIG || '')
    },
    transformIndexHtml(html) {
      return enabled
        ? html.replace("connect-src 'self'", "connect-src 'self' https://bam.nr-data.net https://bam-cell.nr-data.net")
        : html
    },
  }
}

const localOcrLanguage = (): Plugin => {
  const pathname = 'ocr/eng-v1/eng.traineddata.gz'
  const source = readFileSync(new URL('./node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', import.meta.url))
  return {
    name: 'local-ocr-language',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url?.split('?')[0] !== `/${pathname}`) return next()
        response.setHeader('Content-Type', 'application/octet-stream')
        response.end(source)
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: pathname, source })
      const notices = [
        'Tesseract.js, Tesseract.js-core and English tessdata. Sources: https://github.com/naptha/tesseract.js, https://github.com/naptha/tesseract.js-core, https://github.com/naptha/tessdata',
        readFileSync(new URL('./node_modules/tesseract.js/LICENSE.md', import.meta.url), 'utf8'),
        readFileSync(new URL('./node_modules/tesseract.js-core/LICENSE', import.meta.url), 'utf8'),
        readFileSync(new URL('./node_modules/tesseract.js/dist/worker.min.js.LICENSE.txt', import.meta.url), 'utf8'),
        readFileSync(new URL('./node_modules/tesseract.js/dist/tesseract.min.js.LICENSE.txt', import.meta.url), 'utf8'),
      ].join('\n\n')
      this.emitFile({ type: 'asset', fileName: 'ocr/LICENSES.txt', source: notices })
    },
  }
}

const webpEncoderNotices = (): Plugin => ({
  name: 'webp-encoder-notices',
  generateBundle() {
    const source = ['LICENSE', 'codec/LICENSE.codec.md']
      .map(path => readFileSync(new URL(`./node_modules/@jsquash/webp/${path}`, import.meta.url), 'utf8'))
      .join('\n\n')
    this.emitFile({ type: 'asset', fileName: 'image-encoder/LICENSES.txt', source })
  },
})

const supabasePreconnect = (): Plugin => {
  let origin: string | undefined
  let url: string | undefined
  let anonKey: string | undefined
  let base: string
  return {
    name: 'supabase-preconnect',
    configResolved(config) {
      url = config.env.VITE_SUPABASE_URL
      anonKey = config.env.VITE_SUPABASE_ANON_KEY
      origin = url ? new URL(url).origin : undefined
      base = config.base
    },
    transformIndexHtml() {
      if (!origin || !url || !anonKey) return []
      return [
        { tag: 'link', attrs: { rel: 'preconnect', href: origin, crossorigin: '' }, injectTo: 'head' },
        {
          tag: 'script',
          attrs: {
            src: `${base}catalogue-prefetch.js`,
            async: true,
            'data-supabase-url': url,
            'data-supabase-key': anonKey,
            'data-select': PRODUCT_COLUMNS,
          },
          injectTo: 'head',
        },
      ]
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  // The catalogue is published at the root of luviacreations.com.
  base: '/',
  resolve: { alias: [{ find: /^buffer$/, replacement: 'buffer/' }] },
  build: {
    // No source maps in the deployed build: the shipped JS should be
    // minified/mangled, not a readable 1:1 copy of the source.
    sourcemap: false,
    rolldownOptions: {
      output: {
        chunkFileNames(chunk) {
          const monitoring = chunk.moduleIds.some(id =>
            id.includes('/@newrelic/browser-agent/') || id.includes('/web-vitals/')
            || id.includes('/src/services/browserMonitoring'))
          return monitoring ? 'assets/monitoring-[name]-[hash].js' : 'assets/[name]-[hash].js'
        },
      },
    },
    minify: 'terser',
    terserOptions: {
      mangle: true,
      compress: {
        drop_console: true,
        drop_debugger: true,
      },
      format: {
        comments: false,
      },
    },
  },
  plugins: [
    browserMonitoring(),
    localOcrLanguage(),
    webpEncoderNotices(),
    supabasePreconnect(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      // The service worker is registered manually (see App.tsx / useRegisterSW)
      // so it can drive an in-app "update available" experience later.
      injectRegister: false,
      workbox: {
        // Keep the lazy admin console out of public visitors' background downloads.
        globIgnores: ['**/AdminPage-*.js', '**/StorePages-*.js', '**/monitoring-*.js', '**/photoQuoteOcr-*.js', '**/worker.min-*.js', '**/tesseract-core-*.js', '**/*.traineddata*.gz', '**/webpEncoder-*.js', '**/encode-*.js', '**/webp_enc*.js', '**/webp_enc*.wasm', '**/google-g.png', '**/meta-oauth-callback.html'],
        // Activate new versions immediately; otherwise an installed app can
        // keep running a stale bundle until every window is closed.
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        // Product pages and crawler files must come from the network, not the
        // cached SPA shell when opened in an installed browser.
        navigateFallbackDenylist: [/^\/(?:p|watch|shopping|merchant-images|meta-catalog-images|pinterest-catalog-images)\//, /^\/(?:artisans|return-policy|collections|bestsellers|featured|crochet-gift-guide|about|faq|from-instagram)(?:\/|$)/, /^\/(?:robots\.txt|sitemap\.xml|merchant-feed\.xml|meta-catalog-feed\.xml|pinterest-catalog-feed\.xml|pinterest-pins-feed\.xml)$/, /^\/meta-oauth-callback\.html(?:\?|$)/],
        // GitHub Pages fixes Cache-Control at 10 minutes and older Supabase
        // objects were uploaded with short cache lifetimes. Product uploads get
        // a fresh UUID path and are never overwritten, so keep them for 30 days;
        // every service-worker hit is egress Supabase never serves.
        // Cloudflare R2 photos are deliberately not handled here: they are
        // served with immutable year-long Cache-Control and free egress, and
        // R2 only sends CORS headers when a request carries an Origin, so
        // routing <img> loads through the worker made them fail.
        runtimeCaching: [
          {
            urlPattern: ({ sameOrigin, url }) =>
              sameOrigin && /^\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.(?:js|css|woff2)$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'versioned-assets',
              expiration: { maxEntries: 100, maxAgeSeconds: 30 * 24 * 60 * 60, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: ({ sameOrigin, url }) =>
              sameOrigin && url.pathname.startsWith('/images/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'site-images',
              expiration: { maxEntries: 60, maxAgeSeconds: 24 * 60 * 60, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: ({ url }) =>
              url.hostname.endsWith('.supabase.co') &&
              /^\/storage\/v1\/(object|render\/image)\/public\//.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'product-images',
              expiration: { maxEntries: 400, maxAgeSeconds: 30 * 24 * 60 * 60, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [200] },
              plugins: [
                {
                  // <img> requests are no-cors, whose opaque responses hide
                  // the status (so errors could be cached) and are padded to
                  // megabytes of storage quota each, so fetch in cors mode,
                  // keeping Accept so WebP is negotiated.
                  requestWillFetch: async ({ request }) =>
                    request.mode === 'no-cors'
                      ? new Request(request.url, {
                          mode: 'cors',
                          credentials: 'omit',
                          headers: { Accept: request.headers.get('Accept') ?? 'image/webp,image/*' },
                        })
                      : request,
                },
              ],
            },
          },
        ],
      },
      manifest: {
        // This is the customer-facing shop app. AdminPage.tsx swaps the
        // manifest link to public/admin-manifest.webmanifest while the
        // admin console is open, so admins installing from #admin get a
        // separate "Luvia Admin" app instead of this one.
        name: 'Luvia — Handmade Crochet',
        short_name: 'Luvia',
        description: 'Browse and order Luvia handmade crochet accessories, gifts, and decor.',
        // Tags installed-app launches with utm_source=pwa so Analytics can
        // report on this channel separately from web/social/direct traffic.
        start_url: '/?utm_source=pwa&utm_medium=app',
        scope: '/',
        display: 'standalone',
        background_color: '#fdf6ec',
        theme_color: '#5f3825',
        icons: [
          {
            src: 'icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: 'icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
})
