import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { forgetDraft, noteDraft } from '@/lib/continue-draft';
import { ContinueDraftChip } from './ContinueDraftChip';

const mock = {
  on: true,
  files: new Map<string, { value: unknown; at: number }>(),
  ttl: 0,
  back: () => undefined as void,
};
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => ({}),
  featureOn: (_: unknown, id: string) => id === 'mvx_journey_notices' && mock.on,
}));
jest.mock('@/lib/reload-on-return', () => ({
  useReloadOnReturn: (f: () => void) => {
    mock.back = f;
  },
}));
jest.mock('@/lib/offline-cache', () => ({
  cacheScope: () => 'u1',
  writeCache: (k: string, value: unknown) => mock.files.set(k, { value, at: Date.now() }),
  dropCache: (k: string) => mock.files.delete(k),
  readCache: (k: string, _s: unknown, now: number, _w: string, ttl: number) => {
    mock.ttl = ttl;
    const f = mock.files.get(k);
    return Promise.resolve(f && now - f.at <= ttl ? { value: f.value, savedAt: '' } : null);
  },
}));

beforeEach(() => {
  mock.on = true;
  mock.files.clear();
  jest.mocked(router.push).mockClear();
});
const settle = () => act(() => Promise.resolve());

describe('Continue your draft (INT-08 FR-4)', () => {
  it('opens the unsent message; it goes once sent, on coming back', async () => {
    noteDraft('enquiry', 'meera', 'Meera');
    render(<ContinueDraftChip kind="enquiry" />);
    fireEvent.press(await screen.findByRole('button', { name: 'Continue your message to Meera' }));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/messages/new/[slug]',
      params: { slug: 'meera' },
    });
    forgetDraft('enquiry', 'meera');
    act(() => mock.back());
    await waitFor(() => expect(screen.queryByTestId('continue-draft')).toBeNull());
  });

  it('opens the unsent quote, for its own kind only', async () => {
    noteDraft('quote', 'j1', 'Asha');
    const { unmount } = render(<ContinueDraftChip kind="enquiry" />);
    await settle();
    expect(screen.queryByTestId('continue-draft')).toBeNull();
    unmount();
    render(<ContinueDraftChip kind="quote" />);
    fireEvent.press(await screen.findByRole('button', { name: 'Continue your quote for Asha' }));
    expect(router.push).toHaveBeenCalledWith('/record/j1/edit');
  });

  it('sending another one keeps this one; the cross hides it', async () => {
    noteDraft('enquiry', 'meera', 'Meera');
    forgetDraft('enquiry', 'ankit');
    await settle();
    render(<ContinueDraftChip kind="enquiry" />);
    fireEvent.press(await screen.findByRole('button', { name: /^Hide this/ }));
    expect(screen.queryByTestId('continue-draft')).toBeNull();
    expect(mock.files.size).toBe(0);
  });

  it('is offered for seven days, and not while the switch is off', async () => {
    noteDraft('enquiry', 'meera', 'Meera');
    mock.files.get('continue-draft-enquiry')!.at -= 8 * 86_400_000;
    const { unmount } = render(<ContinueDraftChip kind="enquiry" />);
    await settle();
    expect(mock.ttl).toBe(7 * 86_400_000);
    expect(screen.queryByTestId('continue-draft')).toBeNull();
    unmount();
    noteDraft('enquiry', 'meera', 'Meera');
    mock.on = false;
    render(<ContinueDraftChip kind="enquiry" />);
    await settle();
    expect(screen.queryByTestId('continue-draft')).toBeNull();
  });
});
