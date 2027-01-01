import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { TasteView } from '@tatva/contracts';
import type * as ReactModule from 'react';
import {
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ToastProvider } from '@/components/Overlays';
import type * as ApiModule from '@/lib/api';
import { pendingTaste, resetTasteSession } from '@/lib/taste';
import { color, typography } from '@/theme';
import { TasteStep } from './TasteStep';

/**
 * PT-01 taste step on the phone: Continue only from 3 picks (FR-1), Skip stores no picks, and an
 * offline Finish keeps the picks for later ("Saved when you are online") without a request.
 */
type Opts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, opts?: Opts) => mockRequest(path, opts) } };
});
let mockConnection: 'online' | 'offline' = 'online';
jest.mock('@/lib/connection', () => ({
  ...jest.requireActual<object>('@/lib/connection'),
  useConnection: () => mockConnection,
  useIsOffline: () => mockConnection !== 'online',
}));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 390, height: 844, scale: 3, fontScale: 1 })),
}));

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
}));

const VIEW: TasteView = {
  taste: {
    rooms: [],
    styles: [],
    trades: [],
    city_slug: null,
    city_name: null,
    budget_band: null,
    role: null,
    onboarding: null,
    show_card: false,
    see_fewer: { styles: [], rooms: [] },
  },
  options: {
    rooms: ['living', 'kitchen', 'bedroom', 'dining'],
    styles: [
      { slug: 'japandi', name: 'Japandi', swatch: ['#e9dfcf'] },
      { slug: 'minimal', name: 'Minimalist', swatch: [] },
    ],
    trades: [],
    cities: [
      { slug: 'pune', name: 'Pune' },
      { slug: 'gurugram', name: 'Gurugram' },
    ],
  },
};

const wrap = (ui: ReactModule.ReactElement) => (
  <SafeAreaProvider
    initialMetrics={{
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 0, left: 0, right: 0, bottom: 0 },
    }}
  >
    <ToastProvider>{ui}</ToastProvider>
  </SafeAreaProvider>
);
const flush = () => act(() => Promise.resolve());
const writes = () => mockRequest.mock.calls.filter(([, o]) => o?.method === 'PUT');

beforeEach(() => {
  mockRequest.mockReset();
  mockRequest.mockImplementation((_p, o) => Promise.resolve(o?.method ? VIEW : VIEW));
  mockConnection = 'online';
  resetTasteSession();
});

