import { fireEvent, screen, within } from '@testing-library/react-native';
import {
  formatInr,
  JOB_START_WORDS as J,
  JobQuoteCompare,
  QUOTE_WORDS,
  QuoteDocument,
  quoteShareText,
  StartChecklist,
  START_CHECKLIST_KEYS,
  START_CHECKLIST_LABEL,
  type Money,
} from '@tatva/contracts';
import { router } from 'expo-router';
import type * as ReactModule from 'react';
import { Linking, ScrollView, View } from 'react-native';
import type * as ApiModule from '@/lib/api';
import { ApiError } from '@/lib/api';
import { EstimateScreen } from '../project-record/EstimateScreen';
import { estimate, LATER, PID, project } from '../project-record/fixtures';
import { jobStartHead } from '@/lib/job-start-head';
import { MilestonesScreen } from '../project-record/MilestonesScreen';
import { flush, isDisabled, wrap } from '../project-record/testing';
import { CompareTable, QuoteCompareScreen } from './QuoteCompareScreen';
import { readJobStartAhead } from './job-start-ahead';
import { JobStartedScreen } from './JobStartedScreen';

/** INT-05 and INT-06 on the phone. Every name and figure is a TEST FIXTURE. */
type Opts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, opts?: Opts) => mockRequest(path, opts) } };
});
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useFocusEffect: (fn: () => void) =>
    jest.requireActual<typeof ReactModule>('react').useEffect(fn, [fn]),
}));
let mockOn: string[] = [];
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => Object.fromEntries(mockOn.map((k) => [k, { state: 'on', missing: [] }])),
}));
let mockHome: string | null = null;
jest.mock('@/lib/project-words', () => ({
  ...jest.requireActual<object>('@/lib/project-words'),
  useJobProject: (_id: string, on: boolean) => (on ? mockHome : null),
}));
const mockPermission = jest.fn(() => Promise.resolve('granted'));
const mockAllowed = jest.fn(() => Promise.resolve({ status: 'undetermined', canAskAgain: true }));
jest.mock('@/lib/push', () => ({
  requestPermission: () => mockPermission(),
  permission: () => mockAllowed(),
}));

const HOME = '00000000-0000-4000-8000-0000000000b1';
const A = '00000000-0000-4000-8000-0000000000a7';
const B = '00000000-0000-4000-8000-0000000000a8';
const m = (rupees: number): Money => ({
  paise: rupees * 100,
  display: `₹${rupees.toLocaleString('en-IN')}`,
});
const e = estimate();
const doc = (over: Partial<QuoteDocument> = {}): QuoteDocument =>
  QuoteDocument.parse({
    title: 'Quote',
    version: 1,
    status: 'sent',
    quote_number: 'QT/2026-27/0004',
    sent_on: '2026-12-01',
    valid_until: '2026-12-31',
    expired: false,
    business: {
      business_name: 'Shah Interiors',
      address: 'Fixture street',
      state_code: '06',
      gstin: null,
      phone: null,
      email: null,
    },
    business_note: null,
    professional_verified: true,
    rooms: [
      {
        room: 'Living room',
        total: m(124_000),
        lines: [
          {
            line_id: A,
            kind: 'item',
            label: 'Sofa',
            description: null,
            unit: 'nos',
            quantity: 2,
            length: null,
            width: null,
            rate: m(62_000),
            discount: m(0),
            amount: m(124_000),
            tax_treatment: 'taxable',
            tax_rate_percent: 18,
          },
        ],
      },
    ],
    totals: {
      subtotal: m(124_000),
      discount: m(0),
      tax: m(22_320),
      round_off: m(0),
      total: { paise: e.total_paise, display: '₹1,46,320' },
    },
    tax_rows: [
      {
        rate_percent: 18,
        taxable: m(124_000),
        cgst: m(11_160),
        sgst: m(11_160),
        igst: null,
        tax: m(22_320),
      },
    ],
    fee_options: [
      {
        fee_option_id: A,
        title: 'Design only',
        total: m(50_000),
        agreed: m(196_320),
        stages: [m(78_528), m(117_792)],
      },
      {
        fee_option_id: B,
        title: 'Design and site',
        total: m(90_000),
        agreed: m(236_320),
        stages: [m(94_528), m(141_792)],
      },
    ].map((o) => ({ ...o, scope: '', deliverables: '', exclusions: '', fee: o.total, tax: m(0) })),
    milestones: [
      { title: 'Start', amount: m(58_528), percent: 40, planned_date: '2027-01-04' },
      { title: 'Finish', amount: m(87_792), percent: 60, planned_date: '2027-02-04' },
    ],
    amount_in_words: '',
    payment_terms: '',
    terms: '',
    payment_instructions: '',
    notes: [],
    issues: [],
    ...over,
  });

