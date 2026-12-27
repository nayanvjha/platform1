import {
  FIRM_FILE_WORDS as W,
  firmFileState,
  marksOf,
  QUOTE_WORDS,
  roomName,
  SCOPE_STATE_LABEL,
  unitWords,
  type FirmFile,
} from '@tatva/contracts';
import { writeXlsx, type XlsxCell, type XlsxSheet } from '@tatva/design';

/**
 * A firm's quote as a plain Excel file. It writes what the document says and works out no figure:
 * money is the stored paise as rupees, so a sheet can add it up.
 */
const rupees = (m: { paise: number }) => m.paise / 100;
/** A text that starts like a formula stays text wherever it is pasted. */
const text = (v: string | null): XlsxCell => (v && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

function top(file: FirmFile, title: string): XlsxCell[][] {
  const { quote: q } = file;
  const state = firmFileState(file);
  return [
    [text([q.business?.business_name, title].filter(Boolean).join(': '))],
    [
      text(
        [
          q.quote_number,
          `Version ${q.version}`,
          q.sent_on && `Dated ${q.sent_on}`,
          q.valid_until && `Valid until ${q.valid_until}`,
        ]
          .filter(Boolean)
          .join(', '),
      ),
    ],
    [text(W.forClient(file.client, file.job))],
    ...(file.copy === 'internal' ? [[W.internal]] : []),
    ...(state ? [[text([`${state}.`, ...file.missing].join(' '))]] : []),
    [],
  ];
}

function quoteSheet(file: FirmFile): XlsxSheet {
  const { totals, rooms } = file.quote;
  const marks = marksOf(file);
  const inside = new Map(file.internal?.lines.map((l) => [l.line_id, l]));
  const sum = (label: string, m: { paise: number }): XlsxCell[] => [
    label,
    ...Array<null>(6).fill(null),
    rupees(m),
  ];
  return {
    name: 'Quote',
    rows: [
      ...top(file, file.quote.title),
      [`${W.rates(file.rates_on)}. ${file.tax_words}`],
      [
        ...['Room', 'Item', 'Details', 'Quantity', 'Unit', 'Rate (Rs)', 'Discount (Rs)'],
        ...['Amount (Rs)', 'GST %', 'To know'],
        ...(file.internal ? ['Rate from', 'Plan version', 'Note'] : []),
      ],
      ...rooms.flatMap((r) =>
        r.lines.map((l): XlsxCell[] => {
          // A line without a rate says so and shows no price, not a zero.
          const priced = l.rate.paise > 0;
          const own = inside.get(l.line_id);
          return [
            text(roomName(r.room)),
            text(l.label),
            text(l.description),
            l.quantity,
            unitWords(l.unit),
            priced ? rupees(l.rate) : null,
            priced ? rupees(l.discount) : null,
            priced ? rupees(l.amount) : null,
            l.tax_rate_percent,
            (marks.get(l.line_id) ?? []).join('. '),
            ...(file.internal
              ? [text(own?.rate_from ?? null), own?.plan_version ?? null, text(own?.note ?? null)]
              : []),
          ];
        }),
      ),
      [],
      sum('Subtotal', totals.subtotal),
      sum('Discount', totals.discount),
      sum('GST', totals.tax),
      sum('Round off', totals.round_off),
      sum('Total', totals.total),
      [],
      ...(file.internal
        ? [file.internal.change_reason, ...file.internal.notes].map((n) => [text(n)])
        : []),
      [W.check(file.content_hash.slice(0, 12))],
    ],
    widths: [18, 34, 40, 10, 12, 14, 14, 16, 8, 36, 28, 12, 36],
  };
}

const scopeSheet = (file: FirmFile): XlsxSheet => ({
  name: W.included,
  rows: [
    ...top(file, W.included),
    ...(file.scope.length === 0
      ? [[W.noScope]]
      : file.scope.map((s) => [text(s.name), SCOPE_STATE_LABEL[s.state], text(s.note)])),
  ],
  widths: [34, 20, 60],
});

const changeSheet = (file: FirmFile, change: NonNullable<FirmFile['change']>): XlsxSheet => ({
  name: 'Changes',
  rows: [
    ...top(file, W.changes(change.from_version)),
    ['Room', 'Item', QUOTE_WORDS.before, 'Now', 'Difference (Rs)'],
    ...change.lines.map((l) => [
      text(roomName(l.room)),
      text(l.label),
      text(l.before),
      text(l.after),
      rupees(l.difference),
    ]),
    [W.rest, null, null, null, rupees(change.rest)],
    ['Total', null, null, null, rupees(change.difference)],
    ...change.other.map((o) => [
      text(o.title),
      null,
      text(o.before.join('\n') || QUOTE_WORDS.none),
      text(o.after.join('\n') || QUOTE_WORDS.none),
    ]),
  ],
  widths: [24, 38, 44, 44, 16],
});

export const firmXlsx = (file: FirmFile): Uint8Array<ArrayBuffer> =>
  writeXlsx([
    quoteSheet(file),
    scopeSheet(file),
    ...(file.change ? [changeSheet(file, file.change)] : []),
  ]);
