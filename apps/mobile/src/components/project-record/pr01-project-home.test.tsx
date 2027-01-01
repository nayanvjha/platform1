import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { BackHandler } from 'react-native';
import { QUOTE_WORDS, type EstimateSummary, type Project } from '@tatva/contracts';
import { router } from 'expo-router';
import type * as ReactModule from 'react';
import type * as ApiModule from '@/lib/api';
import { ApiError } from '@/lib/api';
import { inr } from '@/lib/project-record';
import { DESIGN, BOARD, LATER, NINTH, PID, estimate, project, summaryOf } from './fixtures';
import { forgetJobHeaders, jobHeader } from './job-header-cache';
import { ProjectHomeScreen } from './ProjectHomeScreen';
import { flush, wrap } from './testing';

/** PR1.3 PR-01 Project home: every frame on the sheet, both seats. The API is mocked by path. */

type Opts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, opts?: Opts) => mockRequest(path, opts) } };
});
jest.mock('expo-router', () => ({
  useFocusEffect: (cb: () => void | (() => void)) =>
    jest.requireActual<typeof ReactModule>('react').useEffect(cb, [cb]),
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
}));

let mockWords = false;
let mockJobStart = false;
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<Record<string, unknown>>('@/lib/features'),
  useFeatures: () => ({
    ...(mockWords ? { mvx_project_words: { state: 'on', missing: [] } } : {}),
    ...(mockJobStart ? { mvx_job_start: { state: 'on', missing: [] } } : {}),
  }),
}));
const HOME_ID = '00000000-0000-4000-8000-0000000000aa';
let current: Project;
let versions: EstimateSummary[];
function serve(p: Project, list: EstimateSummary[] = [summaryOf(estimate())]) {
  current = p;
  versions = list;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockWords = false;
  mockJobStart = false;
  serve(project());
  mockRequest.mockImplementation((path, opts) => {
    if (path === `/projects/${PID}` && !opts?.method) return Promise.resolve(current);
    if (path === `/projects/${PID}/estimates`) return Promise.resolve({ data: versions });
    if (path === `/resolve/project/${PID}`)
      return Promise.resolve({ kind: 'job', id: PID, project_id: HOME_ID, href_hint: null });
    if (path === '/design/projects')
      return Promise.resolve({
        items: [{ id: DESIGN, title: 'Living room', version: 3 }],
      });
    if (path.startsWith('/shared-boards/')) return Promise.resolve({ name: 'Warm wood kitchen' });
    if (path === `/projects/${PID}/cancel`)
      return Promise.resolve({ ...current, status: 'cancelled', cancelled_at: NINTH });
    if (path === `/projects/${PID}/design`)
      return Promise.resolve({ ...current, design: { design_project_id: DESIGN, version: 3 } });
    if (path === `/projects/${PID}/nudge`) return Promise.resolve(undefined);
    return Promise.reject(new Error(`unexpected ${path}`));
  });
});

const show = async () => {
  wrap(<ProjectHomeScreen id={PID} />);
  await flush();
};

describe('the agreed version of a quote with a fee (fault 20)', () => {
  const sent = { ...summaryOf(estimate()), fee_options: 2 };
  it('shows what was agreed, the fee included, and never that a fee is still to come', async () => {
    const accepted: EstimateSummary = { ...sent, status: 'accepted', decided_at: LATER };
    serve(
      project({
        status: 'active',
        accepted_estimate_version: accepted.version,
        accepted_at: LATER,
        accepted_total_paise: accepted.total_paise + 500_000,
        current_estimate: accepted,
      }),
      [accepted],
    );
    wrap(<ProjectHomeScreen id={PID} />);
    await flush();
    expect(screen.getAllByText(inr(accepted.total_paise + 500_000)).length).toBeGreaterThan(0);
    expect(screen.queryByText(new RegExp(QUOTE_WORDS.plusFee))).toBeNull();
  });
});

