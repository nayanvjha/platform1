// @vitest-environment jsdom
import {
  OBJECT_EDIT_COPY as C,
  type CatalogueCard,
  type EditRegionRequest,
  type WorkspaceEdit,
  type WorkspaceProject,
} from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seriousViolations } from '@/components/plan-studio/a11y/axe-check';
import { editRefusalOf } from './mask-model';
import { useObjectEdit } from './ObjectEdit';

/**
 * AI-05 on the web: edit one object. Every version, picture and answer is a TEST FIXTURE; no model
 * is called. What matters most: one press is one request, a lost answer resends the same press, and
 * nothing becomes the member's design before Apply.
 */

const browse = vi.fn<(q: Record<string, string>, page: number) => Promise<unknown>>();
vi.mock('@/components/canvas/canvas-client', () => ({
  browseProducts: (q: Record<string, string>, page: number) => browse(q, page),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const version = (n: number, source: string | null) => ({
  id: ID(n),
  project_id: ID(1),
  number: n,
  kind: 'ai_edit',
  file_id: ID(100 + n),
  original_file_id: ID(100),
  made_with_ai: true,
  run_id: ID(300 + n),
  source_version_id: source,
  note: null,
  is_current: source === null,
  created_at: '2026-12-22T10:00:00.000Z',
});
const base = version(2, null) as WorkspaceProject['versions'][number];
const result = version(3, base.id) as WorkspaceProject['versions'][number];
const seg = (label: string) => ({
  label,
  file_id: ID(91),
  score: 0.9,
  bounds: { x0: 0, y0: 0, x1: 1, y1: 1 },
  hit_grid: { cols: 96, rows: 72, runs: [96 * 72] },
});
const project = (over: Partial<WorkspaceProject> = {}) =>
  ({
    id: ID(1),
    versions: [base, result],
    current_version_id: base.id,
    settings: {},
    runs: [],
    references: [],
    edits_state: 'on',
    edits: [],
    edit_uses: { remaining: 9 },
    limits: { max_concepts: 4, prompt_max_chars: 1000, max_references: 3, edit_feather_px: 8 },
    segments: {
      state: 'ready',
      run_id: ID(90),
      version_id: base.id,
      items: [seg('rug'), seg('sofa')],
    },
    ...over,
  }) as unknown as WorkspaceProject;
const edit = (over: Partial<WorkspaceEdit> = {}) =>
  ({
    id: ID(200),
    base_version_id: base.id,
    status: 'done',
    stage: 'done',
    result_version_id: result.id,
    failure_code: null,
    use_returned: false,
    current_moved: false,
    ...over,
  }) as unknown as WorkspaceEdit;
const list = (id: string) => ({ ok: true, status: 200, data: { current_version_id: id } });

const makeWs = () => ({
  startEdit: vi.fn<(b: EditRegionRequest) => Promise<unknown>>(() =>
    Promise.resolve({ ok: true, status: 202, data: { edit_id: ID(200), run_id: ID(201) } }),
  ),
  startSegments: vi.fn(() => Promise.resolve({ ok: true, status: 202, data: { run_id: ID(5) } })),
  select: vi.fn(),
  restore: vi.fn((id: string) => Promise.resolve(list(id))),
  removeVersion: vi.fn((_id: string) => Promise.resolve(list(base.id))),
  duplicate: vi.fn(() => Promise.resolve(list(ID(3)))),
});
type Ws = ReturnType<typeof makeWs>;

function Flow({
  p,
  ws,
  online = true,
  products = false,
  productSearch = true,
}: {
  p: WorkspaceProject;
  ws: Ws;
  online?: boolean;
  products?: boolean;
  productSearch?: boolean;
}) {
  const api = useObjectEdit({
    ws: ws as unknown as Parameters<typeof useObjectEdit>[0]['ws'],
    online,
    withConsent: (run) => run(),
    reloadAi: () => undefined,
    onCompare: () => undefined,
    products,
    productSearch,
    onMore: () => undefined,
  });
  const n = api.nodes(p);
  return (
    <div>
      <button type="button" data-open="" onClick={() => api.start(base)}>
        Open
      </button>
      {n.settings}
      {n.footer}
      {n.overlay}
    </div>
  );
}

let root: Root;
let host: HTMLDivElement;
let ws: Ws;
beforeEach(() => {
  ws = makeWs();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const show = (p = project(), online = true) =>
  act(() => {
    root.render(<Flow p={p} ws={ws} online={online} />);
    return Promise.resolve();
  });
const click = (el: Element | null | undefined) =>
  act(() => {
    if (!(el instanceof HTMLElement)) throw new Error('nothing to press');
    el.click();
    return Promise.resolve();
  });
const action = (name: string) => host.querySelector(`[data-object-action="${name}"]`);
const radio = (name: string) =>
  [...host.querySelectorAll('[role="radio"]')].find((x) => x.textContent === name);
const type = (selector: string, value: string): Promise<void> =>
  act(() => {
    const el = host.querySelector<HTMLInputElement>(selector)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return Promise.resolve();
  });
const open = async (p?: WorkspaceProject, online?: boolean) => {
  await show(p, online);
  await click(host.querySelector('[data-open]'));
};
const line = () => host.querySelector('[data-object-cost]')?.textContent ?? '';

describe('AI-05 edit one object on the web', () => {
  it('asks for the object and the words, says the cost, and sends one preview for two taps', async () => {
    await open();
    expect(line()).toBe(C.chooseObject);
    await click(action('preview'));
    await click(radio('Sofa'));
    await click(radio(C.verbs.replace));
    expect(line()).toBe(C.chooseWords);
    await type('[data-object-words]', 'dark green velvet sofa');
    expect(line()).toContain('This uses 1 edit. 9 left.');
    expect(await seriousViolations(host)).toEqual([]);
    expect(ws.startEdit).not.toHaveBeenCalled();
    await act(() => {
      (action('preview') as HTMLElement).click();
      (action('preview') as HTMLElement).click();
      return Promise.resolve();
    });
    expect(ws.startEdit).toHaveBeenCalledTimes(1);
    expect(ws.startEdit.mock.calls[0]![0]).toMatchObject({
      base_version_id: base.id,
      kind: 'replace',
      instruction: 'Replace the sofa with dark green velvet sofa',
      selection: { kind: 'segment', label: 'sofa' },
      preview: true,
    });
  });

  it('finds an object by its name and says when there is none', async () => {
    await open();
    await type('[data-object-name]', 'piano');
    await click(host.querySelector('form button'));
    expect(host.querySelector('[data-object-note]')?.textContent).toBe(C.notFound);
    await type('[data-object-name]', 'the rug');
    await click(host.querySelector('form button'));
    expect(radio('Rug')?.getAttribute('aria-checked')).toBe('true');
  });

  it.each([0, 502])(
    'sends the very same press again after an answer lost with %i',
    async (status) => {
      ws.startEdit.mockResolvedValueOnce({ ok: false, status, code: 'UNKNOWN', details: {} });
      await open();
      await click(radio('Sofa'));
      await click(radio(C.verbs.remove));
      await click(action('preview'));
      expect(action('preview')?.textContent).toBe(C.tryAgain);
      await click(action('preview'));
      expect(ws.startEdit.mock.calls[1]![0]).toEqual(ws.startEdit.mock.calls[0]![0]);
    },
  );

  it('applies, undoes and brings back without deleting, and Discard changes nothing', async () => {
    await open();
    await click(radio('Sofa'));
    await click(radio(C.verbs.remove));
    await click(action('preview'));
    await show(project({ edits: [edit()] }));
    expect(host.textContent).toContain('Object removed: sofa');
    expect(host.textContent).toContain(C.label);
    expect(
      host.querySelector('[data-object-result] [data-honesty-kind="ai_concept"]'),
    ).not.toBeNull();
    expect(ws.restore).not.toHaveBeenCalled();
    await click(action('apply'));
    expect(ws.restore).toHaveBeenLastCalledWith(result.id);
    await click(action('undo'));
    expect(ws.restore).toHaveBeenLastCalledWith(base.id);
    await click(action('redo'));
    expect(ws.restore).toHaveBeenLastCalledWith(result.id);
  });

  it('Discard removes the preview and goes back to the picture', async () => {
    await open();
    await click(radio('Sofa'));
    await click(radio(C.verbs.remove));
    await click(action('preview'));
    await show(project({ edits: [edit()] }));
    await click(action('discard'));
    expect(ws.restore).not.toHaveBeenCalled();
    expect(ws.removeVersion).toHaveBeenCalledWith(result.id);
    expect(ws.select).toHaveBeenLastCalledWith({ kind: 'version', versionId: base.id });
  });

  it('says a locked part plainly, and offers a new version after twenty edits', async () => {
    const refuse = (reason: string) =>
      ws.startEdit.mockResolvedValueOnce({
        ok: false,
        status: 409,
        code: 'INVALID_STATE',
        details: { reason },
      });
    await open();
    await click(radio('Rug'));
    await click(radio(C.verbs.remove));
    refuse('locked_part');
    await click(action('preview'));
    expect(host.querySelector('[data-object-note]')?.textContent).toBe(C.locked);
    expect(action('start-new')).toBeNull();
    refuse('edit_chain_full');
    await click(action('preview'));
    await click(action('start-new'));
    expect(ws.duplicate).toHaveBeenCalledWith(base.id, true);
  });

  it('says the lighting is locked, where the light is changed', () => {
    const r = { status: 409, code: 'INVALID_STATE', details: { reason: 'locked_light' } };
    expect(editRefusalOf(r)).toMatchObject({
      text: 'You chose to keep the lighting. Take it out of your kept parts to change the light.',
    });
  });

  it('says a failed edit used nothing, and is blocked offline', async () => {
    await open();
    await click(radio('Sofa'));
    await click(radio(C.verbs.remove));
    await click(action('preview'));
    await show(
      project({ edits: [edit({ status: 'failed', result_version_id: null, use_returned: true })] }),
    );
    expect(host.querySelector('[data-object-failed]')?.textContent).toBe(C.failed);
    await show(project(), false);
    expect(line()).toBe(C.offline);
  });
});

describe('AI-05 FR-2 replace with a listed product on the web', () => {
  const card: CatalogueCard = {
    id: ID(500),
    name: 'TEST Cane sofa',
    brand: 'TEST Maker',
    brand_slug: 'test-maker',
    category: 'sofa',
    styles: [],
    materials: ['solid_wood'],
    colours: ['walnut'],
    cover: null,
    data_state: 'unverified',
    size: {
      min_width_mm: 1800,
      max_width_mm: 1800,
      min_depth_mm: 800,
      max_depth_mm: 800,
      min_height_mm: 750,
      max_height_mm: 750,
    },
    size_count: 1,
  };
  const start = async (productSearch = true) => {
    await act(() => {
      root.render(<Flow p={project()} ws={ws} products productSearch={productSearch} />);
      return Promise.resolve();
    });
    await click(host.querySelector('[data-open]'));
    await click(radio('Sofa'));
    await click(radio(C.verbs.replace));
    await click(action('products'));
  };

  it('a choice becomes words that can be changed, and only words are sent', async () => {
    browse.mockResolvedValue({ ok: true, data: { data: [card], total: 1 } });
    await start();
    expect(browse).toHaveBeenCalledWith({ q: '', category: 'sofa' }, 1);
    expect(host.textContent).toContain(C.productsNote);
    expect(await seriousViolations(host)).toEqual([]);
    await click(host.querySelector(`[data-object-product="${card.id}"]`));
    const words = host.querySelector<HTMLInputElement>('[data-object-words]')!;
    expect(words.value).toBe('TEST Cane sofa, in solid wood');
    expect(host.textContent).toContain(C.productPicked('TEST Cane sofa'));
    await click(action('preview'));
    const body = ws.startEdit.mock.calls[0]![0];
    expect(body.instruction).toBe('Replace the sofa with TEST Cane sofa, in solid wood');
    expect(body).not.toHaveProperty('reference_ids');
  });

  it('says a failure and reads again when asked; says when nothing matches', async () => {
    browse
      .mockResolvedValueOnce({ ok: false, status: 0, code: 'NETWORK', details: {} })
      .mockResolvedValue({ ok: true, data: { data: [], total: 0 } });
    await start();
    const alert = host.querySelector('[data-object-products] [role="alert"]')!;
    expect(alert.textContent).toContain(C.productsFailed);
    await click(alert.querySelector('button'));
    expect(host.querySelector('[data-object-products-state]')!.textContent).toBe(C.productsNone);
  });

  it('a list closed and opened again after "Show more" has each product once', async () => {
    const second = { ...card, id: ID(501), name: 'TEST Teak sofa' };
    browse.mockImplementation((_q, page) =>
      Promise.resolve({ ok: true, data: { data: page === 1 ? [card] : [second], total: 2 } }),
    );
    await start();
    const more = [...host.querySelectorAll('[data-object-products] button')].find(
      (b) => b.textContent === C.productsMore,
    )!;
    await click(more);
    await click(action('products'));
    await click(action('products'));
    const listed = [...host.querySelectorAll('[data-object-product]')].map((b) =>
      b.getAttribute('data-object-product'),
    );
    expect(listed).toEqual([card.id, second.id]);
  });

  it('has no search box while product search is off, and does not ask for another word', async () => {
    browse.mockResolvedValue({ ok: true, data: { data: [], total: 0 } });
    await start(false);
    expect(host.querySelector('[data-object-product-search]')).toBeNull();
    expect(host.textContent).toContain(C.productsNoneHere);
  });

  it('is not offered while the catalogue is off', async () => {
    await open();
    await click(radio('Sofa'));
    await click(radio(C.verbs.replace));
    expect(action('products')).toBeNull();
  });
});
