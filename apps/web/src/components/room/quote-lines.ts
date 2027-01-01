import type { QuoteCheckResult, QuotedThing, QuoteLineIn, QuoteLineIs } from '@tatva/contracts';
import { QUOTED_THING_LABEL } from '@tatva/contracts';

/** "85,000", "₹ 85,000/-", "Rs. 85000.50": an amount only when it is written as one. */
const MONEY = /^(₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{2,3})+|\d+)(\.\d{1,2})?\s*(\/-|-\/)?$/i;
const UNITS =
  'nos?|pcs?|pieces?|jobs?|sets?|sq\\.? ?ft|sft|sqft|r\\.?ft|sq\\.? ?m|units?|points?|ls';
const QTY = new RegExp(`^(\\d+(?:\\.\\d+)?)\\s*(${UNITS})?\\.?$`, 'i');

function paise(text: string, sure: boolean): number | null {
  const m = MONEY.exec(text.trim());
  if (!m || !(sure || m[1] || m[4] || m[2]!.includes(','))) return null;
  return Math.round(Number(m[2]!.replaceAll(',', '') + (m[3] ?? '')) * 100);
}

/**
 * The lines of a pasted quotation. Columns pasted from a sheet keep their quantity and amount; on a
 * line of plain words only what is clearly written as money at its end is taken as the amount.
 * Everything else stays in the words, which the person reads.
 */
export function linesFrom(text: string): QuoteLineIn[] {
  const rows = text.split(/\r?\n/).map((r) => r.replace(/\u00a0/g, ' ').trimEnd());
  return rows.flatMap((row, i): QuoteLineIn[] => {
    let cells = row.split(/\t|\s*\|\s*/).map((c) => c.trim());
    if (cells.length > 1 && /^\d{1,3}[.)]?$/.test(cells[0]!)) cells = cells.slice(1);
    cells = cells.filter(Boolean);
    if (!cells.length) return [];
    let amount: number | null = null;
    let quantity: number | null = null;
    let unit: string | null = null;
    if (cells.length > 1) {
      amount = paise(cells.at(-1)!, true);
      const at = cells.findIndex((c, n) => n > 0 && n < cells.length - (amount === null ? 0 : 1) && QTY.test(c)); // prettier-ignore
      if (at > 0) {
        const q = QTY.exec(cells[at]!)!;
        quantity = Number(q[1]);
        const next = cells[at + 1];
        unit = q[2] ?? (next && new RegExp(`^(?:${UNITS})\\.?$`, 'i').test(next) ? next : null);
      }
    } else {
      const m = /^(.*?\S)\s+((?:₹|rs\.?|inr)?\s*[\d,]+(?:\.\d{1,2})?\s*(?:\/-|-\/)?)$/i.exec(
        cells[0]!,
      );
      amount = m ? paise(m[2]!, false) : null;
      // "Wardrobe - Rs 92,000": what only joined the words to the amount goes with the amount.
      if (m && amount !== null) cells = [m[1]!.replace(/\s*[-\u2013\u2014:=]+$/, '') || m[1]!];
    }
    const words = (cells.length > 1 ? cells[0]! : cells[0]!.replace(/^\d{1,3}[.)]\s+/, '')).slice(0, 700); // prettier-ignore
    return [{ id: String(i + 1), text: words, quantity, unit, amount_paise: amount, is: null }];
  });
}

/** One choice in "What is this line?". */
export const PIECES = ['wardrobe', 'bed', 'study_table', 'storage', 'painting'] as const;
export const valueOf = (is: QuoteLineIs | null) =>
  is ? `${is.left_out ? '-' : ''}${is.things.join('+')}` : '';
export const isOf = (value: string): QuoteLineIs | null =>
  value
    ? {
        things: value.replace(/^-/, '').split('+') as QuotedThing[],
        left_out: value.startsWith('-'),
      }
    : null;
const lower = (s: string) => s[0]!.toLowerCase() + s.slice(1);
export function labelOf(is: QuoteLineIs): string {
  const names = is.things.map((t) => QUOTED_THING_LABEL[t]);
  const all = names.map((n, i) => (i ? lower(n) : n)).join(' and ');
  return is.left_out ? `${all}: not included` : all;
}

export interface ReadBack {
  key: string;
  title: string;
  /** What a wrong answer in this group would be, asked in words. */
  ask: string;
  lines: QuoteLineIn[];
}

/**
 * The person's own answers, gathered by what they said, to read once before a result is shown. No
 * rule looks for a wrong answer here. Every line is in exactly one group, and every planned piece
 * has a group even when no line was given to it, because that is where a wrong answer shows.
 */
export function readBack(
  pieces: readonly Pick<QuoteCheckResult['pieces'][number], 'piece' | 'thing'>[],
  lines: readonly QuoteLineIn[],
): ReadBack[] {
  const left = new Set(lines);
  const take = (of: (l: QuoteLineIn) => boolean) => {
    const got = [...left].filter(of);
    got.forEach((l) => left.delete(l));
    return got;
  };
  const planned = new Set(pieces.map((p) => p.thing));
  const several = take((l) => (l.is?.things.filter((t) => planned.has(t)).length ?? 0) > 1);
  const groups: ReadBack[] = pieces.map((p) => {
    const mine = take((l) => l.is?.things.includes(p.thing) ?? false);
    const name = p.piece.toLowerCase();
    return {
      key: p.thing,
      title: p.piece,
      ask: mine.some((l) => l.is!.left_out)
        ? `You said that a line here leaves it out. Does it leave out the whole ${name}, or only a part of it?`
        : mine.length
          ? `Is every line here for the ${name} you planned, and not for another room or an extra? Does one of them say that it is not included?`
          : several.some((l) => l.is!.things.includes(p.thing))
            ? 'It is only on a line for more than one piece, below.'
            : `You gave no line to it. Is the ${name} in one of the lines below, or beside another piece?`,
      lines: mine,
    };
  });
  const more = (key: string, title: string, ask: string, got: QuoteLineIn[]) =>
    got.length ? [{ key, title, ask, lines: got }] : [];
  const open = take((l) => l.is === null);
  const not_work = take((l) => l.is!.things.every((t) => t === 'not_work'));
  return [
    ...groups,
    ...more('several', 'More than one piece', 'Are all its pieces ticked?', several),
    ...more(
      'other',
      'Not in your plan',
      'Is one of these for a piece you planned, or does it carry on from a line above, with its size, board or finish? Where you cannot tell, choose “Not sure”.',
      [...left],
    ),
    ...more(
      'not_work',
      QUOTED_THING_LABEL.not_work,
      'Is one of these a piece, a size or a material?',
      not_work,
    ),
    ...more(
      'open',
      'No answer yet',
      'You can leave these open. Then nothing is called missing.',
      open,
    ),
  ];
}
