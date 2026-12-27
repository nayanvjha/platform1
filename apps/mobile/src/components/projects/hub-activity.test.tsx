import { act, fireEvent, screen, within } from '@testing-library/react-native';
import type { HomeProjectActivityItem, Me } from '@tatva/contracts';
import type * as ReactModule from 'react';
import type * as Zod from 'zod';
import { HomeProjectScreen } from '@/components/plans/HomeProjectScreen';
import { ApiError } from '@/lib/api';
import type * as ApiModule from '@/lib/api';
import { resetLocale, setLocaleOverride } from '@/lib/i18n';
import { show } from '@/lib/testing/fixtures';
import { size } from '@/theme';
import { HomeActivityScreen } from './HomeActivityScreen';
import { activityLine } from './home-activity-copy';

/**
 * 023, 115, 014 and 026: what the project page shows of the Project Brain, decisions, activity,
 * drawings and saved things, and the Activity page. Every name is a TEST FIXTURE.
 */
type Route = (path: string) => Promise<unknown>;
const mockRoutes: Record<string, Route> = {};
const mockRequest = jest.fn<Promise<unknown>, [string]>((path) => {
  const route = mockRoutes[path.split('?')[0]!];
  return route ? route(path) : Promise.reject(new Error(`no route ${path}`));
});
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string) => mockRequest(path) } };
});
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), useScreenView: () => undefined }));
const mockPush = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof ReactModule>('react');
  return {
    router: {
      push: (...a: unknown[]) => mockPush(...a),
      replace: jest.fn(),
      back: jest.fn(),
      canGoBack: () => true,
    },
    Redirect: () => null,
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});
jest.mock('@/lib/features', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@/lib/features');
  return { ...actual, useFeatures: () => ({ project_spine: { state: 'on', missing: [] } }) };
});
jest.mock('@/lib/plans', () => ({
  ...jest.requireActual<Record<string, unknown>>('@/lib/plans'),
  usePhonePlanEdit: () => true,
}));
const mockAuth = { state: { kind: 'signed_in', me: null as unknown as Me } };
jest.mock('@/lib/auth', () => {
  const { z } = jest.requireActual<typeof Zod>('zod');
  return { useAuth: () => mockAuth, NoContent: z.undefined() };
});

const HP = '00000000-0000-4000-8000-000000003001';
const PLAN = '00000000-0000-4000-8000-000000003011';
const ITEM = '00000000-0000-4000-8000-000000003041';
const FILE = '00000000-0000-4000-8000-000000003051';
const AT = '2026-12-14T06:00:00.000Z';
const ok = (body: unknown) => () => Promise.resolve(body);

const row = (over: Partial<HomeProjectActivityItem>): HomeProjectActivityItem => ({
  id: 'plan_saved:1',
  kind: 'plan_saved',
  group: 'changes',
  at: AT,
  actor: { first_name: 'Meera', is_me: false },
  title: 'TEST Ground floor',
  version: 7,
  plan_id: PLAN,
  role: null,
  revision: null,
  approval: null,
  ...over,
});
const ISSUE = row({
  id: 'drawing_issued:1',
  kind: 'drawing_issued',
  revision: 'B',
  actor: { first_name: 'Priya', is_me: true },
});
const asset = (n: number) => ({
  id: ITEM.slice(0, -1) + String(n),
  project_id: HP,
  kind: 'ai_output',
  source_kind: 'studio',
  title: `TEST Picture ${n}`,
  made_with_ai: true,
  available: true,
  ref_id: null,
  file_id: null,
  credit: null,
  created_at: AT,
});
const brain = {
  project_id: HP,
  project_name: 'TEST Rao residence',
  generated_at: AT,
  plan_id: PLAN,
  plan_version: 7,
  plan_title: 'TEST Ground floor',
  sources: ['plan'],
  attention: [],
  asked: [],
  decisions: [1, 2, 3].map((n) => ({
    key: `d${n}`,
    source: 'confirmation',
    label: `TEST Decision ${n}`,
    by_name: 'Priya',
    version: 7,
    at: AT,
    evidence: 'project_provided',
  })),
  approvals: [],
  finishes: [
    { key: 'oak', text: 'TEST Oak flooring', detail: 'Living room', evidence: 'inferred' },
  ],
  constraints: [
    { key: 'budget', text: 'Budget: Balanced', detail: null, evidence: 'project_provided' },
  ],
  rooms: ['Living room', 'Kitchen'].map((text, i) => ({
    key: `r${i}`,
    text,
    detail: 'about 129 sq ft (12 m²)',
    evidence: 'calculated',
    floor_area_mm2: 12_000_000,
    size: 'estimated',
  })),
};

