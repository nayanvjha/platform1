// @vitest-environment jsdom
import type { QuoteCheckBody, RoomSend, room as kept } from '@tatva/contracts';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isOf, linesFrom, readBack } from './quote-lines';
import { QuoteCheck } from './QuoteCheck';
import { SendRoom } from './SendRoom';
import { SharedRooms } from './SharedRooms';
import { recordedQuote, recordedRoom, recordedShare } from './testing/recorded-room';

vi.mock('./Room3D', () => ({ default: ({ label }: { label: string }) => <p>{label}</p> }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
window.scrollTo = () => undefined;

const ID = '6b1f4c1e-7a51-4c0e-9b0a-1d2f3a4b5c6d';
const PRO = '7b1f4c1e-7a51-4c0e-9b0a-1d2f3a4b5c6d';
const NOW = '2026-12-27T00:00:00.000Z';
const room: kept.Project = { ...recordedRoom(), id: ID };

let host: HTMLDivElement;
let root: Root;
const wait = () => act(() => new Promise<void>((r) => setTimeout(r, 15)));
async function show(node: ReactNode) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(() => Promise.resolve(root.render(node)));
  await wait();
  await wait();
}
afterEach(async () => {
  await act(() => Promise.resolve(root.unmount()));
  host.remove();
});
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(name))!;
const press = async (name: string) => {
  await act(() => Promise.resolve(button(name).click()));
  await wait();
};
const field = (label: string) => {
  const l = [...host.querySelectorAll('label')].find((x) => x.textContent?.includes(label))!;
  return (l.querySelector('input') ?? document.getElementById(l.htmlFor)) as HTMLInputElement;
};
async function fill(el: HTMLElement, value: string) {
  const proto = Object.getPrototypeOf(el) as object;
  await act(() => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); // prettier-ignore
    return Promise.resolve();
  });
}

/** A stand-in for the server that keeps what it was sent. */
function server(jobs = false) {
  const sent: { path: string; body: unknown; headers: Record<string, string> }[] = [];
  const answer = (path: string, body: unknown): [number, unknown] => {
    if (path.startsWith(`/home-rooms/${ID}/share-preview`)) {
      const q = new URL(path, 'http://x').searchParams;
      const price = q.get('price') === 'yes';
      const content = recordedShare(price, q.get('budget') === 'yes');
      return [200, { content, fingerprint: (price ? 'b' : 'a').repeat(64), budget_known: true }];
    }
    if (path === `/home-rooms/${ID}/shares`) return [200, { data: [] }];
    if (path === `/home-rooms/${ID}`)
      return [
        200,
        {
          project: room,
          project_id: ID,
          plan_id: ID,
          revision: 1,
          saved_at: NOW,
          plan_edited: false,
        },
      ];
    if (path === '/professionals/directory')
      return [
        200,
        {
          data: [
            {
              id: PRO, slug: 'meera', display_name: 'Meera Shah', business_name: null,
              primary_category: { id: ID, slug: 'interior', name: 'Interior designer' }, categories: [], localities: [],
              years_experience: null, cover: null, verified_at: NOW, first_reply_median_s: null, is_sample: false,
              why: [], price_from_paise: null, price_basis: null, reply_hours: null, rating_avg: null, review_count: null,
            },
          ],
          next_cursor: null,
          meta: null,
        },
      ]; // prettier-ignore
    if (path.endsWith('/send'))
      return [409, { error: { code: 'INVALID_STATE', message: 'x', request_id: 'r', details: { reason: 'room_changed' } } }]; // prettier-ignore
    if (path.endsWith('/quotation-check'))
      return [200, recordedQuote((body as QuoteCheckBody).lines)];
    if (path === `/home-projects/${ID}/jobs`)
      return [
        200,
        {
          data: jobs
            ? [{ id: PRO, title: 'Bedroom', status: 'active', professional_name: 'Meera Shah', accepted_estimate_version: null, updated_at: NOW }]
            : [],
        },
      ]; // prettier-ignore
    if (path === `/projects/${PRO}/estimates`)
      return [
        200,
        {
          data: ([[3, 'draft'], [2, 'sent'], [1, 'superseded']] as const).map(([version, status]) => ({ version, status, total_paise: 9_000_000, line_count: 1, sent_at: NOW, decided_at: null })),
        },
      ]; // prettier-ignore
    if (path === `/projects/${PRO}/estimates/2`)
      return [
        200,
        {
          version: 2, status: 'sent', payment_terms: '', change_reason: null, gst_mode: null, gst_rate_percent: null,
          subtotal_paise: 9_000_000, gst_paise: null, total_paise: 9_000_000, milestones: [], sent_at: NOW, decided_at: null, created_at: NOW, updated_at: NOW,
          lines: [{ line_no: 1, line_key: ID, room: 'Bedroom', kind: 'item', label: 'Wardrobe', quantity: 1, unit: 'nos', rate_paise: 9_000_000, amount_paise: 9_000_000,
            spec: { width_mm: 1_800, height_mm: 2_400, depth_mm: 600, material_label: 'MR ply' }, source: null }],
        },
      ]; // prettier-ignore
    if (path === `/conversations/${ID}/rooms`)
      return [
        200,
        { data: [{ id: ID, shared_at: NOW, withdrawn_at: NOW, mine: false, content: null }] },
      ];
    return [404, { error: { code: 'NOT_FOUND', message: 'x', request_id: 'r', details: {} } }];
  };
  const fetcher = ((url: string, init: RequestInit) => {
    const path = url.replace('/api/v1', '');
    const body = init.body ? (JSON.parse(init.body as string) as unknown) : undefined;
    if (init.method !== 'GET') sent.push({ path, body, headers: init.headers as Record<string, string> }); // prettier-ignore
    const [status, json] = answer(path, body);
    return Promise.resolve(new Response(JSON.stringify(json), { status }));
  }) as unknown as typeof fetch;
  return { sent, fetcher, sends: () => sent.filter((s) => s.path.endsWith('/send')) };
}

