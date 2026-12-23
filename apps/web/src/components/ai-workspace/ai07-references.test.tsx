// @vitest-environment jsdom
import type { WorkspaceProject, WorkspaceReference } from '@tatva/contracts';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BasedOn, LookReferences, ReferenceWords } from './ReferenceTools';

// AI-07 on the web. Every value here is a TEST FIXTURE.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let allowed = true;
vi.mock('@/lib/member-api', async (original) => ({
  ...(await original<object>()),
  memberFetch: () =>
    Promise.resolve({
      ok: true,
      status: 200,
      data: allowed ? { allowed: true } : { allowed: false, reason: 'not_allowed' },
    }),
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
