import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import type * as FeaturesModule from '@/lib/features';
import { IntentTiles } from './IntentTiles';

const on = { state: 'on' as const, missing: [] };
const mock: { features: object; latest: { id: string; name: string } | null } = {
  features: {},
  latest: null,
};
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<typeof FeaturesModule>('@/lib/features'),
  useFeatures: () => mock.features,
  currentFeatures: () => mock.features,
}));
jest.mock('@/lib/latest-project', () => ({
  useLatestProjectLoad: () => ({ latest: mock.latest, loaded: true }),
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const ALL = {
  smc_nav_v3: on,
  room_upload: on,
  inspiration_feed: on,
  plan_generation: on,
  plan_app_viewer: on,
  project_spine: on,
};

beforeEach(() => {
  mock.features = ALL;
  mock.latest = { id: 'p1', name: 'Flat 4B' };
  jest.clearAllMocks();
});

describe('Home intent tiles (UX-04 FR-1, FR-6)', () => {
  it('are the Create sheet list: six, in order, from one function', () => {
    render(<IntentTiles boards role="homeowner" />);
    const names = screen.getAllByRole('button').map((b) => String(b.props.accessibilityLabel));
    expect(names).toEqual([
      'Redesign my room with Tatva AI',
      'Find inspiration',
      'Create a moodboard',
      'Find an architect or interior designer',
      'Plan my home or upload a plan',
      'Continue my project',
    ]);
  });

  it('a tile whose flow is off is absent, and the whole tile opens its flow', () => {
    mock.features = { smc_nav_v3: on, project_spine: on };
    render(<IntentTiles boards={false} role="homeowner" />);
    expect(screen.queryByLabelText('Redesign my room with Tatva AI')).toBeNull();
    fireEvent.press(screen.getByLabelText('Find an architect or interior designer'));
    expect(router.push).toHaveBeenCalledWith('/community?segment=professionals');
  });

  it('with no project the last tile is "Start a project"', () => {
    mock.latest = null;
    render(<IntentTiles boards role="homeowner" />);
    expect(screen.getByLabelText('Start a project')).toBeTruthy();
    expect(screen.queryByLabelText('Continue my project')).toBeNull();
  });
});
