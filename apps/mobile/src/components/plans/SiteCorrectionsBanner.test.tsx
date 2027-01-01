import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SITE_CORRECTION_OWNER_WARNING } from '@tatva/contracts';
import { homePlan } from '@/lib/plan-test-fixtures';
import type * as SiteVisitModule from '@/lib/site-visit';
import { SITE_CORRECTION_COPY as C, SiteCorrectionsBanner } from './SiteCorrectionsBanner';

/** PS-03 AC-8 (FR-7): the owner reads the warning before every apply. TEST FIXTURES only. */
const mockApply = jest.fn<Promise<unknown>, [string, string, string[]]>(() => Promise.resolve({}));
const mockPreview = jest.fn();
const difference = (over: object = {}) => ({
  wall_id: 'w1',
  drawn_mm: 4000,
  measured_mm: 3960,
  within_tolerance: false,
  basis: 'inside_face',
  ...over,
});
const submitted = (differences: unknown[]) => ({
  id: 'visit',
  status: 'submitted',
  submitted_at: '2026-12-20T00:00:00.000Z',
  tolerance_mm: 20,
  differences,
});
let mockVisits: unknown[] = [];
jest.mock('expo-file-system', () => ({ File: class {}, Paths: { document: '' } }));
jest.mock('@/lib/site-visit', () => ({
  ...jest.requireActual<typeof SiteVisitModule>('@/lib/site-visit'),
  siteCorrectionsApi: {
    visits: () => Promise.resolve({ items: mockVisits }),
    preview: () => Promise.resolve(mockPreview()),
    apply: (plan: string, visit: string, ids: string[]) => mockApply(plan, visit, ids),
  },
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
const mockToast = jest.fn();
jest.mock('@/components/Overlays', () => ({ useToast: () => mockToast }));

const proposal = (id: string, outcome: string) => ({
  id,
  room_name: 'Bedroom',
  measured_inside_mm: 3870,
  drawn_inside_mm: 3770,
  outcome,
  words: `Change ${id}`,
  reason: 'TEST',
});
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const plan = homePlan('user');
const banner = (
  <SiteCorrectionsBanner planId="plan" scene={plan} paused={false} onApplied={jest.fn()} />
);
const show = async (over: object = {}) => {
  mockPreview.mockReturnValue({
    visit_id: 'visit',
    stale: false,
    can_apply: true,
    proposals: [proposal('a', 'apply_side_move'), proposal('b', 'apply_side_move')],
    ...over,
  });
  render(banner);
  await settle();
  fireEvent.press(screen.getByTestId('site-corrections-toggle'));
};
beforeEach(() => {
  mockApply.mockClear();
  mockToast.mockClear();
  mockVisits = [submitted([difference()])];
});

it('shows the warning first for each correction, and applies only after it', async () => {
  await show();
  for (const [i, id] of ['a', 'b'].entries()) {
    expect(screen.queryByText(SITE_CORRECTION_OWNER_WARNING)).toBeNull();
    fireEvent.press(screen.getAllByTestId('site-correction-apply')[i]!);
    expect(mockApply).toHaveBeenCalledTimes(i);
    expect(screen.getByText(SITE_CORRECTION_OWNER_WARNING)).toBeTruthy();
    fireEvent.press(screen.getByTestId('site-correction-confirm'));
    await settle();
    expect(mockApply).toHaveBeenLastCalledWith('plan', 'visit', [id]);
    expect(mockToast).toHaveBeenLastCalledWith(C.applied);
  }
});

it('offers no apply to another person, for a plan that moved on, or where a redraw is needed', async () => {
  await show({ can_apply: false });
  expect(screen.queryByTestId('site-correction-apply')).toBeNull();
  expect(screen.getAllByText(C.ownerOnly)).toHaveLength(2);
  screen.unmount();
  await show({ stale: true });
  expect(screen.queryByTestId('site-correction-apply')).toBeNull();
  screen.unmount();
  await show({ proposals: [proposal('c', 'needs_redraw'), proposal('d', 'ambiguous')] });
  expect(screen.queryByTestId('site-correction-apply')).toBeNull();
  // Only the wall that needs it: a wall to measure again is not one to redraw.
  expect(screen.getAllByText(C.redraw)).toHaveLength(1);
});

it('says one move that settles two walls once, and applies it once', async () => {
  const move = { side: 'east', delta_mm: 120 };
  const same = (id: string) => ({ ...proposal(id, 'apply_side_move'), room_id: 'r1', move });
  await show({ proposals: [same('a'), same('b')] });
  expect(screen.getByText(C.ready(1))).toBeTruthy();
  expect(screen.getAllByTestId('site-correction-apply')).toHaveLength(1);
  expect(screen.getByText(new RegExp(C.sameMove(2)))).toBeTruthy();
});

it('does not say corrections are ready when none can be applied', async () => {
  await show({ proposals: [proposal('d', 'ambiguous')] });
  expect(screen.queryByText(C.ready(1))).toBeNull();
  expect(screen.getByText(C.older(1))).toBeTruthy();
  expect(screen.getByText(C.hideReadings)).toBeTruthy();
  expect(screen.queryByText(C.hide)).toBeNull();
});

it('shows a loading row while the corrections of a visit are worked out', async () => {
  let answer: (v: unknown) => void = () => undefined;
  mockPreview.mockReturnValue(new Promise((r) => (answer = r)));
  render(banner);
  await settle();
  expect(screen.getByLabelText(C.loading)).toBeTruthy();
  await act(async () => {
    answer({
      visit_id: 'visit',
      stale: false,
      can_apply: true,
      proposals: [proposal('a', 'apply_side_move')],
    });
    await Promise.resolve();
  });
  expect(screen.queryByLabelText(C.loading)).toBeNull();
  expect(screen.getByText(C.ready(1))).toBeTruthy();
});

it('says no corrections are needed after a visit that matched, and nothing where nobody measured', async () => {
  mockVisits = [submitted([difference({ within_tolerance: true })])];
  render(banner);
  await settle();
  expect(screen.getByText(C.none)).toBeTruthy();
  screen.unmount();
  mockVisits = [];
  render(banner);
  await settle();
  expect(screen.queryByText(C.none)).toBeNull();
  expect(screen.queryByLabelText(C.loading)).toBeNull();
});

it('labels a reading an older app took centre to centre, and never says none are needed', async () => {
  mockVisits = [
    submitted([difference({ wall_id: plan.walls[0]!.id, basis: 'centre_line_legacy' })]),
  ];
  await show({ proposals: [] });
  expect(screen.queryByText(C.none)).toBeNull();
  expect(screen.getByText(C.older(1))).toBeTruthy();
  expect(
    screen.getByText(
      /^The wall of .*: 40 mm shorter than the plan, centre to centre \(older app\)/,
    ),
  ).toBeTruthy();
});

it('offline, says corrections wait and offers nothing to press', async () => {
  await show();
  screen.rerender(
    <SiteCorrectionsBanner planId="plan" scene={plan} paused onApplied={jest.fn()} />,
  );
  expect(screen.getByText(C.ready(2))).toBeTruthy();
  expect(screen.getByText(C.offline)).toBeTruthy();
  expect(screen.queryAllByRole('button')).toHaveLength(0);
});
