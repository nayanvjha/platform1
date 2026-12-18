import { act, fireEvent, screen } from '@testing-library/react-native';
import type { AppFeatures, FeatureFlagId, PlanScene } from '@tatva/contracts';
import { applyPlanCommand, calibrationFromReference } from '@tatva/design';
import type * as ReactModule from 'react';
import type * as ApiModule from '@/lib/api';
import type * as LinksModule from '@/lib/links';
import { refreshFeatures, resetFeatures } from '@/lib/features';
import { homeDetail, homePlan, PLAN_ID, PROJECT_ID } from '@/lib/plan-test-fixtures';
import { forgetPlans } from '@/lib/plans';
import { show } from '@/lib/testing/fixtures';
import { PLAN_APP } from './copy';
import { PlanViewerScreen } from './PlanScreens';
import { PROJECT_PLAN_COPY, ProjectPlanPanel } from './ProjectPlanChip';

/**
 * PS-06 (FR-6, section 13 and 15): on the phone, an uploaded plan shows its project chip (back to
 * the hub, which keeps its place), whether its sizes are measured, read-only versions, Share and
 * "Open on a computer" with a copied link, and the kept copy's line offline. With the switch off
 * the viewer is unchanged ("View only on the phone").
 */
type Opts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, opts?: Opts) => mockRequest(path, opts) } };
});
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), useScreenView: () => undefined }));
const mockDismissTo = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof ReactModule>('react');
  return {
    router: {
      push: jest.fn(),
      replace: jest.fn(),
      back: jest.fn(),
      canGoBack: () => true,
      dismissTo: (...a: unknown[]) => mockDismissTo(...a),
    },
    useLocalSearchParams: () => ({}),
    useSegments: () => ['plans'],
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});
const mockCopy = jest.fn((_text: string) => Promise.resolve(true));
jest.mock('expo-clipboard', () => ({ setStringAsync: (t: string) => mockCopy(t) }));
jest.mock('@/lib/links', () => ({
  ...jest.requireActual<typeof LinksModule>('@/lib/links'),
  websiteUrl: (path: string) => `https://app.example.test${path}`,
}));

const uploadedScene = (): PlanScene =>
  applyPlanCommand(
    { ...homePlan(), origin: { kind: 'uploaded', variant: null, seed: null, edited: false } },
    {
      type: 'set_underlay',
      underlay: {
        file_name: 'TEST-plan.png',
        width_px: 1_000,
        height_px: 800,
        mm_per_px: 10,
        calibrated: false,
        opacity: 0.6,
      },
    },
  );
const calibratedScene = (): PlanScene => {
  const r = calibrationFromReference({
    mmPerPx: 10,
    a: { x: 0, y: 0 },
    b: { x: 4_000, y: 0 },
    realLengthMm: 3_000,
  });
  if (!r.ok) throw new Error('calibration');
  return applyPlanCommand(uploadedScene(), { type: 'calibrate_underlay', factor: r.factor });
};
const VERSIONS = {
  items: [
    {
      version: 1,
      kind: 'import',
      note: 'Uploaded plan',
      status: 'user_edited',
      errors: 0,
      warnings: 0,
      author: { id: '00000000-0000-4000-8000-0000000c0001', label: 'You' },
      created_at: '2026-12-18T10:00:00.000Z',
      restored_from: null,
      label: null,
    },
  ],
  next_cursor: null,
};

const flags = (on: FeatureFlagId[]): AppFeatures => ({
  flags: Object.fromEntries(on.map((id) => [id, { state: 'on', missing: [] }])),
});
function serve(scene: PlanScene, features: FeatureFlagId[]) {
  mockRequest.mockImplementation((path: string) => {
    if (path === '/app/features') return Promise.resolve(flags(features));
    if (path === `/plans/${PLAN_ID}`) return Promise.resolve(homeDetail(scene));
    if (path === `/plans/${PLAN_ID}/room-links`) return Promise.resolve({ items: [] });
    if (path.startsWith(`/plans/${PLAN_ID}/versions`)) return Promise.resolve(VERSIONS);
    return new Promise(() => undefined);
  });
}
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
};

