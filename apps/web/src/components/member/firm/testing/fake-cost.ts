import type { CostRateFrom, CostSheetLine, CostSheetRead, CostSwapChoice } from '@tatva/contracts';
import type { CostApi } from '../cost-api';

/** A stand-in for the cost routes, for unit tests only. Every rate and quantity is made up. */
const no = (status: number, code: string, reason: string) => ({
  ok: false as const,
  status,
  code,
  details: { reason },
});
const ok = <T>(data: T) => Promise.resolve({ ok: true as const, status: 200, data });
type Row = [piece: string, item: string, quantity: number | null, unit: string, example: number | null]; // prettier-ignore
const ROWS: Row[] = [
  ['Wardrobe', 'BWP plywood 18 mm', 180, 'sq_ft', 15_000],
  ['Wardrobe', 'Handles and pulls', 8, 'nos', 15_000],
  ['Wardrobe', 'Mirror', 2, 'nos', null],
  ['Wardrobe', 'Small parts the plan does not count', null, 'lot', null],
  ['Study table', 'Handles and pulls', 2, 'nos', 15_000],
];

export function fakeCost(over: { newest?: boolean; versions?: number } = {}) {
  const rates = new Map<string, { scope: 'project' | 'firm'; paise: number }>();
  const calls: unknown[] = [];
  let next: ReturnType<typeof no> | null = null;
  let version = over.versions ?? 1;
  let board = 'bwp_ply';
  const read = (n = version): CostSheetRead => {
    const lines = ROWS.map(([piece, item, counted, unit, example], i): CostSheetLine => {
      const key = `${item.toLowerCase()}|${unit}`;
      const mine = rates.get(key);
      const quantity = unit === 'lot' && mine ? 1 : counted;
      const paise = quantity === null ? null : (mine?.paise ?? example);
      const from: CostRateFrom =
        quantity === null ? 'unknown' : mine ? mine.scope : example ? 'example' : 'needed';
      return {
        id: String(i),
        piece,
        item,
        rate_key: key,
        quantity,
        unit,
        rate_paise: paise,
        amount_paise: paise === null ? null : quantity! * paise,
        from,
        set_by: mine ? 'Asha Fixture' : null,
        set_at: mine ? '2026-12-26T10:00:00Z' : null,
        basis: unit === 'lot' ? 'Screws, cams and dowels' : 'Counted from the plan',
      };
    });
    const sum = (of: CostSheetLine[]) => of.reduce((t, l) => t + (l.amount_paise ?? 0), 0);
    const subtotal_paise = sum(lines);
    const total_paise = Math.round((subtotal_paise * 1.18) / 100) * 100;
    const example = lines.filter((l) => l.from === 'example');
    return {
      sheet: {
        version: n,
        title: 'Hinged doors',
        newest: over.newest ?? n === version,
        versions: version,
        lines,
        by_piece: ['Wardrobe', 'Study table'].map((piece) => ({
          piece,
          amount_paise: sum(lines.filter((l) => l.piece === piece)),
        })),
        subtotal_paise,
        gst_percent: 18,
        gst_paise: total_paise - subtotal_paise,
        total_paise,
        example_paise: sum(example),
        example_lines: example.length,
        left_out: lines.some((l) => l.from === 'unknown')
          ? ['Wardrobe: screws, cams and dowels']
          : [],
        not_included: ['Curtains'],
        budget_paise: 5_000_000,
      },
      swaps: [
        ['bwp_ply', 'BWP plywood'],
        ['mr_ply', 'MR plywood'],
        ['hdhmr', 'HDHMR board'],
      ].map(([id, name]): CostSwapChoice => ({
        kind: 'board',
        id: id!,
        name: name!,
        now: id === board,
      })),
    };
  };
  const api: CostApi = {
    read: (n) => ok(read(n)),
    change: () => Promise.resolve(no(409, 'INVALID_STATE', 'no_change_waiting')),
    setRate: (body) => {
      calls.push(body);
      if (next) {
        const failed = next;
        next = null;
        return Promise.resolve(failed);
      }
      if (body.rate_paise === null) rates.delete(body.rate_key);
      else rates.set(body.rate_key, { scope: body.scope, paise: body.rate_paise });
      return ok(read());
    },
    try: (n, swap) => {
      const { sheet } = read(n);
      const [l] = sheet.lines;
      const known = swap.id !== 'hdhmr';
      const side = { item: l!.item, quantity: l!.quantity, unit: l!.unit };
      return ok({
        swap,
        from_name: 'BWP plywood',
        to_name: known ? 'MR plywood' : 'HDHMR board',
        lines: [
          {
            piece: 'Wardrobe',
            from: { ...side, amount_paise: l!.amount_paise, from: l!.from },
            to: known
              ? {
                  ...side,
                  item: 'MR plywood 18 mm',
                  amount_paise: 1_800_000,
                  from: 'example' as const,
                }
              : { ...side, item: 'HDHMR board 18 mm', amount_paise: null, from: 'needed' as const },
          },
        ],
        total_paise: known ? sheet.total_paise - 1_062_000 : null,
        difference_paise: known ? -1_062_000 : null,
        example_lines: known ? 1 : 0,
        same: ['All sizes stay as drawn'],
        not_known: ['How many full sheets to buy'],
      });
    },
    swap: (n, swap, total) => {
      calls.push([n, swap, total]);
      version += 1;
      board = swap.id;
      return ok(read());
    },
  };
  return {
    api,
    read,
    calls,
    rates,
    failNext: (status: number, code: string, reason: string) => {
      next = no(status, code, reason);
    },
  };
}
