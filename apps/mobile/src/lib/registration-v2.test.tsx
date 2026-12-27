import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import PreferencesStep from '@/app/onboarding/pro/preferences';
import ReachStep from '@/app/onboarding/pro/reach';
import { ToastProvider } from '@/components/Overlays';
import type * as ApiModule from '@/lib/api';
import { pincodeProblem, resumeRoute, toggled } from '@/lib/pro-registration';

// HZ-01: the two registration v2 steps on the phone (tests live outside src/app so expo-router
// never treats them as routes). Step order Reach -> Your work -> P-04 services, kept values.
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
  useFocusEffect: () => undefined,
  useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
}));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({
    state: { kind: 'signed_in', me: { active_role: 'professional', roles: ['professional'] } },
    forget: jest.fn(() => Promise.resolve()),
  }),
}));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const state = (over: Record<string, unknown> = {}) => ({
  status: 'draft',
  primary_category_id: id(1),
  additional_category_ids: [],
  locality_ids: [id(20)],
  pincodes: ['122002'],
  travel_limit_km: 10,
  remote_ok: false,
  budget_bands: [],
  languages: [],
  style_ids: [],
  registration_number_requested: false,
  next_step: 'budget',
  missing: ['budget_bands', 'languages'],
  ...over,
});
const STYLES = Array.from({ length: 7 }, (_, i) => ({
  id: id(100 + i),
  slug: `style-${i}`,
  name: `Style ${i}`,
  descriptor: null,
}));

type Route = (opts?: RequestOpts) => Promise<unknown>;
function serve(routes: Record<string, Route>) {
  mockRequest.mockImplementation((path, opts) => {
    const key = `${opts?.method ?? 'GET'} ${path}`;
    const hit = routes[key] ?? routes[path];
    return hit ? hit(opts) : Promise.reject(new Error(`unexpected ${key}`));
  });
}
const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const show = (ui: React.ReactElement) =>
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ToastProvider>{ui}</ToastProvider>
    </SafeAreaProvider>,
  );
const press = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name }));
    await Promise.resolve();
  });
};
const bodyOf = (key: string) =>
  mockRequest.mock.calls.find(([p, o]) => `${o?.method ?? 'GET'} ${p}` === key)?.[1]?.body;

beforeEach(() => {
  mockRequest.mockReset();
  mockPush.mockReset();
});

