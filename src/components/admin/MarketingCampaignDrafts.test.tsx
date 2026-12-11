import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { fetchManagedProducts } = vi.hoisted(() => ({ fetchManagedProducts: vi.fn() }));
vi.mock('../../services/products', () => ({ fetchManagedProducts }));

const {
  deleteMarketingCampaignDraft,
  generateMarketingCampaignProposal,
  listMarketingCampaignDrafts,
  reviewMarketingCampaignDraft,
  saveMarketingCampaignDraft,
} = vi.hoisted(() => ({
  deleteMarketingCampaignDraft: vi.fn(),
  generateMarketingCampaignProposal: vi.fn(),
  listMarketingCampaignDrafts: vi.fn(),
  reviewMarketingCampaignDraft: vi.fn(),
  saveMarketingCampaignDraft: vi.fn(),
}));
vi.mock('../../services/marketing', () => ({
  deleteMarketingCampaignDraft,
  generateMarketingCampaignProposal,
  listMarketingCampaignDrafts,
  reviewMarketingCampaignDraft,
  saveMarketingCampaignDraft,
}));

import MarketingCampaignDrafts from './MarketingCampaignDrafts';

const proposal = {
  productOrOffer: 'Handmade crochet flowers',
  goal: 'sales' as const,
  landingPageUrl: 'https://luviacreations.com/products/flowers',
  targetLocation: 'Mumbai',
  dailyBudgetInr: 500,
  durationDays: 7,
  campaignName: 'Handmade crochet flowers',
  audienceSummary: 'Broad audience in Mumbai.',
  creativeDirection: 'Show the crochet flowers in a bright, simple setting.',
  primaryText: ['A handmade crochet flower for your space.', 'Discover crochet flowers made by hand.'],
  headlines: ['Handmade crochet flowers', 'A thoughtful handmade gift'],
  description: 'Explore handmade crochet flowers.',
  callToAction: 'Shop now' as const,
  assumptions: ['Confirm current product availability.', 'Confirm the landing page is correct.'],
  totalBudgetInr: 3500,
};
const draft = {
  id: 'draft-1',
  brief: proposal,
  proposal,
  status: 'draft' as const,
  createdAt: '2026-11-17T10:00:00.000Z',
  reviewedAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  fetchManagedProducts.mockResolvedValue([]);
  listMarketingCampaignDrafts.mockResolvedValue([]);
  generateMarketingCampaignProposal.mockResolvedValue(proposal);
  saveMarketingCampaignDraft.mockResolvedValue(draft);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('confirms removal and removes the saved proposal only after the server succeeds', async () => {
  listMarketingCampaignDrafts.mockResolvedValue([draft]);
  deleteMarketingCampaignDraft.mockResolvedValue(undefined);
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  render(<MarketingCampaignDrafts />);
  const remove = await screen.findByRole('button', { name: `Remove proposal ${proposal.campaignName}` });
  fireEvent.click(remove);
  expect(deleteMarketingCampaignDraft).not.toHaveBeenCalled();
  fireEvent.click(remove);
  await waitFor(() => expect(screen.queryByRole('button', { name: `Remove proposal ${proposal.campaignName}` })).toBeNull());
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('linked Meta campaign will also be deleted'));
  expect(deleteMarketingCampaignDraft).toHaveBeenCalledWith(draft.id);
  expect(screen.getByRole('status').textContent).toContain('removed');
});

it('keeps a proposal visible and reports Meta deletion failure', async () => {
  listMarketingCampaignDrafts.mockResolvedValue([draft]);
  deleteMarketingCampaignDraft.mockRejectedValue(new Error('Meta deletion denied. The saved proposal was retained.'));
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  render(<MarketingCampaignDrafts />);
  fireEvent.click(await screen.findByRole('button', { name: `Remove proposal ${proposal.campaignName}` }));
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Meta deletion denied. The saved proposal was retained.');
  expect(screen.getByRole('button', { name: `Remove proposal ${proposal.campaignName}` })).toBeTruthy();
  expect(screen.queryByRole('status')).toBeNull();
});

const publishedProduct = {
  id: 'flowers',
  publicSlug: 'crochet-flowers',
  name: 'Crochet flowers',
  description: 'Handmade flowers in cotton yarn.',
  published: true,
};

it('autofills published product facts and its public URL, allowing manual edits and custom offers', async () => {
  fetchManagedProducts.mockResolvedValue([publishedProduct, {
    ...publishedProduct, id: 'unpublished', name: 'Unpublished draft', published: false,
  }]);
  render(<MarketingCampaignDrafts />);
  await screen.findByRole('option', { name: 'Crochet flowers' });
  expect(fetchManagedProducts).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('option', { name: 'Unpublished draft' })).toBeNull();
  fireEvent.change(screen.getByLabelText('Published product'), { target: { value: 'flowers' } });
  expect(screen.getByLabelText<HTMLTextAreaElement>('Product or offer facts').value)
    .toBe('Crochet flowers: Handmade flowers in cotton yarn.');
  expect(screen.getByLabelText<HTMLInputElement>('Luvia product page URL').value)
    .toBe('https://luviacreations.com/p/crochet-flowers/');
  fireEvent.change(screen.getByLabelText('Product or offer facts'), { target: { value: 'Reviewed product facts' } });
  fireEvent.change(screen.getByLabelText('Published product'), { target: { value: '' } });
  expect(screen.getByLabelText<HTMLTextAreaElement>('Product or offer facts').value).toBe('Reviewed product facts');
  fireEvent.click(screen.getByRole('button', { name: 'Generate AI proposal' }));
  await screen.findByText('Review generated proposal');
  fireEvent.change(screen.getByLabelText('Published product'), { target: { value: 'flowers' } });
  expect(screen.queryByText('Review generated proposal')).toBeNull();
});

