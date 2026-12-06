import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProductDetailsEditor from './ProductDetailsEditor';
import { analyzeProductImage } from '../../services/productAnalysis';

vi.mock('../../services/productAnalysis', () => ({ analyzeProductImage: vi.fn() }));
const value = {
  name: 'Existing coaster',
  category: 'Home',
  description: 'An existing handmade coaster description.',
  seoDescription: 'An existing SEO summary.',
  materials: '', dimensions: '', includedItems: '', careInstructions: '',
};
const suggestion = {
  name: 'Suggested coaster', category: 'Home', description: 'A revised description.',
  seoDescription: 'Handmade crochet coaster in cotton yarn.',
  color: '#ffffff', materials: 'Cotton yarn', dimensions: '', includedItems: '', careInstructions: '',
};
const imageFile = new File(['photo'], 'coaster.webp', { type: 'image/webp' });

beforeEach(() => vi.mocked(analyzeProductImage).mockResolvedValue(suggestion));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('ProductDetailsEditor', () => {
  it('lets admins add, edit and remove custom questions', () => {
    const onChange = vi.fn();
    const view = render(<ProductDetailsEditor value={value} categories={['Home']} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add product question' }));
    expect(onChange).toHaveBeenLastCalledWith({ customFaq: [{ question: '', answer: '' }] });
    view.rerender(<ProductDetailsEditor value={{ ...value, customFaq: [{ question: 'What fits?', answer: 'A phone.' }] }} categories={['Home']} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'A small phone.' } });
    expect(onChange).toHaveBeenLastCalledWith({ customFaq: [{ question: 'What fits?', answer: 'A small phone.' }] });
    fireEvent.click(screen.getByRole('button', { name: 'Remove question 1' }));
    expect(onChange).toHaveBeenLastCalledWith({ customFaq: [] });
  });

  it('lets admins edit the separate catalogue name, heading, and search title', () => {
    const onChange = vi.fn();
    render(<ProductDetailsEditor value={value} categories={['Home']} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Catalogue card name'), { target: { value: 'Crochet coaster' } });
    fireEvent.change(screen.getByLabelText('Product page heading'), { target: { value: 'Handmade crochet coaster' } });
    fireEvent.change(screen.getByLabelText('Search title'), { target: { value: 'Crochet coaster | Luvia' } });
    expect(onChange.mock.calls).toEqual([
      [{ cardName: 'Crochet coaster' }],
      [{ seoHeading: 'Handmade crochet coaster' }],
      [{ seoTitle: 'Crochet coaster | Luvia' }],
    ]);
  });

  it('allows manual SEO editing and requires review before applying generated SEO copy', async () => {
    const onChange = vi.fn();
    render(<ProductDetailsEditor value={{ ...value, seoDescription: '' }} categories={['Home']}
      imageFile={imageFile} onChange={onChange} />);
    const input = screen.getByLabelText('SEO description');
    expect(input.getAttribute('maxlength')).toBe('160');
    fireEvent.change(input, { target: { value: 'A manual summary.' } });
    expect(onChange).toHaveBeenCalledWith({ seoDescription: 'A manual summary.' });
    onChange.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Suggest details from photo & notes' }));
    await screen.findByText('Review Gemini suggestions');
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Apply selected suggestions' }));
    expect(onChange).toHaveBeenCalledWith({
      materials: 'Cotton yarn', seoDescription: suggestion.seoDescription,
    });
  });

  it('sends confirmed notes and current facts, then waits for selective approval', async () => {
    const onChange = vi.fn();
    render(<ProductDetailsEditor value={value} categories={['Home']} imageFile={imageFile} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Confirmed facts for Gemini'), { target: { value: 'Cotton yarn. Size unknown.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Suggest details from photo & notes' }));
    await screen.findByText('Review Gemini suggestions');
    expect(analyzeProductImage).toHaveBeenCalledWith(imageFile, ['Home'], { ...value, notes: 'Cotton yarn. Size unknown.' });
    expect(onChange).not.toHaveBeenCalled();
    const materialsCheckbox = screen.getAllByRole('checkbox').find(el => el.parentElement?.textContent?.includes('Materials'));
    expect(materialsCheckbox).toHaveProperty('checked', true);
    expect(screen.getAllByRole('checkbox')[0]).toHaveProperty('checked', false);
    fireEvent.click(screen.getByRole('button', { name: 'Apply selected suggestions' }));
    expect(onChange).toHaveBeenCalledWith({ materials: 'Cotton yarn' });
    expect(screen.getByRole('status').textContent).toContain('nothing has been published');
  });

  it('sends plain product description text to Gemini when a saved description is formatted', async () => {
    const formattedValue = { ...value, description: '**Existing** handmade coaster.' };
    render(<ProductDetailsEditor value={formattedValue} categories={['Home']} imageFile={imageFile} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Suggest details from photo & notes' }));
    await screen.findByText('Review Gemini suggestions');
    expect(analyzeProductImage).toHaveBeenCalledWith(imageFile, ['Home'], {
      ...formattedValue, description: 'Existing handmade coaster.', notes: '',
    });
  });

  it('identifies missing confirmations without supplying guessed details', async () => {
    render(<ProductDetailsEditor value={value} categories={['Home']} imageFile={imageFile} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Suggest details from photo & notes' }));
    await screen.findByText('Review Gemini suggestions');
    expect(screen.getByRole('status').textContent).toContain("Needs your confirmation: Dimensions, What's included, Care instructions");
    expect(screen.getByRole('status').textContent).not.toContain('Materials');
  });

  it('omits the confirmation reminder when all specifications were suggested', async () => {
    vi.mocked(analyzeProductImage).mockResolvedValueOnce({
      ...suggestion, dimensions: 'Size: 6 inches.', includedItems: 'One coaster.',
      careInstructions: 'Hand wash with mild shampoo.',
    });
    render(<ProductDetailsEditor value={value} categories={['Home']} imageFile={imageFile} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Suggest details from photo & notes' }));
    await screen.findByText('Review Gemini suggestions');
    expect(screen.queryByText(/Needs your confirmation/)).toBeNull();
  });

  it('requires an explicit selection before replacing existing specifications', async () => {
    const onChange = vi.fn();
    render(<ProductDetailsEditor value={{ ...value, materials: 'Wool' }} categories={['Home']} imageFile={imageFile} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Suggest details from photo & notes' }));
    await screen.findByText('Review Gemini suggestions');
    expect(screen.getByRole('button', { name: 'Apply selected suggestions' })).toHaveProperty('disabled', true);
    const current = screen.getByText('Current: Wool');
    const label = current.closest('label');
    if (!label) throw new Error('Missing suggestion review label');
    fireEvent.click(within(label).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Apply selected suggestions' }));
    expect(onChange).toHaveBeenCalledWith({ materials: 'Cotton yarn' });
  });

  it('shows failures and does not modify the draft', async () => {
    vi.mocked(analyzeProductImage).mockRejectedValueOnce(new Error('Gemini is unavailable.'));
    const onChange = vi.fn();
    const onBusyChange = vi.fn();
    render(<ProductDetailsEditor value={value} categories={['Home']} imageFile={imageFile} onChange={onChange} onBusyChange={onBusyChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Suggest details from photo & notes' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Gemini is unavailable.');
    expect(onChange).not.toHaveBeenCalled();
    expect(onBusyChange).toHaveBeenLastCalledWith(false);
  });

  it('loads the existing product photo for editing and supports discarding suggestions', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true, blob: async () => new Blob(['photo'], { type: 'image/webp' }),
    }));
    const onChange = vi.fn();
    render(<ProductDetailsEditor value={value} categories={['Home']} imageUrl="https://images.luviacreations.com/photo.webp" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Suggest details from photo & notes' }));
    await screen.findByText('Review Gemini suggestions');
    expect(fetch).toHaveBeenCalledWith('https://images.luviacreations.com/photo.webp', {
      mode: 'cors', cache: 'reload',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Discard suggestions' }));
    await waitFor(() => expect(screen.queryByText('Review Gemini suggestions')).toBeNull());
    expect(onChange).not.toHaveBeenCalled();
  });

  it('fetches an existing sized photo with fresh CORS headers before invoking Gemini', async () => {
    const url = 'https://images.luviacreations.com/products/admin/coaster.webp';
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_url, options) => {
      if (options?.cache !== 'reload') throw new TypeError('Failed to fetch');
      return { ok: true, blob: async () => new Blob(['photo'], { type: 'image/webp' }) };
    }));
    render(<ProductDetailsEditor value={value} categories={['Home']} imageUrl={url} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Suggest details from photo & notes' }));
    await screen.findByText('Review Gemini suggestions');
    expect(fetch).toHaveBeenCalledWith(url.replace('.webp', '-w960.webp'), {
      mode: 'cors', cache: 'reload',
    });
    expect(analyzeProductImage).toHaveBeenCalledWith(
      expect.any(File), ['Home'], { ...value, notes: '' },
    );
  });

  it.each([
    { response: undefined, message: 'Unable to load the product photo for Gemini: Failed to fetch' },
    { response: { ok: false, status: 404 }, message: 'Unable to load the product photo (404).' },
  ])('identifies photo-load failures without invoking Gemini or modifying the draft', async ({ response, message }) => {
    vi.stubGlobal('fetch', response
      ? vi.fn().mockResolvedValue(response)
      : vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const onChange = vi.fn();
    render(<ProductDetailsEditor value={value} categories={['Home']}
      imageUrl="https://images.luviacreations.com/products/admin/coaster.webp" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Suggest details from photo & notes' }));
    expect((await screen.findByRole('alert')).textContent).toContain(message);
    expect(analyzeProductImage).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });
});