describe('pincode rules', () => {
  it('needs six digits, no leading 0, no duplicate, and at most 30 areas in all', () => {
    expect(pincodeProblem('12200', [], 0)).toBe('Enter a six-digit pincode.');
    expect(pincodeProblem('012345', [], 0)).toBe('An Indian pincode does not start with 0.');
    expect(pincodeProblem('122002', ['122002'], 0)).toBe('You have already added this pincode.');
    expect(pincodeProblem('122003', Array<string>(10).fill('x'), 20)).toBe(
      'You can add up to 30 areas in all.',
    );
    expect(pincodeProblem(' 560001 ', [], 3)).toBeNull();
  });
  it('toggles in choice order and stops at the maximum', () => {
    expect(toggled(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggled(['a', 'b'], 'a')).toEqual(['b']);
    expect(toggled(['a', 'b'], 'c', 2)).toEqual(['a', 'b']);
  });
});

describe('Reach step (pincodes, travel limit, remote)', () => {
  it('shows saved values, refuses a bad pincode, and saves keeping the P-03 localities', async () => {
    serve({
      '/professionals/me/registration': () => Promise.resolve(state()),
      'PUT /professionals/me/areas': (o) =>
        Promise.resolve(state(o?.body as Record<string, unknown>)),
    });
    show(<ReachStep />);
    expect(await screen.findByText('122002')).toBeTruthy();
    expect(screen.getByText('2 of 30 areas (1 locality, 1 pincode)')).toBeTruthy();
    expect(
      screen.getByRole('checkbox', { name: 'Up to 10 km' }).props.accessibilityState,
    ).toMatchObject({ checked: true });

    fireEvent.changeText(screen.getByLabelText('Add a pincode'), '012345');
    await press('Add');
    expect(screen.getByText('An Indian pincode does not start with 0.')).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText('Add a pincode'), '560034');
    await press('Add');
    expect(screen.getByText('560034')).toBeTruthy();

    fireEvent.press(screen.getByRole('checkbox', { name: 'Up to 25 km' }));
    fireEvent.press(screen.getByRole('checkbox', { name: 'I also consult remotely (video call)' }));
    await press('Save and continue');
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/onboarding/pro/preferences'));
    expect(bodyOf('PUT /professionals/me/areas')).toEqual({
      locality_ids: [id(20)],
      pincodes: ['122002', '560034'],
      travel_limit_km: 25,
      remote_ok: true,
    });
  });

  it('keeps what was typed when saving fails, and offers a retry', async () => {
    serve({
      '/professionals/me/registration': () => Promise.resolve(state()),
      'PUT /professionals/me/areas': () =>
        Promise.reject(
          new (jest.requireActual<typeof ApiModule>('@/lib/api').ApiError)(
            'INTERNAL' as never,
            500,
            'r',
            {},
          ),
        ),
    });
    show(<ReachStep />);
    expect(await screen.findByText('122002')).toBeTruthy();
    await press('Save and continue');
    expect(await screen.findByText(/What you entered is still here/)).toBeTruthy();
    expect(screen.getByText('122002')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe('Your work step (budgets, languages, styles)', () => {
  it('needs a budget and a language, caps styles at five, and continues to services', async () => {
    serve({
      '/professionals/me/registration': () => Promise.resolve(state()),
      '/taxonomy/styles': () => Promise.resolve({ data: STYLES }),
      'PUT /professionals/me/preferences': (o) =>
        Promise.resolve(state(o?.body as Record<string, unknown>)),
      'PATCH /professionals/me': () =>
        Promise.resolve({ professional: { onboarding_step: 'P-04' } }),
    });
    show(<PreferencesStep />);
    expect(await screen.findByRole('checkbox', { name: 'Up to 5 lakh rupees' })).toBeTruthy();
    expect(screen.getByText('Choose at least one budget.')).toBeTruthy();
    fireEvent.press(screen.getByRole('checkbox', { name: '5 to 15 lakh rupees' }));
    expect(screen.getByText('Choose at least one language.')).toBeTruthy();
    fireEvent.press(screen.getByRole('checkbox', { name: 'Hindi' }));
    fireEvent.press(screen.getByRole('checkbox', { name: 'English' }));
    for (let i = 0; i < 5; i++)
      fireEvent.press(screen.getByRole('checkbox', { name: `Style ${i}` }));
    expect(
      screen.getByRole('checkbox', { name: 'Style 5' }).props.accessibilityState,
    ).toMatchObject({ checked: false, disabled: true });
    await press('Save and continue');
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/onboarding/pro/services'));
    expect(bodyOf('PUT /professionals/me/preferences')).toEqual({
      budget_bands: ['5_to_15l'],
      languages: ['hi', 'en'],
      style_ids: STYLES.slice(0, 5).map((s) => s.id),
    });
    expect(bodyOf('PATCH /professionals/me')).toEqual({ onboarding_step: 'P-04' });
  });

  it('opens with the saved choices (resume)', async () => {
    serve({
      '/professionals/me/registration': () =>
        Promise.resolve(
          state({ budget_bands: ['40l_plus'], languages: ['ta'], style_ids: [id(102)] }),
        ),
      '/taxonomy/styles': () => Promise.resolve({ data: STYLES }),
    });
    show(<PreferencesStep />);
    const checked = async (name: string) =>
      expect(
        (await screen.findByRole('checkbox', { name })).props.accessibilityState,
      ).toMatchObject({
        checked: true,
      });
    await checked('Above 40 lakh rupees');
    await checked('Tamil');
    await checked('Style 2');
  });
});

describe('where Continue goes (FR-5)', () => {
  const on = { mvx_pro_registration_v2: { state: 'on' } } as never;
  const at = (over: Record<string, unknown>) =>
    serve({ '/professionals/me/registration': () => Promise.resolve(state(over)) });

  it.each([
    ['a draft begun on the website', { next_step: 'areas', locality_ids: [] }, 'area'],
    [
      'left on reach',
      { next_step: 'budget', pincodes: [], travel_limit_km: null, remote_ok: false },
      'reach',
    ],
    ['left on the budgets', { next_step: 'budget' }, 'preferences'],
    ['left on the languages', { next_step: 'languages' }, 'preferences'],
    ['all four answered on the website', { next_step: 'styles' }, 'services'],
  ])('%s', async (_name, over, screenName) => {
    at(over);
    await expect(resumeRoute('P-02', on)).resolves.toBe(`/onboarding/pro/${screenName}`);
  });

  it('past the services step, or with the switch off, the saved step decides', async () => {
    at({});
    await expect(resumeRoute('P-06', on)).resolves.toBe('/onboarding/pro/verification');
    await expect(resumeRoute('P-03', {})).resolves.toBe('/onboarding/pro/area');
    expect(mockRequest).not.toHaveBeenCalled();
  });
});
