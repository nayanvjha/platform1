import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import LookScreen from '@/app/discover/look';
import * as Chip from '@/components/projects/ProjectChip';
import type * as ReactModule from 'react';
import { ApiError } from '@/lib/api';
import type * as ApiModule from '@/lib/api';

// INT-03: the look screen sends only the board, shows the recorded reasons, and removing a style
// chip asks again with the styles that are left.
type RequestOpts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});
const mockBoard = '00000000-0000-4000-8000-000000000009';
let mockParams: Record<string, string> = { board: mockBoard };
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true, replace: jest.fn() },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (cb: () => void) => {
    const React = jest.requireActual<typeof ReactModule>('react');
    React.useEffect(cb, [cb]);
  },
}));
// HZ-11 badges have their own route and tests.
jest.mock('@/components/ai/PrivateImage', () => ({
  PrivateImage: (p: { fileId: string; label: string }) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Text } = require('react-native') as { Text: React.ComponentType<{ children: string }> };
    return <Text>{`${p.label} ${p.fileId}`}</Text>;
  },
}));
let mockReady = true;
let mockFit: { city: null; budget: null; on?: boolean; projectId?: string | null } = {
  city: null,
  budget: null,
};
jest.mock('@/lib/project-city', () => ({
  useProjectFit: () => ({ ready: mockReady, ...mockFit }),
  useListedTrades: () => [],
}));
jest.mock('@/lib/trust-badges', () => ({ useCardBadges: () => ({}) }));
const mockOnMessage = jest.fn();
jest.mock('@/components/discovery/MessageAction', () => ({
  useMessageAction: () => ({ onMessage: () => mockOnMessage() as void, dialogs: null }),
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ state: { kind: 'signed_in' } }) }));
let mockContext: 'on' | 'off' = 'off';
jest.mock('@/lib/features', () => ({
  useFeatures: () => ({}),
  currentFeatures: () => ({}),
  featureOn: () => true,
  featureState: () => mockContext,
}));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const look = (styles: { id: string; name: string }[], results: unknown[]) => ({
  results,
  total: results.length,
  applied: {
    trade: { slug: 'interior-designers', name: 'Interior designer' },
    city: null,
    styles,
    budget_band: null,
  },
  unmatched: [],
  next_offset: results.length ? 1 : null,
  cities: [{ slug: 'gurugram', name: 'Gurugram' }],
  look_image: null,
  sorted_by: 'Sorted by: style match.',
  ranking_version: 1,
});
const result = {
  card: {
    id: id(1),
    slug: 'test-pro',
    display_name: 'TEST Pro',
    business_name: null,
    primary_category: { id: id(2), slug: 'interior-designers', name: 'Interior designer' },
    categories: [{ id: id(2), slug: 'interior-designers', name: 'Interior designer' }],
    localities: [],
    years_experience: null,
    cover: null,
    verified_at: '2026-12-01T00:00:00Z',
    first_reply_median_s: null,
    is_sample: false,
  },
  reasons: ['Portfolio has 1 project tagged TEST Modern'],
  photos: [],
};
const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

it('shows the reasons, refetches without a removed style, and says when nobody fits', async () => {
  mockRequest
    .mockResolvedValueOnce(look([{ id: id(7), name: 'TEST Modern' }], [result]))
    .mockResolvedValueOnce(look([], []));
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <LookScreen />
    </SafeAreaProvider>,
  );
  await settle();
  expect(mockRequest.mock.calls[0]).toEqual([
    '/professionals/for-look',
    expect.objectContaining({ method: 'POST', body: { board_id: mockBoard } }),
  ]);
  expect(screen.getByText(/Portfolio has 1 project tagged TEST Modern/)).toBeTruthy();
  expect(screen.queryByText('Tell us what you need')).toBeNull();
  fireEvent.press(screen.getByLabelText('Remove filter: TEST Modern'));
  await settle();
  expect(mockRequest.mock.calls[1]![1]!.body).toEqual({ board_id: mockBoard, style_ids: [] });
  expect(screen.getByText('No one fits this look yet')).toBeTruthy();
  // With no style asked for, nobody was left out for style: the trade and place decide.
  expect(screen.getByText('No listed professional matches this trade and place.')).toBeTruthy();
  // FR-8: only with nobody to show.
  fireEvent.press(screen.getByText('Tell us what you need'));
  expect(screen.getByText('What we will send')).toBeTruthy();
});

