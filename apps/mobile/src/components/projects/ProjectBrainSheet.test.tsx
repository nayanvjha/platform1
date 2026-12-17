import { act, fireEvent, screen, within } from '@testing-library/react-native';
import type { Me, ProjectBrain } from '@tatva/contracts';
import type * as ReactModule from 'react';
import type * as Zod from 'zod';
import { HomeProjectScreen } from '@/components/plans/HomeProjectScreen';
import { SHEET_CLOSE_MS } from '@/components/projects/ProjectModeBar';
import { show } from '@/lib/testing/fixtures';
import { resetLocale, setLocaleOverride } from '@/lib/i18n';

/**
 * P2.3 (design parity 027): the Project Brain sheet over the home project hub. The real API client
 * runs (`@/lib/api` is the actual module); only HTTP is replaced, by a `fetch` that answers per
 * path. Every name is a TEST FIXTURE.
 */

type Route = () => { status: number; body: unknown };
const mockRoutes: Record<string, Route> = {};
const mockCalls: string[] = [];
jest.mock('@/lib/api', () => {
  // The client takes `fetch` when it is created, so HTTP is replaced before the module loads.
  global.fetch = ((input: string) => {
    const path = new URL(input).pathname.replace('/api/v1', '');
    mockCalls.push(path);
    const r = mockRoutes[path];
    if (!r) return new Promise(() => undefined);
    const { status, body } = r();
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }) as unknown as typeof fetch;
  return jest.requireActual<Record<string, unknown>>('@/lib/api');
});
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), useScreenView: () => undefined }));
const mockPush = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof ReactModule>('react');
  return {
    router: { push: (...a: unknown[]) => mockPush(...a), replace: jest.fn(), back: jest.fn() },
    Redirect: () => null,
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});
jest.mock('@/lib/features', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@/lib/features');
  return { ...actual, useFeatures: () => ({}) };
});
const mockAuth = { state: { kind: 'signed_in', me: null as unknown as Me } };
jest.mock('@/lib/auth', () => {
  const { z } = jest.requireActual<typeof Zod>('zod');
  return { useAuth: () => mockAuth, NoContent: z.undefined() };
});

const HP = '00000000-0000-4000-8000-000000004001';
const PLAN = '00000000-0000-4000-8000-000000004011';
const APPROVAL = '00000000-0000-4000-8000-000000004021';
const AT = '2026-12-13T08:35:00.000Z';
const ok = (body: unknown) => () => ({ status: 200, body });

const emptyBrain: ProjectBrain = {
  project_id: HP,
  project_name: 'TEST Rao residence',
  generated_at: AT,
  plan_id: null,
  plan_version: null,
  plan_title: null,
  sources: ['requirements', 'decisions'],
  attention: [],
  asked: [],
  decisions: [],
  approvals: null,
  finishes: [],
  constraints: [],
  rooms: [],
};

const fullBrain: ProjectBrain = {
  ...emptyBrain,
  plan_id: PLAN,
  plan_version: 7,
  plan_title: 'TEST Ground floor',
  sources: ['brief', 'requirements', 'decisions', 'approvals', 'plan', 'rooms', 'finishes'],
  attention: [
    {
      key: 'requirement:parking_cars',
      kind: 'conflict',
      text: 'Parking for 2 cars',
      detail: 'This plot cannot fit 4 bedrooms with parking',
      evidence: 'project_provided',
      resolve: 'brief',
    },
    {
      key: 'room:r2',
      kind: 'room_no_size',
      text: "TEST Aryan's room has no size yet",
      detail: 'The walls round this room do not close.',
      evidence: 'calculated',
      resolve: 'plan',
    },
  ],
  asked: [
    {
      key: 'bedrooms',
      text: '3 bedrooms',
      detail: 'The plan has 3 bedrooms.',
      evidence: 'project_provided',
      status: 'met',
    },
  ],
  decisions: [
    {
      key: 'wish:a',
      source: 'confirmation',
      label: 'A reading corner',
      by_name: 'Priya',
      version: 6,
      at: AT,
      evidence: 'project_provided',
    },
  ],
  approvals: [
    {
      id: APPROVAL,
      home_project_id: HP,
      subject_kind: 'plan_version',
      subject_id: PLAN,
      subject_version: 6,
      scope: 'design',
      decision: 'approved',
      approver_name: 'Priya',
      approver_role: 'homeowner',
      wording_version: 'v1',
      content_hash: 'a'.repeat(64),
      supersedes_id: null,
      backfilled: false,
      decided_at: AT,
    },
  ],
  finishes: [
    {
      key: 'oak',
      text: 'TEST Oak flooring',
      detail: 'Floor in Living room',
      evidence: 'project_provided',
    },
  ],
  constraints: [
    { key: 'budget', text: 'Budget: Balanced', detail: null, evidence: 'project_provided' },
  ],
  rooms: [
    {
      key: 'r1',
      text: 'Living room',
      detail: 'about 129 sq ft (12 m²)',
      evidence: 'calculated',
      floor_area_mm2: 12_000_000,
      size: 'estimated',
    },
  ],
};