describe('PT-01 taste step', () => {
  it('enables Continue only at 3 picks and counts them in the footer', async () => {
    render(wrap(<TasteStep onDone={jest.fn()} />));
    await flush();
    fireEvent.press(screen.getByLabelText('Living room'));
    fireEvent.press(screen.getByLabelText('Japandi'));
    expect(screen.getByTestId('taste-count')).toHaveTextContent('2 chosen, pick at least 3');
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    fireEvent.press(screen.getByLabelText('Kitchen'));
    expect(screen.getByTestId('taste-count')).toHaveTextContent('3 chosen');
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
  });

  it('sets its group headings in the display style, as Interests does', async () => {
    render(wrap(<TasteStep onDone={jest.fn()} />));
    await flush();
    const styleOf = (name: string) =>
      StyleSheet.flatten(screen.getByRole('header', { name }).props.style as TextStyle);
    expect(styleOf('Rooms').fontFamily).toBe(typography.title2.fontFamily);
    expect(styleOf('Rooms').fontSize).toBe(typography.title2.fontSize);
  });

  it('a chosen tile shows its name on the selected colour; no Styles heading with no styles', async () => {
    mockRequest.mockImplementation(() =>
      Promise.resolve({ ...VIEW, options: { ...VIEW.options, styles: [] } }),
    );
    render(wrap(<TasteStep onDone={jest.fn()} />));
    await flush();
    expect(screen.queryByText('Styles')).toBeNull();
    fireEvent.press(screen.getByLabelText('Kitchen'));
    const label = screen.getByText('Kitchen');
    expect(StyleSheet.flatten(label.props.style)).toMatchObject({ color: color.selectedText });
  });

  it.each([
    [1, '48%', '48%'],
    [1.3, '100%', '48%'],
    [2, '100%', '100%'],
  ])(
    'at text size %s a style takes %s of the row and a room %s, so no word breaks',
    async (fontScale, style, room) => {
      const size = jest.mocked(useWindowDimensions);
      const before = size.getMockImplementation();
      size.mockReturnValue({ width: 390, height: 844, scale: 3, fontScale });
      render(wrap(<TasteStep onDone={jest.fn()} />));
      await flush();
      const basis = (name: string) =>
        StyleSheet.flatten(screen.getByTestId(`taste-tile-${name}`).props.style as ViewStyle)
          .flexBasis;
      expect([basis('Japandi'), basis('Kitchen')]).toEqual([style, room]);
      size.mockReset();
      if (before) size.mockImplementation(before);
    },
  );

  it('a tile answers a touch at least 48 high', async () => {
    render(wrap(<TasteStep onDone={jest.fn()} />));
    await flush();
    const tile = screen.getByTestId('taste-tile-Kitchen').props as { hitSlop: number };
    const drawn = Number(
      StyleSheet.flatten(screen.getByTestId('taste-tile-Kitchen').props.style as ViewStyle)
        .minHeight,
    );
    expect(drawn + 2 * tile.hitSlop).toBeGreaterThanOrEqual(48);
  });

  it('a chosen style wears its tick on the colour strip, so the name keeps the full width', async () => {
    render(wrap(<TasteStep onDone={jest.fn()} />));
    await flush();
    const tick = (name: string) =>
      screen.queryByTestId(`taste-tick-${name}`, { includeHiddenElements: true });
    expect(tick('Japandi')).toBeNull();
    fireEvent.press(screen.getByLabelText('Japandi'));
    expect(tick('Japandi')).toBeTruthy();
    // Nothing shares the name's row: a tick there split "Contemporary" mid-word on the phone.
    expect(screen.getByTestId('taste-name-Japandi').children).toHaveLength(1);
    expect(screen.getByLabelText('Japandi')).toBeChecked();
    // No strip to carry it: the tick stays beside the name.
    fireEvent.press(screen.getByLabelText('Kitchen'));
    expect(tick('Kitchen')).toBeNull();
    expect(screen.getByTestId('taste-name-Kitchen').children).toHaveLength(2);
  });

  it('Continue and Back bring the new page in from its top (RMX3782, 21 Dec 2026)', async () => {
    const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo');
    try {
      render(wrap(<TasteStep onDone={jest.fn()} />));
      await flush();
      for (const t of ['Living room', 'Kitchen', 'Japandi'])
        fireEvent.press(screen.getByLabelText(t));
      scrollTo.mockClear();
      fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
      expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ y: 0 }));
      scrollTo.mockClear();
      // The footer's Back (the app bar has a Back too).
      fireEvent.press(screen.getAllByRole('button', { name: 'Back' }).at(-1)!);
      expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ y: 0 }));
    } finally {
      scrollTo.mockRestore();
    }
  });

  it('Skip sends only the skipped state and no picks', async () => {
    const done = jest.fn();
    render(wrap(<TasteStep onDone={done} />));
    await flush();
    fireEvent.press(screen.getByLabelText('Living room'));
    fireEvent.press(screen.getByRole('button', { name: 'Skip' }));
    await flush();
    expect(writes()).toHaveLength(1);
    expect(writes()[0]![1]!.body).toEqual({ onboarding: 'skipped' });
    expect(done).toHaveBeenCalled();
  });

  it('finds a city by its Hindi name, and still shows it as Pune (FR-2)', async () => {
    render(wrap(<TasteStep onDone={jest.fn()} />));
    await flush();
    for (const t of ['Kitchen', 'Living room', 'Japandi'])
      fireEvent.press(screen.getByLabelText(t));
    fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.changeText(screen.getByLabelText('Search your city'), 'पुणे');
    expect(screen.getByLabelText('Pune')).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText('Search your city'), 'मुंबई');
    expect(screen.queryByLabelText('Pune')).toBeNull();
  });

  it.each([
    [['Living room', 'Kitchen', 'Japandi'], { rooms: ['living', 'kitchen'], styles: ['japandi'] }],
    [['Kitchen', 'Living room', 'Japandi'], { rooms: ['kitchen', 'living'], styles: ['japandi'] }],
    [['Japandi', 'Kitchen', 'Living room'], { rooms: ['kitchen', 'living'], styles: ['japandi'] }],
  ])('an offline Finish keeps the picks for later and sends nothing: %j', async (picks, kept) => {
    render(wrap(<TasteStep onDone={jest.fn()} />));
    await flush();
    for (const t of picks) fireEvent.press(screen.getByLabelText(t));
    fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.changeText(screen.getByLabelText('Search your city'), 'pu');
    mockConnection = 'offline';
    fireEvent.press(screen.getByLabelText('Pune'));
    fireEvent.press(screen.getByRole('button', { name: 'Finish' }));
    await flush();
    expect(writes()).toHaveLength(0);
    expect(pendingTaste()).toMatchObject({
      ...kept,
      city_slug: 'pune',
      onboarding: 'done',
    });
    expect(screen.getByText('Saved when you are online')).toBeTruthy();
  });
});

describe('UX-05: the step hosted in onboarding', () => {
  const open = async () => {
    const done = jest.fn();
    render(wrap(<TasteStep mode="onboarding" onDone={done} />));
    await flush();
    return done;
  };
  const tap = async (name: string) => {
    fireEvent.press(screen.getByRole('button', { name }));
    await flush();
  };

  it('is one page and asks no city or budget again', async () => {
    const done = await open();
    expect(screen.getByRole('button', { name: 'Finish' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    for (const label of ['Living room', 'Kitchen', 'Japandi'])
      fireEvent.press(screen.getByRole('checkbox', { name: label }));
    await tap('Finish');
    expect(screen.queryByText('Where is your home?')).toBeNull();
    expect(writes()[0]![1]!.body).toEqual({
      rooms: ['living', 'kitchen'],
      styles: ['japandi'],
      role: 'homeowner',
      onboarding: 'done',
    });
    expect(done).toHaveBeenCalled();
  });

  it('sends on the city and budget the intent step already has', async () => {
    render(
      wrap(
        <TasteStep
          mode="onboarding"
          onDone={jest.fn()}
          answers={() => Promise.resolve({ city: ' pune ', budget_band: '5_to_15l' })}
        />,
      ),
    );
    await flush();
    for (const label of ['Living room', 'Kitchen', 'Japandi'])
      fireEvent.press(screen.getByRole('checkbox', { name: label }));
    await tap('Finish');
    expect(writes()[0]![1]!.body).toMatchObject({ city_slug: 'pune', budget_band: '5_to_15l' });
  });

  it('keeps Skip when the choices cannot load, and Skip moves on even unsaved', async () => {
    mockRequest.mockRejectedValue(new Error('no'));
    const done = await open();
    await tap('Skip');
    expect(writes()[0]![1]!.body).toEqual({ onboarding: 'skipped' });
    expect(done).toHaveBeenCalled();
  });
});