let served: QuoteDocument;
const posts = () => mockRequest.mock.calls.filter(([, o]) => o?.method === 'POST');
beforeEach(() => {
  jest.clearAllMocks();
  mockOn = ['quotation_studio', 'mvx_quote_compare', 'mvx_job_start'];
  mockHome = HOME;
  served = doc();
  const p = project();
  mockRequest.mockImplementation((path) => {
    if (path === `/projects/${PID}`) return Promise.resolve(p);
    if (path === `/projects/${PID}/estimates/1`) return Promise.resolve(e);
    if (path.endsWith('/staleness')) return Promise.resolve(null);
    if (path.endsWith('/document')) return Promise.resolve(served);
    if (path.endsWith('/accept'))
      return Promise.resolve({
        ...p,
        status: 'active',
        needs_me: [],
        accepted_estimate_version: 1,
        accepted_at: LATER,
      });
    if (path.endsWith('/decline')) return Promise.resolve({ ...p, needs_me: [] });
    return Promise.reject(new Error(`unexpected ${path}`));
  });
});
const show = async () => {
  wrap(<EstimateScreen id={PID} version={1} />);
  await flush();
};

describe('the quote (INT-05 FR-6, FR-8)', () => {
  it('leads to the options while one must be chosen, from the shopping list too', async () => {
    const proto = View.prototype as { measureLayout: unknown };
    const before = proto.measureLayout;
    proto.measureLayout = (_to: unknown, done: (x: number, y: number) => void) => done(0, 640);
    const scrollTo = jest
      .spyOn(ScrollView.prototype, 'scrollTo')
      .mockImplementation(() => undefined);
    await show();
    fireEvent.press(screen.getByText(QUOTE_WORDS.tabs.shopping));
    expect(screen.queryByRole('radio', { name: 'Design only, ₹50,000' })).toBeNull();
    fireEvent.press(screen.getByTestId('see-options'));
    expect(screen.getByRole('radio', { name: 'Design only, ₹50,000' })).toBeTruthy();
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ y: 624 }));
    fireEvent.press(screen.getByRole('radio', { name: 'Design only, ₹50,000' }));
    expect(screen.queryByTestId('see-options')).toBeNull();
    scrollTo.mockRestore();
    proto.measureLayout = before;
  });

  it('reads as the document, with the amounts of the option chosen', async () => {
    await show();
    expect(screen.getByLabelText('Living room, total ₹1,24,000')).toBeTruthy();
    expect(screen.getByText(QUOTE_WORDS.record)).toBeTruthy();
    expect(screen.getByText(QUOTE_WORDS.verified)).toBeTruthy();
    const accept = () => screen.getByRole('button', { name: 'Accept this quote' });
    expect(screen.queryByRole('button', { name: 'Accept this quote' })).toBeNull();
    expect(screen.getByText(QUOTE_WORDS.chooseOption)).toBeTruthy();
    // No stage amount is shown as settled before an option is chosen.
    expect(screen.getByLabelText('Start, 40%')).toBeTruthy();
    expect(screen.queryByLabelText('Start, ₹58,528')).toBeNull();
    expect(screen.getByText(QUOTE_WORDS.stagesDepend)).toBeTruthy();
    fireEvent.press(screen.getByRole('radio', { name: 'Design and site, ₹90,000' }));
    expect(screen.getByLabelText('Start, ₹94,528')).toBeTruthy();
    expect(screen.queryByText(QUOTE_WORDS.stagesDepend)).toBeNull();
    expect(screen.getByText(QUOTE_WORDS.toAgree('₹2,36,320'))).toBeTruthy();
    expect(isDisabled(accept())).toBe(false);
    fireEvent.press(accept());
    expect(screen.getByText(QUOTE_WORDS.acceptBody)).toBeTruthy();
    expect(screen.getByText('Option: Design and site, ₹90,000')).toBeTruthy();
    const agreed = within(screen.getByTestId('agreed-amounts'));
    expect(agreed.getByText(QUOTE_WORDS.toAgree('₹2,36,320'))).toBeTruthy();
    expect(agreed.getByLabelText('Start, ₹94,528')).toBeTruthy();
    expect(agreed.getByLabelText('Finish, ₹1,41,792')).toBeTruthy();
    fireEvent.press(screen.getByTestId('accept-confirm'));
    fireEvent.press(screen.getByTestId('accept-confirm'));
    await flush();
    expect(posts()).toHaveLength(1);
    expect(posts()[0]![1]!.body).toEqual({
      version: 1,
      total_paise: e.total_paise,
      fee_option_id: B,
    });
    expect(router.push).toHaveBeenCalledWith(`/record/${PID}/started`);
  });

  it('says an option is needed when the server refuses without one', async () => {
    const answer = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path, o) =>
      path.endsWith('/accept')
        ? Promise.reject(
            new ApiError('VALIDATION_FAILED', 400, 'r1', {
              issues: [{ path: '$.fee_option_id', rule: 'fee_option_required' }],
            }),
          )
        : answer(path, o),
    );
    await show();
    fireEvent.press(screen.getByRole('radio', { name: 'Design and site, ₹90,000' }));
    fireEvent.press(screen.getByRole('button', { name: 'Accept this quote' }));
    fireEvent.press(screen.getByTestId('accept-confirm'));
    await flush();
    expect(screen.getByText(QUOTE_WORDS.refused.fee_option_required)).toBeTruthy();
  });

  it('says what is in no stage, and names an option its stages do not fit', async () => {
    const base = doc();
    const stages = [m(96_320), m(105_000)];
    served = doc({
      fee_options: base.fee_options.map((o) => ({ ...o, stages })),
      milestones: base.milestones.map(({ percent: _p, ...s }, i) => ({ ...s, amount: stages[i]! })),
    });
    const answer = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path, o) =>
      path.endsWith('/accept')
        ? Promise.reject(
            new ApiError('PROJECT_STATE', 409, 'r1', {
              reason: 'stages_over_option',
              options: ['Design only'],
            }),
          )
        : answer(path, o),
    );
    await show();
    const sheet = () => within(screen.getByTestId('agreed-amounts'));
    fireEvent.press(screen.getByRole('radio', { name: 'Design and site, ₹90,000' }));
    const rest = QUOTE_WORDS.unstaged(formatInr(3_500_000));
    expect(within(screen.getByTestId('quote-milestones')).getByText(rest)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Accept this quote' }));
    expect(sheet().getByText(rest)).toBeTruthy();
    fireEvent.press(screen.getByRole('radio', { name: 'Design only, ₹50,000' }));
    expect(screen.queryByText(rest)).toBeNull();
    expect(sheet().getByText(QUOTE_WORDS.stagesOverAccept('Design only'))).toBeTruthy();
    fireEvent.press(screen.getByTestId('accept-confirm'));
    await flush();
    expect(screen.getAllByText(QUOTE_WORDS.stagesOverAccept('Design only'))).toHaveLength(2);
  });

  it('lists the items to buy, and opens Compare with this quote chosen', async () => {
    await show();
    fireEvent.press(screen.getByTestId('quote-tabs-shopping'));
    expect(screen.getByLabelText('Sofa, 2 nos, Living room')).toBeTruthy();
    fireEvent.press(screen.getByTestId('quote-compare-open'));
    expect(router.push).toHaveBeenCalledWith(`/home-projects/quotes/${HOME}?job=${PID}`);
  });

  it('an expired quote says who to ask and cannot be accepted', async () => {
    served = doc({ expired: true, fee_options: [] });
    await show();
    expect(screen.getAllByText(/^Expired\. Ask .+ for a new version\.$/).length).toBeGreaterThan(0);
    expect(isDisabled(screen.getByRole('button', { name: 'Accept this quote' }))).toBe(true);
  });

  it('with the switch off asks for no document and reads as before', async () => {
    mockOn = [];
    await show();
    expect(screen.queryByTestId('quote-document')).toBeNull();
    expect(mockRequest.mock.calls.some(([p]) => p.endsWith('/document'))).toBe(false);
    expect(isDisabled(screen.getByRole('button', { name: 'Accept quote' }))).toBe(false);
  });

  it('shares without a phone, email or address', () => {
    expect(quoteShareText('QT/2026-27/0004', 'Shah Interiors', '31 Dec 2026')).toBe(
      'Quotation QT/2026-27/0004 from Shah Interiors, valid until 31 Dec 2026',
    );
  });
});

