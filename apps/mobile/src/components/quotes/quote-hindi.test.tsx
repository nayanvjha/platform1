import { act, screen } from '@testing-library/react-native';
import { formatInr, QUOTE_BUILDER_WORDS, QUOTE_WORDS, QuoteDocument } from '@tatva/contracts';
import { resetLocale, setLocaleOverride } from '@/lib/i18n';
import { wrap } from '../project-record/testing';
import { QW, SHARE } from './quote-copy';
import { CompareTable } from './QuoteCompareScreen';
import { QuoteDocumentView } from './QuoteDocumentView';
import { QuoteShareActions } from './QuoteShareActions';

// The quote a member reads, in the Hindi draft. Every name and figure is a TEST FIXTURE.
jest.mock('@/lib/connection', () => ({
  ...jest.requireActual<object>('@/lib/connection'),
  useIsOffline: () => false,
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
}));
afterEach(() => resetLocale());

const m = (paise: number) => ({ paise, display: formatInr(paise) });
const id = '00000000-0000-4000-8000-000000000001';
const doc = QuoteDocument.parse({
  title: 'Estimate',
  version: 2,
  status: 'sent',
  quote_number: null,
  sent_on: '2026-12-01',
  valid_until: '2026-12-31',
  expired: false,
  business: null,
  business_note: null,
  professional_verified: true,
  rooms: [
    {
      room: null,
      total: m(100_000),
      lines: [
        {
          line_id: id,
          kind: 'item',
          label: 'TEST item',
          description: null,
          unit: 'nos',
          quantity: 1,
          length: null,
          width: null,
          rate: m(100_000),
          discount: m(0),
          amount: m(100_000),
          tax_treatment: 'taxable',
          tax_rate_percent: 18,
        },
      ],
    },
  ],
  totals: {
    subtotal: m(100_000),
    discount: m(0),
    tax: m(0),
    round_off: m(0),
    total: m(100_000),
  },
  tax_rows: [],
  fee_options: [],
  milestones: [{ title: 'TEST stage', amount: m(60_000), planned_date: '2027-01-04' }],
  amount_in_words: '',
  payment_terms: 'TEST terms',
  terms: '',
  payment_instructions: '',
  notes: [],
  issues: [],
});

it('the quote reads in Hindi; the money notes stay as they are', async () => {
  await act(() => setLocaleOverride('hi'));
  wrap(<QuoteDocumentView doc={doc} name="Meera" chosen={null} />);
  for (const words of [
    'संस्करण 2',
    'पूरा घर',
    'GST से पहले',
    'पड़ाव',
    'पैसे देने की शर्तें, जो आप दोनों ने तय कीं',
    'Rs 400 अभी किसी चरण में नहीं है।',
  ])
    expect(screen.getByText(words.replace('Rs 400', formatInr(40_000)))).toBeTruthy();
  expect(screen.getByText(QUOTE_WORDS.record)).toBeTruthy();
  expect(screen.getByText(QUOTE_WORDS.milestonesNote)).toBeTruthy();
});

it('the share buttons and the comparison read in Hindi', async () => {
  await act(() => setLocaleOverride('hi'));
  wrap(
    <>
      <QuoteShareActions
        jobId="j"
        version={1}
        quoteNumber={null}
        business="TEST"
        validUntil={null}
        homeowner
      />
      <CompareTable
        data={{
          jobs: [
            {
              job_id: id,
              professional_name: 'TEST pro',
              version: 1,
              total: m(100_000),
              difference: null,
              tax: m(0),
              discount: m(0),
              accepted: null,
              expired: false,
              valid_until: null,
              fee_options: [],
            } as never,
          ],
          rooms: [],
        }}
      />
    </>,
  );
  for (const words of ['PDF लें', 'कुल रकम', 'यह कोटेशन खोलें', 'छूट'])
    expect(screen.getByText(words)).toBeTruthy();
});

it('English is the shared words, character for character', () => {
  const same = (mine: unknown, theirs: unknown, key: string) => {
    if (typeof mine !== 'function') return expect([key, mine]).toEqual([key, theirs]);
    const args = ['A', 'B', 'C'];
    const call = (f: unknown, a: unknown[]) => (f as (...x: unknown[]) => unknown)(...a);
    expect([key, call(mine, args)]).toEqual([key, call(theirs, args)]);
  };
  const theirs = QUOTE_WORDS as unknown as Record<string, unknown>;
  for (const [key, mine] of Object.entries(QW)) {
    // Words the shared set does not hold: the phone's own.
    if (key === 'openNamed' || theirs[key] === undefined) continue;
    same(mine, theirs[key], key);
  }
  expect(QW.number(null, 2)).toBe(QUOTE_WORDS.number(null, 2));
  expect(QW.stagesOverAccept('')).toBe(QUOTE_WORDS.stagesOverAccept(''));
  expect(QW.acceptedWith(null)).toBe(QUOTE_WORDS.acceptedWith(null));
  expect(SHARE.copyLink).toBe(QUOTE_BUILDER_WORDS.copyLink);
  expect(SHARE.whatsapp).toBe(QUOTE_BUILDER_WORDS.whatsapp);
  expect(SHARE.pdf).toBe(QUOTE_BUILDER_WORDS.pdf);
  expect(QW.open).toBe('Open this quote');
});
