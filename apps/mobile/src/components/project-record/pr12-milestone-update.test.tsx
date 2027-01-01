import type * as ReactModule from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import type { MilestoneDetail, MilestoneOwner, Project } from '@tatva/contracts';
import { MILESTONE_CONFIRM_WORDING_VERSION, milestoneConfirmWording } from '@tatva/core';
import type * as ApiModule from '@/lib/api';
import { ApiError } from '@/lib/api';
import { estimate, LATER, M1, milestoneDetail, PID, project, summaryOf } from './fixtures';
import { MILESTONE } from './milestone-copy';
import { MilestoneDetailScreen } from './MilestoneDetailScreen';
import { ownerText } from './MilestoneOwnerSection';
import { flush, wrap } from './testing';

/**
 * W4.04 PR-04a Milestone (homeowner: photos, note, date history, Confirm sheet) and PR-12 Update
 * (professional: Start, Add photo, Submit, Move date, Remind), with the 409, 429 and 422 answers
 * written as plain lines. The API, the picker and the upload are mocked.
 */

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
const mockPick = jest.fn<Promise<unknown>, unknown[]>();
jest.mock('@/lib/room-photo', () => ({
  pickRoomPhoto: (...a: unknown[]) => mockPick(...a),
}));
const mockUpload = jest.fn<Promise<{ fileId: string }>, unknown[]>();
jest.mock('@/lib/upload', () => ({
  uploadFile: (...a: unknown[]) => mockUpload(...a),
  failureMessage: () => "We couldn't upload this photo. Try again.",
}));

const FILE = '00000000-0000-4000-8000-00000000f0f0';
const base = `/projects/${PID}/milestones/${M1}`;

let p: Project;
let m: MilestoneDetail;
let answer: (path: string, opts?: Opts) => Promise<unknown> | null;

const active = (over: Partial<Project> = {}) =>
  project({
    status: 'active',
    needs_me: [],
    accepted_estimate_version: 1,
    accepted_at: LATER,
    current_estimate: summaryOf(estimate({ status: 'accepted', decided_at: LATER })),
    ...over,
  });
const pro = () => active({ my_side: 'professional' });

beforeEach(() => {
  jest.clearAllMocks();
  p = active();
  m = milestoneDetail({
    status: 'submitted',
    due_date: '2027-01-03',
    slip: { moves: 1, days: 22 },
    note: 'Cabinets fixed and shutters aligned.',
    submitted_at: LATER,
    evidence_count: 2,
    date_changes: [
      {
        from_date: '2026-12-12',
        to_date: '2027-01-03',
        reason: 'Laminate delivery late by three weeks',
        created_at: LATER,
      },
    ],
    evidence: [
      {
        id: '00000000-0000-4000-8000-00000000e001',
        file_id: '00000000-0000-4000-8000-00000000e101',
        caption: 'Wall cabinets fixed',
        added_by: 'professional',
        thumb_path: '/files/x/thumb?sig=1',
        display_path: '/files/x/display?sig=1',
        created_at: LATER,
      },
      {
        id: '00000000-0000-4000-8000-00000000e002',
        file_id: '00000000-0000-4000-8000-00000000e102',
        caption: null,
        added_by: null,
        thumb_path: null,
        display_path: null,
        created_at: LATER,
      },
    ],
  });
  answer = () => null;
  mockRequest.mockImplementation((path, opts) => {
    const own = answer(path, opts);
    if (own) return own;
    if (path === `/projects/${PID}`) return Promise.resolve(p);
    if (path === base && !opts?.method) return Promise.resolve(m);
    return Promise.reject(new Error(`unexpected ${path}`));
  });
});

const show = async () => {
  wrap(<MilestoneDetailScreen id={PID} mid={M1} />, 360);
  await flush();
};
const calls = (suffix: string) => mockRequest.mock.calls.filter(([path]) => path.endsWith(suffix));

