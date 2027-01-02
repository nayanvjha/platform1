// @vitest-environment jsdom
import type { WorkspaceProject, WorkspaceReference } from '@tatva/contracts';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MoodboardPieces } from './MoodboardPieces';
import { BasedOn, LibraryFirst, LookReferences, ReferenceWords } from './ReferenceTools';

// AI-07 on the web. Every value here is a TEST FIXTURE.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let allowed = true;
vi.mock('@/lib/member-api', async (original) => ({
  ...(await original<object>()),
  memberFetch: (path: string) =>
    Promise.resolve({
      ok: true,
      status: 200,
      data: path.startsWith('/collections/items/')
        ? {
            item: { id: ID(8), title: 'TEST Oak kitchen', credit: 'Photo: TEST Person, CC BY 4.0' },
            ...(allowed ? { ai_reference: true } : {}),
          }
        : allowed
          ? { allowed: true }
          : { allowed: false, reason: 'not_allowed' },
    }),
}));
const pieces = vi.fn<(id: string) => Promise<unknown>>();
vi.mock('@/components/canvas/canvas-client', () => ({
  readMoodboardProducts: (id: string) => pieces(id),
}));
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ref = (over: Partial<WorkspaceReference> = {}): WorkspaceReference => ({
  id: ID(1),
  file_id: ID(2),
  role: 'style',
  status: 'ready',
  analysis: {
    palette: ['#aa8866', '#ffffff'],
    materials: ['oak'],
    furniture: [],
    lighting: [],
    style_words: ['warm-timber', 'white-walls'],
    style_match: null,
    composition: { view: 'wide', height: 'eye_level' },
    mood: [],
    contains_people: false,
    contains_text: false,
    contains_logo_or_brand: false,
    refusal: null,
    notes: [],
    flags: { injection_suspected: false },
  },
  created_at: '2026-12-20T10:00:00.000Z',
  ...over,
});
const project = (references: WorkspaceReference[]) =>
  ({
    id: ID(9),
    references,
    references_state: 'on',
    limits: { max_references: 3 },
  }) as unknown as WorkspaceProject;