function serve(over: Record<string, Route> = {}, role: 'owner' | 'viewer' = 'owner') {
  for (const k of Object.keys(mockRoutes)) delete mockRoutes[k];
  Object.assign(mockRoutes, {
    [`/home-projects/${HP}/people`]: ok({
      project_id: HP,
      people: [
        {
          role: 'owner',
          status: 'owner',
          first_name: 'Priya',
          phone_last4: null,
          is_me: role === 'owner',
          plans: [],
        },
        ...(role === 'viewer'
          ? [
              {
                role: 'viewer',
                status: 'active',
                first_name: 'Kabir',
                phone_last4: null,
                is_me: true,
                plans: [],
              },
            ]
          : []),
      ],
    }),
    [`/home-projects/${HP}/steps`]: ok({ project_id: HP, items: [], max: 100 }),
    [`/home-projects/${HP}`]: ok({
      id: HP,
      name: 'TEST Rao residence',
      archived: false,
      plan_count: 1,
      updated_at: '2020-01-01T06:00:00.000Z',
      cover: null,
      brief: null,
      requirements: null,
      design: null,
      plans: [{ id: PLAN }],
    }),
    [`/home-projects/${HP}/jobs`]: ok({ data: [] }),
    [`/home-projects/${HP}/approvals`]: ok({ data: [] }),
    [`/home-projects/${HP}/requirements`]: ok({ plan_id: null, version: null, rows: [] }),
    [`/home-projects/${HP}/brain`]: ok(brain),
    [`/home-projects/${HP}/activity`]: (path: string) =>
      Promise.resolve({
        data: path.includes('kind=drawing_issued') ? [ISSUE] : [row({})],
        next_cursor: null,
      }),
    [`/home-projects/${HP}/assets`]: (path: string) =>
      Promise.resolve({
        data: path.includes('kind=board') ? [] : [asset(1), asset(2), asset(3)],
        next_cursor: null,
        counts: { ai_output: 4, board: 1 },
        viewer_role: role,
      }),
    '/me/projects': ok({
      data: [
        {
          id: HP,
          name: 'TEST Rao residence',
          role,
          invite_id: null,
          cover_file_id: FILE,
          asset_count: 5,
          last_activity_at: new Date().toISOString(),
          owner_first_name: 'Priya',
        },
      ],
    }),
    ...over,
  });
}
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
};
const press = async (el: Parameters<typeof fireEvent.press>[0]) => {
  await act(async () => {
    fireEvent.press(el);
    await Promise.resolve();
  });
};
const order = (...ids: string[]) => {
  // The pull to refresh is a React element on the scroll view; it holds no words and has a cycle.
  const tree = JSON.stringify(screen.toJSON(), (k, v: unknown) =>
    k === 'refreshControl' ? undefined : v,
  );
  return ids.map((id) => tree.indexOf(`"testID":"${id}"`));
};