describe('PR-01 project home (homeowner)', () => {
  it('P2.17: the Approvals row opens the approvals inbox', async () => {
    await show();
    fireEvent.press(screen.getByTestId('approvals-row'));
    expect(router.push).toHaveBeenCalledWith('/approvals');
  });

  it('P2.4: the Activity row opens the job activity feed', async () => {
    await show();
    fireEvent.press(screen.getByTestId('activity-row'));
    expect(router.push).toHaveBeenCalledWith(`/record/${PID}/activity`);
  });

  it('Proposed: pill, the Needs you strip opening the quote, tabs Quote and Files only', async () => {
    await show();
    expect(screen.getByText('Kitchen and living room')).toBeTruthy();
    expect(screen.getByText('With Ankit Mehra')).toBeTruthy();
    expect(screen.getAllByText('Quote to review').length).toBeGreaterThan(0);
    expect(screen.getByText('Proposed 6 Nov')).toBeTruthy();
    expect(screen.getByText('Version 1 from Ankit, sent 6 Nov.')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Quote' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Files' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Milestones' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Issues' })).toBeNull();
    expect(screen.getByText('Sent 6 Nov. 6 lines')).toBeTruthy();
    expect(screen.getByText('Link one of your designs')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Review quote' }));
    expect(router.push).toHaveBeenCalledWith(`/record/${PID}/estimate/1`);
  });

  it('Active: agreed caption, the linked design and the shared board', async () => {
    const e = estimate({ status: 'accepted', decided_at: LATER });
    serve(
      project({
        status: 'active',
        needs_me: [],
        accepted_estimate_version: 1,
        accepted_at: LATER,
        current_estimate: summaryOf(e),
        design: { design_project_id: DESIGN, version: 3 },
        board_id: BOARD,
      }),
      [summaryOf(e)],
    );
    await show();
    expect(screen.getByText('Active')).toBeTruthy();
    expect(screen.getByText('Agreed 7 Nov')).toBeTruthy();
    expect(screen.getByText('Agreed amount. Accepted by you on 7 Nov')).toBeTruthy();
    expect(screen.getByText('Design: Living room, version 3')).toBeTruthy();
    expect(screen.getByText('Board: Warm wood kitchen')).toBeTruthy();
    expect(screen.queryByTestId('needs-you')).toBeNull();
  });

  it('Active: a submitted milestone waits for the homeowner, and opens', async () => {
    const e = estimate({ status: 'accepted', decided_at: LATER });
    serve(
      project({
        status: 'active',
        needs_me: [],
        accepted_estimate_version: 1,
        accepted_at: LATER,
        current_estimate: summaryOf(e),
      }),
      [summaryOf(e)],
    );
    const base = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path, opts) =>
      path === `/projects/${PID}/milestones`
        ? Promise.resolve({
            data: [
              { id: 'm1', title: 'Walls marked', status: 'confirmed' },
              { id: 'm2', title: 'Frame fixed', status: 'submitted' },
            ],
          })
        : base(path, opts),
    );
    await show();
    expect(screen.getByText('A milestone to confirm')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'See the milestone' }));
    expect(router.push).toHaveBeenCalledWith(`/record/${PID}/milestones/m2`);
  });

  it('a change with a fee to choose never calls the work alone the new total (fault 33)', async () => {
    const v1 = estimate({ status: 'accepted', decided_at: LATER });
    const v2 = estimate({ version: 2, sent_at: NINTH, total_paise: 925_000 });
    serve(
      project({
        status: 'active',
        needs_me: ['review_change'],
        accepted_estimate_version: 1,
        accepted_total_paise: 1_425_000,
        accepted_at: LATER,
        current_estimate: summaryOf(v2),
      }),
      [summaryOf(v1), { ...summaryOf(v2), fee_options: 2 }],
    );
    await show();
    expect(
      screen.getByText(
        'The work is Rs 9,250, plus the fee option you choose. Nothing changes until you accept.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Rs 9,250 + fee')).toBeTruthy();
    expect(screen.getByText('Rs 14,250')).toBeTruthy();
    expect(screen.queryByText(/New total/)).toBeNull();
  });

  it('Change waiting: the warning strip, version 2 waiting and version 1 still the agreed amount', async () => {
    const v1 = estimate({ status: 'accepted', decided_at: LATER });
    const v2 = estimate({ version: 2, sent_at: NINTH, total_paise: 12_982_400 });
    serve(
      project({
        status: 'active',
        needs_me: ['review_change'],
        accepted_estimate_version: 1,
        accepted_at: LATER,
        current_estimate: summaryOf(v2),
      }),
      [summaryOf(v1), summaryOf(v2)],
    );
    await show();
    expect(screen.getByText('Ankit changed the quote')).toBeTruthy();
    expect(
      screen.getByText('New total Rs 1,29,824. Nothing changes until you accept.'),
    ).toBeTruthy();
    expect(screen.getByText('Sent 9 Nov. Waiting for you')).toBeTruthy();
    expect(screen.getByText('Agreed amount. Accepted 7 Nov')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'See the changes' }));
    expect(router.push).toHaveBeenCalledWith(`/record/${PID}/changes/2`);
  });

  it('Files, empty: photos arrive with milestones', async () => {
    await show();
    fireEvent.press(screen.getByRole('tab', { name: 'Files' }));
    expect(screen.getByText('No files yet')).toBeTruthy();
    expect(screen.getByText('Photos from site arrive here with milestones.')).toBeTruthy();
  });

  it('Cancel sheet: an active project needs a reason, then cancels with it', async () => {
    serve(
      project({ status: 'active', needs_me: [], accepted_estimate_version: 1, accepted_at: LATER }),
    );
    await show();
    fireEvent.press(screen.getByRole('button', { name: 'More options' }));
    fireEvent.press(screen.getByText('Cancel project'));
    expect(screen.getByText('Cancel this project?')).toBeTruthy();
    expect(
      screen.getByText('Ankit will be told. The project and its quotes stay in your records.'),
    ).toBeTruthy();
    fireEvent.press(screen.getByTestId('cancel-confirm'));
    await flush();
    expect(screen.getByText('Write at least 5 characters.')).toBeTruthy();
    expect(mockRequest).not.toHaveBeenCalledWith(`/projects/${PID}/cancel`, expect.anything());
    fireEvent.changeText(
      screen.getByTestId('cancel-reason'),
      'We have decided to wait until March',
    );
    fireEvent.press(screen.getByTestId('cancel-confirm'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/projects/${PID}/cancel`,
      expect.objectContaining({ body: { reason: 'We have decided to wait until March' } }),
    );
  });

  it('Cancelled: read only, the reason shown, no overflow', async () => {
    serve(
      project({
        status: 'cancelled',
        needs_me: [],
        cancelled_at: '2026-11-12T06:00:00.000Z',
        cancel_code: 'by_homeowner',
        cancel_reason: 'We have decided to wait until March.',
      }),
    );
    await show();
    expect(screen.getByText('Cancelled by you on 12 Nov')).toBeTruthy();
    expect(screen.getByText('Reason: We have decided to wait until March.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'More options' })).toBeNull();
  });

  it('Cancelled when the professional left: "Account closed"', async () => {
    serve(
      project({
        status: 'cancelled',
        needs_me: [],
        cancelled_at: NINTH,
        cancel_code: 'account_closed',
      }),
    );
    await show();
    expect(screen.getByText('Reason: Account closed')).toBeTruthy();
  });

  it('Not found: strangers and a switched-off feature both see "not available"', async () => {
    mockRequest.mockImplementation(() => Promise.reject(new ApiError('NOT_FOUND', 404, 'r')));
    await show();
    expect(screen.getByText('This project is not available')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Go to Messages' }));
    expect(router.replace).toHaveBeenCalledWith('/messages');
  });

  it('Failed (offline before anything loaded): try again', async () => {
    mockRequest.mockImplementation(() => Promise.reject(new Error('down')));
    await show();
    expect(screen.getByText('The project could not load')).toBeTruthy();
  });

  it('Link a design: the homeowner picks one of their designs', async () => {
    await show();
    fireEvent.press(screen.getByText('Link one of your designs'));
    const sheet = screen.getByTestId('design-sheet');
    fireEvent.press(within(sheet).getByText('Living room'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/projects/${PID}/design`,
      expect.objectContaining({ method: 'PUT', body: { design_project_id: DESIGN } }),
    );
  });

  it('A blocked pair: readable, with the banner and no actions', async () => {
    serve(project({ frozen: true, needs_me: [] }));
    await show();
    expect(screen.getByText('You can no longer make changes here')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'More options' })).toBeNull();
  });
});

