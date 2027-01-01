import { describe, expect, it } from 'vitest';
import {
  blankDraftLine,
  draftSaver,
  keepConfirmed,
  lineTaxFrom,
  lineTaxValue,
  liveFigures,
  paiseAsText,
  paiseFromText,
  saveRefusal,
  sendProblems,
  storeProblems,
  withMethod,
  type DraftSaveState,
  type QuoteDraftBody,
} from './quote-draft';
import { formatInr } from './quotation-engine';
import type { QuoteDocument } from './quotation-studio';

/** INT-05 FR-3, FR-4 and FR-10. Every name and figure is a TEST FIXTURE. */
const K = '00000000-0000-4000-8000-0000000000d1';
const line = { ...blankDraftLine(K, 'Kitchen'), label: 'Loft', rate_paise: 100 };
const body = (over: Partial<QuoteDraftBody> = {}): QuoteDraftBody => ({
  lines: [line],
  payment_terms: '',
  gst_mode: 'exclusive',
  place_of_supply_state_code: null,
  document_discount: null,
  round_to_rupee: true,
  valid_until: null,
  milestones: [],
  ...over,
});
const stage = (title: string, planned_date: string, percent: number) => ({
  title,
  planned_date,
  amount: { basis: 'percent' as const, percent },
});

describe('liveFigures (INT-05 FR-3)', () => {
  const kitchen = { ...line, quantity: 2, rate_paise: 50_050, tax_rate_percent: 18 };
  const tiles = {
    ...withMethod({ ...line, line_key: 'tiles', label: 'Tiles' }, 'area'),
    length: 10,
    width: 12.5,
    rate_paise: 8_000,
    tax_rate_percent: 5,
    discount: { kind: 'percent' as const, percent: 10 },
  };
  const stored = { business: { gstin: '06ABCDE1234F1Z5' } } as unknown as QuoteDocument;
  const quote = (state: string | null) =>
    body({ lines: [kitchen, tiles], place_of_supply_state_code: state });

  it('gives items, GST rows, total and fee options, as the engine prices them', () => {
    const fee = {
      title: 'Design',
      basis: { method: 'fixed' as const, amount_paise: 100_000 },
      tax: { treatment: 'taxable' as const, rate_percent: 18 },
      scope: '',
      deliverables: '',
      exclusions: '',
    };
    const live = liveFigures(true, quote('06'), [fee], stored)!;
    // Kitchen 2 x 500.50 = 1,001.00. Tiles 125 x 80 = 10,000 less 10% = 9,000.00.
    expect([...live.amounts.values()]).toEqual([formatInr(100_100), formatInr(900_000)]);
    expect(live.tax_rows.map((r) => [r.rate_percent, r.tax.paise, r.igst])).toEqual([
      [5, 45_000, null],
      [18, 18_018, null],
    ]);
    // 10,001.00 + 450.00 + 180.18 = 10,631.18, to the rupee.
    expect(live.total.paise).toBe(1_063_100);
    expect(live.fees[0]!.paise).toBe(118_000);
    expect(liveFigures(true, quote('27'), [], stored)!.tax_rows[0]!.igst!.paise).toBe(45_000);
  });

  it('gives none while one would be a guess', () => {
    expect(liveFigures(true, body({ lines: [] }), [], stored)).toBeNull();
    // Registered, and the state is not known on this device yet.
    expect(liveFigures(true, quote('06'), [], null)).toBeNull();
    expect(liveFigures(false, body({ lines: [{ ...line, quantity: 0 }] }), [], null)).toBeNull();
    // Without a GSTIN there is nothing to wait for.
    expect(
      liveFigures(false, body({ lines: [{ ...line, quantity: 3 }] }), [], null)!.total.paise,
    ).toBe(300);
  });
});

