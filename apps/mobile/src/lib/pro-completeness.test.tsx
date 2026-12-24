import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import ProfileChecklist from '@/app/pro/completeness';
import { ToastProvider } from '@/components/Overlays';
import type * as ApiModule from '@/lib/api';
import { cardOf, jumpHref, statusLine } from '@/lib/pro-completeness';

// HZ-02 part 3: the profile checklist on the phone (tests live outside src/app so expo-router never
// treats them as routes). The server decides what is missing; the screen shows it in words and
// opens each fix in one tap.
type RequestOpts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});
const mockPush = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => ({
  router: {
    push: (...a: unknown[]) => {
      mockPush(...a);
    },
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => true,
  },
  useLocalSearchParams: () => ({}),
  // The screen re-reads on focus; in a test, focus is the first render.
  useFocusEffect: (cb: () => void) => jest.requireActual<typeof React>('react').useEffect(cb, []),
  useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
}));
let mockOn = true;
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({
    state: { kind: 'signed_in', me: { active_role: 'professional' } },
    setMe: jest.fn(),
  }),
}));
jest.mock('@/lib/features', () => ({
  useFeatures: () => ({}),
  featureOn: (_f: unknown, id: string) => mockOn && id === 'mvx_pro_completeness',
}));

const RULE =
  'Tatva lists only verified professionals with a complete profile. No one pays to appear higher.';
const item = (code: string, label: string, jump_to: string) => ({
  code,
  label,
  reason: `Reason for ${code}.`,
  jump_to,
});
const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const show = async () => {
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ToastProvider>
        <ProfileChecklist />
      </ToastProvider>
    </SafeAreaProvider>,
  );
  await act(async () => {
    await Promise.resolve();
  });
};

beforeEach(() => {
  mockRequest.mockReset();
  mockPush.mockReset();
  mockOn = true;
});

describe('status line and jumps', () => {
  it('states visibility in words', () => {
    expect(
      statusLine({ missing: [], visible: true, reason_if_hidden: null, rule: RULE }).title,
    ).toBe('Visible to clients');
    expect(
      statusLine({
        missing: [],
        visible: false,
        reason_if_hidden: 'Hidden until Tatva verifies your profile.',
        rule: RULE,
      }).title,
    ).toBe('Waiting for Tatva verification');
  });
  it('opens the field to fix, and an unknown target falls back to the editor', () => {
    expect(jumpHref('profile.headline')).toBe('/pro/profile?focus=headline');
    expect(jumpHref('portfolio')).toBe('/pro/portfolio');
    expect(jumpHref('something.new')).toBe('/pro/profile');
  });
  it('builds the directory card from the preview, with no verified date before verification', () => {
    const c = cardOf({
      id: 'p',
      slug: 's',
      display_name: 'TEST',
      business_name: null,
      headline: null,
      bio: null,
      primary_category: { id: 'c', slug: 'c', name: 'Carpenter' },
      categories: [],
      services: [],
      localities: [],
      years_experience: null,
      team_size: null,
      cover: null,
      verification: { verified_at: null, checks: [] },
      first_reply_median_s: null,
      projects: [],
      share_url: '/professionals/s',
      viewer: null,
      is_sample: false,
    } as never);
    expect(c.verified).toBe(false);
  });
});

describe('Profile checklist screen', () => {
  it('shows "Hidden from clients, 2 things missing", ticks the rest and opens a fix in one tap', async () => {
    mockRequest.mockResolvedValue({
      missing: [
        item('headline', 'A headline of 10 to 80 characters', 'profile.headline'),
        item('project_photos', 'One published project with at least 3 photos', 'portfolio'),
      ],
      visible: false,
      reason_if_hidden: 'Hidden: add a headline of 10 to 80 characters.',
      rule: RULE,
    });
    await show();
    expect(mockRequest).toHaveBeenCalledWith('/professionals/me/completeness', expect.anything());
    expect(screen.getByText('Hidden from clients, 2 things missing')).toBeTruthy();
    expect(screen.getByLabelText('About you, done')).toBeTruthy();
    expect(screen.getByText(RULE)).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: /A headline of 10 to 80 characters/ }));
      await Promise.resolve();
    });
    expect(mockPush).toHaveBeenCalledWith('/pro/profile?focus=headline');
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Preview as client' }));
      await Promise.resolve();
    });
    expect(mockPush).toHaveBeenCalledWith('/pro/preview-as-client');
  });

  it('says "Visible to clients" when nothing is missing and the profile is verified', async () => {
    mockRequest.mockResolvedValue({
      missing: [],
      visible: true,
      reason_if_hidden: null,
      rule: RULE,
    });
    await show();
    expect(screen.getByText('Visible to clients')).toBeTruthy();
    expect(screen.getByText('Everything needed is done.')).toBeTruthy();
  });

  it('is not available while the switch is off, and reads nothing', async () => {
    mockOn = false;
    mockRequest.mockResolvedValue({
      missing: [],
      visible: true,
      reason_if_hidden: null,
      rule: RULE,
    });
    await show();
    expect(screen.getByText('Not available yet')).toBeTruthy();
    expect(mockRequest).not.toHaveBeenCalled();
  });
});
