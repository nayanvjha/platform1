import { act, render, screen } from '@testing-library/react-native';
import type { TasteView } from '@tatva/contracts';
import type * as ReactModule from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ToastProvider } from '@/components/Overlays';
import type * as ApiModule from '@/lib/api';
import { YourTasteScreen } from './YourTasteScreen';

/**
 * PT-01 Your taste: the screen reads the picks again whenever it is shown again, so returning from
 * "Change my picks" after Finish shows what was just saved (phone walk, 21 Dec 2026).
 */
type Opts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (p: string, o?: Opts) => mockRequest(p, o) } };
});
const mockFocus: (() => void)[] = [];
jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof ReactModule>('react');
  return {
    router: { push: jest.fn(), back: jest.fn() },
    useFocusEffect: (cb: () => void) => {
      React.useEffect(() => {
        mockFocus.push(cb);
        cb();
      }, [cb]);
    },
  };
});

const view = (rooms: TasteView['taste']['rooms']): TasteView => ({
  taste: {
    rooms,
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
  options: { rooms: ['living', 'kitchen'], styles: [], trades: [], cities: [] },
});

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

it('reads the picks once on open and again when shown again', async () => {
  mockRequest.mockResolvedValueOnce(view([])).mockResolvedValueOnce(view(['kitchen']));
  render(wrap(<YourTasteScreen />));
  await flush();
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Kitchen')).toBeNull();
  act(() => {
    mockFocus.at(-1)!();
  });
  await flush();
  expect(mockRequest).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Kitchen')).toBeTruthy();
});

it('says why nothing can be changed offline', async () => {
  const netinfo = jest.requireMock<{ __emit: (s: object) => void }>(
    '@react-native-community/netinfo',
  );
  mockRequest.mockResolvedValue(view(['kitchen', 'living']));
  render(wrap(<YourTasteScreen />));
  await flush();
  const reason = "You're offline. Connect to change your taste.";
  expect(screen.queryByText(reason)).toBeNull();
  act(() => netinfo.__emit({ isConnected: false, isInternetReachable: false }));
  expect(screen.getByText(reason)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Change my picks' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Remove Kitchen' })).toBeDisabled();
  act(() => netinfo.__emit({ isConnected: true, isInternetReachable: true }));
  expect(screen.queryByText(reason)).toBeNull();
});

it('opened offline, loads by itself when the connection returns', async () => {
  const netinfo = jest.requireMock<{ __emit: (s: object) => void }>(
    '@react-native-community/netinfo',
  );
  const before = mockRequest.mock.calls.length;
  mockRequest.mockRejectedValueOnce(new Error('offline'));
  mockRequest.mockResolvedValue(view(['kitchen']));
  render(wrap(<YourTasteScreen />));
  act(() => netinfo.__emit({ isConnected: false, isInternetReachable: false }));
  await flush();
  expect(screen.queryByText('Kitchen')).toBeNull();
  act(() => netinfo.__emit({ isConnected: true, isInternetReachable: true }));
  await flush();
  expect(mockRequest).toHaveBeenCalledTimes(before + 2);
  expect(screen.getByText('Kitchen')).toBeTruthy();
});
