import { act, fireEvent, screen, within } from '@testing-library/react-native';
import {
  blankDraftLine,
  CONFIRMED_STAGE_MISSING,
  QUOTE_BUILDER_WORDS as B,
  QUOTE_WORDS as Q,
  type Money,
  type QuoteDocument,
  type QuoteDraft,
} from '@tatva/contracts';
import { router } from 'expo-router';
import type * as ReactModule from 'react';
import type * as ApiModule from '@/lib/api';
import { ApiError, NetworkError } from '@/lib/api';
import { quoteDraftStore } from '@/lib/quote-draft-store';
import { flush, wrap } from '../project-record/testing';
import { ProQuotesScreen } from './ProQuotesScreen';
import { QuoteBuilderScreen } from './QuoteBuilderScreen';
import { QuoteDetailsScreen, RateLibraryScreen } from './QuoteSetupScreens';

/** INT-05, the professional's side on the phone. Every name and figure is a TEST FIXTURE. */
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
const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => ({
  Paths: { document: 'doc' },
  Directory: class {},
  File: class {
    name: string;
    constructor(_dir: string, name: string) {
      this.name = name;
    }
    get exists() {
      return mockFiles.has(this.name);
    }
    create() {
      mockFiles.set(this.name, '');
    }
    write(t: string) {
      mockFiles.set(this.name, t);
    }
    text() {
      return Promise.resolve(mockFiles.get(this.name) ?? '');
    }
    delete() {
      mockFiles.delete(this.name);
    }
  },
}));

const JOB = '00000000-0000-4000-8000-0000000000c1';
const K = '00000000-0000-4000-8000-0000000000c2';
const m = (n: number): Money => ({ paise: n * 100, display: `₹${n.toLocaleString('en-IN')}` });
const doc = (issues: object[] = []) =>
  ({
    version: 1,
    status: 'draft',
    rooms: [],
    tax_rows: [],
    fee_options: [],
    milestones: [],
    totals: { subtotal: m(500), discount: m(0), tax: m(90), round_off: m(0), total: m(590) },
    issues,
  }) as unknown as QuoteDocument;
const draft = (over: Partial<QuoteDraft> = {}): QuoteDraft => ({
  job_id: JOB,
  job_title: 'Kitchen',
  client_name: 'Asha',
  version: 1,
  saved: true,
  needs_reason: false,
  business_ready: true,
  gst_registered: true,
  body: {
    lines: [{ ...blankDraftLine(K, 'Kitchen'), label: 'Loft', rate_paise: 50_000 }],
    payment_terms: '',
    gst_mode: 'exclusive',
    place_of_supply_state_code: '06',
    document_discount: null,
    round_to_rupee: true,
    valid_until: '2099-01-20',
    milestones: [],
  },
  fee_options: [],
  document: doc(),
  ...over,
});
const offlineError = () => new NetworkError('r', false);

let served: QuoteDraft;
let saving: () => Promise<unknown>;
beforeEach(() => {
  jest.useFakeTimers();
  mockFiles.clear();
  mockOn = ['quotation_studio'];
  served = draft();
  saving = () => Promise.resolve(doc());
  jest.mocked(router.push).mockReset();
  jest.mocked(router.replace).mockReset();
  mockRequest.mockReset();
  mockRequest.mockImplementation((path, o) => {
    if (o?.method === 'PUT') return saving();
    if (path.endsWith('/draft/priced')) return Promise.resolve(served);
    if (path === '/pro/rate-library') return Promise.resolve({ project_types: [] });
    if (path.endsWith('/draft/send')) return Promise.resolve({ version: 1 });
    return Promise.reject(new ApiError('NOT_FOUND', 404, 'r'));
  });
});
afterEach(() => jest.useRealTimers());
const calls = (method: string) => mockRequest.mock.calls.filter(([, o]) => o?.method === method);
const later = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
const confirmSend = async () => {
  fireEvent.press(screen.getAllByLabelText(B.send)[0]!);
  await flush();
};
const typeName = (text: string) => {
  fireEvent.press(screen.getByLabelText(/^(Loft|Item with no name)/));
  fireEvent.changeText(screen.getByTestId('line-name'), text);
};

it('keeps what was typed on the phone until Tatva has it, and says which is true', async () => {
  wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  expect(screen.getByText('₹590')).toBeTruthy();
  typeName('Wardrobe');
  expect(screen.getByTestId('save-state')).toHaveTextContent(new RegExp(B.notSaved));
  expect(screen.queryByText('₹590')).toBeNull();
  expect((await quoteDraftStore.read(JOB))?.body.lines[0]?.label).toBe('Wardrobe');
  await later(1_000);
  expect(JSON.stringify(calls('PUT')[0]![1]!.body)).toContain('Wardrobe');
  expect(calls('PUT')[1]![0]).toMatch(/fee-options$/);
  expect(screen.getByTestId('save-state')).toHaveTextContent(B.saved);
  expect(await quoteDraftStore.read(JOB)).toBeNull();
});