it('AI-12 FR-9: a concept goes along with the request, where sharing with an enquiry is on', async () => {
  const push = jest.mocked(router.push);
  const open = async (press: boolean) => {
    mockRequest.mockReset();
    mockRequest.mockResolvedValue(look([], [result]));
    const view = render(
      <SafeAreaProvider initialMetrics={metrics}>
        <LookScreen />
      </SafeAreaProvider>,
    );
    await settle();
    if (press) fireEvent.press(screen.getByText('Message TEST'));
    view.unmount();
  };
  mockParams = { concept: id(8), project: id(9) };
  mockContext = 'on';
  await open(true);
  expect(push).toHaveBeenCalledWith({
    pathname: '/messages/consultation/[slug]',
    params: { slug: 'test-pro', concept: id(8), project: id(9) },
  });
  expect(mockOnMessage).not.toHaveBeenCalled();
  // Without the gate it is the message it was.
  mockContext = 'off';
  push.mockClear();
  await open(true);
  expect(mockOnMessage).toHaveBeenCalledTimes(1);
  expect(push).not.toHaveBeenCalled();
  mockParams = { board: mockBoard };
});

it('shows no answer until the project has said its city and budget', async () => {
  mockRequest.mockReset();
  mockRequest.mockResolvedValue(look([], [result]));
  const page = (
    <SafeAreaProvider initialMetrics={metrics}>
      <LookScreen />
    </SafeAreaProvider>
  );
  mockReady = false;
  const view = render(page);
  await settle();
  expect(screen.queryByText('Show more professionals')).toBeNull();
  mockReady = true;
  view.unmount();
  render(page);
  await settle();
  expect(screen.getByText('Show more professionals')).toBeTruthy();
});

it('asks again in the chosen city, and loads the next page', async () => {
  mockRequest.mockReset();
  mockRequest.mockResolvedValue(look([], [result]));
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <LookScreen />
    </SafeAreaProvider>,
  );
  await settle();
  fireEvent.press(screen.getByText('Gurugram'));
  await settle();
  expect(mockRequest.mock.calls.at(-1)![1]!.body).toEqual({
    board_id: mockBoard,
    city: 'gurugram',
  });
  fireEvent.press(screen.getByText('Show more professionals'));
  await settle();
  expect(mockRequest.mock.calls.at(-1)![1]!.body).toEqual({
    board_id: mockBoard,
    city: 'gurugram',
    offset: 1,
  });
});

it('says when nearby cities were added, and names them (FR-8)', async () => {
  mockParams = { board: mockBoard };
  const answer = look([], []);
  mockRequest.mockResolvedValue({
    ...answer,
    widened: { cities: [{ slug: 'noida', name: 'Noida' }] },
  });
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <LookScreen />
    </SafeAreaProvider>,
  );
  await screen.findByText(
    'Few professionals match yet. We widened the search to nearby cities. Added: Noida.',
  );
});

it('names a kept concept by its id, and a fresh one by its style', async () => {
  for (const [params, body] of [
    [{ concept: id(20) }, { concept_id: id(20) }],
    [{ style: id(21) }, { style_ids: [id(21)] }],
  ] as const) {
    mockParams = params;
    mockRequest.mockReset();
    mockRequest.mockResolvedValue(look([{ id: id(7), name: 'TEST Modern' }], [result]));
    const view = render(
      <SafeAreaProvider initialMetrics={metrics}>
        <LookScreen />
      </SafeAreaProvider>,
    );
    await settle();
    expect(mockRequest.mock.calls[0]![1]!.body).toEqual(body);
    view.unmount();
  }
});