describe('PR-01 project home (professional)', () => {
  it('a new project: "Write the quote" opens the editor', async () => {
    const d = estimate({ status: 'draft', sent_at: null, lines: [] });
    serve(
      project({
        my_side: 'professional',
        professional_name: null,
        needs_me: ['send_estimate'],
        current_estimate: summaryOf(d),
      }),
      [summaryOf(d)],
    );
    await show();
    expect(screen.getByText('For Priya Sharma')).toBeTruthy();
    expect(screen.getByText('Draft')).toBeTruthy();
    expect(screen.getAllByText('Write the quote').length).toBeGreaterThan(0);
    fireEvent.press(screen.getAllByRole('button', { name: 'Write quote' })[0]!);
    expect(router.push).toHaveBeenCalledWith(`/record/${PID}/edit`);
  });

  it('waiting for the client: the pill and a reminder', async () => {
    serve(project({ my_side: 'professional', needs_me: [] }));
    await show();
    expect(screen.getByText('Waiting for Priya')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Remind Priya' }));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(`/projects/${PID}/nudge`, expect.anything());
  });

  it('104 V1: fills the job header, so a tab opened from here is not bare', async () => {
    // The overview is the usual way into a job's tabs. Before this, only the tabs themselves wrote
    // the header, so arriving from the overview drew the plain tab word with no strip. DEV-10
    // described that wrongly twice because nothing tested it.
    forgetJobHeaders();
    expect(jobHeader(PID)).toBeNull();
    serve(project({ my_side: 'homeowner' }));
    await show();
    expect(jobHeader(PID)).toMatchObject({ title: 'Kitchen and living room' });
    expect(jobHeader(PID)?.counterpart.length).toBeGreaterThan(0);
  });

  it('104 D1: a sheet that returns a changed job refreshes the cached header', async () => {
    // adopt() in ProjectHomeScreen. Without it the cache keeps the job as it was before the sheet,
    // so the next tab opened draws a stale title and a stale waiting badge. The design sheet is
    // the case that isolates it: unlike cancel, it does not reload afterwards, so only adopt can
    // put the new project in the cache.
    forgetJobHeaders();
    const before = project({ my_side: 'homeowner', needs_me: ['review_estimate'] });
    const after: Project = {
      ...before,
      title: 'Kitchen only',
      needs_me: [],
      design: { design_project_id: DESIGN, version: 3 },
    };
    serve(before);
    mockRequest.mockImplementation((path, opts) => {
      if (path === `/projects/${PID}` && !opts?.method) return Promise.resolve(current);
      if (path === `/projects/${PID}/estimates`) return Promise.resolve({ data: versions });
      if (path === '/design/projects')
        return Promise.resolve({ items: [{ id: DESIGN, title: 'Living room', version: 3 }] });
      if (path.startsWith('/shared-boards/')) return Promise.resolve({ name: 'Warm wood kitchen' });
      if (path === `/projects/${PID}/design`) return Promise.resolve(after);
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    await show();
    expect(jobHeader(PID)).toMatchObject({ title: 'Kitchen and living room', waiting: 1 });

    fireEvent.press(screen.getByTestId('design-row'));
    fireEvent.press(within(screen.getByTestId('design-sheet')).getByText('Living room'));
    await flush();

    expect(jobHeader(PID)).toMatchObject({ title: 'Kitchen only', waiting: 0 });
  });
});

describe('UX-07: a Job is never taken for its Project', () => {
  it('says job in the activity row and in the cancel sheet', async () => {
    mockWords = true;
    await show();
    expect(screen.getByText('Everything that has happened on this job')).toBeTruthy();
    expect(screen.queryByText('Everything that has happened on this project')).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'More options' }));
    fireEvent.press(screen.getByText('Cancel job'));
    expect(screen.getByText('Cancel this job?')).toBeTruthy();
    expect(screen.queryByText('Cancel this project?')).toBeNull();
  });

  it('names the Project and the Job, and the Project opens', async () => {
    mockWords = true;
    serve({ ...project(), home_project_name: 'Rao residence' });
    await show();
    expect(screen.getByText('Job')).toBeTruthy();
    expect(screen.getByText('Job with Ankit Mehra')).toBeTruthy();
    expect(screen.queryByText('With Ankit Mehra')).toBeNull();
    fireEvent.press(screen.getByTestId('job-breadcrumb-project'));
    expect(router.push).toHaveBeenCalledWith(`/home-projects/${HOME_ID}`);
  });

  it('opened from an alert, Back goes to its Project, from the bar and from the phone', async () => {
    mockWords = true;
    serve({ ...project(), home_project_name: 'Rao residence' });
    const phoneBack = jest.spyOn(BackHandler, 'addEventListener');
    wrap(<ProjectHomeScreen id={PID} fromAlert />);
    await flush();
    fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(router.replace).toHaveBeenCalledWith(`/home-projects/${HOME_ID}`);
    expect(router.back).not.toHaveBeenCalled();
    jest.mocked(router.replace).mockClear();
    expect((phoneBack.mock.calls.at(-1)?.[1] as () => boolean)()).toBe(true);
    expect(router.replace).toHaveBeenCalledWith(`/home-projects/${HOME_ID}`);
    screen.unmount();
    phoneBack.mockClear();
    await show();
    expect(phoneBack).not.toHaveBeenCalled();
    fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(router.back).toHaveBeenCalled();
  });

  it('says when the Job is on no Project', async () => {
    mockWords = true;
    serve({ ...project(), home_project_name: null });
    await show();
    expect(screen.getByTestId('job-unlinked')).toBeTruthy();
    expect(screen.queryByTestId('job-breadcrumb-project')).toBeNull();
  });

  it('opens the linking step for the homeowner of a running job, and for nobody else', async () => {
    mockWords = true;
    mockJobStart = true;
    const running = {
      ...project(),
      status: 'active' as const,
      accepted_estimate_version: 1,
      home_project_name: null,
    };
    serve(running);
    await show();
    fireEvent.press(screen.getByTestId('job-link-project'));
    expect(screen.getByTestId('link-project')).toBeTruthy();
    screen.unmount();
    // Before a quote is accepted the server refuses the link, so it is not offered.
    serve({ ...running, status: 'proposed', accepted_estimate_version: null });
    await show();
    expect(screen.queryByTestId('job-link-project')).toBeNull();
    screen.unmount();
    serve({ ...running, my_side: 'professional' });
    await show();
    expect(screen.queryByTestId('job-link-project')).toBeNull();
  });

  it('tells the professional nothing about the Project', async () => {
    mockWords = true;
    serve({ ...project(), my_side: 'professional', home_project_name: null });
    await show();
    expect(screen.getByTestId('job-breadcrumb')).toBeTruthy();
    expect(screen.queryByTestId('job-unlinked')).toBeNull();
  });

  it('changes nothing while the switch is off', async () => {
    serve({ ...project(), home_project_name: 'Rao residence' });
    await show();
    expect(screen.queryByTestId('job-breadcrumb')).toBeNull();
    expect(screen.getByText('With Ankit Mehra')).toBeTruthy();
    expect(mockRequest).not.toHaveBeenCalledWith(`/resolve/project/${PID}`, undefined);
  });
});

describe('an open page follows what the other person does', () => {
  it('reads the job again when it has moved on, and not when nothing changed', async () => {
    jest.useFakeTimers();
    try {
      wrap(<ProjectHomeScreen id={PID} />);
      await act(() => jest.advanceTimersByTimeAsync(0));
      const lists = () =>
        mockRequest.mock.calls.filter(([path]) => path === `/projects/${PID}/estimates`);
      expect(lists()).toHaveLength(1);
      await act(() => jest.advanceTimersByTimeAsync(5_000));
      expect(lists()).toHaveLength(1);
      current = { ...current, title: 'Kitchen, second phase' };
      await act(() => jest.advanceTimersByTimeAsync(5_000));
      expect(lists()).toHaveLength(2);
      expect(screen.getAllByText('Kitchen, second phase').length).toBeGreaterThan(0);
    } finally {
      jest.useRealTimers();
    }
  });
});
