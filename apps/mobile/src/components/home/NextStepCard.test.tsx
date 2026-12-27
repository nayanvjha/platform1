import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { color } from '@/theme';
import type * as StatesModule from '../States';
import { NextStepCard } from './NextStepCard';

const metrics = {
  frame: { x: 0, y: 0, width: 360, height: 780 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const Screen = ({ children }: { children: ReactNode }) => (
  <SafeAreaProvider initialMetrics={metrics}>{children}</SafeAreaProvider>
);

const mock: {
  latest: { id: string; name: string } | null;
  loaded: boolean;
  failed: boolean;
  load: unknown;
  dismiss: jest.Mock;
  offline: boolean;
  retry: jest.Mock;
  onboarding: boolean;
} = {
  latest: null,
  loaded: true,
  failed: false,
  load: { kind: 'loading' },
  dismiss: jest.fn(),
  offline: false,
  retry: jest.fn(),
  onboarding: false,
};
jest.mock('@/lib/latest-project', () => ({
  useLatestProjectLoad: () => ({
    latest: mock.latest,
    loaded: mock.loaded,
    failed: mock.failed,
    retry: mock.retry,
  }),
}));
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => ({ mvx_onboarding_intent: { state: mock.onboarding ? 'on' : 'off' } }),
}));
jest.mock('@/lib/home-next-step', () => ({
  ...jest.requireActual<object>('@/lib/home-next-step'),
  useHomeNextStep: () => ({ load: mock.load, retry: jest.fn(), dismiss: mock.dismiss }),
}));
jest.mock('../States', () => ({
  ...jest.requireActual<typeof StatesModule>('../States'),
  useOffline: () => mock.offline,
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const step = {
  id: 'create_concept',
  title: 'Create a Tatva AI concept',
  line: 'You have saved enough ideas.',
  action: { label: 'Create a concept', route: '/ai?project=p1' },
  reason: 'Suggested by your project',
};

/** What the new-project sheet needs around it. */
const Frame = ({ children }: { children: ReactNode }) => (
  <SafeAreaProvider
    initialMetrics={{
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 0, left: 0, right: 0, bottom: 0 },
    }}
  >
    {children}
  </SafeAreaProvider>
);

beforeEach(() => {
  mock.latest = { id: 'p1', name: 'Flat' };
  mock.loaded = true;
  mock.failed = false;
  mock.load = { kind: 'ready', step, offline: false, savedAt: null };
  mock.offline = false;
  mock.onboarding = false;
  jest.clearAllMocks();
});

describe('NextStepCard (UX-04)', () => {
  it('draws nothing while the switch is off', () => {
    render(<NextStepCard enabled={false} />);
    expect(screen.queryByTestId('next-step-card')).toBeNull();
  });

  it('shows the step, says where it came from, and opens its action', () => {
    render(<NextStepCard enabled />);
    expect(screen.getByText('Suggested by your project')).toBeTruthy();
    expect(screen.getByText('Flat')).toBeTruthy();
    expect(screen.getByText('Create a Tatva AI concept')).toBeTruthy();
    fireEvent.press(screen.getByText('Create a concept'));
    expect(router.push).toHaveBeenCalledWith('/ai?project=p1');
  });

  it('under the photo lead its button is outlined, so Home has one filled button', () => {
    const fill = () =>
      StyleSheet.flatten(
        screen.getByRole('button', { name: 'Create a concept' }).props.style as object,
      ) as { backgroundColor?: string };
    const view = render(<NextStepCard enabled />);
    expect(fill().backgroundColor).toBe(color.actionPrimary);
    view.rerender(<NextStepCard enabled quiet />);
    expect(fill().backgroundColor).toBe('transparent');
  });

  it('"Not now" hides the step through the server', () => {
    render(<NextStepCard enabled />);
    fireEvent.press(screen.getByText('Not now'));
    expect(mock.dismiss).toHaveBeenCalledWith(step);
  });

  it('offline: shows the saved step with its time and no "Not now"', () => {
    mock.offline = true;
    mock.load = { kind: 'ready', step, offline: true, savedAt: '2026-12-19T08:30:00.000Z' };
    render(<NextStepCard enabled />);
    expect(screen.getByText(/Last updated/)).toBeTruthy();
    expect(screen.queryByText('Not now')).toBeNull();
  });

  it('a failed project read with nothing saved says so instead of waiting on a skeleton', () => {
    mock.latest = null;
    mock.failed = true;
    render(<NextStepCard enabled />);
    expect(screen.getByText('Could not load your next step')).toBeTruthy();
    expect(screen.queryByTestId('next-step-card')).toBeNull();
    fireEvent.press(screen.getByText('Try again'));
    expect(mock.retry).toHaveBeenCalledTimes(1);
  });

  it('with no project: "Start a project" starts one here, never on the projects list', () => {
    mock.latest = null;
    render(<NextStepCard enabled />, { wrapper: Screen });
    expect(screen.queryByTestId('new-project-name')).toBeNull();
    fireEvent.press(screen.getByText('Start a project'));
    expect(screen.getByTestId('new-project-name')).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('with no project and the first-project step on: opens that step', () => {
    mock.latest = null;
    mock.onboarding = true;
    render(<NextStepCard enabled />, { wrapper: Screen });
    fireEvent.press(screen.getByText('Start a project'));
    expect(router.push).toHaveBeenCalledWith('/onboarding/homeowner/intent');
    expect(screen.queryByTestId('new-project-name')).toBeNull();
  });

  it('a failed read says the work is safe and offers a retry; the server 404 hides the card', () => {
    mock.load = { kind: 'failed' };
    const { rerender } = render(<NextStepCard enabled />);
    expect(screen.getByText('Could not load your next step')).toBeTruthy();
    expect(screen.getByText('Try again')).toBeTruthy();
    mock.load = { kind: 'off' };
    rerender(<NextStepCard enabled />);
    expect(screen.queryByText('Could not load your next step')).toBeNull();
    expect(screen.queryByTestId('next-step-card')).toBeNull();
  });
});

describe('NextStepCard for TalkBack (UX-04 AC-8)', () => {
  it('the title is a heading and "Not now" says what it does', () => {
    render(<NextStepCard enabled />);
    expect(screen.getByRole('header', { name: 'Create a Tatva AI concept' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Not now, hide this step for 24 hours' }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create a concept' })).toBeTruthy();
  });
});