describe('quote draft', () => {
  it('names the milestone and the fee option that is not finished', () => {
    const texts = storeProblems(
      body({ milestones: [stage('', '', 0), stage('Carpentry', '', 40)] }),
      [],
    ).map((p) => p.text);
    expect(texts).toEqual([
      'Milestone 1: give it a name.',
      'Milestone 1: choose a date.',
      'Milestone 1: enter its share.',
      'Carpentry: choose a date.',
    ]);
  });

  it('holds back milestones out of order, once, in the save and in the send (fault 17)', () => {
    const late = body({
      milestones: [stage('Start', '2027-02-01', 40), stage('Finish', '2027-01-01', 60)],
    });
    const said = [{ at: 'stage:1', text: 'Finish: this date is before the one above it.' }];
    expect(storeProblems(late, [])).toEqual(said);
    expect(
      sendProblems({ business_ready: true, needs_reason: false }, late, [], null, '', '2026-12-23'),
    ).toEqual(said);
    // A date not chosen yet is only asked for, never called early.
    expect(
      storeProblems(
        body({ milestones: [stage('Start', '', 40), stage('Finish', '2027-01-01', 60)] }),
        [],
      ).map((p) => p.text),
    ).toEqual(['Start: choose a date.']);
  });

  it('says why Tatva refused a save, from the rules it names', () => {
    const issues = (rule: string) => ({ issues: [{ path: '$.milestones', rule }] });
    // The job's own rule, and the pricing engine's two for the same thing.
    for (const rule of ['amounts_over_total', 'sum_over_payable', 'percent_over_100'])
      expect(saveRefusal('VALIDATION_FAILED', issues(rule))).toMatch(
        /^The milestones come to more than the total\./,
      );
    expect(saveRefusal('VALIDATION_FAILED', issues('dates_out_of_order'))).toMatch(/date before/);
    expect(saveRefusal('BLOCKED_TEXT')).toMatch(/^Remove phone numbers/);
    expect(saveRefusal('PROJECT_STATE', { issues: [null] })).toMatch(/^Tatva could not save/);
  });

  it('reads amounts as whole paise, never through a fraction', () => {
    expect(paiseFromText('1,250.5')).toBe(125050);
    expect(paiseFromText('0.29')).toBe(29);
    expect(['', '-1', '1.234', 'abc'].map(paiseFromText)).toEqual([null, null, null, null]);
    expect([paiseAsText(125050), paiseAsText(12500)]).toEqual(['1250.50', '125']);
  });

  it('never guesses a GST rate, and keeps the choice made', () => {
    expect(lineTaxValue(line)).toBe('');
    expect(lineTaxFrom('taxable:18')).toEqual({ tax_treatment: 'taxable', tax_rate_percent: 18 });
    expect(lineTaxFrom('exempt')).toEqual({ tax_treatment: 'exempt', tax_rate_percent: null });
  });

  it('keeps only what the pricing method uses', () => {
    expect(withMethod({ ...line, length: 2, width: 3 }, 'lump_sum')).toMatchObject({
      unit: 'lot',
      quantity: null,
      length: null,
    });
    expect(withMethod(line, 'area')).toMatchObject({ unit: 'sq_ft', quantity: null });
  });

  it('says what stops a save', () => {
    expect(storeProblems(body(), [])).toEqual([]);
    const area = withMethod(line, 'area');
    expect(storeProblems(body({ lines: [area] }), [])[0]?.at).toBe(`line:${K}`);
    const stages = [stage('A', '2027-01-01', 60), stage('B', '2027-02-01', 41)];
    expect(storeProblems(body({ milestones: stages }), [])[0]?.text).toContain('100%');
  });

  it('keeps a confirmed stage: put back in a kept copy, its passed date no reason to wait', () => {
    const done = { ...stage('Done', '2026-01-01', 40), milestone_key: K };
    const next = stage('Next', '2099-02-01', 60);
    const draft = { body: body({ milestones: [done, next] }), confirmed_stages: [K] };
    expect(keepConfirmed([next], draft)).toEqual([done, next]);
    expect(keepConfirmed([done, next], draft)).toEqual([done, next]);
    expect(keepConfirmed([next], { body: draft.body })).toEqual([next]);
    const texts = (confirmed_stages?: string[]) =>
      sendProblems(
        { business_ready: true, needs_reason: false, confirmed_stages },
        draft.body,
        [],
        null,
        '',
        '2026-12-27',
      ).map((p) => p.text);
    expect(texts([K])).toEqual([]);
    expect(texts()).toEqual(['Done: this date has passed.']);
  });

  it('says once that many lines charge GST without a GSTIN, and leads to the business details', () => {
    const ids = [1, 2, 3].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
    const of = (n: number) =>
      sendProblems(
        { business_ready: true, needs_reason: false },
        body({ lines: ids.slice(0, n).map((line_key) => ({ ...line, line_key })) }),
        [],
        {
          issues: ids.slice(0, n).map((line_id) => ({
            code: 'tax_on_unregistered_supplier' as const,
            line_id,
            message: 'Add your GSTIN before charging GST.',
          })),
        },
        '',
        '2026-12-23',
      );
    expect(of(3)).toEqual([
      {
        at: 'business',
        text: '3 lines charge GST. Add your GSTIN first, or take GST off those lines.',
      },
    ]);
    // One line still names itself and opens itself.
    expect(of(1).map((p) => p.at)).toEqual([`line:${ids[0]}`]);
  });

  it('lists what is open before a send, each with its place', () => {
    const all = sendProblems(
      { business_ready: false, needs_reason: true },
      body({
        lines: [{ ...line, rate_paise: 0 }],
        milestones: [stage('A', '2027-02-01', 50), stage('B', '2027-01-01', 50)],
      }),
      [],
      { issues: [{ code: 'line_tax_rate_missing', line_id: K, message: 'Choose the GST rate.' }] },
      '',
      '2026-12-23',
    );
    expect(all.map((p) => p.at)).toEqual([
      'business',
      'stage:1',
      `line:${K}`,
      `line:${K}`,
      'reason',
    ]);
    expect(
      sendProblems(
        { business_ready: true, needs_reason: false },
        body(),
        [],
        null,
        '',
        '2026-12-23',
      ),
    ).toEqual([]);
  });
});