beforeEach(() => {
  mockRequest.mockReset();
  mockDismissTo.mockReset();
  mockCopy.mockClear();
  resetFeatures();
  forgetPlans();
});

describe('PS-06 project plan panel', () => {
  it('the chip opens the project hub by dismissing to it, so the hub keeps its place', () => {
    serve(uploadedScene(), []);
    show(
      <ProjectPlanPanel
        detail={homeDetail(uploadedScene())}
        project={{ id: PROJECT_ID, name: 'Flat 4B' }}
        offline={false}
      />,
    );
    fireEvent.press(screen.getByLabelText(PROJECT_PLAN_COPY.chip('Flat 4B')));
    expect(mockDismissTo).toHaveBeenCalledWith({
      pathname: '/plans/project/[id]',
      params: { id: PROJECT_ID, name: 'Flat 4B' },
    });
  });

  it('not scaled says so; a typed length says the sizes are from it', () => {
    serve(uploadedScene(), []);
    const first = show(
      <ProjectPlanPanel detail={homeDetail(uploadedScene())} project={null} offline={false} />,
    );
    expect(screen.getByText(PROJECT_PLAN_COPY.notScaled)).toBeTruthy();
    first.unmount();
    show(
      <ProjectPlanPanel detail={homeDetail(calibratedScene())} project={null} offline={false} />,
    );
    expect(screen.getByText(PROJECT_PLAN_COPY.scaled)).toBeTruthy();
  });

  it('"Open on a computer" copies the plan\'s web address and says so', async () => {
    serve(uploadedScene(), []);
    show(<ProjectPlanPanel detail={homeDetail(uploadedScene())} project={null} offline={false} />);
    fireEvent.press(screen.getByText(PROJECT_PLAN_COPY.openOnComputer));
    await flush();
    expect(mockCopy).toHaveBeenCalledWith(`https://app.example.test/studio/plan?plan=${PLAN_ID}`);
    expect(screen.getByText(PROJECT_PLAN_COPY.copied)).toBeTruthy();
  });

  it('versions are a read-only list with the author and date', async () => {
    serve(uploadedScene(), []);
    show(<ProjectPlanPanel detail={homeDetail(uploadedScene())} project={null} offline={false} />);
    fireEvent.press(screen.getByText(PROJECT_PLAN_COPY.versions));
    await flush();
    expect(screen.getByTestId('project-plan-version-list')).toBeTruthy();
    expect(screen.getByText(PROJECT_PLAN_COPY.versionRow(1))).toBeTruthy();
    expect(screen.getByText(/^You, /)).toBeTruthy();
  });

  it('offline: the kept copy line shows and versions wait for the connection', () => {
    serve(uploadedScene(), []);
    show(<ProjectPlanPanel detail={homeDetail(uploadedScene())} project={null} offline />);
    expect(screen.getByText(PROJECT_PLAN_COPY.offline)).toBeTruthy();
    fireEvent.press(screen.getByText(PROJECT_PLAN_COPY.versions));
    expect(mockRequest).not.toHaveBeenCalledWith(
      expect.stringContaining('/versions'),
      expect.anything(),
    );
  });
});

describe('PS-06 in the phone viewer', () => {
  it('switch on: an uploaded plan shows the panel and "Upload and scale are done on a computer"', async () => {
    serve(uploadedScene(), ['plan_app_viewer', 'mvx_plan_upload_in_project']);
    await act(async () => {
      await refreshFeatures();
    });
    show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    expect(screen.getByTestId('project-plan-panel')).toBeTruthy();
    expect(screen.getByText(new RegExp(`${PROJECT_PLAN_COPY.uploadedViewOnly}\\.$`))).toBeTruthy();
  });

  it('switch off: the viewer is unchanged', async () => {
    serve(uploadedScene(), ['plan_app_viewer']);
    await act(async () => {
      await refreshFeatures();
    });
    show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    expect(screen.queryByTestId('project-plan-panel')).toBeNull();
    expect(screen.getByText(new RegExp(`${PLAN_APP.viewOnly}\\.$`))).toBeTruthy();
  });
});