it('the total and the item follow a changed rate before Tatva has it (FR-3)', async () => {
  served = draft({ gst_registered: false });
  wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  fireEvent.press(screen.getByLabelText(/^Loft/));
  fireEvent.changeText(screen.getByTestId('line-rate'), '1250');
  expect(calls('PUT')).toHaveLength(0);
  expect(screen.getByTestId('save-state')).toHaveTextContent(new RegExp(B.notSaved));
  // The item, the page's total, and the sheet's own: the page's is hidden while the sheet is up.
  expect(screen.getAllByText('Rs 1,250.00')).toHaveLength(3);
  expect(within(screen.getByTestId('sheet-total')).getByText('Rs 1,250.00')).toBeTruthy();
  await later(1_000);
  expect(within(screen.getByTestId('sheet-total')).getByText('₹590')).toBeTruthy();
  fireEvent.press(screen.getByText('Done'));
  expect(screen.queryByTestId('sheet-total')).toBeNull();
  expect(screen.getByText('₹590')).toBeTruthy();
});

it('a refused save says why once, in the line that stays in view', async () => {
  const why = /come to more than the total/;
  saving = () =>
    Promise.reject(
      new ApiError('VALIDATION_FAILED', 422, 'r', { issues: [{ rule: 'sum_over_payable' }] }),
    );
  wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  typeName('Wardrobe');
  await later(1_000);
  expect(screen.getByTestId('save-state')).toHaveTextContent(why);
  expect(screen.getAllByText(why)).toHaveLength(1);
});

it('opens the kept work without a connection, and never says it is saved', async () => {
  saving = () => Promise.reject(offlineError());
  const first = wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  typeName('Wardrobe');
  await later(1_000);
  expect(screen.getByTestId('save-state')).toHaveTextContent(new RegExp(B.notSaved));
  first.unmount();
  mockRequest.mockImplementation(() => Promise.reject(offlineError()));
  wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  expect(screen.getByText('Wardrobe')).toBeTruthy();
  expect(screen.queryByText(B.saved)).toBeNull();
});

it('keeps what changed in this version when the page is left, until it is sent (fault 120)', async () => {
  served = draft({ version: 2, needs_reason: true });
  const field = () => screen.getByLabelText(new RegExp(`^${B.reason}`));
  const first = wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  fireEvent.changeText(field(), 'Deeper shelves');
  first.unmount();
  const second = wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  expect(field().props.value).toBe('Deeper shelves');
  second.unmount();
  // The next version asks again: these words belong to the one they were written for.
  served = draft({ version: 3, needs_reason: true });
  wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  expect(field().props.value).toBe('');
});

it('asks which copy to go on with when the quote changed elsewhere', async () => {
  quoteDraftStore.write(JOB, {
    draft: draft(),
    body: { ...draft().body, payment_terms: 'Mine' },
    fees: [],
  });
  served = draft({ body: { ...draft().body, payment_terms: 'Theirs' } });
  wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  expect(screen.getByTestId('quote-two-copies')).toBeTruthy();
  expect(calls('PUT')).toEqual([]);
  fireEvent.press(screen.getByText('Use the copy on this phone'));
  await later(1_000);
  expect(calls('PUT')[0]![1]!.body).toMatchObject({ payment_terms: 'Mine' });
});

it('never takes its own earlier save for a change made somewhere else (fault 118)', async () => {
  // Tatva hands back what it stored.
  saving = () => {
    const sent = [...calls('PUT')].reverse().find(([p]) => p.endsWith('/priced'))![1]!.body;
    served = draft({ body: sent as QuoteDraft['body'] });
    return Promise.resolve(doc());
  };
  const first = wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  typeName('Wardrobe');
  await later(1_000);
  expect(await quoteDraftStore.read(JOB)).toBeNull();
  // Typed after that save, and the page is left before the next one.
  fireEvent.changeText(screen.getByTestId('line-name'), 'Wardrobe, oak');
  first.unmount();
  wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  expect(screen.queryByTestId('quote-two-copies')).toBeNull();
  await later(1_000);
  expect(JSON.stringify(calls('PUT').at(-2)![1]!.body)).toContain('Wardrobe, oak');
});