function serve(brain: Route) {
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
          is_me: true,
          plans: [],
        },
      ],
    }),
    [`/home-projects/${HP}/steps`]: ok({ project_id: HP, items: [], max: 100 }),
    [`/home-projects/${HP}`]: ok({
      id: HP,
      name: 'TEST Rao residence',
      archived: false,
      plan_count: 0,
      updated_at: AT,
      cover: null,
      brief: null,
      requirements: null,
      design: null,
      plans: [],
    }),
    [`/home-projects/${HP}/jobs`]: ok({ data: [] }),
    [`/home-projects/${HP}/approvals`]: ok({ data: [] }),
    [`/home-projects/${HP}/requirements`]: ok({ plan_id: null, version: null, rows: [] }),
    [`/home-projects/${HP}/brain`]: brain,
  });
}

const flush = async (n = 20) => {
  await act(async () => {
    for (let i = 0; i < n; i += 1) await new Promise((r) => setTimeout(r, 0));
  });
};
const press = async (el: Parameters<typeof fireEvent.press>[0]) => {
  await act(async () => {
    fireEvent.press(el);
    await Promise.resolve();
  });
};

/** The Brain opens once the More sheet has finished closing (iOS cannot stack the two Modals). */
const afterMoreCloses = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, SHEET_CLOSE_MS + 50)));

async function openBrain() {
  show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
  await flush();
  await press(screen.getByRole('tab', { name: 'More' }));
  await press(screen.getByTestId('mode-more-brain'));
  await afterMoreCloses();
  await flush();
}