describe('sending a room', () => {
  it('shows what they will see, starts with nothing ticked, and sends only what was read', async () => {
    const s = server();
    await show(<SendRoom roomId={ID} fetcher={s.fetcher} />);
    const seen = () => host.querySelector('[aria-labelledby="send-what"]')!.textContent;
    expect(seen()).toContain('Wardrobe');
    expect(seen()).not.toMatch(/Rs\s?\d/);
    expect([field('example price').checked, field('budget I gave').checked]).toEqual([
      false,
      false,
    ]);
    await press('Send my room');
    expect(host.textContent).toContain('Choose a professional.');
    expect(s.sends()).toHaveLength(0);

    await act(() => Promise.resolve(field('Meera Shah').click()));
    await act(() => Promise.resolve(field('example price').click()));
    await wait();
    expect(seen()).toMatch(/Rs\s?\d/);
    await fill(field('Budget for the whole work'), 'under_5l');
    await fill(field('When do you want to start'), 'exploring');
    await press('Send my room to Meera Shah');
    await press('Send my room to Meera Shah');
    const [first, second] = s.sends();
    expect((first!.body as RoomSend).share).toEqual({
      room_id: ID,
      version: 1,
      with_price: true,
      with_budget: false,
      fingerprint: 'b'.repeat(64),
    });
    // The same parcel sent again is the same request, never a second one.
    expect(second!.headers['idempotency-key']).toBe(first!.headers['idempotency-key']);
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('Nothing was shared.');
  });

  it('shows the professional nothing of a room that was taken back', async () => {
    await show(<SharedRooms conversationId={ID} fetcher={server().fetcher} />);
    expect(host.textContent).toContain('was taken back on');
    expect(host.querySelector('svg')).toBeNull();
  });
});

