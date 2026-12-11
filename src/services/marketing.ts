import { loadSupabase } from '../lib/supabaseConfig';
import { isMetaFeedPlacement, usesInstagram, type MetaFeedPlacement } from '../../supabase/functions/_shared/metaPlacements';

export interface MarketingOverview {
  tokenExpiresAt?: string | null;
  account: {
    id: string;
    name: string;
    currency: string;
    timezoneName: string;
    status: number;
  };
  metrics: {
    impressions: number;
    reach: number;
    linkClicks: number;
    spend: number;
    ctr: number;
    cpc: number;
    cpm: number;
  };
  campaigns: {
    id: string;
    name: string;
    objective: string;
    status: string;
    effectiveStatus: string;
  }[];
}

export interface MarketingCampaignBrief {
  productOrOffer: string;
  goal: 'sales' | 'traffic' | 'awareness';
  landingPageUrl: string;
  targetLocation: string;
  dailyBudgetInr: number;
  durationDays: number;
}

export interface MarketingLocation {
  key: string;
  type: 'region' | 'city' | 'zip';
  label: string;
}

export interface MarketingCampaignProposal extends MarketingCampaignBrief {
  campaignName: string;
  audienceSummary: string;
  creativeDirection: string;
  primaryText: string[];
  headlines: string[];
  description: string;
  callToAction: 'Shop now' | 'Learn more' | 'Send message';
  assumptions: string[];
  totalBudgetInr: number;
  generation?: { model: string; fallbackUsed: boolean };
}

export interface SavedMarketingCampaignDraft {
  id: string;
  brief: MarketingCampaignBrief;
  proposal: MarketingCampaignProposal;
  status: 'draft' | 'approved' | 'rejected';
  createdAt: string;
  reviewedAt: string | null;
}

export interface MetaCreationSetup {
  accountId: string;
  accountName: string;
  pageId: string;
  pageName: string;
  pixelId: string | null;
  instagram?: { id: string; username: string };
}

export interface MetaCampaignCreation {
  draft_id: string;
  status: 'creating' | 'created' | 'needs_attention';
  account_id: string;
  campaign_id: string | null;
  adset_id: string | null;
  creative_id: string | null;
  ad_id: string | null;
  error: string | null;
  recovery_started_at?: string | null;
  placement?: MetaFeedPlacement;
}

export interface MetaRecoveryReview {
  accountId: string;
  pageId: string;
  campaignId: string;
  adsetId: string;
  locationLabel: string;
  plan: {
    campaignName: string;
    goal: 'traffic';
    destination: string;
    primaryText: string;
    headline: string;
    description: string;
    callToAction: 'SHOP_NOW' | 'LEARN_MORE';
    imageUrl: string;
    startTime: string;
    endTime: string;
    lifetimeBudget: number;
  };
}

export interface MetaCampaignCreationInput {
  draftId: string;
  productId: string;
  primaryTextIndex: number;
  headlineIndex: number;
  startTime: string;
  locations: MarketingLocation[] | null;
  placement?: MetaFeedPlacement;
  instagramUserId?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));
const isNonNegativeNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isNonNegativeInteger = (value: unknown): value is number =>
  isNonNegativeNumber(value) && Number.isSafeInteger(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const isStringList = (value: unknown, length: number): value is string[] =>
  Array.isArray(value) && value.length === length && value.every(item => isText(item));

const parseOverview = (value: unknown): MarketingOverview => {
  if (!isRecord(value) || !isRecord(value.account) || !isRecord(value.metrics) || !Array.isArray(value.campaigns)) {
    throw new Error('Invalid marketing overview response.');
  }
  const { account, metrics } = value;
  if (!isText(account.id) || !isText(account.name)
    || typeof account.currency !== 'string' || !/^[A-Z]{3}$/.test(account.currency)
    || !isText(account.timezoneName) || typeof account.status !== 'number' || !Number.isSafeInteger(account.status)) {
    throw new Error('Invalid Meta ad account response.');
  }
  if (!isNonNegativeInteger(metrics.impressions) || !isNonNegativeInteger(metrics.reach)
    || !isNonNegativeInteger(metrics.linkClicks) || !isNonNegativeNumber(metrics.spend)
    || !isNonNegativeNumber(metrics.ctr) || !isNonNegativeNumber(metrics.cpc)
    || !isNonNegativeNumber(metrics.cpm)) {
    throw new Error('Invalid Meta delivery metrics response.');
  }
  const campaigns = value.campaigns.map((campaign: unknown) => {
    if (!isRecord(campaign) || !isText(campaign.id) || !isText(campaign.name)
      || !isText(campaign.objective) || !isText(campaign.status) || !isText(campaign.effectiveStatus)) {
      throw new Error('Invalid Meta campaign response.');
    }
    return {
      id: campaign.id,
      name: campaign.name,
      objective: campaign.objective,
      status: campaign.status,
      effectiveStatus: campaign.effectiveStatus,
    };
  });
  const tokenExpiresAt = value.tokenExpiresAt;
  if (tokenExpiresAt !== undefined && tokenExpiresAt !== null
    && (typeof tokenExpiresAt !== 'string' || !Number.isFinite(Date.parse(tokenExpiresAt)))) {
    throw new Error('Invalid Meta token expiry.');
  }
  return {
    ...(tokenExpiresAt !== undefined ? { tokenExpiresAt } : {}),
    account: {
      id: account.id,
      name: account.name,
      currency: account.currency,
      timezoneName: account.timezoneName,
      status: account.status,
    },
    metrics: {
      impressions: metrics.impressions,
      reach: metrics.reach,
      linkClicks: metrics.linkClicks,
      spend: metrics.spend,
      ctr: metrics.ctr,
      cpc: metrics.cpc,
      cpm: metrics.cpm,
    },
    campaigns,
  };
};

const errorMessage = async (error: { message: string; context?: unknown }) => {
  if (error.context instanceof Response) {
    try {
      const payload: unknown = await error.context.clone().json();
      if (isRecord(payload) && typeof payload.error === 'string') return payload.error;
    } catch {
      // Use the SDK error when the response is not JSON.
    }
  }
  return error.message;
};

const parseBrief = (value: unknown): MarketingCampaignBrief => {
  if (!isRecord(value) || !isText(value.productOrOffer) || value.productOrOffer.length > 10000
    || !['sales', 'traffic', 'awareness'].includes(String(value.goal))
    || typeof value.landingPageUrl !== 'string' || typeof value.targetLocation !== 'string'
    || !isText(value.targetLocation) || value.targetLocation.length > 2000
    || typeof value.dailyBudgetInr !== 'number' || !Number.isSafeInteger(value.dailyBudgetInr)
    || value.dailyBudgetInr < 100 || value.dailyBudgetInr > 100_000
    || typeof value.durationDays !== 'number' || !Number.isSafeInteger(value.durationDays)
    || value.durationDays < 1 || value.durationDays > 30) {
    throw new Error('Invalid campaign brief response.');
  }
  const destination = new URL(value.landingPageUrl);
  if (destination.protocol !== 'https:' || destination.username || destination.password
    || !['luviacreations.com', 'www.luviacreations.com'].includes(destination.hostname)
    || destination.port) throw new Error('Invalid campaign destination response.');
  return {
    productOrOffer: value.productOrOffer,
    goal: value.goal as MarketingCampaignBrief['goal'],
    landingPageUrl: destination.href,
    targetLocation: value.targetLocation,
    dailyBudgetInr: value.dailyBudgetInr,
    durationDays: value.durationDays,
  };
};

const parseProposal = (value: unknown): MarketingCampaignProposal => {
  if (!isRecord(value)) throw new Error('Invalid campaign proposal response.');
  const brief = parseBrief(value);
  let generation: MarketingCampaignProposal['generation'];
  if (value.generation !== undefined) {
    const details = value.generation;
    if (!isRecord(details) || !isText(details.model) || details.model.length > 80
      || typeof details.fallbackUsed !== 'boolean') throw new Error('Invalid campaign generation details.');
    generation = { model: details.model, fallbackUsed: details.fallbackUsed };
  }
  if (!isText(value.campaignName) || value.campaignName.length > 80
    || !isText(value.audienceSummary) || value.audienceSummary.length > 300
    || !isText(value.creativeDirection) || value.creativeDirection.length > 500
    || !isStringList(value.primaryText, 2) || value.primaryText.some(text => text.length > 500)
    || !isStringList(value.headlines, 2) || value.headlines.some(text => text.length > 60)
    || !isText(value.description) || value.description.length > 120
    || !['Shop now', 'Learn more', 'Send message'].includes(String(value.callToAction))
    || !isStringList(value.assumptions, 2) || value.assumptions.some(text => text.length > 240)
    || value.totalBudgetInr !== brief.dailyBudgetInr * brief.durationDays) {
    throw new Error('Invalid campaign proposal response.');
  }
  return {
    ...brief,
    campaignName: value.campaignName,
    audienceSummary: value.audienceSummary,
    creativeDirection: value.creativeDirection,
    primaryText: value.primaryText,
    headlines: value.headlines,
    description: value.description,
    callToAction: value.callToAction as MarketingCampaignProposal['callToAction'],
    assumptions: value.assumptions,
    totalBudgetInr: value.totalBudgetInr,
    ...(generation ? { generation } : {}),
  };
};

const parseSavedDraft = (value: unknown): SavedMarketingCampaignDraft => {
  if (!isRecord(value) || !isText(value.id) || !isText(value.created_at)
    || !['draft', 'approved', 'rejected'].includes(String(value.status))
    || (value.reviewed_at !== null && typeof value.reviewed_at !== 'string')) {
    throw new Error('Invalid saved campaign draft response.');
  }
  if (!Number.isFinite(Date.parse(value.created_at))
    || (typeof value.reviewed_at === 'string' && !Number.isFinite(Date.parse(value.reviewed_at)))) {
    throw new Error('Invalid saved campaign draft timestamps.');
  }
  return {
    id: value.id,
    brief: parseBrief(value.brief),
    proposal: parseProposal(value.proposal),
    status: value.status as SavedMarketingCampaignDraft['status'],
    createdAt: value.created_at,
    reviewedAt: value.reviewed_at,
  };
};

export async function fetchMarketingOverview(): Promise<MarketingOverview> {
  const client = await loadSupabase();
  if (!client) throw new Error('Marketing data requires an online connection.');
  const { data, error } = await client.functions.invoke('marketing-read', { body: {} });
  if (error) {
    const message = await errorMessage(error);
    throw new Error(`Unable to load Meta marketing data: ${message}`);
  }

  return parseOverview(data);
}

export async function searchMarketingLocations(
  query: string,
  locationType: MarketingLocation['type'],
): Promise<MarketingLocation[]> {
  const client = await loadSupabase();
  if (!client) throw new Error('Meta location search requires an online connection.');
  const { data, error } = await client.functions.invoke('marketing-read', {
    body: { action: 'search-locations', query, locationType },
  });
  if (error) throw new Error(await errorMessage(error));
  if (!isRecord(data) || !Array.isArray(data.locations)) throw new Error('Invalid Meta location search response.');
  return data.locations.map((location: unknown) => {
    if (!isRecord(location) || !isText(location.key) || location.key.length > 100
      || location.type !== locationType || !isText(location.label) || location.label.length > 250) {
      throw new Error('Invalid Meta location search response.');
    }
    return { key: location.key, type: locationType, label: location.label };
  });
}

export async function startMetaConnection(): Promise<{ url: string; state: string }> {
  const client = await loadSupabase();
  if (!client) throw new Error('Meta connection requires an online connection.');
  const { data, error } = await client.functions.invoke('marketing-connect', { body: { action: 'start' } });
  if (error) throw new Error(await errorMessage(error));
  if (!isRecord(data) || typeof data.url !== 'string' || typeof data.state !== 'string') {
    throw new Error('Invalid Meta connection response.');
  }
  const url = new URL(data.url);
  if (url.origin !== 'https://www.facebook.com' || url.username || url.password
    || !/^\/v\d{1,3}\.\d{1,2}\/dialog\/oauth$/.test(url.pathname)
    || url.searchParams.get('state') !== data.state) {
    throw new Error('Invalid Meta login URL.');
  }
  return { url: url.href, state: data.state };
}

export async function completeMetaConnection(code: string, state: string): Promise<void> {
  const client = await loadSupabase();
  if (!client) throw new Error('Meta connection requires an online connection.');
  const { error } = await client.functions.invoke('marketing-connect', { body: { action: 'complete', code, state } });
  if (error) throw new Error(await errorMessage(error));
}

export async function generateMarketingCampaignProposal(
  brief: MarketingCampaignBrief,
): Promise<MarketingCampaignProposal> {
  const client = await loadSupabase();
  if (!client) throw new Error('Campaign draft generation requires an online connection.');
  const { data, error } = await client.functions.invoke('marketing-draft', { body: brief });
  if (error) throw new Error(await errorMessage(error));
  if (!isRecord(data) || !('proposal' in data)) throw new Error('Invalid campaign generation response.');
  return parseProposal(data.proposal);
}

export async function listMarketingCampaignDrafts(): Promise<SavedMarketingCampaignDraft[]> {
  const client = await loadSupabase();
  if (!client) throw new Error('Campaign drafts require an online connection.');
  const { data, error } = await client
    .from('marketing_campaign_drafts')
    .select('id, brief, proposal, status, created_at, reviewed_at')
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw new Error(`Unable to load campaign drafts: ${error.message}`);
  if (!Array.isArray(data)) throw new Error('Invalid saved campaign drafts response.');
  return data.map(parseSavedDraft);
}

export async function saveMarketingCampaignDraft(
  brief: MarketingCampaignBrief,
  proposal: MarketingCampaignProposal,
): Promise<SavedMarketingCampaignDraft> {
  const validatedBrief = parseBrief(brief);
  const validatedProposal = parseProposal(proposal);
  const client = await loadSupabase();
  if (!client) throw new Error('Saving campaign drafts requires an online connection.');
  const { data, error } = await client
    .from('marketing_campaign_drafts')
    .insert({ brief: validatedBrief, proposal: validatedProposal })
    .select('id, brief, proposal, status, created_at, reviewed_at')
    .single();
  if (error) throw new Error(`Unable to save campaign draft: ${error.message}`);
  return parseSavedDraft(data);
}

export async function reviewMarketingCampaignDraft(
  id: string,
  decision: 'approved' | 'rejected',
): Promise<SavedMarketingCampaignDraft> {
  const client = await loadSupabase();
  if (!client) throw new Error('Reviewing campaign drafts requires an online connection.');
  const { data, error } = await client.rpc('review_marketing_campaign_draft', {
    target_id: id,
    decision,
  });
  if (error) throw new Error(`Unable to review campaign draft: ${error.message}`);
  return parseSavedDraft(data);
}

export async function deleteMarketingCampaignDraft(draftId: string): Promise<void> {
  const client = await loadSupabase();
  if (!client) throw new Error('Removing campaign proposals requires an online connection.');
  const { data, error } = await client.functions.invoke('marketing-create', {
    body: { action: 'delete', draftId, confirmDelete: true },
  });
  if (error) throw new Error(await errorMessage(error));
  if (!isRecord(data) || data.deletedDraftId !== draftId) throw new Error('Invalid proposal removal response. Refresh the saved proposals.');
}

const creationColumns = 'draft_id,status,account_id,campaign_id,adset_id,creative_id,ad_id,error,recovery_started_at,placement:request->>placement';
const metaId = (value: unknown): value is string => typeof value === 'string' && /^\d{1,30}$/.test(value);
const parseCreation = (value: unknown): MetaCampaignCreation => {
  if (!isRecord(value) || !isText(value.draft_id) || !metaId(value.account_id)
    || (value.status !== 'creating' && value.status !== 'created' && value.status !== 'needs_attention')
    || ![value.campaign_id, value.adset_id, value.creative_id, value.ad_id].every(id => id === null || metaId(id))
    || (value.status === 'created' && ![value.campaign_id, value.adset_id, value.creative_id, value.ad_id].every(metaId))
    || (value.error !== null && typeof value.error !== 'string')
    || (value.placement !== undefined && value.placement !== null && !isMetaFeedPlacement(value.placement))
    || (value.recovery_started_at !== undefined && value.recovery_started_at !== null
      && (typeof value.recovery_started_at !== 'string' || !Number.isFinite(Date.parse(value.recovery_started_at))))) {
    throw new Error('Invalid Meta creation response.');
  }
  return {
    draft_id: value.draft_id, status: value.status, account_id: value.account_id,
    campaign_id: value.campaign_id as string | null, adset_id: value.adset_id as string | null,
    creative_id: value.creative_id as string | null, ad_id: value.ad_id as string | null, error: value.error,
    ...(value.recovery_started_at !== undefined ? { recovery_started_at: value.recovery_started_at as string | null } : {}),
    ...(isMetaFeedPlacement(value.placement) ? { placement: value.placement } : {}),
  };
};

export async function fetchMetaCreationSetup(placement: MetaFeedPlacement = 'facebook-feed'): Promise<MetaCreationSetup> {
  const client = await loadSupabase();
  if (!client) throw new Error('Meta creation requires an online connection.');
  const { data, error } = await client.functions.invoke('marketing-create', {
    body: { action: usesInstagram(placement) ? 'setup-instagram' : 'setup' },
  });
  if (error) throw new Error(await errorMessage(error));
  if (!isRecord(data) || !isRecord(data.setup) || !metaId(data.setup.accountId)
    || !metaId(data.setup.pageId) || !isText(data.setup.accountName) || !isText(data.setup.pageName)
    || (data.setup.pixelId !== null && !metaId(data.setup.pixelId))) throw new Error('Invalid Meta setup response.');
  const instagram = data.setup.instagram;
  if ((instagram !== undefined || usesInstagram(placement)) && (!isRecord(instagram) || !metaId(instagram.id)
    || typeof instagram.username !== 'string' || !/^[a-zA-Z0-9._]{1,30}$/.test(instagram.username))) {
    throw new Error('Invalid Instagram setup response.');
  }
  return {
    accountId: data.setup.accountId, accountName: data.setup.accountName, pageId: data.setup.pageId,
    pageName: data.setup.pageName, pixelId: data.setup.pixelId,
    ...(isRecord(instagram) && metaId(instagram.id) && typeof instagram.username === 'string'
      ? { instagram: { id: instagram.id, username: instagram.username } } : {}),
  };
}

export async function fetchMetaCampaignCreation(draftId: string): Promise<MetaCampaignCreation | null> {
  const client = await loadSupabase();
  if (!client) throw new Error('Meta creation status requires an online connection.');
  const { data, error } = await client.from('marketing_meta_creations')
    .select(creationColumns).eq('draft_id', draftId).maybeSingle();
  if (error) throw new Error(`Unable to load Meta creation status: ${error.message}`);
  return data === null ? null : parseCreation(data);
}

export async function createPausedMetaCampaign(input: MetaCampaignCreationInput): Promise<MetaCampaignCreation> {
  const client = await loadSupabase();
  if (!client) throw new Error('Meta creation requires an online connection.');
  const { data, error } = await client.functions.invoke('marketing-create', {
    body: { ...input, action: 'create', confirmPaused: true },
  });
  if (error) throw new Error(await errorMessage(error));
  if (!isRecord(data)) throw new Error('Invalid Meta creation response.');
  const creation = parseCreation(data.creation);
  if (creation.draft_id !== input.draftId) throw new Error('Meta creation returned a different proposal.');
  return creation;
}

export async function reviewMetaCampaignRecovery(draftId: string): Promise<MetaRecoveryReview> {
  const client = await loadSupabase();
  if (!client) throw new Error('Meta recovery requires an online connection.');
  const { data, error } = await client.functions.invoke('marketing-create', {
    body: { action: 'review-recovery', draftId },
  });
  if (error) throw new Error(await errorMessage(error));
  const value: unknown = isRecord(data) ? data.recovery : undefined;
  const p = isRecord(value) ? value.plan : undefined;
  if (!isRecord(value) || ![value.accountId, value.pageId, value.campaignId, value.adsetId].every(metaId)
    || !isText(value.locationLabel) || !isRecord(p) || p.goal !== 'traffic'
    || ![p.campaignName, p.destination, p.primaryText, p.headline, p.description, p.imageUrl].every(isText)
    || (p.callToAction !== 'SHOP_NOW' && p.callToAction !== 'LEARN_MORE')
    || typeof p.startTime !== 'string' || !Number.isFinite(Date.parse(p.startTime))
    || typeof p.endTime !== 'string' || Date.parse(p.endTime) <= Date.parse(p.startTime)
    || !Number.isFinite(Date.parse(p.endTime)) || !isNonNegativeInteger(p.lifetimeBudget) || p.lifetimeBudget === 0) {
    throw new Error('Invalid Meta recovery review.');
  }
  return {
    accountId: String(value.accountId), pageId: String(value.pageId), campaignId: String(value.campaignId),
    adsetId: String(value.adsetId), locationLabel: value.locationLabel,
    plan: {
      campaignName: String(p.campaignName), goal: 'traffic', destination: String(p.destination),
      primaryText: String(p.primaryText), headline: String(p.headline), description: String(p.description),
      callToAction: p.callToAction, imageUrl: String(p.imageUrl), startTime: p.startTime, endTime: p.endTime,
      lifetimeBudget: p.lifetimeBudget,
    },
  };
}

export async function recoverPausedMetaCampaign(draftId: string): Promise<MetaCampaignCreation> {
  const client = await loadSupabase();
  if (!client) throw new Error('Meta recovery requires an online connection.');
  const { data, error } = await client.functions.invoke('marketing-create', {
    body: { action: 'recover', draftId, confirmPaused: true, confirmNoManualAd: true },
  });
  if (error) throw new Error(await errorMessage(error));
  if (!isRecord(data)) throw new Error('Invalid Meta recovery response.');
  const creation = parseCreation(data.creation);
  if (creation.draft_id !== draftId) throw new Error('Meta recovery returned a different proposal.');
  return creation;
}
