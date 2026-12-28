import { fireEvent, screen, within } from '@testing-library/react-native';
import {
  diffEstimates,
  QUOTE_WORDS,
  type Estimate,
  type Project,
  type QuoteDocument,
} from '@tatva/contracts';
import { router } from 'expo-router';
import type * as ApiModule from '@/lib/api';
import { ApiError } from '@/lib/api';
import { inr, signedInr } from '@/lib/project-record';
import { ChangesScreen } from './ChangesScreen';
import { LATER, NINTH, PID, V1_LINES, estimate, numbered, project, summaryOf } from './fixtures';
import { flush, wrap } from './testing';

/** PR1.3 PR-03 Changes to accept: the changes, the accept sheet, terms only. */

type Opts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, opts?: Opts) => mockRequest(path, opts) } };
});
let mockStudio = false;
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => (mockStudio ? { quotation_studio: { state: 'on', missing: [] } } : {}),
}));
let mockOffline = false;
jest.mock('@/lib/connection', () => ({
  ...jest.requireActual<object>('@/lib/connection'),
  useIsOffline: () => mockOffline,
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
}));

const v1 = estimate({ status: 'accepted', decided_at: LATER });
// Version 2: a tall unit added, wall cabinet 10 to 8 running ft, quartz rate 450 to 520, ceiling removed.
const v2Lines = numbered([
  ...V1_LINES.slice(0, 4).map((l) =>
    l.line_no === 2 ? { ...l, quantity: 8 } : l.line_no === 3 ? { ...l, rate_paise: 52_000 } : l,
  ),
  V1_LINES[5]!,
  {
    line_key: '00000000-0000-4000-8000-000000000099',
    room: 'Kitchen',
    kind: 'item',
    label: 'Tall unit with pull-out larder',
    quantity: 1,
    unit: 'nos',
    rate_paise: 2_200_000,
    spec: { width_mm: 600, depth_mm: 560, height_mm: 2100 },
    source: null,
  },
]);
let to: Estimate;
let from: Estimate;
let p: Project;
let accept: () => Promise<unknown>;

beforeEach(() => {
  jest.clearAllMocks();
  mockStudio = false;
  mockOffline = false;
  from = v1;
  to = estimate({
    version: 2,
    sent_at: NINTH,
    lines: v2Lines,
    change_reason: 'Client asked for a tall unit. False ceiling moved to a later job.',
  });
  p = project({
    status: 'active',
    needs_me: ['review_change'],
    accepted_estimate_version: 1,
    accepted_at: LATER,
    current_estimate: summaryOf(to),
  });
  accept = () => Promise.resolve({ ...p, needs_me: [], accepted_estimate_version: 2 });
  mockRequest.mockImplementation((path) => {
    if (path === `/projects/${PID}`) return Promise.resolve(p);
    if (path === `/projects/${PID}/estimates/2/diff`)
      return Promise.resolve(diffEstimates(from, to));
    if (path === `/projects/${PID}/estimates/2`) return Promise.resolve(to);
    if (path === `/projects/${PID}/estimates/1`) return Promise.resolve(from);
    if (path === `/projects/${PID}/estimates/2/accept`) return accept();
    return Promise.reject(new Error(`unexpected ${path}`));
  });
});

const show = async () => {
  wrap(<ChangesScreen id={PID} version={2} />);
  await flush();
};

const rs = (paise: number) => ({ paise, display: inr(paise) });
/** Only what the changes page reads. */
const quoteOf = (over: object) =>
  ({
    status: 'accepted',
    chosen_fee_option_id: null,
    fee_options: [],
    milestones: [],
    totals: { total: rs(925_000), tax: rs(0) },
    ...over,
  }) as unknown as QuoteDocument;
const feeOption = {
  fee_option_id: '00000000-0000-4000-8000-0000000000f1',
  title: 'Site visits',
  scope: '',
  deliverables: '',
  exclusions: '',
  fee: rs(500_000),
  tax: rs(0),
  total: rs(500_000),
  agreed: rs(1_425_000),
  stages: [rs(570_000)],
};