it('goes on with the project alone when its approved design is gone, and says so for any other', async () => {
  const open = async (params: Record<string, string>) => {
    mockParams = params;
    mockRequest.mockReset();
    mockRequest
      .mockRejectedValueOnce(new ApiError('NOT_FOUND', 404, 'req'))
      .mockResolvedValue(look([], [result]));
    const view = render(
      <SafeAreaProvider initialMetrics={metrics}>
        <LookScreen />
      </SafeAreaProvider>,
    );
    await settle();
    await settle();
    return view;
  };
  const view = await open({ project: id(30), concept: id(20) });
  expect(mockRequest.mock.calls.map(([, o]) => o!.body)).toEqual([{ concept_id: id(20) }, {}]);
  expect(screen.getByText('TEST Pro')).toBeTruthy();
  view.unmount();
  await open({ concept: id(20) });
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('TEST Pro')).toBeNull();
});

it('shows the concept it was opened from, and says when that concept has no style', async () => {
  const file = '00000000-0000-4000-8000-000000000077';
  mockParams = { concept: mockBoard, picture: file };
  mockRequest.mockResolvedValue(look([], [result]));
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <LookScreen />
    </SafeAreaProvider>,
  );
  await act(() => new Promise<void>((r) => setTimeout(r, 0)));
  expect(screen.getByText(`Your Tatva AI concept ${file}`)).toBeTruthy();
  expect(screen.getByText(/no style recorded/)).toBeTruthy();
  // The picture is only shown: the search is asked with the concept alone.
  expect(JSON.stringify(mockRequest.mock.calls)).not.toContain(file);
});

/** The tree as drawn. React's generated field ids differ between two renders, so they are levelled. */
const tree = () => JSON.stringify(screen.toJSON()).replace(/_r_[0-9a-z]+_/g, '_id_');

describe('INT-01 AC-4 and AC-7: the project chip on the professionals found for a look', () => {
  const open = async () => {
    mockRequest.mockReset();
    mockRequest.mockImplementation((path) =>
      Promise.resolve(
        path.startsWith(`/home-projects/${id(8)}/context`)
          ? {
              context_version: 1,
              project: { id: id(8), name: 'My home', kind: 'project' },
              place: { city: 'Indore' },
            }
          : look([], [result]),
      ),
    );
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <LookScreen />
      </SafeAreaProvider>,
    );
    await settle();
  };
  beforeEach(() => {
    mockFit = { city: null, budget: null, on: true, projectId: id(8) };
  });
  afterEach(() => {
    mockFit = { city: null, budget: null };
    mockContext = 'off';
  });

  it('names the project the matches start from', async () => {
    mockContext = 'on';
    await open();
    expect(screen.getByText('My home, Indore')).toBeTruthy();
  });

  it('with the switch off the screen is as it was without the chip', async () => {
    mockFit = { city: null, budget: null, on: false, projectId: null };
    await open();
    expect(screen.queryByTestId(/^project-chip/)).toBeNull();
    const off = tree();
    screen.unmount();
    const without = jest.spyOn(Chip, 'ProjectChip').mockImplementation(() => null);
    await open();
    expect(tree()).toBe(off);
    without.mockRestore();
  });
});

describe('a Studio library design (PT-07 FR-6)', () => {
  const design = id(20);
  const open = async (picture: () => Promise<unknown>) => {
    mockParams = { design };
    mockOnMessage.mockClear();
    mockRequest.mockReset();
    mockRequest.mockImplementation((path: string) =>
      path === `/studio/library-designs/${design}`
        ? picture()
        : Promise.resolve(look([], [result])),
    );
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <LookScreen />
      </SafeAreaProvider>,
    );
    await settle();
  };
  afterEach(() => {
    mockParams = { board: mockBoard };
  });

  it('shows the picture, says it carries no style, and sends the server no made-up look', async () => {
    await open(() =>
      Promise.resolve({ image: { alt: 'Teak corner', thumb: '/t.jpg', display: '/d.jpg' } }),
    );
    expect(screen.getByText('TEST Pro')).toBeTruthy();
    expect(screen.getByLabelText('Teak corner')).toBeTruthy();
    expect(screen.getByText(/^This picture has no style recorded/)).toBeTruthy();
    const asked = mockRequest.mock.calls.find((c) => c[0] === '/professionals/for-look')!;
    expect((asked[1] as { body: unknown }).body).toEqual({});
  });

  it('still lists the professionals when the picture is gone', async () => {
    await open(() => Promise.reject(new Error('gone')));
    expect(screen.getByText('TEST Pro')).toBeTruthy();
    expect(screen.queryByLabelText('Teak corner')).toBeNull();
  });
});
