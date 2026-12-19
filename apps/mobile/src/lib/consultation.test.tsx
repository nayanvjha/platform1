import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ConsultationScreen } from '@/components/messaging/ConsultationScreen';
import { ToastProvider } from '@/components/Overlays';
import type * as ApiModule from '@/lib/api';
import { consultationIssues, dayOptions, pincodeOk, windowLabel } from '@/lib/consultation';

// HZ-09: the consultation request on the phone. The form says what is missing in words, sends one
// request with one key, and opens the conversation.
type RequestOpts = { method?: string; body?: unknown; idempotencyKey?: string };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});
const mockReplace = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: (...a: unknown[]) => {
      mockReplace(...a);
    },
    back: jest.fn(),
    canGoBack: () => true,
  },
}));
jest.mock('@/lib/features', () => ({
  useFeatures: () => ({}),
  featureOn: (_f: unknown, id: string) => id === 'mvx_consultation',
}));
const mockProfile = {
  id: '11111111-1111-4111-8111-111111111111',
  slug: 'asha-rao',
  display_name: 'Asha Rao',
  first_reply_median_s: 3 * 3600,
};
jest.mock('@/lib/discovery', () => ({
  discoveryApi: { profile: jest.fn() },
  usePublicRead: () => ({ data: mockProfile, status: 'ready', fromCache: false }),
}));

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const show = async (ui: React.ReactElement) => {
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ToastProvider>{ui}</ToastProvider>
    </SafeAreaProvider>,
  );
  await act(async () => {
    await Promise.resolve();
  });
};
beforeEach(() => {
  mockRequest.mockReset();
  mockReplace.mockReset();
  mockRequest.mockResolvedValue({ data: [] });
});

describe('consultationIssues', () => {
  const ok = { room: 'kitchen', budget: '5_to_15l', timeline: 'exploring', area: '', pincode: '' };
  it('is empty when the required answers are there', () => {
    expect(consultationIssues(ok)).toEqual([]);
  });
  it('names each missing answer and a bad pincode or area', () => {
    expect(consultationIssues({ ...ok, room: null, budget: null, timeline: null })).toHaveLength(3);
    expect(consultationIssues({ ...ok, pincode: '012345' })).toEqual([
      'A pincode is six digits and does not start with 0.',
    ]);
    expect(consultationIssues({ ...ok, area: '5' })).toEqual([
      'Area is a number from 20 to 100000.',
    ]);
    expect(pincodeOk('122011')).toBe(true);
  });
});

describe('time windows', () => {
  it('offers Today, Tomorrow and then the weekday, and labels a window in words', () => {
    const from = new Date(2026, 11, 19); // Saturday 19 Dec 2026
    const days = dayOptions(from);
    expect(days.map((d) => d.label).slice(0, 3)).toEqual(['Today', 'Tomorrow', 'Monday 21']);
    expect(days[0]!.value).toBe('2026-12-19');
    expect(windowLabel({ date: '2026-12-20', part: 'evening' }, from)).toBe('Tomorrow, evening');
  });
});

describe('ConsultationScreen', () => {
  it('shows the reply time before sending and says what is missing instead of sending', async () => {
    await show(<ConsultationScreen slug="asha-rao" projectId="p-1" />);
    expect(screen.getByTestId('consultation-reply').props.children).toMatch(/usually reply/);
    await act(async () => {
      fireEvent.press(screen.getByTestId('consultation-send'));
    });
    expect(screen.getByText('Choose a room.')).toBeTruthy();
    expect(screen.getByText('Choose a budget range.')).toBeTruthy();
    expect(mockRequest.mock.calls.some(([path]) => path === '/conversations/consultation')).toBe(
      false,
    );
  });
});
