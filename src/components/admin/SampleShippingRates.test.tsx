import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import SampleShippingRates from './SampleShippingRates';
import { compareSampleShippingRates } from '../../services/orderShipping';
import { fetchManagedProducts, type ManagedProduct } from '../../services/products';
import type { ProductVariant } from '../../types/product';

vi.mock('../../services/orderShipping',() => ({ compareSampleShippingRates: vi.fn() }));
vi.mock('../../services/products',() => ({ fetchManagedProducts: vi.fn() }));
beforeEach(() => vi.mocked(fetchManagedProducts).mockResolvedValue([]));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const product = (id: string,name: string,price: number | null,variants: ProductVariant[] = []): ManagedProduct => ({
  id,name,price,variants,category: 'Toys',description: '',color: '',inStock: true,image: '',imagePath: '',
  published: true,publishedAt: null,createdAt: '',
});
const variant = (id: string,name: string,price: number | null): ProductVariant => ({
  id,name,price,color: '',inStock: true,availableQuantity: 1,image: '',imagePath: '',gallery: [],
});

it('compares all sample courier rates and surfaces an individual provider failure',async () => {
  const onBook = vi.fn();
  vi.mocked(compareSampleShippingRates).mockResolvedValueOnce([
    { provider: 'shiprocket',quotes: [
      { id: 1,name: 'Courier A',charge: 80,days: 3,recommended: true },
      { id: 2,name: 'Courier B',charge: 100,days: null,recommended: false },
    ],error: null },
    { provider: 'delhivery',quotes: [],error: 'Unavailable' },
    { provider: 'shadowfax',quotes: [{ id: 1,name: 'Shadowfax',charge: 81.42,days: null,recommended: false }],error: null },
    { provider: 'dtdc',quotes: [{ id: 1,name: 'B2C SMART EXPRESS',charge: 90,days: 2,recommended: false,
      serviceCode: 'D71',mode: 'AIR' }],error: null },
  ]);
  render(<SampleShippingRates onBook={onBook} />);
  fireEvent.click(screen.getByText('Compare sample shipping rates'));
  for (const [label,value] of [['Origin pincode','110001'],['Delivery pincode','110001'],['Declared invoice value (₹)','1000'],['Packed weight (kg)','0.5'],['Length (cm)','20'],
    ['Width (cm)','15'],['Height (cm)','10']]) fireEvent.change(screen.getByLabelText(label),{ target: { value } });
  fireEvent.click(screen.getByRole('button',{ name: 'Compare rates' }));
  await screen.findByRole('button',{ name: 'Book Courier A via shiprocket' });
  expect(screen.getByRole('button',{ name: 'Book Courier B via shiprocket' })).toBeTruthy();
  expect(screen.getByText(/Rates unavailable: Unavailable/)).toBeTruthy();
  expect(screen.getByText(/Shadowfax: ₹81/)).toBeTruthy();
  expect(screen.getByText('Lowest rate').closest('li')?.className).toContain('bg-emerald-50');
  expect(screen.getAllByText('Mid-range')).toHaveLength(2);
  expect(screen.getByText('Highest rate').closest('li')?.className).toContain('bg-rose-50');
  expect(compareSampleShippingRates).toHaveBeenCalledWith('110001',{ weight: 0.5,length: 20,breadth: 15,height: 10 },1000,'AIR','110001');
  fireEvent.click(screen.getByRole('button',{ name: 'Book B2C SMART EXPRESS via dtdc' }));
  expect(onBook).toHaveBeenCalledWith('dtdc',expect.objectContaining({ id: 1,serviceCode: 'D71',mode: 'AIR' }),
    expect.objectContaining({ originPincode: '110001',destinationPincode: '110001' }));
  fireEvent.change(screen.getByLabelText('Delivery pincode'),{ target: { value: '110002' } });
  expect(screen.queryByRole('button',{ name: 'Book Courier A via shiprocket' })).toBeNull();
});