describe('PR-04a milestone (homeowner)', () => {
  it('shows the stage, dates in words, the photos with who added them, the note and the date history', async () => {
    await show();
    expect(screen.getByText('Kitchen cabinets installed')).toBeTruthy();
    expect(screen.getByText('Waiting for you to confirm')).toBeTruthy();
    expect(screen.getByText('Planned 12 Dec 2026')).toBeTruthy();
    expect(screen.getByText('Now 3 Jan 2027')).toBeTruthy();
    expect(screen.getByText('Moved 1 time, 22 days later in all')).toBeTruthy();
    expect(screen.getByText('All shutters aligned and handles fitted')).toBeTruthy();
    expect(screen.getByText('Agreed amount')).toBeTruthy();
    expect(screen.getByText('Rs 40,000')).toBeTruthy();
    const photos = screen.getByTestId('milestone-photos');
    expect(within(photos).getByText('Wall cabinets fixed')).toBeTruthy();
    expect(within(photos).getByText('Added by Ankit')).toBeTruthy();
    expect(within(photos).getByText(MILESTONE.photoChecking)).toBeTruthy();
    expect(within(photos).getByText('Added by a former member')).toBeTruthy();
    expect(screen.getByText('Cabinets fixed and shutters aligned.')).toBeTruthy();
    expect(
      screen.getByText(
        'Moved from 12 Dec 2026 to 3 Jan 2027: Laminate delivery late by three weeks',
      ),
    ).toBeTruthy();
    // W4.01: the homeowner may now raise an issue on a submitted milestone.
    expect(screen.getByTestId('milestone-raise-issue')).toBeTruthy();
    expect(screen.queryByTestId('milestone-update')).toBeNull();
  });

  it('shows what the other person did within 5 seconds, and does not redraw for a new photo path', async () => {
    jest.useFakeTimers();
    try {
      wrap(<MilestoneDetailScreen id={PID} mid={M1} />, 360);
      await act(() => jest.advanceTimersByTimeAsync(0));
      const whole = () => mockRequest.mock.calls.filter(([path]) => path === `/projects/${PID}`);
      expect(whole()).toHaveLength(1);
      m = {
        ...m,
        evidence: m.evidence.map((e) => ({
          ...e,
          thumb_path: e.thumb_path && '/files/x/thumb?sig=2',
          display_path: e.display_path && '/files/x/display?sig=2',
        })),
      };
      await act(() => jest.advanceTimersByTimeAsync(5_000));
      expect(whole()).toHaveLength(1);
      m = { ...m, status: 'confirmed', confirmed_at: LATER };
      await act(() => jest.advanceTimersByTimeAsync(5_000));
      expect(screen.queryByText('Waiting for you to confirm')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('opens the confirm sheet at once when the Milestones card asked for it (095)', async () => {
    wrap(<MilestoneDetailScreen id={PID} mid={M1} act="confirm" />, 360);
    await flush();
    expect(screen.getByTestId('confirm-sheet')).toBeTruthy();
  });

  it('confirms in one sheet with the wording verbatim and its version', async () => {
    answer = (path) =>
      path === `${base}/confirm`
        ? Promise.resolve({ ...m, status: 'confirmed', confirmed_at: LATER })
        : null;
    await show();
    fireEvent.press(screen.getByTestId('milestone-confirm'));
    const sheet = screen.getByTestId('confirm-sheet');
    expect(
      within(sheet).getByText(milestoneConfirmWording('Kitchen cabinets installed')),
    ).toBeTruthy();
    expect(milestoneConfirmWording('X')).toContain('no money moves through Tatva');
    expect(within(sheet).getByText('Milestone: Kitchen cabinets installed')).toBeTruthy();
    fireEvent.press(screen.getByTestId('confirm-go'));
    await flush();
    expect(calls('/confirm')[0]![1]).toEqual(
      expect.objectContaining({
        method: 'POST',
        body: { wording_version: MILESTONE_CONFIRM_WORDING_VERSION },
      }),
    );
    expect(screen.getAllByText('Confirmed').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('milestone-confirm')).toBeNull();
  });

  it('reads the page again with a plain line when the state changed (409)', async () => {
    answer = (path) =>
      path === `${base}/confirm`
        ? Promise.reject(new ApiError('PROJECT_STATE', 409, 'r', { reason: 'confirmed' }))
        : null;
    await show();
    fireEvent.press(screen.getByTestId('milestone-confirm'));
    fireEvent.press(screen.getByTestId('confirm-go'));
    await flush();
    expect(screen.getByText(MILESTONE.stateChanged)).toBeTruthy();
    expect(mockRequest.mock.calls.filter(([path, o]) => path === base && !o?.method)).toHaveLength(
      2,
    );
  });

  it('offers no Confirm before it is submitted, and lets the homeowner add a photo', async () => {
    m = { ...m, status: 'in_progress' };
    await show();
    expect(screen.queryByTestId('milestone-confirm')).toBeNull();
    expect(screen.getByTestId('milestone-add-photo')).toBeTruthy();
  });

  it('is read only on a frozen job', async () => {
    p = active({ frozen: true });
    await show();
    expect(screen.getByText(MILESTONE.frozen)).toBeTruthy();
    expect(screen.queryByTestId('milestone-confirm')).toBeNull();
    expect(screen.queryByTestId('milestone-add-photo')).toBeNull();
  });
});

describe('PR-12 update (professional)', () => {
  it('starts a planned milestone', async () => {
    p = pro();
    m = { ...m, status: 'planned', submitted_at: null };
    answer = (path) =>
      path === `${base}/start`
        ? Promise.resolve({ ...m, status: 'in_progress', started_at: LATER })
        : null;
    await show();
    expect(screen.queryByTestId('milestone-confirm')).toBeNull();
    fireEvent.press(screen.getByTestId('milestone-start'));
    await flush();
    expect(calls('/start')).toHaveLength(1);
    expect(screen.getByText('In progress')).toBeTruthy();
    expect(screen.getByTestId('milestone-submit')).toBeTruthy();
  });

  it('asks for photos before submitting only while there are none', async () => {
    p = pro();
    m = { ...m, status: 'in_progress', submitted_at: null, evidence_count: 2 };
    await show();
    fireEvent.press(screen.getByTestId('milestone-submit'));
    expect(screen.getByText(/with the photos on this milestone/)).toBeTruthy();
    expect(screen.queryByText(/Add photos first/)).toBeNull();
    screen.unmount();
    m = { ...m, evidence_count: 0 };
    await show();
    fireEvent.press(screen.getByTestId('milestone-submit'));
    expect(screen.getByText(/Add photos first/)).toBeTruthy();
  });

  it('submits with a note', async () => {
    p = pro();
    m = { ...m, status: 'in_progress', submitted_at: null };
    answer = (path) =>
      path === `${base}/submit` ? Promise.resolve({ ...m, status: 'submitted' }) : null;
    await show();
    fireEvent.press(screen.getByTestId('milestone-submit'));
    fireEvent.changeText(screen.getByTestId('submit-note'), '  All fixed.  ');
    fireEvent.press(screen.getByTestId('submit-confirm'));
    await flush();
    expect(calls('/submit')[0]![1]!.body).toEqual({ note: 'All fixed.' });
    expect(screen.getByText('Waiting for Priya to confirm')).toBeTruthy();
  });

  it('moves the date with a reason, and refuses a short reason or screened text', async () => {
    p = pro();
    m = { ...m, status: 'in_progress' };
    let blocked = true;
    answer = (path) =>
      path === `${base}/move`
        ? blocked
          ? Promise.reject(new ApiError('BLOCKED_TEXT', 422, 'r'))
          : Promise.resolve({ ...m, due_date: '2027-01-10', slip: { moves: 2, days: 29 } })
        : null;
    await show();
    fireEvent.press(screen.getByTestId('milestone-move'));
    fireEvent.changeText(screen.getByTestId('move-date-day'), '10');
    fireEvent.changeText(screen.getByTestId('move-reason'), 'late');
    fireEvent.press(screen.getByTestId('move-confirm'));
    expect(screen.getByText(MILESTONE.reasonShort)).toBeTruthy();
    expect(calls('/move')).toHaveLength(0);

    fireEvent.changeText(screen.getByTestId('move-reason'), 'Call me on 9876543210');
    fireEvent.press(screen.getByTestId('move-confirm'));
    await flush();
    expect(screen.getByText(MILESTONE.blocked)).toBeTruthy();

    blocked = false;
    fireEvent.changeText(screen.getByTestId('move-reason'), 'Tiles arrive a week late');
    fireEvent.press(screen.getByTestId('move-confirm'));
    await flush();
    expect(calls('/move').at(-1)![1]!.body).toEqual({
      to_date: '2027-01-10',
      reason: 'Tiles arrive a week late',
    });
    expect(screen.getByText('Moved 2 times, 29 days later in all')).toBeTruthy();
  });

  it('reminds once, and says so plainly when the daily limit is reached (429)', async () => {
    p = pro();
    let limited = false;
    answer = (path) =>
      path === `/projects/${PID}/nudge`
        ? limited
          ? Promise.reject(new ApiError('RATE_LIMITED', 429, 'r'))
          : Promise.resolve(undefined)
        : null;
    await show();
    fireEvent.press(screen.getByTestId('milestone-remind'));
    await flush();
    expect(calls('/nudge')[0]![1]!.body).toEqual({ milestone_id: M1 });
    expect(screen.getByText('Priya was reminded.')).toBeTruthy();
    limited = true;
    fireEvent.press(screen.getByTestId('milestone-remind'));
    await flush();
    expect(screen.getByText(MILESTONE.rateLimited)).toBeTruthy();
  });

  it('adds a photo through the picker and the upload, and retries the link without a second upload', async () => {
    p = pro();
    m = { ...m, status: 'in_progress' };
    mockPick.mockResolvedValue({
      uri: 'file:///a.jpg',
      width: 800,
      height: 600,
      mimeType: 'image/jpeg',
    });
    mockUpload.mockResolvedValue({ fileId: FILE });
    let fail = true;
    answer = (path) =>
      path === `/projects/${PID}/evidence`
        ? fail
          ? Promise.reject(new Error('network'))
          : Promise.resolve({
              id: '00000000-0000-4000-8000-00000000e003',
              file_id: FILE,
              milestone_id: M1,
              line_key: null,
              caption: 'Base units',
              created_at: LATER,
            })
        : null;
    await show();
    fireEvent.press(screen.getByTestId('milestone-add-photo'));
    fireEvent.press(screen.getByTestId('photo-camera'));
    await flush();
    expect(mockPick).toHaveBeenCalledWith('camera');
    fireEvent.changeText(screen.getByTestId('photo-caption'), 'Base units');
    fireEvent.press(screen.getByTestId('photo-send'));
    await flush();
    expect(screen.getByText(MILESTONE.photoFailed)).toBeTruthy();
    fail = false;
    fireEvent.press(screen.getByTestId('photo-send'));
    await flush();
    expect(mockUpload).toHaveBeenCalledTimes(1);
    expect(mockUpload.mock.calls[0]![1]).toBe('project_evidence');
    expect(calls('/evidence').at(-1)![1]!.body).toEqual({
      file_id: FILE,
      milestone_id: M1,
      caption: 'Base units',
    });
    expect(screen.getByText(MILESTONE.photoAdded)).toBeTruthy();
  });

  it('says how to allow photos when the picker is denied', async () => {
    p = pro();
    mockPick.mockResolvedValue('denied');
    await show();
    fireEvent.press(screen.getByTestId('milestone-add-photo'));
    fireEvent.press(screen.getByTestId('photo-library'));
    await flush();
    expect(screen.getByText(MILESTONE.photosDenied)).toBeTruthy();
  });

  it('offers no update on a confirmed milestone', async () => {
    p = pro();
    m = { ...m, status: 'confirmed', confirmed_at: LATER };
    await show();
    expect(screen.queryByTestId('milestone-move')).toBeNull();
    expect(screen.queryByTestId('milestone-add-photo')).toBeNull();
    expect(screen.queryByTestId('milestone-remind')).toBeNull();
  });
});

describe('QA-05 who looks after a milestone', () => {
  const MEMBER = '00000000-0000-4000-8000-00000000d001';
  const ownersPath = `/projects/${PID}/milestone-owners`;
  const choices = {
    data: [
      { ref: 'homeowner', name: 'Priya' },
      { ref: 'professional', name: 'Ankit Sharma' },
      { ref: MEMBER, name: 'Ravi' },
    ],
  };
  const pick = async () => {
    fireEvent.press(screen.getByTestId('milestone-owner-choose'));
    await flush();
  };

  it('shows nobody, offers the people of the project and saves the one tapped', async () => {
    m = { ...m, owner: null };
    answer = (path) =>
      path === ownersPath
        ? Promise.resolve(choices)
        : path === `${base}/owner`
          ? Promise.resolve({ ...m, owner: { ref: MEMBER, name: 'Ravi' } })
          : null;
    await show();
    expect(screen.getByTestId('milestone-owner')).toHaveTextContent(MILESTONE.ownerNone);
    await pick();
    const sheet = screen.getByTestId('milestone-owner-sheet');
    expect(
      within(sheet)
        .getAllByRole('radio')
        .map((r) => r.props.accessibilityLabel as string),
    ).toEqual([MILESTONE.ownerYou, 'Ankit Sharma', 'Ravi', MILESTONE.ownerNone]);
    fireEvent.press(within(sheet).getByRole('radio', { name: 'Ravi' }));
    await flush();
    expect(calls('/owner')[0]![1]).toEqual(
      expect.objectContaining({ method: 'PUT', body: { owner: MEMBER } }),
    );
    expect(screen.getByTestId('milestone-owner')).toHaveTextContent('Ravi');
  });

  it('says so when the person has left since, and reads the list again', async () => {
    m = { ...m, owner: null };
    let list = choices;
    answer = (path) => {
      if (path === ownersPath) return Promise.resolve(list);
      if (path !== `${base}/owner`) return null;
      list = { data: choices.data.slice(0, 2) };
      return Promise.reject(new ApiError('VALIDATION_FAILED', 400, 'r', {}));
    };
    await show();
    await pick();
    fireEvent.press(screen.getByRole('radio', { name: 'Ravi' }));
    await flush();
    expect(screen.getByText(MILESTONE.ownerLeft)).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Ravi' })).toBeNull();
    expect(screen.getByRole('radio', { name: 'Ankit Sharma' })).toBeTruthy();
  });

  it('keeps a failed list on the sheet with Try again', async () => {
    m = { ...m, owner: null };
    answer = (path) => (path === ownersPath ? Promise.reject(new Error('x')) : null);
    await show();
    await pick();
    expect(screen.getByText(MILESTONE.ownersFailed)).toBeTruthy();
  });

  it('reads as one sentence in the list, whoever it is', () => {
    const line = (owner: MilestoneOwner) => MILESTONE.ownerLine(ownerText(owner, 'homeowner'));
    expect(line({ ref: 'homeowner', name: 'Priya' })).toBe('Looked after by you');
    expect(line({ ref: MEMBER, name: 'Ravi' })).toBe('Looked after by Ravi');
    expect(line({ ref: null, name: null })).toBe('Looked after by someone on the home project');
  });

  it('only shows it once the milestone is confirmed, and shows nothing from an older server', async () => {
    m = { ...m, status: 'confirmed', confirmed_at: LATER, owner: { ref: null, name: null } };
    await show();
    expect(screen.getByTestId('milestone-owner')).toHaveTextContent(MILESTONE.ownerHidden);
    expect(screen.queryByTestId('milestone-owner-choose')).toBeNull();
    screen.unmount();
    m = milestoneDetail();
    await show();
    expect(screen.queryByTestId('milestone-owner')).toBeNull();
  });
});
