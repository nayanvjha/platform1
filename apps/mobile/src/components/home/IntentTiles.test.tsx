import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import type * as FeaturesModule from '@/lib/features';
import { StyleSheet } from 'react-native';
import { IntentTiles, intentsStack } from './IntentTiles';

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
  // As the real read: nothing while the project record is off.
  useLatestProjectLoad: (active: boolean) => ({
    latest: active ? mock.latest : null,
    loaded: true,
  }),
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 390, height: 844, scale: 3, fontScale: 1 })),
}));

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
  it('large text: the photos stack and no line is cut short (UX-03 phone walk at 1.3)', () => {
    expect([1, 1.15, 1.2999, 1.3, 2].map(intentsStack)).toEqual([false, false, true, true, true]);
    render(<IntentTiles boards role="homeowner" />);
    const title = screen.getByText('Find an architect or interior designer');
    expect(title.props.numberOfLines).toBeUndefined();
    expect(
      screen.getByText('Rooms, floors and a layout for your plot.').props.numberOfLines,
    ).toBeUndefined();
  });
  it('are the Create sheet list from one function: the two photographs first, then the rows', () => {
    render(<IntentTiles boards role="homeowner" />);
    const names = screen.getAllByRole('button').map((b) => String(b.props.accessibilityLabel));
    expect(names).toEqual([
      'Find inspiration',
      'Find an architect or interior designer',
      'Redesign my room with Tatva AI',
      'Create a moodboard',
      'Plan my home or upload a plan',
      'Continue my project',
    ]);
  });

  it('with the photo lead above, only the redesign intent is left out', () => {
    render(<IntentTiles boards role="homeowner" lead />);
    const names = screen.getAllByRole('button').map((b) => String(b.props.accessibilityLabel));
    expect(names).toHaveLength(5);
    expect(names).not.toContain('Redesign my room with Tatva AI');
  });

  it('keeps what each one opens as the hint, and the two photographs are equal halves', () => {
    render(<IntentTiles boards role="homeowner" lead />);
    const ideas = screen.getByLabelText('Find inspiration');
    expect(ideas.props.accessibilityHint).toBe('Photos of real Indian homes, saved to boards.');
    expect(StyleSheet.flatten(ideas.props.style as object)).toMatchObject({ flex: 1 });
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

  // UX-04 AC-5: five switch combinations, each rendering exactly the flows that are on.
  const PRO = 'Find an architect or interior designer';
  it.each([
    ['every flow off', {}, false, [PRO]],
    ['room upload only', { room_upload: on }, false, [PRO, 'Redesign my room with Tatva AI']],
    [
      'ideas and boards',
      { collections: on },
      true,
      ['Find inspiration', PRO, 'Create a moodboard'],
    ],
    ['planning without its viewer', { plan_generation: on }, false, [PRO]],
    [
      'planning and projects',
      { plan_generation: on, plan_app_viewer: on, project_spine: on },
      false,
      [PRO, 'Plan my home or upload a plan', 'Continue my project'],
    ],
  ])('%s: no tile whose flow is off', (_name, flags, boards, expected) => {
    mock.features = { smc_nav_v3: on, ...flags };
    render(<IntentTiles boards={boards} role="homeowner" />);
    expect(screen.getAllByRole('button').map((b) => String(b.props.accessibilityLabel))).toEqual(
      expected,
    );
  });
});