describe('a quote whose fee options and stages changed (INT-06, faults 19 and 22)', () => {
  let after: QuoteDocument;
  beforeEach(() => {
    mockStudio = true;
    from = estimate({ status: 'accepted', decided_at: LATER });
    to = estimate({ version: 2, sent_at: NINTH });
    after = quoteOf({
      status: 'sent',
      fee_options: [feeOption],
      milestones: [
        { title: 'Work starts', amount: rs(370_000), percent: 40, planned_date: '2027-01-10' },
      ],
    });
    const plain = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path, opts) => {
      if (path === `/projects/${PID}/estimates/1/document`) return Promise.resolve(quoteOf({}));
      if (path === `/projects/${PID}/estimates/2/document`) return Promise.resolve(after);
      return plain(path, opts);
    });
  });

  it('names them with the total each option makes, and leads to the quote instead of Accept', async () => {
    await show();
    expect(screen.getByText('Changes to the quote')).toBeTruthy();
    expect(screen.queryByText(/No change/)).toBeNull();
    expect(screen.queryByText('GST changed')).toBeNull();
    expect(screen.getByText('Total with Site visits')).toBeTruthy();
    expect(screen.getByText(inr(to.total_paise + 500_000))).toBeTruthy();
    expect(
      within(screen.getByTestId(`changes-${QUOTE_WORDS.optionsChanged}`)).getByText(
        `Site visits, ${inr(500_000)}`,
      ),
    ).toBeTruthy();
    expect(
      within(screen.getByTestId(`changes-${QUOTE_WORDS.stagesChanged}`)).getByText(
        /^Work starts, 40%/,
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept changes' })).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: QUOTE_WORDS.chooseToAccept }));
    expect(router.push).toHaveBeenCalledWith(`/record/${PID}/estimate/2`);
  });

  it('counts the difference from what was agreed, the fee chosen with it included', async () => {
    p = { ...p, accepted_total_paise: from.total_paise + 500_000 };
    after = quoteOf({ status: 'sent' });
    await show();
    expect(screen.getByText(inr(from.total_paise + 500_000))).toBeTruthy();
    expect(screen.getByText(signedInr(-500_000))).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Accept changes' })).toBeTruthy();
  });

  it('once accepted, shows the total with the fee that was chosen and asks for no choice', async () => {
    p = { ...p, needs_me: [], accepted_estimate_version: 2 };
    after = quoteOf({ fee_options: [feeOption], chosen_fee_option_id: feeOption.fee_option_id });
    await show();
    expect(screen.getByText(inr(to.total_paise + 500_000))).toBeTruthy();
    expect(screen.queryByText('Total with Site visits')).toBeNull();
    expect(screen.queryByRole('button', { name: QUOTE_WORDS.chooseToAccept })).toBeNull();
  });

  it('shows no amount to accept when the quotes cannot be read', async () => {
    const answers = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path, opts) =>
      path.endsWith('/document') ? Promise.reject(new Error('down')) : answers(path, opts),
    );
    await show();
    expect(screen.queryByRole('button', { name: 'Accept changes' })).toBeNull();
    expect(screen.queryByText(/No change/)).toBeNull();
  });
});