describe('project page (023, 115, 014)', () => {
  jest.setTimeout(180_000);
  beforeEach(() => {
    mockPush.mockReset();
    mockRequest.mockClear();
    resetLocale();
  });
  const open = async (over: Record<string, Route> = {}, role: 'owner' | 'viewer' = 'owner') => {
    serve(over, role);
    show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
    await flush();
  };

  it('says when the project was last active, from its own activity, and what the reader is here', async () => {
    await open();
    expect(screen.getByTestId('hub-header')).toHaveTextContent('Active today. Owner');
  });

  it('shows three facts with where each came from, and opens the rest', async () => {
    await open();
    const facts = within(screen.getByTestId('project-brain-facts'));
    expect(facts.getByLabelText('Budget: Balanced. Project-provided')).toBeTruthy();
    expect(facts.getByLabelText('TEST Oak flooring. Living room. Inferred')).toBeTruthy();
    expect(facts.getByText('4')).toBeTruthy();
    expect(facts.queryByText('Kitchen')).toBeNull();
    await press(screen.getByTestId('project-brain-facts-more'));
    expect(screen.getByTestId('brain-sheet')).toBeTruthy();
  });

  it('shows two decisions and the way to all of them', async () => {
    await open();
    const block = within(screen.getByTestId('project-decisions'));
    expect(block.getByText('TEST Decision 2')).toBeTruthy();
    expect(block.queryByText('TEST Decision 3')).toBeNull();
    await press(screen.getByTestId('project-decisions-more'));
    expect(screen.getByTestId('mode-body-brief')).toBeTruthy();
    expect(screen.getByText('TEST Decision 3')).toBeTruthy();
  });

  it('shows the last thing that happened, dated, and See all opens the Activity page', async () => {
    await open();
    expect(
      within(screen.getByTestId('project-activity')).getByText(
        'Meera saved TEST Ground floor, version 7',
      ),
    ).toBeTruthy();
    await press(screen.getByTestId('project-activity-more'));
    expect(mockPush).toHaveBeenCalledWith(
      `/home-projects/activity/${HP}?name=TEST%20Rao%20residence`,
    );
  });

  it('lists the issued drawings, and each opens its plan', async () => {
    await open();
    const set = screen.getByTestId('project-drawing-B');
    expect(within(set).getByText('TEST Ground floor, revision B')).toBeTruthy();
    expect(within(set).getByText(/^Issued by You, /)).toBeTruthy();
    await press(set);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/plans/drawings/[id]',
      params: { id: PLAN },
    });
  });

  it('shows three saved things out of the total, and the way to all of them', async () => {
    await open();
    const block = within(screen.getByTestId('project-items'));
    expect(block.getByText('TEST Picture 3')).toBeTruthy();
    expect(block.getByText('See all 5')).toBeTruthy();
    await press(screen.getByTestId('project-items-more'));
    expect(mockPush).toHaveBeenCalledWith(`/home-projects/${HP}?view=files`);
  });

  it('leaves a part out when a server without the read answers not found', async () => {
    await open({
      [`/home-projects/${HP}/activity`]: () =>
        Promise.reject(new ApiError('NOT_FOUND', 404, 'TEST')),
    });
    expect(screen.queryByTestId('project-activity')).toBeNull();
    expect(screen.queryByTestId('project-drawings')).toBeNull();
    expect(screen.getByTestId('project-checklist')).toBeTruthy();
  });

  it('014: someone looking at another person’s project gets the rooms and people first', async () => {
    await open({}, 'viewer');
    const [rooms, people, facts, checklist] = order(
      'project-rooms',
      'project-people',
      'project-brain-facts',
      'project-checklist',
    );
    expect(rooms).toBeGreaterThan(-1);
    expect(people).toBeGreaterThan(rooms!);
    expect(facts).toBeGreaterThan(people!);
    expect(checklist).toBeGreaterThan(facts!);
    expect(screen.getAllByTestId('project-people')).toHaveLength(1);
  });

  it('the owner keeps the people near the end, with no second list of rooms', async () => {
    await open();
    const [facts, people] = order('project-brain-facts', 'project-people');
    expect(people).toBeGreaterThan(facts!);
    expect(screen.queryByTestId('project-rooms')).toBeNull();
  });

  it('115: the new parts read in Hindi', async () => {
    await setLocaleOverride('hi');
    await open();
    expect(screen.getByText('Meera ने TEST Ground floor, संस्करण 7 को सहेजा')).toBeTruthy();
    expect(screen.getByText('जारी ड्रॉइंग')).toBeTruthy();
    expect(screen.getByText('इस प्रोजेक्ट में सहेजा गया')).toBeTruthy();
  });
});

