import type * as ReactModule from 'react';
import { fireEvent, screen, within } from '@testing-library/react-native';
import { ScrollView, StyleSheet } from 'react-native';
import type { EstimateDraftBody, Milestone, Project } from '@tatva/contracts';
import { router } from 'expo-router';
import type * as ApiModule from '@/lib/api';
import { ApiError } from '@/lib/api';
import { EstimateEditorScreen } from './EstimateEditorScreen';
import { EstimateScreen } from './EstimateScreen';
import { dateInWords, MILESTONE } from './milestone-copy';
import { isoFromParts } from './milestone-api';
import { MilestonesScreen } from './MilestonesScreen';
import { ProjectHomeScreen } from './ProjectHomeScreen';
import { ActivityScreen } from './ActivityScreen';
import { ChangesScreen } from './ChangesScreen';
import { HandoverScreen } from './HandoverScreen';
import { IssueDetailScreen } from './IssueDetailScreen';
import { IssuesScreen } from './IssuesScreen';
import { MilestoneDetailScreen } from './MilestoneDetailScreen';
import {
  estimate,
  K1,
  K2,
  LATER,
  M2,
  milestone,
  PID,
  project,
  summaryOf,
  V1_LINES,
} from './fixtures';
import { forgetJobHeaders, rememberPartialJobHeader } from './job-header-cache';
import { color } from '@/theme';
import { flush, isDisabled, wait, wrap } from './testing';

/**
 * W4.04 PR-04 Milestones, PR-02 milestones under the payment terms and the PR-11 milestones section.
 * The API is mocked by path, as the other PR-1 screen tests do.
 */

type Opts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, opts?: Opts) => mockRequest(path, opts) } };
});
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual<object>('@/lib/auth'),
  useAuth: () => ({ state: { kind: 'signed_out' }, setMe: jest.fn() }),
}));
const mockOffline = jest.fn(() => false);
jest.mock('@/lib/connection', () => ({
  ...jest.requireActual<object>('@/lib/connection'),
  useIsOffline: () => mockOffline(),
}));
jest.mock('expo-router', () => ({
  useFocusEffect: (cb: () => void | (() => void)) =>
    jest.requireActual<typeof ReactModule>('react').useEffect(cb, [cb]),
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
}));

const active = (over: Partial<Project> = {}) =>
  project({
    status: 'active',
    needs_me: [],
    accepted_estimate_version: 1,
    accepted_at: LATER,
    current_estimate: summaryOf(estimate({ status: 'accepted', decided_at: LATER })),
    ...over,
  });

let p: Project;
let list: Milestone[];
let listError: Error | null;

beforeEach(() => {
  jest.clearAllMocks();
  mockOffline.mockReturnValue(false);
  p = active();
  listError = null;
  list = [
    milestone({ status: 'confirmed', evidence_count: 3 }),
    milestone({
      id: M2,
      milestone_key: K2,
      seq: 2,
      title: 'False ceiling done',
      agreed_amount_paise: null,
      planned_date: '2026-12-12',
      due_date: '2027-01-03',
      status: 'submitted',
      slip: { moves: 2, days: 22 },
      evidence_count: 1,
    }),
  ];
  mockRequest.mockImplementation((path) => {
    if (path === `/projects/${PID}`) return Promise.resolve(p);
    if (path === `/projects/${PID}/milestones`)
      return listError ? Promise.reject(listError) : Promise.resolve({ data: list });
    return Promise.reject(new Error(`unexpected ${path}`));
  });
});

const show = async (width = 390) => {
  wrap(<MilestonesScreen id={PID} />, width);
  await flush();
};

