// @vitest-environment jsdom
import { BENCHMARK_HOME, wallWords } from '@tatva/design';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { memberFetch } from '@/lib/member-api';
import { SitePanel } from './SitePanel';

/** PS-03 FR-2 on the web: how each reading was taken is in words. Lengths are TEST FIXTURES. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('@/lib/member-api', () => ({ memberFetch: vi.fn() }));
const fetcher = vi.mocked(memberFetch);
afterEach(() => {
  document.body.innerHTML = '';
});

const WALL = BENCHMARK_HOME.walls.find((w) => wallWords(BENCHMARK_HOME, w.id) !== 'A wall')!;

it('labels an older reading centre to centre, and asks the server for it', async () => {
  const difference = (wall_id: string, basis?: string) => ({
    wall_id,
    level_id: 'l1',
    drawn_mm: 4000,
    measured_mm: 3960,
    difference_mm: -40,
    within_tolerance: false,
    photos: 1,
    ...(basis ? { basis } : {}),
  });
  fetcher.mockResolvedValue({
    ok: true,
    status: 200,
    data: {
      items: [
        {
          id: 'v1',
          status: 'submitted',
          visitor_name: 'Test Visitor',
          measured_count: 3,
          wall_count: 4,
          differences: [
            difference('w1', 'centre_line_legacy'),
            difference('w2', 'inside_face'),
            difference(WALL.id),
          ],
        },
      ],
    },
  } as never);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <SitePanel
        plan={BENCHMARK_HOME}
        planId="p1"
        currentVersion={2}
        reviews={[]}
        onShowOnPlan={vi.fn()}
      />,
    );
    await Promise.resolve();
  });
  const rows = [...host.querySelectorAll('tbody tr')].map((r) => r.textContent);
  expect(rows[0]).toContain('centre to centre (older app)');
  expect(rows[1]).toContain('inside face to inside face');
  expect(rows[2]).not.toMatch(/face|centre/);
  expect(fetcher.mock.calls[0]![2]).toEqual({
    headers: { 'x-tatva-client-features': 'site_basis' },
  });
  // A wall is named by the rooms it bounds, never by its id.
  expect(rows[0]).toMatch(/^The wall of Living room/);
  expect(rows[2]).toMatch(/^The wall of /);
  expect(rows[2]).not.toContain(WALL.id);
  act(() => root.unmount());
});