describe('draft saver (FR-10)', () => {
  const rig = () => {
    const states: DraftSaveState[] = [];
    const sent: string[] = [];
    const answers: { ok: () => void; fail: () => void }[] = [];
    let due: (() => void) | null = null;
    const saver = draftSaver({
      save: (b) => {
        sent.push(b.payment_terms);
        return new Promise((resolve, reject) =>
          answers.push({
            ok: () => resolve({} as QuoteDocument),
            fail: () => reject(new Error('offline')),
          }),
        );
      },
      onState: (s) => states.push(s),
      later: (fn) => {
        due = fn;
        return () => (due = null);
      },
    });
    return { states, sent, answers, saver, run: () => due?.(), waiting: () => due !== null };
  };
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it('sends one save at a time and then the newest words', async () => {
    const t = rig();
    t.saver.change(body({ payment_terms: 'a' }), []);
    t.run();
    t.saver.change(body({ payment_terms: 'b' }), []);
    t.saver.change(body({ payment_terms: 'c' }), []);
    expect(t.sent).toEqual(['a']);
    t.answers[0]!.ok();
    await settle();
    expect(t.sent).toEqual(['a', 'c']);
    expect(t.states).not.toContain('saved');
    t.answers[1]!.ok();
    await settle();
    expect(t.states.at(-1)).toBe('saved');
  });

  it('keeps the words after a failed save and sends them on the next try', async () => {
    const t = rig();
    t.saver.change(body({ payment_terms: 'a' }), []);
    const first = t.saver.flush();
    t.answers[0]!.fail();
    expect(await first).toBe(false);
    expect(t.states.at(-1)).toBe('failed');
    const again = t.saver.flush();
    t.answers[1]!.ok();
    expect(await again).toBe(true);
    expect(t.sent).toEqual(['a', 'a']);
  });

  it('does not send a draft that cannot be stored', async () => {
    const t = rig();
    t.saver.change(body({ lines: [blankDraftLine(K, null)] }), []);
    expect(t.waiting()).toBe(false);
    expect(await t.saver.flush()).toBe(false);
    expect(t.sent).toEqual([]);
    expect(t.states.at(-1)).toBe('unsaved');
  });
});