const compared = JobQuoteCompare.parse({
  jobs: ['Asha Works', 'Bina Studio', 'Chetan Homes'].map((professional_name, i) => ({
    job_id: [A, B, PID][i],
    professional_name,
    version: 1,
    valid_until: null,
    expired: false,
    discount: m(0),
    tax: m(0),
    total: m(200_000 - i * 41_000),
    fee_options: [],
    difference: i === 0 ? null : `Rs ${i === 1 ? '41,000' : '82,000'} lower`,
  })),
  rooms: [{ room: 'Kitchen', totals: [m(9), null, m(8)], differences: [null, null, 'Rs 1 lower'] }],
});

describe('comparing (INT-05 FR-7)', () => {
  it('writes each difference in words and never says which is best', () => {
    wrap(<CompareTable data={compared} />);
    expect(screen.getByLabelText('Total, ₹1,59,000, Rs 41,000 lower')).toBeTruthy();
    expect(screen.getByLabelText('Bina Studio, Not in this quote')).toBeTruthy();
    expect(screen.queryByText(/best|recommend/i)).toBeNull();
  });

  it('Compare quotes switched off says so, and never that the reader lacks access', async () => {
    mockOn = [];
    wrap(<QuoteCompareScreen projectId={HOME} first={A} />);
    await flush();
    expect(screen.getByText("This part of Tatva isn't available yet.")).toBeTruthy();
    expect(screen.queryByText('You do not have access to this project')).toBeNull();
    fireEvent.press(screen.getAllByRole('button', { name: 'Back' }).at(-1)!);
    expect(router.back).toHaveBeenCalled();
  });
  it.each([
    [404, QUOTE_WORDS.compareNotYours, false],
    [500, QUOTE_WORDS.loadFailed, true],
  ])(
    'answered %i, it says why and offers a retry only when one can help',
    async (status, words, retry) => {
      mockRequest.mockImplementation((path) =>
        path.endsWith('/jobs')
          ? Promise.resolve({
              data: [A, B].map((id, i) => ({
                id,
                title: 'Kitchen',
                status: 'proposed',
                professional_name: `Pro ${i}`,
                accepted_estimate_version: null,
                updated_at: LATER,
              })),
            })
          : Promise.reject(
              new ApiError(status === 404 ? 'NOT_FOUND' : 'INTERNAL_ERROR', status, 'r1'),
            ),
      );
      wrap(<QuoteCompareScreen projectId={HOME} first={A} />);
      await flush();
      fireEvent.press(screen.getByRole('checkbox', { name: 'Pro 1' }));
      await flush();
      expect(screen.getByText(words)).toBeTruthy();
      expect(!!screen.queryByText('Try again')).toBe(retry);
    },
  );

  it('takes three quotes at most', async () => {
    const ids = [A, B, PID, HOME];
    mockRequest.mockImplementation((path) =>
      path.endsWith('/jobs')
        ? Promise.resolve({
            data: ids.map((id, i) => ({
              id,
              title: 'Kitchen',
              status: 'proposed',
              professional_name: `Pro ${i}`,
              accepted_estimate_version: null,
              updated_at: LATER,
            })),
          })
        : Promise.resolve(compared),
    );
    wrap(<QuoteCompareScreen projectId={HOME} first={A} />);
    await flush();
    for (const n of [1, 2]) fireEvent.press(screen.getByRole('checkbox', { name: `Pro ${n}` }));
    await flush();
    expect(isDisabled(screen.getByRole('checkbox', { name: 'Pro 3' }))).toBe(true);
    expect(mockRequest).toHaveBeenLastCalledWith(
      `/home-projects/${HOME}/quotes/compare?job_ids=${A},${B},${PID}`,
      expect.anything(),
    );
    expect(screen.getByTestId('quote-compare')).toBeTruthy();
  });
});

