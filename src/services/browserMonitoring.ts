import { Agent } from '@newrelic/browser-agent/loaders/agent';
import { PageViewTiming } from '@newrelic/browser-agent/features/page_view_timing';
import { parseBrowserMonitoringConfig } from './browserMonitoringConfig';

const isPrivateRoute = () => window.location.hash === '#admin'
  || /^\/artisans(?:\/|$)/.test(window.location.pathname);

export const initializeBrowserMonitoring = () => {
  if (isPrivateRoute()) return;
  const agent = new Agent({
    ...parseBrowserMonitoringConfig(import.meta.env.VITE_NEW_RELIC_BROWSER_CONFIG || ''),
    init: {
      privacy: { cookies_enabled: false },
      distributed_tracing: { enabled: false },
      browser_consent_mode: { enabled: true },
    },
    // Grant before initialization to avoid a second page-view harvest.
    runtime: { consented: true },
    features: [PageViewTiming],
  });
  const stopOnPrivateRoute = () => {
    if (!isPrivateRoute()) return;
    agent.consent(false);
    window.removeEventListener('hashchange', stopOnPrivateRoute);
    window.removeEventListener('popstate', stopOnPrivateRoute);
  };
  window.addEventListener('hashchange', stopOnPrivateRoute);
  window.addEventListener('popstate', stopOnPrivateRoute);
};