describe('PR-03 changes to accept', () => {
  it('Changes: the reason, totals with a computed difference, added, changed, removed, unchanged', async () => {
    await show();
    expect(screen.getByText('Change to review')).toBeTruthy();
    expect(screen.getByText('Reason from Ankit Mehra')).toBeTruthy();
    expect(
      screen.getByText('Client asked for a tall unit. False ceiling moved to a later job.'),
    ).toBeTruthy();
    expect(screen.getByText('Agreed amount, version 1')).toBeTruthy();
    expect(screen.getByText('New total, version 2')).toBeTruthy();
    const delta = to.total_paise - from.total_paise;
    expect(screen.getByText(signedInr(delta))).toBeTruthy();
    const added = screen.getByTestId('changes-added');
    expect(within(added).getByText('Added, 1 line')).toBeTruthy();
    expect(within(added).getByText('Tall unit with pull-out larder')).toBeTruthy();
    const changed = screen.getByTestId('changes-changed');
    expect(within(changed).getByText('Changed, 2 lines')).toBeTruthy();
    expect(within(changed).getByText('Rs 19,000')).toBeTruthy(); // old amount, struck
    expect(
      within(changed).getByText('8 running ft at Rs 1,900 (Quantity was 10 running ft)'),
    ).toBeTruthy();
    expect(within(changed).getByText('26 sq ft at Rs 520 (Rate was Rs 450)')).toBeTruthy();
    const removed = screen.getByTestId('changes-removed');
    expect(within(removed).getByText('False ceiling, gypsum with cove')).toBeTruthy();
    expect(screen.getByText('3 lines as before')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Accept changes' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ask for changes' })).toBeTruthy();
  });

  it('a new version with fee options is opened as a quote, to choose one (INT-06)', async () => {
    accept = () =>
      Promise.reject(
        new ApiError('VALIDATION_FAILED', 400, 'r1', {
          issues: [{ path: '$.fee_option_id', rule: 'fee_option_required' }],
        }),
      );
    await show();
    fireEvent.press(screen.getByRole('button', { name: 'Accept changes' }));
    fireEvent.press(screen.getByTestId('accept-confirm'));
    await flush();
    expect(screen.getByText(QUOTE_WORDS.refused.fee_option_required)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept changes' })).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: QUOTE_WORDS.open }));
    expect(router.replace).toHaveBeenCalledWith(`/record/${PID}/estimate/2`);
  });

  it('Accept sheet: the same fixed line; accepting carries version 2 and its total', async () => {
    await show();
    fireEvent.press(screen.getByRole('button', { name: 'Accept changes' }));
    const sheet = screen.getByTestId('accept-sheet');
    expect(screen.getByText('Accept version 2?')).toBeTruthy();
    expect(
      within(sheet).getByText(
        `The new agreed amount with Ankit Mehra becomes ${inr(to.total_paise)}. Version 1 is kept in the record.`,
      ),
    ).toBeTruthy();
    expect(
      within(sheet).getByText(
        'Tatva records what you and Ankit Mehra agreed. Tatva does not collect, hold or release money.',
      ),
    ).toBeTruthy();
    fireEvent.press(screen.getByTestId('accept-confirm'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/projects/${PID}/estimates/2/accept`,
      expect.objectContaining({ body: { version: 2, total_paise: to.total_paise } }),
    );
    expect(router.replace).toHaveBeenCalledWith(`/record/${PID}`);
  });

  it('Stale on accept: the newer quote banner', async () => {
    accept = () => Promise.reject(new ApiError('ESTIMATE_STALE', 409, 'r'));
    await show();
    fireEvent.press(screen.getByRole('button', { name: 'Accept changes' }));
    fireEvent.press(screen.getByTestId('accept-confirm'));
    await flush();
    expect(screen.getByText('A newer quote arrived')).toBeTruthy();
    expect(screen.queryByTestId('changes-bar')).toBeNull();
  });

  it('offline, says why Accept changes is off', async () => {
    mockOffline = true;
    await show();
    expect(screen.getByRole('button', { name: 'Accept changes' })).toBeDisabled();
    expect(screen.getByText("You're offline. Connect to accept or decline.")).toBeTruthy();
  });

  it('Terms only: no line changed, the total unchanged, the terms old and new, Accept only', async () => {
    to = estimate({
      ...from,
      version: 2,
      status: 'sent',
      decided_at: null,
      sent_at: NINTH,
      change_reason: 'Split the last payment into two.',
      payment_terms:
        '40% when work starts, 40% when cabinets are installed, 10% at handover, 10% after the snag list is done.',
    });
    await show();
    expect(screen.getByText('Split the last payment into two.')).toBeTruthy();
    expect(screen.getByText('No change, Rs 1,26,378')).toBeTruthy();
    expect(screen.getByText('Payment terms changed')).toBeTruthy();
    expect(screen.getByText(from.payment_terms)).toBeTruthy();
    expect(screen.queryByTestId('changes-added')).toBeNull();
    expect(screen.getByRole('button', { name: 'Accept changes' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ask for changes' })).toBeNull();
  });
});