describe('PR-04 milestones timeline', () => {
  it('draws each stage as a card with the agreed amount, the moved line and the state pill (095)', async () => {
    list[1] = {
      ...list[1]!,
      submitted_at: '2026-12-14T05:00:00Z',
      last_move_reason: 'material delayed by supplier',
    };
    await show(360);
    expect(screen.getByTestId('milestones-total')).toHaveTextContent(/^Agreed totalRs\s/);
    expect(screen.getByTestId('milestones-counts')).toHaveTextContent(/^1 waiting for you/);
    expect(screen.getByTestId('job-tabs')).toBeTruthy();
    const one = screen.getByTestId('milestone-row-1');
    expect(within(one).getByText('Kitchen cabinets installed')).toBeTruthy();
    expect(within(one).getByText('Planned 12 Dec 2026')).toBeTruthy();
    expect(within(one).getByText('Confirmed')).toBeTruthy();
    expect(within(one).getByText('Agreed amount Rs 40,000')).toBeTruthy();
    expect(within(one).queryByTestId('milestone-moved-1')).toBeNull();
    expect(within(one).queryByTestId('milestone-confirm-1')).toBeNull();

    const two = screen.getByTestId('milestone-row-2');
    expect(within(two).getByText('Waiting for you')).toBeTruthy();
    // 095 V7: the reference spells this out in full, "Submitted for confirmation on 14 Dec 2026".
    // A loose prefix match let the year go missing once already.
    expect(within(two).getByText('Submitted for confirmation on 14 Dec 2026')).toBeTruthy();
    expect(within(two).getByTestId('milestone-moved-2')).toHaveTextContent(
      /Moved from 12 Dec to 3 Jan: material delayed by supplier\. Moved 2 times, 22 days in all\./,
    );
    expect(screen.getByTestId('milestones-foot')).toHaveTextContent(
      /Tatva does not collect, hold or release money\.$/,
    );
  });

  it('fills Confirm on the first waiting milestone only', async () => {
    list = [{ ...list[1]!, id: PID, seq: 1 }, list[1]!];
    await show();
    const fill = (id: string) =>
      (
        StyleSheet.flatten(screen.getByTestId(id).props.style as object) as {
          backgroundColor?: string;
        }
      ).backgroundColor;
    expect(fill('milestone-confirm-1')).toBe(color.actionPrimary);
    expect(fill('milestone-confirm-2')).not.toBe(color.actionPrimary);
  });

  it('opens a milestone from its card, and Confirm or Raise an issue opens it with the action', async () => {
    await show();
    fireEvent.press(screen.getByTestId('milestone-open-2'));
    expect(router.push).toHaveBeenCalledWith(`/record/${PID}/milestones/${M2}`);
    fireEvent.press(screen.getByTestId('milestone-confirm-2'));
    expect(router.push).toHaveBeenCalledWith(`/record/${PID}/milestones/${M2}?act=confirm`);
    fireEvent.press(screen.getByTestId('milestone-raise-2'));
    expect(router.push).toHaveBeenCalledWith(`/record/${PID}/milestones/${M2}?act=issue`);
  });

  it('104 V1: a partial header draws the strip with no badge, then the read supplies it', async () => {
    // The project hub's execution shortcut writes title and counterpart but holds no waiting
    // count. The strip must be usable at once without claiming a number it does not have.
    forgetJobHeaders();
    rememberPartialJobHeader(PID, 'Kitchen and living room', 'Meera Nair');
    p = active({ waiting_count: 1 });
    wrap(<MilestonesScreen id={PID} />, 390);

    expect(screen.getByTestId('job-tabs')).toBeTruthy();
    expect(screen.getByText('Kitchen and living room')).toBeTruthy();
    // No badge: "not known" must not be drawn as "nothing waits on you".
    expect(screen.queryByTestId('job-needs-count')).toBeNull();

    await flush();
    expect(screen.getByTestId('job-needs-count')).toHaveTextContent('1');
  });

  it('switches job tabs in place and counts what waits on the viewer', async () => {
    p = active({ waiting_count: 1 });
    await show();
    expect(screen.getByTestId('job-needs-count')).toHaveTextContent('1');
    // A chosen tab past the edge is scrolled to; one that fits leaves the strip where it is.
    const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => {});
    const lay = (x: number) =>
      fireEvent(screen.getByTestId('job-tab-milestones'), 'layout', {
        nativeEvent: { layout: { x, y: 0, width: 80, height: 48 } },
      });
    lay(16);
    expect(scrollTo).not.toHaveBeenCalled();
    lay(5_000);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    scrollTo.mockRestore();
    fireEvent.press(screen.getByTestId('job-tab-issues'));
    expect(router.replace).toHaveBeenCalledWith(`/record/${PID}/issues`);
    fireEvent.press(screen.getByTestId('job-tab-files'));
    expect(router.replace).toHaveBeenCalledWith(`/record/${PID}?tab=files`);
  });

  it('offline: says so on the screen, keeps the cards and turns the card actions off (105)', async () => {
    mockOffline.mockReturnValue(true);
    await show();
    expect(screen.getByTestId('job-offline')).toHaveTextContent(/You're offline\./);
    expect(screen.getByTestId('milestone-row-2')).toBeTruthy();
    expect(isDisabled(screen.getByTestId('milestone-confirm-2'))).toBe(true);
    expect(screen.getByTestId('milestone-offline-2')).toHaveTextContent('Needs a connection.');
  });

  it('loads with blocks shaped like the screen (104)', () => {
    mockRequest.mockImplementation(() => new Promise(() => undefined));
    wrap(<MilestonesScreen id={PID} />, 390);
    expect(screen.getByTestId('milestones-loading')).toBeTruthy();
  });

  it('names the home project in the header for the homeowner', async () => {
    p = active({ home_project_name: 'Rao residence' });
    await show();
    expect(screen.getByTestId('job-subtitle')).toHaveTextContent(/, Rao residence$/);
  });

  it('writes the professional side of a submitted milestone', async () => {
    p = active({ my_side: 'professional' });
    await show();
    expect(screen.getByText('Waiting for Priya to confirm')).toBeTruthy();
  });

  it('shows the empty state for each seat', async () => {
    list = [];
    await show();
    expect(screen.getByText(MILESTONE.emptyTitle)).toBeTruthy();
    expect(screen.getByText(MILESTONE.emptyBodyHome('Ankit'))).toBeTruthy();
  });

  it('a milestone sent before handover can still be confirmed, and nothing else', async () => {
    p = active({ status: 'handover' });
    list = [milestone({ status: 'submitted', submitted_at: LATER })];
    await show();
    expect(screen.getByText(MILESTONE.handover)).toBeTruthy();
    expect(screen.getByTestId(`milestone-confirm-${list[0]!.seq}`)).toBeTruthy();
    expect(screen.queryByTestId(`milestone-raise-${list[0]!.seq}`)).toBeNull();
    screen.unmount();
    p = active({ status: 'closed' });
    await show();
    expect(screen.getByText(MILESTONE.closed)).toBeTruthy();
    expect(screen.queryByTestId(`milestone-confirm-${list[0]!.seq}`)).toBeNull();
  });

  it('marks a frozen job read only', async () => {
    p = active({ frozen: true });
    await show();
    expect(screen.getByText(MILESTONE.frozen)).toBeTruthy();
  });

  it('shows not available for a stranger and a retry on a failure', async () => {
    listError = new ApiError('NOT_FOUND', 404, 'r');
    await show();
    expect(screen.getByText(MILESTONE.notFoundTitle)).toBeTruthy();
  });

  it('reads slips in words, singular and earlier', () => {
    expect(MILESTONE.slip(1, 1)).toBe('Moved 1 time, 1 day later in all');
    expect(MILESTONE.slip(3, -4)).toBe('Moved 3 times, 4 days earlier in all');
    expect(dateInWords('2026-12-03')).toBe('3 Dec 2026');
    // Every month, because a length test once left June and July written out in full while the
    // rest abbreviated, and a two-month test did not show it.
    expect(
      ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map((mm) =>
        dateInWords(`2027-${mm}-05`),
      ),
    ).toEqual([
      '5 Jan 2027',
      '5 Feb 2027',
      '5 Mar 2027',
      '5 Apr 2027',
      '5 May 2027',
      '5 Jun 2027',
      '5 Jul 2027',
      '5 Aug 2027',
      '5 Sep 2027',
      '5 Oct 2027',
      '5 Nov 2027',
      '5 Dec 2027',
    ]);
    expect(isoFromParts('31', '2', '2027')).toBeNull();
    expect(isoFromParts('29', '2', '2028')).toBe('2028-02-29');
  });
});