it('asks which copy only once', async () => {
  quoteDraftStore.write(JOB, {
    draft: draft(),
    body: { ...draft().body, payment_terms: 'Mine' },
    fees: [],
  });
  served = draft({ body: { ...draft().body, payment_terms: 'Theirs' } });
  saving = () => Promise.reject(offlineError());
  const first = wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  fireEvent.press(screen.getByText('Use the copy on this phone'));
  await later(1_000);
  first.unmount();
  wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  expect(screen.queryByTestId('quote-two-copies')).toBeNull();
  expect((await quoteDraftStore.read(JOB))?.body.payment_terms).toBe('Mine');
});

it('lists what is open, opens the part to put right, and does not send', async () => {
  served = draft({
    document: doc([{ code: 'line_tax_rate_missing', line_id: K, message: 'Choose the GST rate.' }]),
  });
  wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  fireEvent.press(screen.getByLabelText(B.send));
  await flush();
  expect(screen.getByTestId('quote-issues')).toHaveTextContent(/Loft: Choose the GST rate\./);
  expect(calls('POST')).toEqual([]);
  fireEvent.press(screen.getByLabelText(`${B.goTo}: Loft: Choose the GST rate.`));
  expect(screen.getByTestId('line-name').props.value).toBe('Loft');
});

it('says what is missing, not the connection, when that is why it is not saved', async () => {
  wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  typeName('');
  await later(1_000);
  expect(screen.getByTestId('save-state')).toHaveTextContent(/Give this item a name/);
  expect(screen.getByTestId('save-state')).not.toHaveTextContent(/connected/);
});

it('asks for no GST rate when the business has no GSTIN', async () => {
  served = draft({ gst_registered: false });
  served.body.lines = served.body.lines.map((l) => ({ ...l, tax_rate_percent: null }));
  wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  fireEvent.press(screen.getByLabelText(/^Loft/));
  expect(screen.getByTestId('line-name')).toBeTruthy();
  const withNone = screen.getAllByLabelText(new RegExp(`^${Q.gst}`)).length;
  screen.unmount();
  // The other GST label is the row in the total.
  served = draft();
  wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  fireEvent.press(screen.getByLabelText(/^Loft/));
  expect(screen.getAllByLabelText(new RegExp(`^${Q.gst}`))).toHaveLength(withNone + 1);
});

it('stops asking for business details once they are filled in', async () => {
  const before = draft({ business_ready: false });
  mockRequest.mockImplementationOnce(() => Promise.resolve(before));
  wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  expect(screen.queryByText(B.detailsNeeded)).toBeNull();
});

it('sends once and opens the sent quote', async () => {
  wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  fireEvent.press(screen.getByLabelText(B.send));
  await flush();
  // Asked first: nothing has gone to the client yet.
  expect(calls('POST')).toEqual([]);
  expect(screen.getByText(B.sendTitle(served.client_name))).toBeTruthy();
  await confirmSend();
  expect(calls('POST').map(([p]) => p)).toEqual([`/projects/${JOB}/estimates/draft/send`]);
  expect(router.replace).toHaveBeenCalledWith(`/record/${JOB}/estimate/1`);
});

it('stores a revision nobody has changed before it asks, so the total is there', async () => {
  served = draft({ document: null, saved: false, version: 2 });
  wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  fireEvent.press(screen.getByLabelText(B.send));
  await flush();
  expect(calls('PUT')).not.toEqual([]);
  expect(screen.getByText(/version 2 with a total of ₹590/)).toBeTruthy();
});

it('shows what each item and the whole come to when a new version is opened', async () => {
  served = draft({ document: null, saved: false, version: 2, gst_registered: false });
  wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  expect(calls('PUT')).toEqual([]);
  expect(screen.queryByText(/The total shows once/)).toBeNull();
  expect(screen.getAllByText('Rs 500.00').length).toBeGreaterThan(1);
});

it('waits for the stored figures when GST needs the state the business is registered in', async () => {
  served = draft({ document: null, saved: false, version: 2 });
  wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  expect(screen.getByText(/The total shows once/)).toBeTruthy();
});

it('names the options its milestones do not fit when the quote is not sent', async () => {
  const answer = mockRequest.getMockImplementation()!;
  mockRequest.mockImplementation((path, o) =>
    path.endsWith('/draft/send')
      ? Promise.reject(
          new ApiError('PROJECT_STATE', 409, 'r', {
            reason: 'stages_over_option',
            options: ['Lite', 'Basic'],
          }),
        )
      : answer(path, o),
  );
  wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  fireEvent.press(screen.getByLabelText(B.send));
  await flush();
  await confirmSend();
  expect(screen.getByText(/more than "Lite" and "Basic"/)).toBeTruthy();
  expect(router.replace).not.toHaveBeenCalled();
});

