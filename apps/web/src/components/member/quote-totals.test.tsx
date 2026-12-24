// @vitest-environment jsdom
import { formatInr, QUOTE_WORDS as Q, QuoteDocument, type Money } from '@tatva/contracts';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { QuoteView } from './QuoteView';

/**
 * INT-05 AC-4 (QX-2): every figure on the web quote view is the server document's own, over 12
 * documents. Every name and figure is a TEST FIXTURE.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const m = (paise: number): Money => ({ paise, display: formatInr(paise) });
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Twelve shapes: one or two rooms, with and without discount, IGST, round off and fee options. */
function fixture(i: number): QuoteDocument {
  const rooms = Array.from({ length: (i % 2) + 1 }, (_, r) => {
    const amount = 1_234_500 * i + 77_700 * (r + 1) + r;
    return {
      room: r ? 'Living room' : 'Kitchen',
      total: m(amount),
      lines: [
        {
          line_id: uuid(i * 10 + r),
          kind: 'item' as const,
          label: `TEST item ${i}-${r}`,
          description: null,
          unit: 'nos',
          quantity: 1,
          length: null,
          width: null,
          rate: m(amount + 3),
          discount: m(0),
          amount: m(amount + 1),
          tax_treatment: 'taxable' as const,
          tax_rate_percent: 18,
        },
      ],
    };
  });
  const subtotal = rooms.reduce((a, r) => a + r.total.paise, 0) + 10;
  const discount = i % 2 ? 50_100 + i : 0;
  const inter = i % 3 === 0;
  const taxable = subtotal - discount - 20;
  const half = 9_000 * i + 5;
  const roundOff = i % 4 === 0 ? 37 : 0;
  const total = taxable + 2 * half + roundOff + 30;
  const fees = i % 5 === 0 ? [] : [40_000 * i + 11];
  return QuoteDocument.parse({
    title: 'Estimate',
    version: i,
    status: 'sent',
    quote_number: `QT/TEST/${i}`,
    sent_on: '2026-12-01',
    valid_until: '2026-12-31',
    expired: false,
    business: null,
    business_note: null,
    professional_verified: true,
    rooms,
    totals: {
      subtotal: m(subtotal),
      discount: m(discount),
      tax: m(2 * half),
      round_off: m(roundOff),
      total: m(total),
    },
    tax_rows: [
      {
        rate_percent: 18,
        taxable: m(taxable),
        cgst: inter ? null : m(half),
        sgst: inter ? null : m(half),
        igst: inter ? m(2 * half) : null,
        tax: m(2 * half),
      },
    ],
    fee_options: fees.map((fee) => ({
      fee_option_id: uuid(900 + i),
      title: 'TEST design fee',
      scope: '',
      deliverables: '',
      exclusions: '',
      fee: m(fee),
      tax: m(7_200),
      total: m(fee + 7_200),
      agreed: m(total + fee + 7_200),
      stages: [m(total + fee + 7_200)],
    })),
    milestones: [
      { title: 'TEST stage', amount: m(total - 9), percent: 100, planned_date: '2027-01-04' },
    ],
    amount_in_words: '',
    payment_terms: '',
    terms: '',
    payment_instructions: '',
    notes: [],
    issues: [],
  });
}

const said = (el: Element | null | undefined) => el?.textContent ?? '';

describe('the quote figures on the web (INT-05 AC-4)', () => {
  it.each(Array.from({ length: 12 }, (_, i) => i + 1))(
    'document %i reads with 0 differences',
    async (i) => {
      const doc = fixture(i);
      const host = document.body.appendChild(document.createElement('div'));
      const root = createRoot(host);
      await act(() =>
        Promise.resolve(root.render(<QuoteView doc={doc} name="Meera" chosen={null} />)),
      );
      for (const [n, r] of doc.rooms.entries()) {
        const table = host.querySelector(`[aria-labelledby="quote-room-${n}"]`);
        expect(said(host.querySelector(`#quote-room-${n}`))).toBe(
          Q.roomTotal(r.room!, r.total.display),
        );
        const cells = [...table!.querySelectorAll('tbody tr td')].map(said);
        expect([cells[2], cells[3]]).toEqual([
          r.lines[0]!.rate.display,
          r.lines[0]!.amount.display,
        ]);
      }
      const t = doc.totals;
      const x = doc.tax_rows[0]!;
      const rows = [...host.querySelectorAll('dl > div')].map((d) => [
        said(d.querySelector('dt')),
        said(d.querySelector('dd')),
      ]);
      expect(rows).toEqual([
        [Q.subtotal, t.subtotal.display],
        ...(t.discount.paise > 0 ? [[Q.discount, t.discount.display]] : []),
        [
          Q.taxRow(x.rate_percent, x.taxable.display) +
            (x.igst ? Q.igst(x.igst.display) : Q.cgstSgst(x.cgst!.display, x.sgst!.display)),
          x.tax.display,
        ],
        ...(t.round_off.paise !== 0 ? [[Q.roundOff, t.round_off.display]] : []),
        [Q.total, t.total.display],
      ]);
      for (const o of doc.fee_options) {
        expect(host.textContent).toContain(`${o.title}, ${o.total.display}`);
        expect(host.textContent).toContain(Q.optionLine(o.fee.display, o.tax.display));
      }
      act(() => root.unmount());
      host.remove();
    },
  );

  it('an accepted quote is headed by what was agreed, its fee option included', async () => {
    const sent = fixture(1);
    const option = sent.fee_options[0]!;
    const doc = {
      ...sent,
      status: 'accepted' as const,
      chosen_fee_option_id: option.fee_option_id,
    };
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    await act(() =>
      Promise.resolve(root.render(<QuoteView doc={doc} name="Meera" chosen={null} />)),
    );
    expect(host.textContent).toContain(`${Q.agreedTotal} ${option.agreed!.display}`);
    expect(host.textContent).not.toContain(Q.optionsAdded);
    expect(host.textContent).toContain('Chosen when the quote was accepted');
    act(() => root.unmount());
    host.remove();
  });
});