describe('PR-01 entry point', () => {
  it('opens the milestones from the project once an estimate is accepted', async () => {
    mockRequest.mockImplementation((path) => {
      if (path === `/projects/${PID}`) return Promise.resolve(p);
      if (path === `/projects/${PID}/estimates`)
        return Promise.resolve({ data: [p.current_estimate] });
      if (path === '/design/projects') return Promise.resolve({ items: [] });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    wrap(<ProjectHomeScreen id={PID} />);
    await flush();
    fireEvent.press(screen.getByTestId('milestones-row'));
    expect(router.push).toHaveBeenCalledWith(`/record/${PID}/milestones`);
  });
});

describe('PR-02 milestones under the payment terms', () => {
  it('lists each milestone with the date in words, the condition and the agreed amount', async () => {
    const e = estimate({
      milestones: [
        {
          seq: 1,
          milestone_key: K1,
          title: 'Kitchen cabinets installed',
          planned_date: '2026-12-12',
          agreed_condition: 'All shutters aligned',
          agreed_amount_paise: 4_000_000,
        },
      ],
    });
    mockRequest.mockImplementation((path) => {
      if (path === `/projects/${PID}`) return Promise.resolve(project());
      if (path === `/projects/${PID}/estimates/1`) return Promise.resolve(e);
      if (path.endsWith('/staleness')) return Promise.resolve({ stale: false });
      if (path === `/projects/${PID}/estimates`) return Promise.resolve({ data: [summaryOf(e)] });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    wrap(<EstimateScreen id={PID} version={1} />, 360);
    await flush();
    const terms = screen.getByTestId('milestone-terms');
    expect(within(terms).getByText('Milestones')).toBeTruthy();
    expect(within(terms).getByText('Stage 1')).toBeTruthy();
    expect(within(terms).getByText('Planned 12 Dec 2026')).toBeTruthy();
    expect(within(terms).getByText('All shutters aligned')).toBeTruthy();
    expect(within(terms).getByText('Agreed amount')).toBeTruthy();
    expect(within(terms).getByText('Rs 40,000')).toBeTruthy();
  });
});

describe('PR-11 milestones section', () => {
  const draft = estimate({
    status: 'draft',
    sent_at: null,
    milestones: [
      {
        seq: 1,
        milestone_key: K1,
        title: 'Kitchen cabinets installed',
        planned_date: '2030-01-20',
        agreed_condition: '',
        agreed_amount_paise: null,
      },
    ],
  });
  let puts: EstimateDraftBody[];
  let served: typeof draft;

  beforeEach(() => {
    puts = [];
    served = draft;
    mockRequest.mockImplementation((path, opts) => {
      if (path === `/projects/${PID}`)
        return Promise.resolve(
          project({
            my_side: 'professional',
            needs_me: ['send_estimate'],
            current_estimate: summaryOf(draft),
          }),
        );
      if (path === `/projects/${PID}/estimates/1`) return Promise.resolve(served);
      if (path === `/projects/${PID}/estimates/draft`) {
        const body = opts!.body as EstimateDraftBody;
        puts.push(body);
        return Promise.resolve({
          ...draft,
          lines: draft.lines,
          milestones: (body.milestones ?? []).map((m, i) => ({
            seq: i + 1,
            milestone_key: m.milestone_key ?? `00000000-0000-4000-8000-00000000d00${i}`,
            title: m.title,
            planned_date: m.planned_date,
            agreed_condition: m.agreed_condition ?? '',
            agreed_amount_paise: m.agreed_amount_paise ?? null,
          })),
        });
      }
      if (path.startsWith('/conversations/')) return Promise.resolve({ data: [] });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
  });

  it('adds a milestone in date order and sends the list with the existing key kept', async () => {
    wrap(<EstimateEditorScreen id={PID} />, 360);
    await flush();
    expect(screen.getByText('Kitchen cabinets installed')).toBeTruthy();
    fireEvent.press(screen.getByTestId('add-milestone'));
    const sheet = screen.getByTestId('milestone-sheet');
    fireEvent.changeText(within(sheet).getByTestId('milestone-title'), 'Site cleared');
    fireEvent.changeText(within(sheet).getByTestId('milestone-date-day'), '5');
    fireEvent.press(within(sheet).getByRole('button', { name: /^Month:/ }));
    fireEvent.press(screen.getByRole('radio', { name: 'January' }));
    fireEvent.changeText(screen.getByTestId('milestone-date-year'), '2030');
    expect(screen.getByText('Reads as 5 Jan 2030')).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('milestone-amount'), '25,000');
    fireEvent.press(screen.getByTestId('milestone-save'));
    await wait(900);
    const body = puts.at(-1)!;
    expect(body.milestones).toEqual([
      {
        title: 'Site cleared',
        planned_date: '2030-01-05',
        agreed_condition: '',
        agreed_amount_paise: 2_500_000,
      },
      {
        milestone_key: K1,
        title: 'Kitchen cabinets installed',
        planned_date: '2030-01-20',
        agreed_condition: '',
        agreed_amount_paise: null,
      },
    ]);
  });

  it('refuses an amount over the total, keeps the lines saving and blocks Send', async () => {
    wrap(<EstimateEditorScreen id={PID} />);
    await flush();
    fireEvent.press(screen.getByLabelText('Edit milestone: Kitchen cabinets installed'));
    fireEvent.changeText(screen.getByTestId('milestone-amount'), '99,00,00,000');
    fireEvent.press(screen.getByTestId('milestone-save'));
    expect(screen.getByTestId('milestone-issue')).toHaveTextContent(MILESTONE.overTotal);
    await wait(900);
    expect(puts.at(-1)!.milestones).toBeUndefined();
    expect(puts.at(-1)!.lines).toHaveLength(V1_LINES.length);
    expect(screen.getByTestId('send-note')).toHaveTextContent(MILESTONE.fixMilestones);
    fireEvent.press(screen.getByTestId('send'));
    await flush();
    expect(mockRequest.mock.calls.some(([path]) => path.endsWith('/send'))).toBe(false);
  });

  it('names a carried-over planned date before today instead of a bare failure at Send', async () => {
    served = {
      ...draft,
      milestones: [{ ...draft.milestones[0]!, planned_date: '2026-01-02' }],
    };
    wrap(<EstimateEditorScreen id={PID} />);
    await flush();
    fireEvent.press(screen.getByTestId('send'));
    await flush();
    expect(screen.getByTestId('send-note')).toHaveTextContent(MILESTONE.datePastSend);
    expect(mockRequest.mock.calls.some(([path]) => path.endsWith('/send'))).toBe(false);
  });

  it('asks for a title and a real date before saving a milestone', async () => {
    wrap(<EstimateEditorScreen id={PID} />);
    await flush();
    fireEvent.press(screen.getByTestId('add-milestone'));
    fireEvent.press(screen.getByTestId('milestone-save'));
    expect(screen.getByText(MILESTONE.fieldTitleNeeded)).toBeTruthy();
    expect(screen.getByText(MILESTONE.dateError)).toBeTruthy();
  });
});

describe("a job on the reader's other side", () => {
  const refused = () =>
    mockRequest.mockImplementation((path) =>
      path === '/me/active-role'
        ? Promise.resolve({})
        : Promise.reject(
            new ApiError('ROLE_REQUIRED', 403, 'r', { required_role: 'professional' }),
          ),
    );

  it.each([
    ['milestones', <MilestonesScreen key="m" id={PID} />],
    ['the job', <ProjectHomeScreen key="h" id={PID} />],
    ['the estimate', <EstimateScreen key="e" id={PID} version={1} />],
    ['the estimate editor', <EstimateEditorScreen key="d" id={PID} />],
    ['one milestone', <MilestoneDetailScreen key="o" id={PID} mid={M2} />],
    ['handover', <HandoverScreen key="v" id={PID} />],
    ['issues', <IssuesScreen key="i" id={PID} />],
    ['one issue', <IssueDetailScreen key="u" id={PID} issueId={M2} />],
    ['changes', <ChangesScreen key="c" id={PID} version={2} />],
    ['activity', <ActivityScreen key="a" id={PID} />],
  ])('%s: offers the switch, not a lost connection', async (_name, node) => {
    refused();
    wrap(node);
    await flush();
    expect(screen.getByText('This job is on your Professional side')).toBeTruthy();
    expect(screen.queryByText(/Check your connection/)).toBeNull();
  });

  it('opens after the switch', async () => {
    refused();
    wrap(<MilestonesScreen id={PID} />);
    await flush();
    const opened = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path, opts) =>
      path === `/projects/${PID}`
        ? Promise.resolve(p)
        : path === `/projects/${PID}/milestones`
          ? Promise.resolve({ data: list })
          : opened(path, opts),
    );
    fireEvent.press(screen.getByText('Switch to Professional'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      '/me/active-role',
      expect.objectContaining({ method: 'PATCH', body: { role: 'professional' } }),
    );
    expect(screen.getByText('False ceiling done')).toBeTruthy();
  });
});
