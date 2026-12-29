import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { IntentStep } from '@/components/onboarding/IntentStep';
import { SettingUp } from '@/components/onboarding/SettingUp';
import { OnboardingResume } from '@/components/onboarding/OnboardingResume';
import RoleScreen from '@/app/onboarding/role';
import IntentRoute from '@/app/onboarding/homeowner/intent';
import InterestsRoute from '@/app/onboarding/homeowner/interests';
import SettingUpRoute from '@/app/onboarding/homeowner/setting-up';
import { OnboardingGoalsRow } from '@/components/onboarding/OnboardingGoalsRow';
import type * as ReactModule from 'react';
import type * as NativeModule from 'react-native';
import type * as ApiModule from '@/lib/api';
import type * as CacheModule from '@/lib/offline-cache';
import { NetworkError } from '@/lib/api';
import { refreshFeatures, resetFeatures } from '@/lib/features';
import { requestBody } from '@/lib/onboarding-intent';
import { INTENT_COPY } from '@/components/onboarding-intent-copy';

/** UX-05: the intent step, finishing and resuming. TEST FIXTURES only. */
type Opts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof ApiModule>('@/lib/api'),
  api: { request: (path: string, opts?: Opts) => mockRequest(path, opts) },
}));

const mockReplace = jest.fn<void, unknown[]>();
const mockPush = jest.fn<void, unknown[]>();
const mockBack = jest.fn<void, unknown[]>();
const mockDismissTo = jest.fn<void, unknown[]>();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof ReactModule>('react');
  return {
    router: {
      replace: (...a: unknown[]) => mockReplace(...a),
      push: (...a: unknown[]) => mockPush(...a),
      back: (...a: unknown[]) => mockBack(...a),
      dismissTo: (...a: unknown[]) => mockDismissTo(...a),
      canGoBack: () => true,
    },
    useFocusEffect: (cb: () => void | (() => void)) => useEffect(cb, [cb]),
    useLocalSearchParams: () => mockParams,
    Redirect: ({ href }: { href: string }) => {
      mockReplace(href);
      return null;
    },
  };
});

const USER = '00000000-0000-4000-8000-000000000001';
const PROJECT = '00000000-0000-4000-8000-000000000002';
const mockAuth = {
  state: { kind: 'signed_in', me: { id: USER } as { id: string; consent?: { required: boolean } } },
  signIn: jest.fn(),
  setMe: jest.fn(),
};
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth }));

let mockOffline = false;
jest.mock('@/lib/screen-offline', () => ({ useScreenOffline: () => mockOffline }));

const mockStore = new Map<string, string>();
jest.mock('@/lib/offline-cache', () => ({
  ...jest.requireActual<typeof CacheModule>('@/lib/offline-cache'),
  readCache: (_k: string, _s: unknown, _n: number, who: string) => {
    const raw = mockStore.get(who);
    return Promise.resolve(raw ? { value: JSON.parse(raw) as unknown, savedAt: '' } : null);
  },
  writeCache: (_k: string, v: unknown, _n: Date, who: string) =>
    void mockStore.set(who, JSON.stringify(v)),
  dropCache: () => mockStore.clear(),
}));

jest.mock('@/components/community/TasteStep', () => {
  const { Text } = jest.requireActual<typeof NativeModule>('react-native');
  return { TasteStep: ({ mode }: { mode?: string }) => <Text>{`taste step: ${mode}`}</Text> };
});

const KEY = USER;
const flags = (ids: string[]) => ({
  flags: Object.fromEntries(ids.map((id) => [id, { state: 'on', missing: [] }])),
});
let on = ['mvx_onboarding_intent'];
let answer: (path: string, opts?: Opts) => Promise<unknown>;

const show = (el: ReactModule.ReactElement) =>
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 360, height: 800 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      {el}
    </SafeAreaProvider>,
  );
const posts = () => mockRequest.mock.calls.filter(([, o]) => o?.method === 'POST');

beforeEach(async () => {
  jest.clearAllMocks();
  mockStore.clear();
  resetFeatures();
  mockOffline = false;
  mockParams = {};
  on = ['mvx_onboarding_intent'];
  answer = () => Promise.resolve({ project_id: PROJECT, landing: 'redesign' });
  mockRequest.mockImplementation((path, opts) =>
    path === '/app/features' ? Promise.resolve(flags(on)) : answer(path, opts),
  );
  await refreshFeatures();
});