let root: Root;
let host: HTMLDivElement;
const show = async (node: ReactNode) => {
  await act(() => {
    root.render(node);
    return Promise.resolve();
  });
};
beforeEach(() => {
  allowed = true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const failed = {
  ok: false as const,
  status: 403,
  code: 'FORBIDDEN',
  details: { reason: 'reference_rights' },
};
const look = (p: WorkspaceProject, over: object = {}) => {
  const add = vi.fn(() => Promise.resolve(failed));
  const addBoard = vi.fn(() => Promise.resolve({ ok: true as const, status: 201, data: p }));
  const node = (
    <LookReferences
      project={p}
      online
      ideaId={null}
      moodboardId={null}
      withConsent={(run) => run()}
      control={{ add, patch: vi.fn(), remove: vi.fn() }}
      addBoard={addBoard}
      {...over}
    />
  );
  return { add, addBoard, node };
};

describe('references on the look step', () => {
  it('sends an idea with the first free part, and says why it was refused', async () => {
    const v = look(project([ref(), ref({ id: ID(3) })]), { ideaId: ID(5) });
    await show(v.node);
    await act(() => {
      host.querySelector<HTMLButtonElement>('[data-use-look]')!.click();
      return Promise.resolve();
    });
    expect(v.add).toHaveBeenCalledWith({ source: { kind: 'idea', id: ID(5) }, role: 'colour' });
    expect(host.textContent).toContain('The owner has not allowed this image as a reference.');
  });
  it('offers no button for an idea that may not be used', async () => {
    allowed = false;
    await show(look(project([]), { ideaId: ID(5) }).node);
    expect(host.querySelector('[data-use-look]')).toBeNull();
    expect(host.textContent).toContain('The owner has not allowed this image as a reference.');
  });
  it('offers a library picture with its credit, and sends it on the press only', async () => {
    const v = look(project([ref()]), { libraryId: ID(8) });
    await show(v.node);
    expect(host.textContent).toContain('From the Design Library: TEST Oak kitchen');
    expect(host.textContent).toContain('Photo: TEST Person, CC BY 4.0');
    expect(v.add).not.toHaveBeenCalled();
    await act(() => {
      host.querySelector<HTMLButtonElement>('[data-use-library]')!.click();
      return Promise.resolve();
    });
    expect(v.add).toHaveBeenCalledWith({
      source: { kind: 'collection_item', id: ID(8) },
      role: 'style',
    });
  });
  it('offers no button for a library picture Tatva AI may not use, and no note on the photo step', async () => {
    allowed = false;
    await show(look(project([]), { libraryId: ID(8) }).node);
    expect(host.querySelector('[data-use-library]')).toBeNull();
    expect(host.textContent).toContain('This library picture cannot be used in Tatva AI.');
    await show(<LibraryFirst itemId={ID(8)} />);
    expect(host.querySelector('[data-library-first]')).toBeNull();
  });
  it('says on the photo step that the library picture waits for the Look step', async () => {
    await show(<LibraryFirst itemId={ID(8)} />);
    expect(host.textContent).toContain('TEST Oak kitchen');
    expect(host.textContent).toContain('Add a photo of your room first.');
  });
  it('is not offered again once it is on the design', async () => {
    const used = ref({ source: { kind: 'collection_item', id: ID(8) } });
    await show(look(project([used]), { libraryId: ID(8) }).node);
    expect(host.querySelector('[data-from-library]')).toBeNull();
  });
  it('adds a moodboard once, on the press only', async () => {
    const v = look(project([]), { moodboardId: ID(6) });
    await show(v.node);
    expect(v.addBoard).not.toHaveBeenCalled();
    const b = host.querySelector<HTMLButtonElement>('[data-from-moodboard] button')!;
    await act(() => {
      b.click();
      b.click();
      return Promise.resolve();
    });
    expect(v.addBoard).toHaveBeenCalledTimes(1);
    const used = ref({ source: { kind: 'moodboard_item', id: ID(7), document_id: ID(6) } });
    await show(look(project([used]), { moodboardId: ID(6) }).node);
    expect(host.querySelector('[data-from-moodboard]')).toBeNull();
  });
});

describe('the reading line', () => {
  it('is shown in words and can be changed', async () => {
    const onSave = vi.fn(() => Promise.resolve(true));
    await show(<ReferenceWords refItem={ref()} disabled={false} onSave={onSave} />);
    expect(host.textContent).toContain('Taking: Warm timber, white walls');
    await act(() => {
      host.querySelector<HTMLButtonElement>('[data-ref-action="words"]')!.click();
      return Promise.resolve();
    });
    await act(() => {
      host.querySelector<HTMLButtonElement>('[type="submit"]')!.click();
      return Promise.resolve();
    });
    expect(onSave).toHaveBeenCalledWith(['Warm timber', 'white walls']);
  });
  it('cannot be written for colours, which are read from the picture', async () => {
    await show(
      <ReferenceWords refItem={ref({ role: 'colour' })} disabled={false} onSave={vi.fn()} />,
    );
    expect(host.textContent).toContain('Taking: 2 colours');
    expect(host.querySelector('[data-ref-action="words"]')).toBeNull();
  });
});

describe('Based on', () => {
  it('names the pictures the run used, never one added later, and links to the source', async () => {
    const p = project([
      ref({ source: { kind: 'idea', id: ID(5) } }),
      ref({ id: ID(4), role: 'colour', created_at: '2026-12-22T10:00:00.000Z' }),
    ]);
    await show(<BasedOn project={p} run={{ created_at: '2026-12-21T10:00:00.000Z' }} />);
    expect(host.querySelectorAll('li')).toHaveLength(1);
    expect(host.querySelector('a')?.getAttribute('href')).toBe(`/ideas/${ID(5)}`);
    await show(<BasedOn project={p} run={{ created_at: '2026-12-19T10:00:00.000Z' }} />);
    expect(host.querySelector('[data-based-on]')).toBeNull();
  });
});

describe('AI-07 FR-3 the furniture on a moodboard, on the web', () => {
  const list = (...names: string[]) => ({
    ok: true,
    data: { items: names.map((name) => ({ name, status: 'active' })) },
  });
  const draw = async (sentence: string, onUse = vi.fn()) => {
    await show(<MoodboardPieces documentId={ID(70)} sentence={sentence} online onUse={onUse} />);
    return onUse;
  };
  const press = (sel: string) =>
    act(() => {
      host.querySelector<HTMLButtonElement>(sel)!.click();
      return Promise.resolve();
    });

  it('puts the pieces in the sentence in one press, and says their photos are not sent', async () => {
    pieces.mockResolvedValue(list('TEST Cane sofa', 'TEST Oak table'));
    const onUse = await draw('Calm');
    expect(pieces).toHaveBeenCalledWith(ID(70));
    expect(host.textContent).toContain('Their photos are not sent to Tatva AI');
    await press('[data-use-pieces]');
    const said = 'Calm. With TEST Cane sofa, TEST Oak table';
    expect(onUse).toHaveBeenCalledWith(said);
    await draw(said);
    expect(host.querySelector('[data-use-pieces]')).toBeNull();
    expect(host.textContent).toContain('These pieces are in your sentence.');
  });

  it('shows nothing for a moodboard deleted since', async () => {
    pieces.mockResolvedValue({ ok: false, status: 404, code: 'NOT_FOUND', details: {} });
    await draw('Calm');
    expect(host.querySelector('[data-look-pieces]')).toBeNull();
  });

  it('reads again after a failure, and shows nothing for a moodboard without products', async () => {
    pieces.mockResolvedValueOnce({ ok: false, status: 0, code: 'NETWORK', details: {} });
    pieces.mockResolvedValue(list());
    await draw('Calm');
    await press('[data-look-pieces="failed"] button');
    expect(host.querySelector('[data-look-pieces]')).toBeNull();
  });
});
