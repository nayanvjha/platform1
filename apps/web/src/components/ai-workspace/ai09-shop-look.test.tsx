// @vitest-environment jsdom
import { SHOP_COPY, SHOP_PICTURE_CONSENT_VERSION, ShopTheLook as Data } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShopTheLook, type ShopPicture } from './ShopTheLook';

// AI-09 "Shop the look" on the web. Every product, maker and line here is a TEST FIXTURE.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const calls: { path: string; method: string; body?: unknown; key?: string }[] = [];
let answers: Record<string, unknown> = {};
const mockFetch = vi.fn(
  (
    path: string,
    _schema: unknown,
    init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
  ) => {
    const method = init.method ?? 'GET';
    calls.push({ path, method, body: init.body, key: init.headers?.['idempotency-key'] });
    const hit = answers[`${method} ${path}`];
    const next: unknown = Array.isArray(hit) ? hit.shift() : hit;
    return Promise.resolve(next ?? { ok: false, status: 404, code: 'NOT_FOUND', details: {} });
  },
);
vi.mock('@/lib/member-api', async (original) => ({
  ...(await original<object>()),
  memberFetch: (...a: Parameters<typeof mockFetch>) => mockFetch(...a),
}));
const ok = (data: unknown) => ({ ok: true, status: 200, data });
const lost = { ok: false, status: 0, code: 'NETWORK', details: {} };

const card = (over: object = {}) => ({
  id: ID(601),
  name: 'TEST FIXTURE bed',
  brand: 'TEST FIXTURE Woods',
  brand_slug: 'test-fixture-woods',
  category: 'bed',
  styles: ['japandi'],
  materials: ['cane_rattan'],
  colours: [],
  cover: null,
  data_state: 'indicative',
  size: {
    min_width_mm: 1600,
    max_width_mm: 1600,
    min_depth_mm: 2000,
    max_depth_mm: 2000,
    min_height_mm: 400,
    max_height_mm: 400,
  },
  size_count: 1,
  ...over,
});
const look = (products = [card()]) =>
  Data.parse({
    output_id: ID(41),
    matching: 'on',
    price_display: 'not_shown',
    items: [
      {
        category: 'bed',
        label: 'Beds',
        products: products.map((product) => ({
          label: 'similar',
          category: 'bed',
          category_label: 'Beds',
          reasons: ['style'],
          product,
        })),
      },
      { category: 'side_table', label: 'Side tables', products: [] },
    ],
  });
const LOOK = `GET /workspace/projects/${ID(1)}/concepts/${ID(41)}/shop-the-look`;
const PICTURE: ShopPicture = { outputId: ID(41), src: '/test.jpg', segments: [] };

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  calls.length = 0;
  answers = { [LOOK]: ok(look()) };
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const step = (f: () => void) =>
  act(async () => {
    f();
    for (let i = 0; i < 10; i += 1) await new Promise((r) => setTimeout(r, 0));
  });
const show = (over: Partial<Parameters<typeof ShopTheLook>[0]> = {}) =>
  step(() =>
    root.render(
      <ShopTheLook
        projectId={ID(1)}
        outputId={ID(41)}
        online
        spine
        records={false}
        roomType="living"
        picture={PICTURE}
        {...over}
      />,
    ),
  );
const q = <T extends Element = HTMLElement>(s: string) => host.querySelector<T>(s);
const press = (s: string) => step(() => q(s)!.click());