describe('a quotation', () => {
  it('reads pasted lines, and takes as money only what is written as money', () => {
    const read = (t: string) => {
      const l = linesFrom(t)[0]!;
      return [l.text, l.quantity, l.unit, l.amount_paise];
    };
    expect(read('1. Wardrobe 7 ft x 8 ft  ₹ 85,000/-')).toEqual(['Wardrobe 7 ft x 8 ft', null, null, 8_500_000]); // prettier-ignore
    expect(read('Wardrobe, laminate - Rs 92,000')).toEqual(['Wardrobe, laminate', null, null, 9_200_000]); // prettier-ignore
    expect(read('2\tQueen bed\t1\tnos\t32000')).toEqual(['Queen bed', 1, 'nos', 3_200_000]);
    expect(read('Painting | 620 sq ft | 18,600')).toEqual(['Painting', 620, 'sq ft', 1_860_000]);
    expect(read('Wardrobe height 2400')).toEqual(['Wardrobe height 2400', null, null, null]);
    expect(read('2 door wardrobe')).toEqual(['2 door wardrobe', null, null, null]);
    expect(linesFrom('\n \n')).toEqual([]);
  });

  it('counts only the person’s own answers, and calls nothing missing while a line is open', async () => {
    const s = server();
    await show(<QuoteCheck roomId={ID} fetcher={s.fetcher} />);
    await fill(
      host.querySelector('textarea')!,
      'Wardrobe 7 ft x 8 ft, hinged doors 90,000\nThe other thing we discussed 10,000',
    );
    await press('Read the lines');
    const selects = () => [...host.querySelectorAll('select')];
    expect(selects().map((x) => x.value)).toEqual(['wardrobe', '']);
    expect(host.textContent).toContain('Tatva’s guess. Check it.');
    await press('Compare with my plan');
    await press('Show the result');
    const bed = () => host.querySelector('[aria-label="Bed"]')!;
    expect(bed().getAttribute('data-state')).toBe('not_sure');
    expect(host.textContent).toContain('Not checked');
    await press('Change what a line is for');
    await fill(selects()[1]!, 'other');
    await press('Compare with my plan');
    await press('Show the result');
    expect(bed().getAttribute('data-state')).toBe('missing');
    expect(host.textContent).toContain('On the quotation, not in your plan');
    expect(host.textContent).not.toMatch(/fair price|too high|overpriced|cheap/i);
  });

  it('reads every answer back once before the result, and takes a correction there', async () => {
    const s = server();
    await show(<QuoteCheck roomId={ID} fetcher={s.fetcher} />);
    await fill(
      host.querySelector('textarea')!,
      'Wardrobe 7 ft x 8 ft, hinged doors 90,000\nThe other thing we discussed 10,000',
    );
    await press('Read the lines');
    await fill([...host.querySelectorAll('select')][1]!, 'other');
    await press('Compare with my plan');
    expect(host.textContent).toContain('Read your answers once');
    expect(host.querySelector('[data-state]')).toBeNull();
    const group = (name: string) => host.querySelector(`[aria-label="${name}"]`)!;
    expect(group('Bed').textContent).toContain('You gave no line to it.');
    expect(group('Not in your plan').textContent).toContain('The other thing we discussed');
    // The line stays where it is while its answer changes.
    await fill(group('Not in your plan').querySelector('select')!, 'bed');
    expect(group('Not in your plan').textContent).toContain('The other thing we discussed');
    await press('Show the result');
    expect(host.querySelector('[aria-label="Bed"]')!.getAttribute('data-state')).toBe('named');
  });

  it('puts every line in one group, and gives every planned piece a group', () => {
    const line = (id: string, value: string) => ({ id, text: id, quantity: null, unit: null, amount_paise: null, is: isOf(value) }); // prettier-ignore
    const pieces = [
      { piece: 'Wardrobe', thing: 'wardrobe' as const },
      { piece: 'Bed', thing: 'bed' as const },
    ];
    const lines = [
      line('a', 'wardrobe'), line('b', '-bed'), line('c', 'wardrobe+bed'), line('d', 'other'),
      line('e', 'not_work'), line('f', ''), line('g', 'storage'),
    ]; // prettier-ignore
    const groups = readBack(pieces, lines);
    expect(groups.map((g) => [g.key, g.lines.map((l) => l.id).join('')])).toEqual([
      ['wardrobe', 'a'],
      ['bed', 'b'],
      ['several', 'c'],
      ['other', 'dg'],
      ['not_work', 'e'],
      ['open', 'f'],
    ]);
  });

  it('takes the newest quotation sent in this project, never a draft, with its written sizes', async () => {
    const s = server(true);
    await show(<QuoteCheck roomId={ID} fetcher={s.fetcher} />);
    await wait();
    expect(host.textContent).toContain('Quotation from Meera Shah');
    expect(host.textContent).toContain('Version 2, in this project');
    await press('Use this one');
    await wait();
    expect(host.querySelector('[role="alert"]')?.textContent).toBeUndefined();
    expect(host.querySelector('select')!.value).toBe('wardrobe');
    await press('Compare with my plan');
    await press('Show the result');
    expect(host.querySelector('[aria-label="Wardrobe"]')!.getAttribute('data-state')).toBe('named');
  });
});
