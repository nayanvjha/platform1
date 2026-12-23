import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SITE_CORRECTION_OWNER_WARNING } from '@tatva/contracts';
import { SITE_CORRECTION_COPY as C, SiteCorrectionsBanner } from './SiteCorrectionsBanner';

/** PS-03 AC-8 (FR-7): the owner reads the warning before every apply. TEST FIXTURES only. */
const mockApply = jest.fn<Promise<unknown>, [string, string, string[]]>(() => Promise.resolve({}));
const mockPreview = jest.fn();
jest.mock('@/lib/site-visit', () => ({
  visitWithCorrections: (v: unknown[]) => v[0] ?? null,
  siteCorrectionsApi: {
    visits: () => Promise.resolve({ items: [{ id: 'visit' }] }),
    preview: () => Promise.resolve(mockPreview()),
    apply: (plan: string, visit: string, ids: string[]) => mockApply(plan, visit, ids),
  },
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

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
const show = async (over: object = {}) => {
  mockPreview.mockReturnValue({
    visit_id: 'visit',
    stale: false,
    can_apply: true,
    proposals: [proposal('a', 'apply_side_move'), proposal('b', 'apply_side_move')],
    ...over,
  });
  render(<SiteCorrectionsBanner planId="plan" paused={false} onApplied={jest.fn()} />);
  await settle();
  fireEvent.press(screen.getByTestId('site-corrections-toggle'));
};
beforeEach(() => mockApply.mockClear());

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
  expect(screen.getAllByText(C.redraw)).toHaveLength(2);
});
