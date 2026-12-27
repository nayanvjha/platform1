import {
  formatInr,
  type ProposalBlocker,
  type ProposalContent,
  type ProposalDesk,
  type ProposalDifference,
  type ProposalState,
  type ProposalView,
  type QuoteDocument,
} from '@tatva/contracts';
import { recordedRoom } from '@/components/room/testing/recorded-room';

/** A made-up proposal, for unit tests only. */
const money = (paise: number) => ({ paise, display: formatInr(paise) });
const content: ProposalContent = {
  title: 'Calm oak bedroom',
  pieces: [
    { piece: 'Wardrobe', facts: ['2,100 mm wide', 'Hinged doors'], amount_paise: 9_000_00 },
    { piece: 'Bed', facts: ['Queen size'], amount_paise: 1_000_00 },
  ],
  left_out: ['Screws'],
  not_included: ['Curtains'],
  plan: recordedRoom().versions[0]!.scene,
};
const difference: ProposalDifference = {
  version: 1,
  changes: [
    {
      piece: 'Wardrobe',
      from: { facts: ['2,100 mm wide', 'Hinged doors'], amount_paise: 9_000_00 },
      to: { facts: ['2,100 mm wide', 'Sliding doors'], amount_paise: 10_000_00 },
    },
  ],
  same: ['Bed'],
  from_total: money(11_800_00),
  to_total: money(12_980_00),
  difference: money(1_180_00),
};

export const fakeDesk = (o: {
  blockers?: ProposalBlocker[];
  state_code?: string | null;
  since?: boolean;
}): ProposalDesk => ({
  now: {
    design_version: 1,
    content,
    subtotal: money(10_000_00),
    gst_percent: 18,
    total: money(11_800_00),
  },
  blockers: o.blockers ?? [],
  look_at: ['The study table is 958 mm in front of the wardrobe.'],
  job: null,
  proposals: [],
  current: null,
  since_agreed: o.since ? difference : null,
  state_code: o.state_code === undefined ? '06' : o.state_code,
  payment_terms: '',
});

export const fakeView = (state: ProposalState): ProposalView => ({
  document: {
    version: 1,
    quote_number: 'NEEM/1',
    valid_until: '2027-01-20',
    payment_terms: 'Half to begin.',
    payment_instructions: '',
    terms: '',
    business: { business_name: 'Neem Interiors', address: '12 Made-up Road', gstin: null },
    tax_rows: [{ rate_percent: 18 }],
    totals: {
      subtotal: money(10_000_00),
      discount: money(0),
      tax: money(1_800_00),
      round_off: money(0),
      total: money(11_800_00),
    },
  } as unknown as QuoteDocument,
  content,
  fingerprint: 'a'.repeat(64),
  state,
  answers:
    state === 'agreed'
      ? [{ kind: 'approved', name: 'Asha Rao', note: null, at: '2026-12-27T04:00:00.000Z' }]
      : [],
  recorded_by_firm: false,
  since_agreed: null,
});