describe('Job started (INT-06 FR-3)', () => {
  const checklist = (done: number[] = [], show_ = true) =>
    StartChecklist.parse({
      job_id: PID,
      home_project_id: HOME,
      quote_number: 'QT/2026-27/0004',
      version: 1,
      total: m(236_320),
      option: { title: 'Design and site', total: m(90_000) },
      unstaged: m(5_000),
      people: [
        { name: 'Priya', role: 'you' },
        { name: 'Ankit', role: 'professional' },
      ],
      items: START_CHECKLIST_KEYS.map((key, i) => ({
        key,
        label: START_CHECKLIST_LABEL[key],
        done: done.includes(i),
      })),
      show: show_,
    });
  const open = async (body: () => Promise<unknown>) => {
    mockRequest.mockImplementation((path) => {
      if (path.endsWith('/dismiss')) return Promise.resolve(checklist([0], false));
      if (path.endsWith('/start-checklist')) return body();
      if (path.endsWith('/milestones')) return Promise.resolve({ data: [] });
      return Promise.resolve({ items: [], max: 50 });
    });
    wrap(<JobStartedScreen id={PID} />);
    await flush();
  };

  it('shows the agreed amount, who handles it and four things to do', async () => {
    await open(() => Promise.resolve(checklist([0])));
    expect(screen.getByText('₹2,36,320 agreed. Tatva does not handle this money.')).toBeTruthy();
    expect(screen.getByText('₹5,000 is not in any stage yet.')).toBeTruthy();
    expect(screen.getByText('1 of 4')).toBeTruthy();
    fireEvent.press(screen.getByTestId('start-invite_family'));
    expect(router.push).toHaveBeenCalledWith(`/home-projects/${HOME}?view=people`);
    fireEvent.press(screen.getByTestId('start-set_reminders'));
    await flush();
    expect(mockPermission).toHaveBeenCalledTimes(1);
    fireEvent.press(screen.getByTestId('start-site_visit_note'));
    fireEvent.changeText(screen.getByTestId('visit-note'), ' Tower B ');
    fireEvent.press(screen.getByTestId('visit-note-save'));
    await flush();
    expect(posts().at(-1)![1]!.body).toEqual({ title: 'Site visit: Tower B' });
    fireEvent.press(screen.getByTestId('start-hide'));
    await flush();
    expect(screen.queryByTestId('start-checklist')).toBeNull();
  });

  it('is asked for as the quote is accepted, and each answer is used once', async () => {
    const asked = (end: string) =>
      mockRequest.mock.calls.filter(([path]) => path.endsWith(end)).length;
    mockRequest.mockImplementation((path) =>
      Promise.resolve(path.endsWith('/milestones') ? { data: [] } : checklist([0])),
    );
    readJobStartAhead(PID);
    expect([asked('/start-checklist'), asked('/milestones')]).toEqual([1, 1]);
    const first = wrap(<JobStartedScreen id={PID} />);
    await flush();
    expect(screen.getByText('1 of 4')).toBeTruthy();
    expect([asked('/start-checklist'), asked('/milestones')]).toEqual([1, 1]);
    first.unmount();
    wrap(<JobStartedScreen id={PID} />);
    await flush();
    expect([asked('/start-checklist'), asked('/milestones')]).toEqual([2, 2]);
  });

  it('an early question that failed is asked again by the page', async () => {
    let tries = 0;
    mockRequest.mockImplementation((path) => {
      if (path.endsWith('/milestones')) return Promise.resolve({ data: [] });
      tries += 1;
      return tries === 1 ? Promise.reject(new Error('lost')) : Promise.resolve(checklist([0]));
    });
    readJobStartAhead(PID);
    await flush();
    wrap(<JobStartedScreen id={PID} />);
    await flush();
    expect(screen.getByText('1 of 4')).toBeTruthy();
  });

  it('says what was just agreed while the list is still on its way, for that job only', async () => {
    jobStartHead.keep(PID, { quoteNumber: null, version: 1, total: '₹1,28,000' });
    await open(() => new Promise(() => undefined));
    expect(screen.getByText('₹1,28,000 agreed. Tatva does not handle this money.')).toBeTruthy();
    expect(screen.queryByTestId('start-checklist')).toBeNull();
    screen.unmount();
    jobStartHead.keep(HOME, { quoteNumber: null, version: 1, total: '₹1,28,000' });
    await open(() => new Promise(() => undefined));
    expect(screen.queryByTestId('job-started-head')).toBeNull();
    jobStartHead.clear();
  });

  it('a job on no project asks for one, and never picks it (fault 28)', async () => {
    await open(() => Promise.resolve({ ...checklist(), home_project_id: null }));
    const usual = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path, opts) =>
      path.startsWith('/home-projects?')
        ? Promise.resolve({
            items: [
              {
                id: HOME,
                name: 'Our flat',
                archived: false,
                plan_count: 0,
                updated_at: LATER,
                cover: null,
              },
            ],
            next_cursor: null,
          })
        : path.endsWith('/start-checklist/project')
          ? Promise.resolve(checklist())
          : usual(path, opts),
    );
    expect(screen.getAllByText(J.linkFirst)).toHaveLength(2);
    fireEvent.press(screen.getByTestId('start-invite_family'));
    await flush();
    expect(screen.getByText(J.linkShows)).toBeTruthy();
    expect(screen.getByTestId('link-new')).toBeTruthy();
    expect(posts()).toHaveLength(0);
    fireEvent.press(screen.getByTestId(`link-${HOME}`));
    expect(posts()).toHaveLength(0);
    expect(screen.getByText(J.linkOnce)).toBeTruthy();
    fireEvent.press(screen.getByTestId('link-save'));
    await flush();
    expect(posts()[0]![0]).toBe(`/projects/${PID}/start-checklist/project`);
    expect(posts()[0]![1]!.body).toEqual({ home_project_id: HOME });
    expect(screen.queryByTestId('link-project')).toBeNull();
    expect(screen.queryByText(J.linkFirst)).toBeNull();
  });

  it('with no milestones the dates can only be asked for (fault 31)', async () => {
    await open(() => Promise.resolve(checklist()));
    fireEvent.press(screen.getByTestId('start-confirm_start_date'));
    await flush();
    expect(screen.getByText(J.datesNone)).toBeTruthy();
    expect(screen.queryByTestId('dates-confirm')).toBeNull();
    expect(screen.getByTestId('dates-ask')).toBeTruthy();
  });

  it('the homeowner confirms the dates of the milestones they read (fault 31)', async () => {
    await open(() => Promise.resolve(checklist()));
    const stage = { id: A, title: 'Advance', due_date: '2027-01-05', status: 'planned' };
    const usual = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path, opts) =>
      path.endsWith('/milestones')
        ? Promise.resolve({ data: [{ ...stage, agreed_amount_paise: 100 }] })
        : path.endsWith('/start-checklist/dates')
          ? Promise.resolve(checklist([0]))
          : usual(path, opts),
    );
    screen.unmount();
    wrap(<JobStartedScreen id={PID} />);
    await flush();
    fireEvent.press(screen.getByTestId('start-confirm_start_date'));
    expect(screen.getAllByText('Advance')).toHaveLength(2);
    fireEvent.press(screen.getByTestId('dates-confirm'));
    await flush();
    expect(posts().at(-1)![0]).toBe(`/projects/${PID}/start-checklist/dates`);
    expect(posts().at(-1)![1]!.body).toEqual({
      milestones: [{ id: A, due_date: '2027-01-05' }],
    });
    expect(screen.getByText('1 of 4')).toBeTruthy();
  });

  it('opens the phone settings only when the phone will not ask again (fault 29)', async () => {
    const settings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    mockPermission.mockResolvedValueOnce('denied');
    await open(() => Promise.resolve(checklist()));
    fireEvent.press(screen.getByTestId('start-set_reminders'));
    await flush();
    expect(settings).not.toHaveBeenCalled();
    mockAllowed.mockResolvedValueOnce({ status: 'denied', canAskAgain: false });
    fireEvent.press(screen.getByTestId('start-set_reminders'));
    await flush();
    expect(settings).toHaveBeenCalledTimes(1);
  });

  it('the milestones screen says what is in no stage, only with the studio on', async () => {
    const active = {
      ...project(),
      status: 'active' as const,
      accepted_estimate_version: 1,
      accepted_at: LATER,
      accepted_total_paise: 9_000_000,
    };
    const stage = {
      id: A,
      milestone_key: B,
      seq: 1,
      title: 'Start',
      agreed_condition: '',
      agreed_amount_paise: 5_500_000,
      planned_date: '2027-01-04',
      due_date: '2027-01-04',
      status: 'planned',
      slip: { moves: 0, days: 0 },
      evidence_count: 0,
    };
    mockRequest.mockImplementation((path) =>
      Promise.resolve(path.endsWith('/milestones') ? { data: [stage] } : active),
    );
    const rest = QUOTE_WORDS.unstaged(formatInr(3_500_000));
    const { unmount } = wrap(<MilestonesScreen id={PID} />);
    await flush();
    expect(screen.getByText(rest)).toBeTruthy();
    unmount();
    mockOn = [];
    wrap(<MilestonesScreen id={PID} />);
    await flush();
    expect(screen.getByTestId('milestones-total')).toBeTruthy();
    expect(screen.queryByText(rest)).toBeNull();
  });

  it('before the acceptance it waits, and a stranger is told nothing', async () => {
    await open(() => Promise.reject(new ApiError('PROJECT_STATE', 409, 'r')));
    expect(screen.getByText('Waiting for acceptance')).toBeTruthy();
    screen.unmount();
    await open(() => Promise.reject(new ApiError('NOT_FOUND', 404, 'r')));
    expect(screen.queryByTestId('job-started')).toBeNull();
    expect(screen.queryByText(/Tatva does not handle/)).toBeNull();
  });
});
