import type * as ReactModule from 'react';
import { act, screen } from '@testing-library/react-native';
import type * as ApiModule from '@/lib/api';
import { setLocaleOverride } from '@/lib/i18n';
import { FIXED_LINE } from './copy';
import { EstimateScreen } from './EstimateScreen';
import { estimate, PID, project, summaryOf } from './fixtures';
import { flush, wrap } from './testing';

// The quote page in the Hindi draft. Every name and figure is a TEST FIXTURE.
const mockRequest = jest.fn<Promise<unknown>, [string]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string) => mockRequest(path) } };
});
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual<object>('@/lib/auth'),
  useAuth: () => ({ state: { kind: 'signed_out' }, setMe: jest.fn() }),
  useSignedInName: () => null,
}));
jest.mock('expo-router', () => ({
  useFocusEffect: (cb: () => void | (() => void)) =>
    jest.requireActual<typeof ReactModule>('react').useEffect(cb, [cb]),
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
}));

afterEach(() => act(() => setLocaleOverride(null)));

it('the quote page reads in Hindi, its buttons too, and in English when cleared', async () => {
  const sent = estimate({ status: 'sent' });
  const p = project({ needs_me: ['review_estimate'], current_estimate: summaryOf(sent) });
  mockRequest.mockImplementation((path) => {
    if (path === `/projects/${PID}`) return Promise.resolve(p);
    if (path === `/projects/${PID}/estimates/${sent.version}`) return Promise.resolve(sent);
    return Promise.reject(new Error(`unexpected ${path}`));
  });
  await act(() => setLocaleOverride('hi'));
  wrap(<EstimateScreen id={PID} version={sent.version} />);
  await flush();
  for (const words of ['कोटेशन स्वीकार करें', 'बदलाव माँगें', 'GST से पहले की रकम'])
    expect(screen.getByText(words)).toBeTruthy();
  await act(() => setLocaleOverride(null));
  for (const words of ['Accept quote', 'Ask for changes', 'Subtotal'])
    expect(screen.getByText(words)).toBeTruthy();
});

it('the fixed accept line stays English', async () => {
  await act(() => setLocaleOverride('hi'));
  expect(FIXED_LINE('Meera')).toBe(
    'Tatva records what you and Meera agreed. Tatva does not collect, hold or release money.',
  );
});
