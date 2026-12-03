import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { initializeAnalytics, initializePageTracking } from './services/analytics'
import { initializeMetaPixel } from './services/meta'
import { captureCampaign } from './utils/campaign'
import { captureInternalTrafficPreference } from './utils/internalTraffic'
import { installChunkLoadRecovery } from './utils/chunkLoadRecovery'
import { installMediaProtection } from './utils/imageProtection'
import { loadPublicSiteIntegrations } from './services/siteIntegrations'
import { isAutomatedVisit } from './utils/automatedVisit'

if (import.meta.env.DEV && window.location.pathname === '/__preview/customer-love/') {
  void import('./dev/CustomerLovePreview').then(({ default: Preview }) => {
    createRoot(document.getElementById('root')!).render(<StrictMode><Preview /></StrictMode>)
  }).catch(error => {
    console.error('Unable to load local Customer Love preview:', error)
    document.getElementById('root')!.textContent = 'Unable to load the local preview. Check the browser console.'
  })
} else {
  installChunkLoadRecovery()
  installMediaProtection()
  captureCampaign()
  captureInternalTrafficPreference()
  if (import.meta.env.VITE_NEW_RELIC_ENABLED === 'true'
      && window.location.hash !== '#admin'
      && !/^\/artisans(?:\/|$)/.test(window.location.pathname)
      && !isAutomatedVisit()) {
    void import('./services/browserMonitoring').then(({ initializeBrowserMonitoring }) => {
      initializeBrowserMonitoring()
    }).catch(error => console.error('Unable to initialize browser monitoring:', error))
  }
  void loadPublicSiteIntegrations().catch(error => {
    console.error('Unable to load public site integration settings; using deployment defaults.', error)
  }).finally(() => {
    initializeAnalytics()
    initializeMetaPixel()
    initializePageTracking()

    document.getElementById('product-fallback-style')?.remove()

    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
  })
}