it('a confirmed stage cannot be changed or removed, and a refused send names it', async () => {
  const done = {
    milestone_key: K,
    title: 'Shelf fitted',
    planned_date: '2026-01-01',
    amount: { basis: 'fixed' as const, amount_paise: 600_000 },
  };
  const other = { ...done, milestone_key: JOB, title: 'Doors', planned_date: '2099-01-01' };
  served = draft({ confirmed_stages: [K] });
  served = { ...served, body: { ...served.body, milestones: [done, other] } };
  const answer = mockRequest.getMockImplementation()!;
  mockRequest.mockImplementation((path, o) =>
    path.endsWith('/draft/send')
      ? Promise.reject(
          new ApiError('VALIDATION_FAILED', 400, 'r', {
            issues: [
              { path: '$.milestones', rule: CONFIRMED_STAGE_MISSING, stage: 'Shelf fitted' },
            ],
          }),
        )
      : answer(path, o),
  );
  wrap(<QuoteBuilderScreen id={JOB} />);
  await flush();
  fireEvent.press(screen.getByLabelText(/^Shelf fitted/));
  expect(screen.getByText(B.stageConfirmed)).toBeTruthy();
  expect(screen.queryByLabelText('Amount in rupees')).toBeNull();
  expect(screen.queryByLabelText(B.removeLine('Shelf fitted'))).toBeNull();
  fireEvent.press(screen.getByLabelText(/^Doors/));
  expect(screen.queryByText(B.stageConfirmed)).toBeNull();
  expect(screen.getByLabelText(B.removeLine('Doors'))).toBeTruthy();
  // Its date has passed, which is no reason to hold the send back.
  fireEvent.press(screen.getByLabelText(B.send));
  await flush();
  await confirmSend();
  expect(screen.getByText(B.stageMissing(['Shelf fitted']))).toBeTruthy();
});

it('lists quotes with what happened, and an indication is never an acceptance', async () => {
  mockRequest.mockResolvedValue({
    items: [
      {
        job_id: JOB,
        job_title: 'Kitchen',
        client_name: 'Asha',
        version: 2,
        quote_number: 'QT/1',
        status: 'sent',
        total: m(590),
        valid_until: null,
        view_count: 3,
        last_viewed_at: null,
        indicated_option: 'Design only',
        decline_reason: null,
      },
      {
        job_id: K,
        job_title: 'Wardrobes',
        client_name: 'Meera',
        version: 1,
        quote_number: 'QT/2',
        status: 'sent',
        total: m(300),
        valid_until: null,
        view_count: 1,
        last_viewed_at: '2026-12-26T10:35:00.000Z',
        indicated_option: null,
        decline_reason: null,
      },
    ],
    to_start: [{ job_id: K, job_title: 'Bath', client_name: 'Ravi' }],
  });
  wrap(<ProQuotesScreen />);
  await flush();
  expect(screen.getByText(B.viewed(3))).toBeTruthy();
  // INT-05 FR-5: when it was last opened, in India's time.
  expect(screen.getByText('Link opened 1 time, last on Sat 26 Dec 2026, 4:05 pm')).toBeTruthy();
  expect(screen.getByText(/This is not an acceptance/)).toBeTruthy();
  fireEvent.press(screen.getByText('Ravi, Bath'));
  expect(router.push).toHaveBeenCalledWith(`/record/${K}/edit`);
});

it('takes the state from the GSTIN and says which detail is wrong', async () => {
  mockRequest.mockResolvedValue({ profile: null });
  wrap(<QuoteDetailsScreen />);
  await flush();
  fireEvent.changeText(screen.getByLabelText(/^GSTIN/), 'bad');
  fireEvent.press(screen.getByLabelText('Save'));
  await flush();
  expect(screen.getByText('Enter the business name.')).toBeTruthy();
  expect(screen.getByText('Check the GSTIN: 15 letters and numbers.')).toBeTruthy();
  expect(calls('PUT')).toEqual([]);
});

it('shows nothing of the studio while its switch is off', async () => {
  mockOn = [];
  wrap(<RateLibraryScreen />);
  await flush();
  expect(screen.queryByText(B.ratesHelp)).toBeNull();
  // Switched off is not "ask the owner to invite you": there is no owner to ask.
  expect(screen.getByText("This part of Tatva isn't available yet.")).toBeTruthy();
  expect(screen.queryByText('You do not have access to this project')).toBeNull();
});