describe('activity page (026)', () => {
  jest.setTimeout(180_000);
  beforeEach(() => {
    mockRequest.mockClear();
    resetLocale();
  });

  it('groups by day, filters on the server, and Show more stays in the tab', async () => {
    const asked: string[] = [];
    serve({
      [`/home-projects/${HP}/activity`]: (path) => {
        const q = new URLSearchParams(path.split('?')[1]);
        asked.push(`${q.get('group') ?? 'all'}:${q.get('cursor') ?? '-'}`);
        if (q.get('group') !== 'people')
          return Promise.resolve({
            data: [row({ at: new Date().toISOString() }), row({ id: 'x', version: 6 })],
            next_cursor: null,
          });
        return Promise.resolve({
          data: [
            row({
              id: q.get('cursor') ? 'p2' : 'p1',
              kind: 'person_joined',
              group: 'people',
              role: 'professional',
              actor: { first_name: q.get('cursor') ? 'Rohit' : 'Meera', is_me: false },
            }),
          ],
          next_cursor: q.get('cursor') ? null : 'next',
        });
      },
    });
    show(<HomeActivityScreen id={HP} name="TEST Rao residence" />);
    await flush();
    expect(screen.getByText('Today')).toBeTruthy();
    expect(screen.getByText('Mon 14 Dec 2026')).toBeTruthy();
    expect(screen.queryByTestId('activity-more')).toBeNull();
    // The tabs start at the page margin, not at the edge of the screen.
    expect(screen.getByTestId('activity-tabs')).toHaveStyle({ paddingHorizontal: size.gutter });

    let release = () => {};
    const held = mockRoutes[`/home-projects/${HP}/activity`]!;
    mockRoutes[`/home-projects/${HP}/activity`] = (path) =>
      new Promise((done) => {
        release = () => void held(path).then(done);
      });
    await press(screen.getByTestId('activity-tab-people'));
    // While it loads, the last tab's rows are gone: they are not people.
    expect(screen.queryByText(/saved/)).toBeNull();
    mockRoutes[`/home-projects/${HP}/activity`] = held;
    release();
    await flush();
    expect(screen.getByText('Meera joined as professional')).toBeTruthy();
    expect(screen.queryByText(/saved/)).toBeNull();
    await press(screen.getByTestId('activity-more'));
    await flush();
    expect(screen.getByText('Meera joined as professional')).toBeTruthy();
    expect(screen.getByText('Rohit joined as professional')).toBeTruthy();
    expect(asked).toEqual(['all:-', 'people:-', 'people:next']);
  });

  it('says so when the project is not there for this person', async () => {
    serve({
      [`/home-projects/${HP}/activity`]: () =>
        Promise.reject(new ApiError('NOT_FOUND', 404, 'TEST')),
    });
    show(<HomeActivityScreen id={HP} />);
    await flush();
    expect(screen.getByText('This activity is not available')).toBeTruthy();
  });

  it('writes each kind of line, yours in the second person', () => {
    const you = { first_name: 'Priya', is_me: true };
    expect(
      activityLine(row({ kind: 'item_added', title: 'TEST Counter', version: null, actor: you })),
    ).toBe('You added TEST Counter');
    expect(
      activityLine(
        row({
          kind: 'approval',
          actor: you,
          approval: { subject_kind: 'plan_version', decision: 'approved' },
        }),
      ),
    ).toBe('You approved TEST Ground floor, version 7');
    expect(
      activityLine(
        row({
          kind: 'approval',
          title: null,
          version: 2,
          approval: { subject_kind: 'estimate', decision: 'rejected' },
        }),
      ),
    ).toBe('Meera rejected the quote, version 2');
    expect(activityLine(row({ kind: 'comment_added', version: null }))).toBe(
      'Meera commented on TEST Ground floor',
    );
    expect(activityLine(row({ kind: 'step_done', title: 'TEST Measure', version: null }))).toBe(
      'Meera ticked off TEST Measure',
    );
  });
});
