import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { FilterSheet } from '@/components/discovery/FilterSheet';
import { ProfessionalCard } from '@/components/discovery/ProfessionalCard';
import { ToastProvider } from '@/components/Overlays';
import type * as ApiModule from '@/lib/api';
import {
  directoryBody,
  discoveryApi,
  filterGroups,
  NO_FILTERS,
  type Filters,
} from '@/lib/discovery';

// HZ-06 directory v2 on the phone: while `mvx_directory_v2` is on, reads go to the directory
// route with the new filters, cards say why they are shown, and the sheet offers the new groups.
type RequestOpts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});
let mockOn = true;
jest.mock('@/lib/features', () => ({
  useFeatures: () => ({}),
  currentFeatures: () => ({}),
  featureOn: (_f: unknown, id: string) => mockOn && id === 'mvx_directory_v2',
}));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const card = (over: Record<string, unknown> = {}) => ({
  id: id(1),
  slug: 'test-pro',
  display_name: 'TEST Pro',
  business_name: null,
  primary_category: { id: id(2), slug: 'carpenters', name: 'Carpenter' },
  categories: [{ id: id(2), slug: 'carpenters', name: 'Carpenter' }],
  localities: [],
  years_experience: null,
  cover: null,
  verified_at: '2026-12-01T00:00:00Z',
  first_reply_median_s: null,
  is_sample: false,
  ...over,
});
const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

beforeEach(() => {
  mockRequest.mockReset();
  mockOn = true;
});

describe('directory v2 reads', () => {
  const f: Filters = {
    ...NO_FILTERS,
    categoryId: id(2),
    budgetBand: '5_to_15l',
    languages: ['hi'],
    respondsWithin: 24,
    pincode: '560034',
  };

  it('sends the new filters in the body and counts them as groups', () => {
    expect(directoryBody('modular kitchen', f, { limit: 20 })).toEqual({
      q: 'modular kitchen',
      category: id(2),
      budget_band: '5_to_15l',
      languages: ['hi'],
      responds_within: 24,
      pincode: '560034',
      limit: 20,
    });
    expect(filterGroups(f)).toBe(5);
  });

  it('reads the directory while the switch is on, keeping reasons and adding the filter lines', async () => {
    mockRequest.mockResolvedValue({
      data: [
        {
          ...card(),
          why: ['Serves 560034'],
          price_from_paise: 150000,
          price_basis: 'per_sqft',
          reply_hours: 5,
          badges: [],
        },
      ],
      next_cursor: null,
      meta: {
        ordering_explained: 'No one pays to appear higher.',
        filter_lines: ['Budget: 5 to 15 lakh rupees'],
        result_count: 1,
      },
    });
    const list = await discoveryApi.list(f);
    expect(mockRequest.mock.calls[0]![0]).toBe('/professionals/directory');
    expect(mockRequest.mock.calls[0]![1]).toMatchObject({ method: 'POST' });
    expect(list.meta!.ordering_explained).toBe(
      'No one pays to appear higher.\nBudget: 5 to 15 lakh rupees',
    );
    expect((list.data[0] as unknown as { why: string[] }).why).toEqual(['Serves 560034']);
  });

  it('keeps the old list route while the switch is off', async () => {
    mockOn = false;
    mockRequest.mockResolvedValue({ data: [], next_cursor: null, meta: null });
    await discoveryApi.list(NO_FILTERS);
    expect(mockRequest.mock.calls[0]![0]).toBe('/professionals');
  });
});

describe('directory v2 screens', () => {
  it('a card says why it is shown and its starting price', () => {
    render(
      <ProfessionalCard
        card={
          {
            ...card(),
            why: ['Serves 560034', 'Speaks Hindi'],
            price_from_paise: 150000,
            price_basis: 'per_sqft',
            badges: ['COA registration checked by Tatva'],
          } as never
        }
      />,
    );
    expect(screen.getByText('Why you see this: Serves 560034, Speaks Hindi')).toBeTruthy();
    expect(screen.getByText('From Rs 1,500 per sq ft')).toBeTruthy();
    expect(screen.getByText('COA registration checked by Tatva')).toBeTruthy();
  });

  it('the filter sheet offers budget, language, replies and pincode while the switch is on', async () => {
    const onChange = jest.fn<void, [Filters]>();
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ToastProvider>
          <FilterSheet
            visible
            onClose={() => undefined}
            trades={[]}
            areas={[]}
            draft={NO_FILTERS}
            onChange={onChange}
            count={{ state: 'ready', total: 14 }}
            onApply={() => undefined}
          />
        </ToastProvider>
      </SafeAreaProvider>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText('Budget')).toBeTruthy();
    expect(screen.getByText('Usually replies within 24 hours')).toBeTruthy();
    fireEvent.press(screen.getByText('5 to 15 lakh rupees'));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ budgetBand: '5_to_15l' }));
    fireEvent.changeText(screen.getByLabelText('Pincode'), '560034');
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ pincode: '560034' }));
  });
});
