const COLLECTORS = new Set(['bam.nr-data.net', 'bam-cell.nr-data.net']);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isIdentifier = (value: unknown): value is string | number =>
  (typeof value === 'string' && /^\d+$/.test(value))
  || (typeof value === 'number' && Number.isSafeInteger(value) && value > 0);

export const parseBrowserMonitoringConfig = (raw: string) => {
  let config: unknown;
  try {
    config = JSON.parse(raw);
  } catch {
    throw new Error('Browser monitoring configuration is missing or invalid JSON.');
  }
  if (!isRecord(config) || !isRecord(config.info)
    || !isIdentifier(config.info.applicationID)
    || typeof config.info.licenseKey !== 'string' || !config.info.licenseKey
    || typeof config.info.beacon !== 'string' || !COLLECTORS.has(config.info.beacon)
    || typeof config.info.errorBeacon !== 'string' || !COLLECTORS.has(config.info.errorBeacon)
    || !isRecord(config.loader_config)
    || !isIdentifier(config.loader_config.accountID)
    || !isIdentifier(config.loader_config.agentID)
    || !isIdentifier(config.loader_config.applicationID)
    || !isIdentifier(config.loader_config.trustKey)
    || typeof config.loader_config.licenseKey !== 'string' || !config.loader_config.licenseKey
    || String(config.info.applicationID) !== String(config.loader_config.applicationID)
    || config.info.licenseKey !== config.loader_config.licenseKey) {
    throw new Error('Browser monitoring configuration has invalid browser identifiers or collector hosts.');
  }
  return {
    info: {
      applicationID: String(config.info.applicationID),
      licenseKey: config.info.licenseKey,
      beacon: config.info.beacon,
      errorBeacon: config.info.errorBeacon,
      ...(typeof config.info.sa === 'number' ? { sa: config.info.sa } : {}),
    },
    loader_config: {
      accountID: config.loader_config.accountID,
      agentID: config.loader_config.agentID,
      applicationID: config.loader_config.applicationID,
      trustKey: config.loader_config.trustKey,
      licenseKey: config.loader_config.licenseKey,
    },
  };
};