describe('intent step', () => {
  it('shows the seven rows, and two taps go on with only the intent kept', async () => {
    show(<IntentStep changing={false} />);
    expect(await screen.findAllByRole('radio')).toHaveLength(7);
    fireEvent.press(screen.getByRole('radio', { name: 'Redesign my room with Tatva AI' }));
    await act(() => {
      fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
      return Promise.resolve();
    });
    expect(mockPush).toHaveBeenCalledWith('/onboarding/homeowner/setting-up');
    expect(JSON.parse(mockStore.get(KEY)!)).toMatchObject({ intent: 'redesign', room: null });
  });

  it('hosts the taste step while taste is on', async () => {
    on = ['mvx_onboarding_intent', 'mvx_taste_onboarding'];
    await refreshFeatures();
    show(<IntentStep changing={false} />);
    fireEvent.press(await screen.findByRole('radio', { name: 'Just looking' }));
    await act(() => {
      fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
      return Promise.resolve();
    });
    expect(mockPush).toHaveBeenCalledWith('/onboarding/homeowner/interests');
  });

  it('hosts the one-page form of the taste step', async () => {
    on = ['mvx_onboarding_intent', 'mvx_taste_onboarding'];
    await refreshFeatures();
    show(<InterestsRoute />);
    expect(await screen.findByText('taste step: onboarding')).toBeTruthy();
  });

  it('goes back to the role step, and blocks Continue offline with the answers kept', async () => {
    mockOffline = true;
    mockStore.set(KEY, JSON.stringify({ ...held, intent: 'plan' }));
    show(<IntentStep changing={false} />);
    await screen.findByRole('radio', { name: 'Just looking' });
    fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(mockReplace).toHaveBeenCalledWith('/onboarding/role');
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    expect(screen.getAllByText(/Your answers are kept\./).length).toBeGreaterThan(0);
    expect(mockStore.get(KEY)).toContain('plan');
  });

  it('refuses a bad pincode', async () => {
    mockStore.set(KEY, JSON.stringify({ ...held, intent: 'plan', pincode: '012' }));
    show(<IntentStep changing={false} />);
    await screen.findByRole('radio', { name: 'Just looking' });
    await act(() => {
      fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
      return Promise.resolve();
    });
    expect(screen.getByText('Enter a 6 digit pincode, or leave it empty.')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });
});

const held = { intent: null, city: '', pincode: '', room: null, budget_band: null };

describe('consent comes before intent (AC-6)', () => {
  afterEach(() => {
    mockAuth.state.me = { id: USER };
  });
  it.each(Array.from({ length: 10 }, (_, i) => i + 1))(
    'run %i: the intent screen waits for consent',
    async () => {
      mockAuth.state.me = { id: USER, consent: { required: true } };
      const view = show(<IntentRoute />);
      await act(async () => {});
      expect(mockReplace).toHaveBeenCalledWith('/onboarding/consent');
      expect(screen.queryByText(INTENT_COPY.title)).toBeNull();
      view.unmount();
      mockAuth.state.me = { id: USER, consent: { required: false } };
      show(<IntentRoute />);
      expect(await screen.findByText(INTENT_COPY.title)).toBeTruthy();
    },
  );
});

describe('setting up', () => {
  it('sends once, forgets the answers and leaves Home under the landing screen', async () => {
    mockStore.set(KEY, JSON.stringify({ ...held, intent: 'redesign', city: 'Pune' }));
    on = ['mvx_onboarding_intent', 'room_upload'];
    await refreshFeatures();
    show(<SettingUp />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home?welcome=1'));
    expect(posts()).toHaveLength(1);
    expect(posts()[0]![1]!.body).toEqual({ intent: 'redesign', city: 'Pune' });
    expect(mockPush).toHaveBeenCalledWith('/ai');
    expect(mockStore.has(KEY)).toBe(false);
  });

  it('opens Redesign my room with the new project attached', async () => {
    mockStore.set(KEY, JSON.stringify({ ...held, intent: 'redesign' }));
    on = ['mvx_onboarding_intent', 'room_upload', 'ai', 'ai_workspace', 'mvx_ai_designer_entry'];
    await refreshFeatures();
    show(<SettingUp />);
    await waitFor(() => expect(mockPush).toHaveBeenCalled());
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/ai/designer',
      params: { home_project: PROJECT },
    });
  });

  it('keeps the answers after a failure and sends them again on Retry', async () => {
    mockStore.set(KEY, JSON.stringify({ ...held, intent: 'plan' }));
    answer = () => Promise.reject(new NetworkError('r', false));
    show(<SettingUp />);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(mockStore.has(KEY)).toBe(true);
    answer = () => Promise.resolve({ project_id: PROJECT, landing: 'plan' });
    await act(() => {
      fireEvent.press(retry);
      return Promise.resolve();
    });
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home?welcome=1'));
    expect(posts()).toHaveLength(2);
  });
});

