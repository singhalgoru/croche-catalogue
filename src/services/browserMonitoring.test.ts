import { afterEach, expect, it, vi } from 'vitest';

const consent = vi.hoisted(() => vi.fn());
const createAgent = vi.hoisted(() => vi.fn(function () { return { consent }; }));
const timingFeature = vi.hoisted(() => class PageViewTiming {});
vi.mock('@newrelic/browser-agent/loaders/agent', () => ({ Agent: createAgent }));
vi.mock('@newrelic/browser-agent/features/page_view_timing', () => ({ PageViewTiming: timingFeature }));

import { initializeBrowserMonitoring } from './browserMonitoring';
import { parseBrowserMonitoringConfig } from './browserMonitoringConfig';

const config = {
  info: { applicationID: 123, licenseKey: 'browser-test-key', beacon: 'bam.nr-data.net', errorBeacon: 'bam.nr-data.net' },
  loader_config: { accountID: 1, agentID: 2, applicationID: 123, trustKey: 3, licenseKey: 'browser-test-key' },
  init: { session_replay: { enabled: true } },
};

afterEach(() => {
  history.replaceState(null, '', '/');
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it('initializes only page performance monitoring without cookies or distributed tracing', () => {
  vi.stubEnv('VITE_NEW_RELIC_BROWSER_CONFIG', JSON.stringify(config));
  initializeBrowserMonitoring();
  expect(createAgent).toHaveBeenCalledOnce();
  expect(createAgent).toHaveBeenCalledWith({
    info: { ...config.info, applicationID: '123' },
    loader_config: config.loader_config,
    init: {
      privacy: { cookies_enabled: false },
      distributed_tracing: { enabled: false },
      browser_consent_mode: { enabled: true },
    },
    runtime: { consented: true },
    features: [timingFeature],
  });
  expect(consent).not.toHaveBeenCalled();
  history.replaceState(null, '', '/#admin');
  window.dispatchEvent(new Event('hashchange'));
  expect(consent).toHaveBeenLastCalledWith(false);
  history.replaceState(null, '', '/');
  window.dispatchEvent(new Event('hashchange'));
  expect(consent).toHaveBeenCalledTimes(1);
});

it('does not initialize if navigation enters a private route before the agent loads', () => {
  history.replaceState(null, '', '/artisans/');
  initializeBrowserMonitoring();
  expect(createAgent).not.toHaveBeenCalled();
});

it('rejects invalid configurations and collector origins without exposing their values', () => {
  expect(() => parseBrowserMonitoringConfig('not-json')).toThrow('invalid JSON');
  expect(() => parseBrowserMonitoringConfig(JSON.stringify({
    ...config, info: { ...config.info, beacon: 'invalid.example' },
  }))).toThrow('invalid browser identifiers or collector hosts');
  expect(() => parseBrowserMonitoringConfig(JSON.stringify({
    ...config, loader_config: { ...config.loader_config, accountID: '' },
  }))).toThrow('invalid browser identifiers or collector hosts');
  expect(() => parseBrowserMonitoringConfig(JSON.stringify({
    ...config, loader_config: { ...config.loader_config, applicationID: 456 },
  }))).toThrow('invalid browser identifiers or collector hosts');
});