it('prefills guided packaging for selected products and requires a verified weight',async () => {
  vi.mocked(fetchManagedProducts).mockResolvedValue([
    product('bunny','Bunny Toy',500),
    product('lotus','Lotus Flower Decor',250),
    product('anklet','Bell Anklet',100),
    product('unknown','Other product',null),
  ]);
  vi.mocked(compareSampleShippingRates).mockResolvedValue([]);
  render(<SampleShippingRates />);
  fireEvent.click(screen.getByText('Compare sample shipping rates'));
  await screen.findByRole('option',{ name: 'Bunny Toy' });
  fireEvent.change(screen.getByLabelText('Sample product'),{ target: { value: 'bunny' } });
  fireEvent.click(screen.getByRole('button',{ name: 'Add product' }));
  expect((screen.getByLabelText('Packed weight (kg)') as HTMLInputElement).value).toBe('0.5');
  expect((screen.getByLabelText('Length (cm)') as HTMLInputElement).value).toBe('27');
  expect((screen.getByLabelText('Width (cm)') as HTMLInputElement).value).toBe('20');
  expect((screen.getByLabelText('Height (cm)') as HTMLInputElement).value).toBe('14');
  expect((screen.getByLabelText('Declared invoice value (₹)') as HTMLInputElement).value).toBe('500');
  expect((screen.getByRole('button',{ name: 'Compare rates' }) as HTMLButtonElement).disabled).toBe(true);

  fireEvent.change(screen.getByLabelText('Sample product'),{ target: { value: 'lotus' } });
  fireEvent.click(screen.getByRole('button',{ name: 'Add product' }));
  fireEvent.change(screen.getByLabelText('Quantity for Lotus Flower Decor'),{ target: { value: '2' } });
  expect((screen.getByLabelText('Width (cm)') as HTMLInputElement).value).toBe('22');
  expect((screen.getByLabelText('Declared invoice value (₹)') as HTMLInputElement).value).toBe('1000');
  expect(screen.getByText(/Multiple items may need a larger box/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Delivery pincode'),{ target: { value: '110001' } });
  fireEvent.change(screen.getByLabelText('Origin pincode'),{ target: { value: '110001' } });
  fireEvent.change(screen.getByLabelText('Packed weight (kg)'),{ target: { value: '1.5' } });
  fireEvent.change(screen.getByLabelText('Declared invoice value (₹)'),{ target: { value: '500' } });
  fireEvent.change(screen.getByLabelText('DTDC transport mode'),{ target: { value: 'SURFACE' } });
  fireEvent.click(screen.getByRole('button',{ name: 'Compare rates' }));
  expect(compareSampleShippingRates).toHaveBeenCalledWith('110001',{ weight: 1.5,length: 27,breadth: 22,height: 14 },500,'SURFACE','110001');

  fireEvent.change(screen.getByLabelText('Sample product'),{ target: { value: 'anklet' } });
  fireEvent.click(screen.getByRole('button',{ name: 'Add product' }));
  expect((screen.getByLabelText('Height (cm)') as HTMLInputElement).value).toBe('');
  expect(screen.getByText(/enter the packed height/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Sample product'),{ target: { value: 'unknown' } });
  fireEvent.click(screen.getByRole('button',{ name: 'Add product' }));
  expect((screen.getByLabelText('Length (cm)') as HTMLInputElement).value).toBe('');
  expect((screen.getByLabelText('Declared invoice value (₹)') as HTMLInputElement).value).toBe('');
  expect(screen.getByText(/Unable to calculate the invoice value/)).toBeTruthy();
  expect(screen.getByText(/No complete packaging suggestion/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{ name: 'Remove Other product' }));
  expect((screen.getByLabelText('Declared invoice value (₹)') as HTMLInputElement).value).toBe('1100');
});

it('calculates the selected hat and muffler prices without guessing their packaging',async () => {
  vi.mocked(fetchManagedProducts).mockResolvedValue([
    product('hat','Handmade Yellow Crochet Hat',650),
    product('muffler','Crochet Muffler',1199),
  ]);
  render(<SampleShippingRates />);
  fireEvent.click(screen.getByText('Compare sample shipping rates'));
  await screen.findByRole('option',{ name: 'Handmade Yellow Crochet Hat' });
  for (const id of ['hat','muffler']) {
    fireEvent.change(screen.getByLabelText('Sample product'),{ target: { value: id } });
    fireEvent.click(screen.getByRole('button',{ name: 'Add product' }));
  }
  expect((screen.getByLabelText('Declared invoice value (₹)') as HTMLInputElement).value).toBe('1849');
  expect((screen.getByLabelText('Length (cm)') as HTMLInputElement).value).toBe('');
  expect((screen.getByLabelText('Width (cm)') as HTMLInputElement).value).toBe('');
  expect((screen.getByLabelText('Height (cm)') as HTMLInputElement).value).toBe('');
  expect(screen.getByText(/enter the measured packed dimensions manually/)).toBeTruthy();
});

it('uses the selected variant price and preserves manually entered parcel dimensions',async () => {
  vi.mocked(fetchManagedProducts).mockResolvedValue([
    product('toy','Hanging Spider-Man',300,[variant('small','Small',null),variant('large','Large',425)]),
  ]);
  render(<SampleShippingRates />);
  fireEvent.click(screen.getByText('Compare sample shipping rates'));
  await screen.findByRole('option',{ name: 'Hanging Spider-Man' });
  fireEvent.change(screen.getByLabelText('Sample product'),{ target: { value: 'toy' } });
  fireEvent.click(screen.getByRole('button',{ name: 'Add product' }));
  expect((screen.getByLabelText('Length (cm)') as HTMLInputElement).value).toBe('18');
  expect((screen.getByLabelText('Width (cm)') as HTMLInputElement).value).toBe('13');
  expect((screen.getByLabelText('Height (cm)') as HTMLInputElement).value).toBe('');
  expect((screen.getByLabelText('Declared invoice value (₹)') as HTMLInputElement).value).toBe('300');
  fireEvent.change(screen.getByLabelText('Height (cm)'),{ target: { value: '10' } });
  fireEvent.change(screen.getByLabelText('Packed weight (kg)'),{ target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Option for Hanging Spider-Man'),{ target: { value: 'large' } });
  expect((screen.getByLabelText('Height (cm)') as HTMLInputElement).value).toBe('10');
  expect((screen.getByLabelText('Packed weight (kg)') as HTMLInputElement).value).toBe('2');
  fireEvent.change(screen.getByLabelText('Quantity for Hanging Spider-Man'),{ target: { value: '2' } });
  expect((screen.getByLabelText('Declared invoice value (₹)') as HTMLInputElement).value).toBe('850');
});