describe('started from Home (UX-04 FR-3)', () => {
  beforeEach(() => {
    mockParams = { from: 'home' };
  });

  it('does not ask again what was already chosen on Home', async () => {
    show(<IntentRoute />);
    const chosen = await screen.findByRole('radio', { name: 'Start a project' });
    expect(chosen.props.accessibilityState).toMatchObject({ checked: true });
  });

  it('Back is Home, never the role step, and the next opening of the app does not return here', async () => {
    show(<IntentRoute />);
    fireEvent.press(await screen.findByRole('radio', { name: 'Just looking' }));
    expect(mockStore.has(KEY)).toBe(true);
    fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockStore.has(KEY)).toBe(false);
  });

  it('goes on to the project and leaves the same Home under it, without the first welcome', async () => {
    on = ['mvx_onboarding_intent', 'room_upload'];
    await refreshFeatures();
    const step = show(<IntentRoute />);
    fireEvent.press(await screen.findByRole('radio', { name: 'Redesign my room with Tatva AI' }));
    await act(() => {
      fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
      return Promise.resolve();
    });
    expect(mockPush).toHaveBeenCalledWith('/onboarding/homeowner/setting-up?from=home');
    step.unmount();
    show(<SettingUpRoute />);
    await waitFor(() => expect(mockDismissTo).toHaveBeenCalledWith('/home'));
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenLastCalledWith('/ai');
  });
});

describe('resume', () => {
  const state = (needed: boolean) => () =>
    Promise.resolve({
      needed,
      completed: !needed,
      project_id: needed ? null : PROJECT,
      intent: null,
      answers: { city: null, pincode: null, room: null, budget_band: null },
    });

  it('returns a member who closed the app on the step', async () => {
    mockStore.set(KEY, JSON.stringify(held));
    answer = state(true);
    show(<OnboardingResume />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/onboarding/homeowner/intent'));
  });

  it('never asks a member with nothing kept, or one the server says is done', async () => {
    answer = state(true);
    show(<OnboardingResume />);
    await act(() => Promise.resolve());
    expect(mockRequest.mock.calls.filter(([p]) => p !== '/app/features')).toEqual([]);
    mockStore.set(KEY, JSON.stringify(held));
    answer = state(false);
    show(<OnboardingResume />);
    await waitFor(() => expect(mockStore.has(KEY)).toBe(false));
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

describe('an existing homeowner while the switch is off', () => {
  it('sees no Account row, is never sent back and nothing is asked', async () => {
    on = [];
    await refreshFeatures();
    mockStore.set(KEY, JSON.stringify(held));
    show(<OnboardingGoalsRow role="homeowner" />);
    expect(screen.queryByText('Change my interests and goals')).toBeNull();
    show(<OnboardingResume />);
    await act(() => Promise.resolve());
    expect(mockRequest.mock.calls.map(([p]) => p)).toEqual(['/app/features', '/app/features']);
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

describe('after choosing homeowner', () => {
  const choose = async (needed: boolean) => {
    answer = (path) =>
      Promise.resolve(
        path === '/me/roles'
          ? { session: { token: 't' }, user: { id: USER } }
          : {
              needed,
              completed: !needed,
              project_id: needed ? null : PROJECT,
              intent: null,
              answers: { city: null, pincode: null, room: null, budget_band: null },
            },
      );
    show(<RoleScreen />);
    fireEvent.press(screen.getByRole('radio', { name: /planning work/ }));
    await act(() => {
      fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
      return Promise.resolve();
    });
  };

  it('opens the intent step for a new member', async () => {
    await choose(true);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/onboarding/homeowner/intent'));
    expect(mockStore.has(KEY)).toBe(true);
  });

  it('sends a member with a project home', async () => {
    await choose(false);
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(mockReplace).not.toHaveBeenCalledWith('/onboarding/homeowner/intent');
    expect(mockStore.has(KEY)).toBe(false);
  });

  it('keeps the step to come back to when the server cannot be asked', async () => {
    answer = (path) =>
      path === '/me/roles'
        ? Promise.resolve({ session: { token: 't' }, user: { id: USER } })
        : Promise.reject(new NetworkError('r', false));
    show(<RoleScreen />);
    fireEvent.press(screen.getByRole('radio', { name: /planning work/ }));
    await act(() => {
      fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
      return Promise.resolve();
    });
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(mockStore.has(KEY)).toBe(true);
  });

  it('asks nothing while the switch is off', async () => {
    on = [];
    await refreshFeatures();
    await choose(true);
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(mockRequest.mock.calls.map(([p]) => p)).not.toContain('/me/onboarding/homeowner');
  });
});

describe('request body', () => {
  it('leaves empty fields out the first time and clears them when changing', () => {
    expect(requestBody({ ...held, intent: 'plan' }, false)).toEqual({ intent: 'plan' });
    expect(requestBody({ ...held, intent: 'plan' }, true)).toEqual({
      intent: 'plan',
      city: null,
      pincode: null,
      room: null,
      budget_band: null,
    });
    expect(requestBody(held, false)).toBeNull();
  });
});
