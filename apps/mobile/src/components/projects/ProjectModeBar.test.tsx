import { fireEvent, screen } from '@testing-library/react-native';
import type { HomeProjectJob } from '@tatva/contracts';
import { router } from 'expo-router';
import {
  forgetJobHeaders,
  jobHeader,
  rememberJobHeader,
} from '@/components/project-record/job-header-cache';
import { wrap } from '@/components/project-record/testing';
import type { ProjectMode, ProjectModeContext } from './project-modes';
import { ProjectModeBar } from './ProjectModeBar';

/**
 * 104 V1, the wiring. The project hub's execution shortcut pushes straight into a job tab, skipping
 * the job overview, so before this the tab opened on a bare bar with no title and no strip.
 *
 * This renders the bar and presses it. A test of `rememberPartialJobHeader` alone would pass even
 * if nothing ever called it, which is exactly how the R-06 wipe shipped untested.
 */

jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn() } }));

const JOB = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-0000000000ff';

const job = (over: Partial<HomeProjectJob> = {}): HomeProjectJob => ({
  id: JOB,
  title: 'Kitchen and living room',
  status: 'active',
  professional_name: 'Meera Nair',
  accepted_estimate_version: 1,
  updated_at: '2026-12-14T05:00:00Z',
  ...over,
});

const ctx = (over: Partial<ProjectModeContext> = {}): ProjectModeContext => ({
  projectId: '00000000-0000-4000-8000-00000000000a',
  planIds: [],
  jobs: [job()],
  boardIds: [],
  spine: false,
  ...over,
});

/** One mode in the bar that routes into a job tab, so the test does not depend on placement. */
const toJobTab = (href: string): readonly ProjectMode[] => [
  {
    key: 'execution',
    label: 'Execution',
    sub: () => 'Milestones and snags',
    icon: 'checklist',
    placement: 'bar',
    target: () => ({ kind: 'route', href }),
  },
];

const press = () => fireEvent.press(screen.getByLabelText('Execution'));

beforeEach(() => {
  forgetJobHeaders();
  jest.clearAllMocks();
});

describe('the hub shortcut into a job tab (104 V1)', () => {
  it('writes a partial header before pushing, so the tab is not bare', () => {
    wrap(
      <ProjectModeBar
        ctx={ctx()}
        active={null}
        onInline={jest.fn()}
        modes={toJobTab(`/record/${JOB}/milestones`)}
      />,
    );
    press();

    expect(router.push).toHaveBeenCalledWith(`/record/${JOB}/milestones`);
    const h = jobHeader(JOB);
    expect(h?.title).toBe('Kitchen and living room');
    expect(h?.counterpart).toBe('Meera Nair');
    // No count is known here, and none is invented: the strip draws no badge until the read lands.
    expect(h?.waiting).toBeUndefined();
  });

  it('does not downgrade a header a real read already wrote', () => {
    rememberJobHeader(
      {
        id: JOB,
        title: 'Kitchen and living room',
        my_side: 'homeowner',
        home_project_name: 'Rao residence',
        needs_me: [],
        waiting_count: 2,
      } as unknown as Parameters<typeof rememberJobHeader>[0],
      'Meera Nair',
    );
    wrap(
      <ProjectModeBar
        ctx={ctx()}
        active={null}
        onInline={jest.fn()}
        modes={toJobTab(`/record/${JOB}/milestones`)}
      />,
    );
    press();

    expect(jobHeader(JOB)?.waiting).toBe(2);
    expect(jobHeader(JOB)?.homeProject).toBe('Rao residence');
  });

  it('writes nothing when the route is not a job the hub holds', () => {
    wrap(
      <ProjectModeBar
        ctx={ctx()}
        active={null}
        onInline={jest.fn()}
        modes={toJobTab(`/record/${OTHER}/milestones`)}
      />,
    );
    press();

    expect(router.push).toHaveBeenCalledWith(`/record/${OTHER}/milestones`);
    expect(jobHeader(OTHER)).toBeNull();
  });

  it('writes nothing for a route that is not a job tab at all', () => {
    wrap(
      <ProjectModeBar
        ctx={ctx()}
        active={null}
        onInline={jest.fn()}
        modes={toJobTab('/plans/abc')}
      />,
    );
    press();

    expect(router.push).toHaveBeenCalledWith('/plans/abc');
    expect(jobHeader(JOB)).toBeNull();
  });
});