describe('Project Brain sheet (027)', () => {
  jest.setTimeout(180_000);
  beforeEach(() => {
    mockPush.mockReset();
    mockCalls.length = 0;
  });

  it('reads GET /home-projects/:id/brain and shows each section with its count and evidence', async () => {
    serve(ok(fullBrain));
    await openBrain();
    expect(mockCalls).toContain(`/home-projects/${HP}/brain`);
    expect(screen.getByTestId('brain-sheet')).toBeTruthy();
    // "Needs a person" opens first: the conflict, with its label and evidence.
    expect(screen.getByText('Conflict')).toBeTruthy();
    expect(screen.getByText('Parking for 2 cars')).toBeTruthy();
    expect(screen.getByTestId('brain-section-attention')).toBeTruthy();
    for (const id of ['asked', 'decisions', 'approvals', 'finishes', 'constraints', 'rooms'])
      expect(screen.getByTestId(`brain-section-${id}`)).toBeTruthy();
    // Rooms: the calculated area and the size confidence.
    await press(screen.getByTestId('brain-toggle-rooms'));
    expect(screen.getByText('Calculated. Estimated size')).toBeTruthy();
    // Decisions: who confirmed, on which plan version.
    await press(screen.getByTestId('brain-toggle-decisions'));
    // In the sheet: the page behind it shows the latest decisions too (023).
    expect(
      within(screen.getByTestId('brain-section-decisions')).getByText(
        /Confirmed by Priya on plan version 6/,
      ),
    ).toBeTruthy();
    // Approvals use the hub's own words.
    await press(screen.getByTestId('brain-toggle-approvals'));
    expect(screen.getByText('Plan, version 6. Approved')).toBeTruthy();
    // The footer names what was read and the plan version.
    expect(screen.getByTestId('brain-read-from').props.children).toBe(
      'Read from: brief, requirements, decisions, approvals, plan version 7, rooms, finishes. Updated 2:05 pm.',
    );
  });

  it('a project with nothing yet shows a real empty state, not a crash', async () => {
    serve(ok(emptyBrain));
    await openBrain();
    expect(screen.getByTestId('brain-empty')).toBeTruthy();
    expect(screen.queryByTestId('brain-section-attention')).toBeNull();
    expect(screen.getByTestId('brain-read-from')).toBeTruthy();
  });

  it('Resolve on a requirement opens the Brief; on a room, the plan', async () => {
    serve(ok(fullBrain));
    await openBrain();
    await press(screen.getByTestId('brain-resolve-room:r2'));
    expect(mockPush).toHaveBeenCalledWith(`/plans/${PLAN}`);
    await press(screen.getByRole('tab', { name: 'More' }));
    await press(screen.getByTestId('mode-more-brain'));
    await afterMoreCloses();
    await flush();
    await press(screen.getByTestId('brain-resolve-requirement:parking_cars'));
    await flush();
    expect(screen.queryByTestId('brain-sheet')).toBeNull();
    expect(screen.getByTestId('mode-body-brief')).toBeTruthy();
  });

  it('Refresh reads again; a failed read offers Try again', async () => {
    let fail = true;
    serve(() =>
      fail
        ? {
            status: 500,
            body: {
              error: { code: 'INTERNAL_ERROR', message: 'x', details: {}, request_id: 'r' },
            },
          }
        : { status: 200, body: emptyBrain },
    );
    await openBrain();
    expect(screen.getByText('The Project Brain could not load. Try again.')).toBeTruthy();
    fail = false;
    await press(screen.getByText('Try again'));
    await flush();
    expect(screen.getByTestId('brain-empty')).toBeTruthy();
    const before = mockCalls.filter((p) => p.endsWith('/brain')).length;
    await press(screen.getByTestId('brain-refresh'));
    await flush();
    expect(mockCalls.filter((p) => p.endsWith('/brain')).length).toBe(before + 1);
  });
});

describe('Hindi (P3.1, screen 115): Project Brain', () => {
  jest.setTimeout(180_000);
  beforeEach(() => {
    mockCalls.length = 0;
  });
  afterEach(() => resetLocale());

  it('labels, evidence and the confirmed line read in Hindi order; server text stays as written', async () => {
    serve(ok(fullBrain));
    await openBrain();
    // Switched while the sheet is open: the mounted sheet re-renders in Hindi.
    await act(async () => {
      await setLocaleOverride('hi');
    });
    expect(screen.getByText('टकराव')).toBeTruthy();
    expect(screen.getByText('Parking for 2 cars')).toBeTruthy();
    await press(screen.getByTestId('brain-toggle-rooms'));
    expect(screen.getByText('गणना से। अनुमानित नाप')).toBeTruthy();
    await press(screen.getByTestId('brain-toggle-decisions'));
    // In the sheet: the page behind it shows the latest decisions too (023).
    expect(
      within(screen.getByTestId('brain-section-decisions')).getByText(
        /Priya ने नक्शे के संस्करण 6 पर पुष्टि की/,
      ),
    ).toBeTruthy();
    expect(screen.getByTestId('brain-read-from').props.children).toBe(
      'इनसे पढ़ा गया: ज़रूरतें, माँगें, फ़ैसले, मंज़ूरियाँ, नक्शे का संस्करण 7, कमरे, फ़िनिश। 2:05 pm को अपडेट हुआ।',
    );
  });
});