it('preserves the full product description through generation without including price data', async () => {
  const description = `${'Detailed product facts. '.repeat(40)}Complete final sentence.`;
  fetchManagedProducts.mockResolvedValue([{ ...publishedProduct, description, price: 500, showPrice: false }]);
  render(<MarketingCampaignDrafts />);
  await screen.findByRole('option', { name: 'Crochet flowers' });
  fireEvent.change(screen.getByLabelText('Published product'), { target: { value: 'flowers' } });
  expect(screen.getByLabelText<HTMLTextAreaElement>('Product or offer facts').value)
    .toBe(`Crochet flowers: ${description}`);
  fireEvent.click(screen.getByRole('button', { name: 'Generate AI proposal' }));
  await waitFor(() => expect(generateMarketingCampaignProposal).toHaveBeenCalledWith(
    expect.objectContaining({ productOrOffer: `Crochet flowers: ${description}` }),
  ));
});

it('shows which AI model generated the proposal and discloses fallback use before review', async () => {
  generateMarketingCampaignProposal.mockResolvedValueOnce({
    ...proposal, generation: { model: 'gemini-3.1-flash-lite', fallbackUsed: true },
  });
  listMarketingCampaignDrafts.mockResolvedValueOnce([{
    ...draft, proposal: { ...proposal, generation: { model: 'gemini-3.5-flash-lite', fallbackUsed: false } },
  }]);
  render(<MarketingCampaignDrafts />);
  await screen.findByText('AI model: gemini-3.5-flash-lite.');
  fireEvent.change(screen.getByLabelText('Product or offer facts'), { target: { value: 'Handmade crochet flowers' } });
  fireEvent.change(screen.getByLabelText('Luvia product page URL'), { target: { value: proposal.landingPageUrl } });
  fireEvent.click(screen.getByRole('button', { name: 'Generate AI proposal' }));
  expect(await screen.findByText('AI model: gemini-3.1-flash-lite (fallback used after a provider failure).')).toBeTruthy();
});
it('reports product-loading errors and supports retry without blocking manual entry', async () => {
  fetchManagedProducts.mockRejectedValueOnce(new Error('Product list unavailable.'));
  render(<MarketingCampaignDrafts />);
  expect(await screen.findByText('Product list unavailable.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Product or offer facts'), { target: { value: 'Custom offer' } });
  fetchManagedProducts.mockResolvedValueOnce([publishedProduct]);
  fireEvent.click(screen.getByRole('button', { name: 'Reload published products' }));
  await screen.findByRole('option', { name: 'Crochet flowers' });
  expect(screen.queryByText('Product list unavailable.')).toBeNull();
  expect(screen.getByLabelText<HTMLTextAreaElement>('Product or offer facts').value).toBe('Custom offer');
});

it('generates, lets the admin review copy, and saves an unpublished proposal', async () => {
  render(<MarketingCampaignDrafts />);
  await screen.findByText('No saved proposals yet.');
  fireEvent.change(screen.getByLabelText('Product or offer facts'), { target: { value: 'Handmade crochet flowers' } });
  fireEvent.change(screen.getByLabelText('Luvia product page URL'), { target: { value: proposal.landingPageUrl } });
  fireEvent.click(screen.getByRole('button', { name: 'Generate AI proposal' }));
  expect(await screen.findByText('Review generated proposal')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Primary text option 1'), { target: { value: 'Reviewed copy.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save draft for review' }));
  await waitFor(() => expect(saveMarketingCampaignDraft).toHaveBeenCalledWith(
    expect.objectContaining({ productOrOffer: 'Handmade crochet flowers', targetLocation: 'India' }),
    expect.objectContaining({ primaryText: ['Reviewed copy.', proposal.primaryText[1]] }),
  ));
  expect(await screen.findByText('Draft saved for admin review. It has not been sent to Meta.')).toBeTruthy();
  expect(generateMarketingCampaignProposal).toHaveBeenCalledTimes(1);
});

it('marks a reviewed proposal approved without claiming that it was published', async () => {
  listMarketingCampaignDrafts.mockResolvedValue([draft]);
  reviewMarketingCampaignDraft.mockResolvedValue({
    ...draft,
    status: 'approved',
    reviewedAt: '2026-11-17T10:05:00.000Z',
  });
  render(<MarketingCampaignDrafts />);
  await screen.findByRole('heading', { name: 'Handmade crochet flowers', level: 4 });
  fireEvent.click(screen.getByRole('button', { name: 'Approve internally' }));
  expect(await screen.findByText('Proposal approved internally; no changes were sent to Meta.')).toBeTruthy();
  await waitFor(() => expect(reviewMarketingCampaignDraft).toHaveBeenCalledWith('draft-1', 'approved'));
  expect(screen.getByText('Approved internally')).toBeTruthy();
});

it('records a rejected proposal as a review outcome only', async () => {
  listMarketingCampaignDrafts.mockResolvedValue([draft]);
  reviewMarketingCampaignDraft.mockResolvedValue({
    ...draft,
    status: 'rejected',
    reviewedAt: '2026-11-17T10:05:00.000Z',
  });
  render(<MarketingCampaignDrafts />);
  await screen.findByRole('heading', { name: 'Handmade crochet flowers', level: 4 });
  fireEvent.click(screen.getByRole('button', { name: 'Reject proposal' }));
  expect(await screen.findByText('Proposal rejected; no changes were sent to Meta.')).toBeTruthy();
  await waitFor(() => expect(reviewMarketingCampaignDraft).toHaveBeenCalledWith('draft-1', 'rejected'));
  expect(screen.getByText('Rejected')).toBeTruthy();
});
