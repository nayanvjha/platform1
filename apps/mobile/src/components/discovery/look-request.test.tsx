import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { LookResults } from '@tatva/contracts';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError } from '@/lib/api';
import { signInFlow } from '@/lib/sign-in-flow';
import { LookRequest } from './LookRequest';

/** INT-03 FR-8 "Tell us what you need" on the phone. */
type Opts = { method?: string; body?: unknown; idempotencyKey?: string };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<object>('@/lib/api'),
  api: { request: (...a: [string, Opts?]) => mockRequest(...a) },
}));
let mockSignedIn = true;
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual<object>('@/lib/auth'),
  useAuth: () => ({ state: { kind: mockSignedIn ? 'signed_in' : 'signed_out' } }),
}));
let mockOffline = false;
jest.mock('../States', () => ({
  ...jest.requireActual<object>('../States'),
  useOffline: () => mockOffline,
}));
jest.mock('expo-router', () => ({
  ...jest.requireActual<object>('expo-router'),
  router: { push: jest.fn() },
}));

const STYLE = '00000000-0000-4000-8000-000000000007';
const full: LookResults['applied'] = {
  trade: { slug: 'interior-designers', name: 'Interior designer' },
  city: { slug: 'gurugram', name: 'Gurugram' },
  styles: [{ id: STYLE, name: 'TEST Warm' }],
  budget_band: '5_to_15l',
};
const show = (applied = full) =>
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <LookRequest applied={applied} returnTo={`/discover/look?style=${STYLE}`} />
    </SafeAreaProvider>,
  );
const open = () => fireEvent.press(screen.getByRole('button', { name: 'Tell us what you need' }));
const send = () =>
  act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    await new Promise((r) => setTimeout(r, 0));
  });
const note = (words: string) => fireEvent.changeText(screen.getByLabelText(/Add a note/), words);

beforeEach(() => {
  jest.clearAllMocks();
  mockSignedIn = true;
  mockOffline = false;
  signInFlow.reset();
});

it('shows what is sent, keeps the note when it fails, retries with the same key, then thanks', async () => {
  mockRequest
    .mockRejectedValueOnce(new ApiError('BLOCKED_TEXT', 422, 'r'))
    .mockRejectedValueOnce(new Error('dropped'))
    .mockResolvedValueOnce({ id: STYLE });
  show();
  open();
  expect(screen.getByText(/No professional is contacted/)).toBeTruthy();
  expect(screen.getByText('Looks: TEST Warm')).toBeTruthy();
  expect(screen.getByText('Budget: 5 to 15 lakh rupees')).toBeTruthy();
  expect(screen.getByText('City: Gurugram')).toBeTruthy();
  note('Call 98100 12345');
  await send();
  expect(screen.getByText('Remove phone numbers, emails and links from your note.')).toBeTruthy();
  note('A calm bedroom');
  await send();
  expect(screen.getByText('We could not send this. Try again.')).toBeTruthy();
  await send();
  const calls = mockRequest.mock.calls;
  expect(calls.map((c) => c[0])).toEqual(Array(3).fill('/discovery/look-requests'));
  expect(calls[2]![1]).toMatchObject({
    method: 'POST',
    body: {
      style_ids: [STYLE],
      trade: 'interior-designers',
      budget_band: '5_to_15l',
      city: 'gurugram',
      note: 'A calm bedroom',
    },
  });
  expect(calls[1]![1]!.idempotencyKey).toBe(calls[2]![1]!.idempotencyKey);
  expect(calls[0]![1]!.idempotencyKey).not.toBe(calls[1]![1]!.idempotencyKey);
  expect(
    screen.getAllByText('Sent. Tatva staff will look for someone who fits. This is not a booking.')
      .length,
  ).toBeGreaterThan(0);
  expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
});

it('sends nothing with nothing to say, and nothing offline', async () => {
  const view = show({ ...full, city: null, styles: [], budget_band: null });
  open();
  // The note is the whole request here, so it is not called optional.
  expect(screen.queryByText(/optional/)).toBeNull();
  await send();
  expect(screen.getByText(/Write a short note first/)).toBeTruthy();
  view.unmount();
  mockOffline = true;
  show();
  open();
  expect(screen.getByText('You are offline. Connect to send this.')).toBeTruthy();
  await send();
  expect(mockRequest).not.toHaveBeenCalled();
});

it('asks a guest to sign in and brings them back to the look', () => {
  mockSignedIn = false;
  show();
  open();
  expect(router.push).toHaveBeenCalledWith('/sign-in');
  expect(signInFlow.takeReturn()).toBe(`/discover/look?style=${STYLE}`);
  expect(screen.queryByText('What we will send')).toBeNull();
});