describe('AI-09 shop the look on the web', () => {
  it('says similar, never a price, and a size only when confirmed', async () => {
    await show();
    expect(host.textContent).toContain(SHOP_COPY.note);
    expect(host.textContent).toContain(SHOP_COPY.similar);
    expect(host.textContent).not.toMatch(/₹|\bRs\b|add to cart/i);
    expect(q('[data-shop-size]')!.textContent).toBe(SHOP_COPY.sizeUnknown);
    answers = { [LOOK]: ok(look([card({ data_state: 'verified' })])) };
    await show({ outputId: ID(41), projectId: ID(1), picture: null });
    await step(() => root.render(<div />));
    await show();
    expect(q('[data-shop-size]')!.textContent).toMatch(/^W 160 x D 200 x H 40 cm/);
  });

  it('a retry after a lost answer saves to the same project with the same key', async () => {
    answers['GET /me/projects'] = ok({
      data: [
        { id: ID(7), name: 'TEST home', role: 'owner', invite_id: null },
        { id: ID(8), name: 'TEST viewed', role: 'viewer', invite_id: null },
      ],
    });
    answers[`POST /home-projects/${ID(7)}/assets`] = [lost, ok({})];
    await show();
    await press('[data-shop-action="project"]');
    expect(q('[data-shop-said]')!.textContent).toBe(SHOP_COPY.projectFailed);
    await press('[data-shop-action="project"]');
    expect(q('[data-shop-said]')!.textContent).toBe('Saved to TEST home');
    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts).toHaveLength(2);
    expect(posts[0]!.body).toEqual({ kind: 'product', catalogue_product_id: ID(601) });
    expect(posts[0]!.key).toBeTruthy();
    expect(posts[1]!.key).toBe(posts[0]!.key);
  });

  it('INT-02 FR-2: records the product as chosen for the room in the picture', async () => {
    answers['GET /me/projects'] = ok({
      data: [{ id: ID(7), name: 'TEST home', role: 'owner', invite_id: null }],
    });
    answers[`POST /home-projects/${ID(7)}/ai-selections`] = ok({});
    await show({ records: true });
    await press('[data-shop-action="project"]');
    expect(q('[data-shop-said]')!.textContent).toBe('Saved to TEST home');
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([
      { catalogue_product_id: ID(601), role: 'product', room_key: 't:living' },
    ]);
  });

  it('asks which moodboard when there are two', async () => {
    answers['GET /boards?limit=50'] = ok({
      data: [
        { id: ID(11), name: 'TEST one' },
        { id: ID(12), name: 'TEST two' },
      ],
    });
    answers[`POST /boards/${ID(12)}/items`] = ok({});
    await show();
    await press('[data-shop-action="save"]');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await press(`[data-shop-place="${ID(12)}"]`);
    expect(calls.at(-1)!.body).toEqual({
      kind: 'product',
      product_id: ID(601),
      source: 'shop_the_look',
    });
    expect(q('[data-shop-said]')!.textContent).toBe('Saved to TEST two');
  });

  it('shares the picture with the maker only when ticked', async () => {
    answers[`GET /catalogue/items/${ID(601)}`] = ok({
      supplier: { name: 'TEST Woodline', takes_enquiries: true },
    });
    answers['GET /auth/web/status'] = ok({ enabled: true });
    answers['GET /me'] = ok({});
    answers[`POST /catalogue/items/${ID(601)}/enquiries`] = [
      lost,
      { ok: false, status: 409, code: 'AI_OUTPUT_UNDER_REVIEW', details: { state: 'checking' } },
    ];
    await show();
    await press('[data-shop-action="ask"]');
    const boxes = [...host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(boxes.map((b) => b.checked)).toEqual([false, false]);
    await step(() => boxes[1]!.click());
    await press('form button[type="submit"]');
    const first = calls.at(-1)!.body as { client_msg_id: string; context?: unknown };
    expect(first).not.toHaveProperty('context');
    await step(() => boxes[0]!.click());
    await press('form button[type="submit"]');
    const second = calls.at(-1)!.body as { client_msg_id: string; context?: unknown };
    expect(second.client_msg_id).toBe(first.client_msg_id);
    expect(second.context).toEqual({
      kind: 'concept_match',
      output_id: ID(41),
      share_picture: true,
      consent_version: SHOP_PICTURE_CONSENT_VERSION,
    });
    expect(q('form [role="alert"]')!.textContent).toBe(SHOP_COPY.pictureHeld);
    expect(boxes[0]!.checked).toBe(false);
  });

  it('offers to be told when nothing is listed, and blocks saving offline', async () => {
    answers = {
      [LOOK]: ok(look([])),
      'GET /workspace/shop-preferences': ok({ notify_when_listed: false }),
      'PUT /workspace/shop-preferences': ok({ notify_when_listed: true }),
    };
    await show();
    expect(q('[data-shop-none]')).toBeTruthy();
    await press('input[type="checkbox"]');
    expect(calls.at(-1)).toMatchObject({ method: 'PUT', body: { notify_when_listed: true } });
    await step(() => root.render(<div />));
    answers = { [LOOK]: ok(look()) };
    await show({ online: false });
    expect(q<HTMLButtonElement>('[data-shop-action="save"]')!.disabled).toBe(true);
  });
});
