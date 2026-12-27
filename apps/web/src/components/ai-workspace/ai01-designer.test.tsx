// @vitest-environment jsdom
import { DESIGNER_COPY as COPY, type AppFeatures } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seriousViolations } from '@/components/plan-studio/a11y/axe-check';
import { DesignerDoor, DesignerPage } from './DesignerPages';
import { keepBrief, readBrief } from './brief-handover';
import { readDesignerDraft, writeDesignerDraft } from './designer-draft';
import { DESIGNER_DRAFT_KEY } from './paths';
import { readStoredDraft } from './useWorkspaceData';
import type { WorkspaceCtx } from './WorkspaceFrame';

/**
 * AI-01 on the web (FR-9): the phone's five steps. Every answer is a TEST FIXTURE and no model is
 * called. A guest sends nothing; a member starts one run per press, and only on step 5.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const push = vi.fn<(path: string) => void>();
const replace = vi.fn<(path: string) => void>();
const router = { push: (p: string) => push(p), replace: (p: string) => replace(p) };
vi.mock('next/navigation', () => ({ useRouter: () => router }));

let ctx: WorkspaceCtx;
vi.mock('./WorkspaceFrame', () => ({
  WorkspaceFrame: ({ children }: { children: (c: WorkspaceCtx) => unknown }) => children(ctx),
}));
vi.mock('./useReadingControls', () => ({ useReadingControls: () => ({}) }));
const wsData = { roomTypes: null, retryStyles: () => undefined };
vi.mock('./useWorkspaceData', async (original) => ({
  ...(await original<object>()),
  useWorkspaceData: () => ({
    ...wsData,
    styleLoad: { state: 'ready', items: [], auto: null },
  }),
}));

const createProject = vi.fn<(body: unknown) => Promise<unknown>>();
const saveOptions = vi.fn<(id: string, patch: object) => Promise<unknown>>();
let options: object;
vi.mock('./workspace-client', async (original) => ({
  ...(await original<object>()),
  createProject: (body: unknown) => createProject(body),
  readPresets: () => Promise.resolve({ ok: true, data: { tested_styles: [] } }),
  readRoomOptions: () => Promise.resolve({ ok: true, data: options }),
  saveRoomOptions: (id: string, patch: object) => saveOptions(id, patch),
}));
let intakeDone: (setId: string) => Promise<void> | void;
vi.mock('./PhotoIntake', async (original) => ({
  ...(await original<object>()),
  useIntake: (onReady: (setId: string) => Promise<void> | void) => {
    intakeDone = onReady;
    return { state: { k: 'idle' }, start: () => undefined };
  },
}));
vi.mock('@/components/member/ProjectContextChip', () => ({
  ProjectContextChip: ({ projectId }: { projectId: string }) => <i data-project={projectId} />,
}));

const generate = vi.fn<(body: unknown, key: string) => Promise<unknown>>();
const saveDraft = vi.fn();
let hook: Record<string, unknown>;
vi.mock('./useWorkspaceProject', () => ({ useWorkspaceProject: () => hook }));

const features = (over: Record<string, string> = {}) =>
  ({
    flags: Object.fromEntries(
      Object.entries({
        ai: 'on',
        ai_workspace: 'on',
        ai_redesign: 'on',
        mvx_ai_designer_entry: 'on',
        ...over,
      }).map(([k, state]) => [k, { state, missing: [] }]),
    ),
  }) as unknown as AppFeatures;
const guest = (f = features()) => ({ guest: true, features: f }) as unknown as WorkspaceCtx;
const member = (f = features()) =>
  ({
    guest: false,
    features: f,
    ai: {
      status: { enabled: true, paused: false },
      withConsent: (run: () => void) => run(),
      reloadStatus: () => undefined,
    },
  }) as unknown as WorkspaceCtx;

let root: Root;
let host: HTMLDivElement;
const fetched = vi.fn();
beforeEach(() => {
  for (const f of [push, replace, generate, saveDraft, fetched, createProject, saveOptions])
    f.mockReset();
  options = { budget_band: null, wall_facing: null, vastu: null };
  saveOptions.mockImplementation((_id, patch) => {
    options = { ...options, ...patch };
    return Promise.resolve({ ok: true, data: options });
  });
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal('fetch', fetched);
  hook = {
    status: 'ready',
    save: 'idle',
    draft: { room_type: 'living' },
    project: {
      id: ID(1),
      source_file_id: ID(2),
      settings: {},
      seed_supported: false,
      reading: null,
      uses: { remaining: 5, limit: 10 },
      limits: { max_concepts: 2, prompt_max_chars: 1000, max_references: 3 },
    },
    saveDraft,
    generate,
    reload: () => undefined,
  };
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const step = (f: () => void) =>
  act(async () => {
    f();
    for (let i = 0; i < 6; i += 1) await new Promise((r) => setTimeout(r, 0));
  });
const q = <T extends Element = HTMLElement>(s: string) => host.querySelector<T>(s);
const press = (s: string) => step(() => q(s)!.click());
const at = () => q('[data-designer-step]')?.getAttribute('data-designer-step');

describe('AI-01 web, signed out', () => {
  it('a sample room to step 5 in four presses, nothing sent, then sign-in keeps the choices', async () => {
    ctx = guest();
    await step(() => root.render(<DesignerPage />));
    expect(at()).toBe('photo');
    expect(q<HTMLButtonElement>('[data-designer="next"]')!.disabled).toBe(true);
    await press('[data-sample="bedroom-panelled-headboard.jpg"]');
    expect(at()).toBe('room');
    for (const s of ['job', 'look', 'go']) {
      await press('[data-designer="next"]');
      expect(at()).toBe(s);
      expect(host.textContent).toContain(COPY.titles[s as 'go']);
    }
    expect(q('[data-designer-label]')!.textContent).toBe(COPY.label);
    expect(document.activeElement).toBe(q('h1'));
    expect(await seriousViolations(host)).toEqual([]);
    await press('[data-designer="sign-in"]');
    expect(push.mock.calls[0]![0]).toContain('/sign-in?next=');
    expect(decodeURIComponent(push.mock.calls[0]![0])).toContain('/studio/ai/designer?');
    expect(readStoredDraft()).toMatchObject({
      sample: 'bedroom-panelled-headboard.jpg',
      settings: { room_type: 'bedroom_master' },
    });
    expect(fetched).not.toHaveBeenCalled();
  });

  it('with the switch off the address leads to the usual start', async () => {
    ctx = guest(features({ mvx_ai_designer_entry: 'off' }));
    await step(() => root.render(<DesignerPage />));
    expect(replace).toHaveBeenCalledWith('/studio/ai/workspace?new=1');
    expect(at()).toBeUndefined();
  });
});

describe('AI-01 web, signed in', () => {
  beforeEach(() => {
    ctx = member();
  });

  it('after sign-in the sample room and choices are offered, never started', async () => {
    sessionStorage.setItem(
      'tatva:workspace-draft',
      JSON.stringify({ settings: { prompt: 'calm' }, sample: 'living-arch-serene.jpg' }),
    );
    await step(() => root.render(<DesignerPage />));
    expect(q('[data-designer-kept]')!.textContent).toContain('Arched living wall');
    expect(fetched).not.toHaveBeenCalled();
  });

  it('a photo that is too small is refused in the browser before anything is sent', async () => {
    vi.stubGlobal('createImageBitmap', () =>
      Promise.resolve({ width: 900, height: 400, close: () => undefined }),
    );
    await step(() => root.render(<DesignerPage />));
    const input = q<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', {
      value: [new File(['x'], 'room.jpg', { type: 'image/jpeg' })],
    });
    await step(() => input.dispatchEvent(new Event('change', { bubbles: true })));
    expect(q('[role="alert"]')!.textContent).toBe(COPY.tooSmall);
    expect(fetched).not.toHaveBeenCalled();
  });

  it('resumes at the kept step; the cost is shown; a double press is one run', async () => {
    writeDesignerDraft({ project_id: ID(1), step: 'go' });
    await step(() => root.render(<DesignerPage resume />));
    expect(at()).toBe('go');
    expect(q('[data-designer-cost]')!.textContent).toContain('This uses 1 design.');
    expect(generate).not.toHaveBeenCalled();
    generate.mockResolvedValue({ ok: true, status: 202, data: {} });
    const go = q('[data-designer="go"]')!;
    await step(() => {
      go.click();
      go.click();
    });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith(`/studio/ai/workspace/${ID(1)}`);
    expect(readDesignerDraft()).toBeNull();
  });

  it('a retry after a lost answer is the same press; after a refusal it is a new one', async () => {
    writeDesignerDraft({ project_id: ID(1), step: 'go' });
    await step(() => root.render(<DesignerPage resume />));
    generate
      .mockResolvedValueOnce({ ok: false, status: 0, code: 'NETWORK', details: {} })
      .mockResolvedValueOnce({ ok: false, status: 503, code: 'AI_PAUSED', details: {} })
      .mockResolvedValueOnce({ ok: false, status: 429, code: 'AI_LIMIT_REACHED', details: {} })
      .mockResolvedValueOnce({ ok: true, status: 202, data: {} });
    for (let i = 0; i < 4; i += 1) await press('[data-designer="go"]');
    const keys = generate.mock.calls.map((c) => c[1]);
    expect(new Set(keys.slice(0, 3)).size).toBe(1);
    expect(keys[3]).not.toBe(keys[0]);
  });
});

describe('AI-01 web door', () => {
  it("UX-04: Home's sentence fills the Look step once, never over one already written", async () => {
    ctx = member();
    const keep = () => {
      writeDesignerDraft({ project_id: ID(1), step: 'look' });
      keepBrief('A calm bedroom with warm wood');
    };
    keep();
    // Without the mark in the address the words are not this visit's.
    await step(() => root.render(<DesignerPage key="a" resume />));
    expect(saveDraft).not.toHaveBeenCalled();
    await step(() => root.render(<DesignerPage key="b" resume brief />));
    expect(saveDraft).toHaveBeenCalledExactlyOnceWith({
      room_type: 'living',
      prompt: 'A calm bedroom with warm wood',
    });
    expect(readBrief()).toBeNull();
    expect(generate).not.toHaveBeenCalled();
    saveDraft.mockClear();
    hook = { ...hook, draft: { room_type: 'living', prompt: 'Keep my windows' } };
    keep();
    await step(() => root.render(<DesignerPage key="c" resume brief />));
    expect(saveDraft).not.toHaveBeenCalled();
  });

  it('offers Resume only while the draft is under 24 hours old', async () => {
    const show = () => step(() => root.render(<DesignerDoor key={Math.random()} guest={false} />));
    await show();
    expect(q('[data-designer-resume]')).toBeNull();
    writeDesignerDraft({ project_id: ID(1), step: 'look' });
    await show();
    expect(q('[data-designer-resume]')).toBeTruthy();
    expect(host.textContent).toContain(COPY.resumeBody(4));
    localStorage.setItem(
      DESIGNER_DRAFT_KEY,
      JSON.stringify({ project_id: ID(1), step: 'look', saved_at: '2026-12-01T00:00:00.000Z' }),
    );
    await show();
    expect(q('[data-designer-resume]')).toBeNull();
  });
});

describe('AI-01 FR-1 web, opened from a home project', () => {
  const start = async (over: Record<string, string>) => {
    ctx = member(features(over));
    createProject.mockResolvedValue({ ok: true, status: 201, data: { id: ID(1) } });
    await step(() => root.render(<DesignerPage homeProject={ID(70)} />));
    const chip = q('[data-project]')?.getAttribute('data-project') ?? null;
    await step(() => void intakeDone(ID(60)));
    return { chip, body: createProject.mock.calls[0]![0] };
  };

  it('files the new design in that project, and names it before the photo is sent', async () => {
    const r = await start({ studio_workspace_v2: 'on', mvx_project_context: 'on' });
    expect(r.chip).toBe(ID(70));
    expect(r.body).toEqual({ source_photo_set_id: ID(60), home_project_id: ID(70) });
    expect(at()).toBe('room');
  });

  it('a guest comes back from sign-in to the same project, with or without a sample', async () => {
    ctx = guest();
    await step(() => root.render(<DesignerPage homeProject={ID(70)} />));
    await step(() =>
      [...host.querySelectorAll('button')].find((b) => b.textContent === COPY.guestSignIn)!.click(),
    );
    expect(decodeURIComponent(String(push.mock.calls[0]![0]))).toContain(`project=${ID(70)}`);
    push.mockReset();
    await step(() =>
      root.render(
        <DesignerPage key="sample" homeProject={ID(70)} sample="living-arch-serene.jpg" />,
      ),
    );
    for (let i = 0; i < 3; i += 1) await press('[data-designer="next"]');
    await press('[data-designer="sign-in"]');
    const back = decodeURIComponent(String(push.mock.calls[0]![0]));
    expect(back).toContain('sample=living-arch-serene.jpg');
    expect(back).toContain(`project=${ID(70)}`);
  });

  it('sends no project, and names none, while the server would refuse it', async () => {
    const r = await start({ mvx_project_context: 'on' });
    expect(r.chip).toBeNull();
    expect(r.body).toEqual({ source_photo_set_id: ID(60) });
  });
});

describe('AI-07 FR-3 web, the furniture on the moodboard a design came from', () => {
  const open = async (flag: 'on' | 'off') => {
    fetched.mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            items: [
              {
                element_id: ID(81),
                product_id: ID(82),
                variant_id: null,
                name: 'TEST Cane sofa',
                maker: null,
                status: 'active',
                size_provenance: null,
                size_label: null,
                size_line: null,
                variants: [],
                materials: [],
                colours: [],
                room: null,
              },
            ],
            price_note: 'Price not shown on Tatva yet',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    ctx = member(features({ mvx_moodboard_products: flag, mvx_ai_references: 'on' }));
    hook = {
      ...hook,
      draft: { room_type: 'living', prompt: 'Calm' },
      project: {
        ...(hook.project as object),
        references_state: 'on',
        references: [
          {
            id: ID(80),
            file_id: ID(83),
            role: 'style',
            status: 'pending',
            analysis: null,
            created_at: '2026-12-20T10:00:00.000Z',
            source: { kind: 'moodboard_item', id: ID(84), document_id: ID(70) },
          },
        ],
      },
    };
    writeDesignerDraft({ project_id: ID(1), step: 'look' });
    await step(() => root.render(<DesignerPage resume />));
  };

  it('goes into the sentence of the design in one press', async () => {
    await open('on');
    expect(String(fetched.mock.calls[0]![0])).toContain(`/canvas/documents/${ID(70)}/products`);
    await press('[data-use-pieces]');
    expect(saveDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({ room_type: 'living', prompt: 'Calm. With TEST Cane sofa' }),
    );
  });

  it('is not offered while products on moodboards are off', async () => {
    await open('off');
    expect(fetched).not.toHaveBeenCalled();
    expect(q('[data-look-pieces]')).toBeNull();
  });
});

describe('AI-04 FR-1 web, an empty room starts on Furnish', () => {
  const empty = {
    status: 'done',
    refusal: null,
    room_state_suggestion: 'finished_empty',
    v3: { furniture: [], room_type_guess: 'living' },
  };
  const open = async (draft: object, reading: object) => {
    ctx = member(features({ mvx_ai_modes: 'on', ahs_photo_tools: 'on' }));
    hook = { ...hook, draft, project: { ...(hook.project as object), reading } };
    writeDesignerDraft({ project_id: ID(1), step: 'job' });
    await step(() => root.render(<DesignerPage resume />));
  };

  it('chooses it once, together with the room it read, and still asks', async () => {
    await open({}, empty);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(saveDraft.mock.calls[0]![0]).toMatchObject({
      job: 'furnish',
      room_state: 'finished_empty',
      room_type: 'living',
    });
    expect(q('[data-testid="ws-empty-question"]')).toBeTruthy();
  });

  it('never replaces a job already chosen, nor guesses for a furnished room', async () => {
    await open({ room_type: 'living', job: 'redesign', room_state: 'furnished' }, empty);
    expect(saveDraft).not.toHaveBeenCalled();
    act(() => root.unmount());
    root = createRoot(host);
    await open({ room_type: 'living' }, { ...empty, room_state_suggestion: 'furnished' });
    expect(saveDraft).not.toHaveBeenCalled();
  });
});

describe('AI-03 web, colour mood, budget feel and Vastu in the guided flow', () => {
  const looks = features({ mvx_ai_looks: 'on' });
  const open = async (at_: 'room' | 'look' | 'go', draft: object) => {
    ctx = member(looks);
    hook = { ...hook, draft, project: { ...(hook.project as object), settings: draft } };
    writeDesignerDraft({ project_id: ID(1), step: at_ });
    await step(() => root.render(<DesignerPage resume />));
  };
  const radio = (name: string) =>
    [...host.querySelectorAll<HTMLElement>('[role="radio"]')].find((r) => r.textContent === name)!;

  it('one line each, opened in place; the budget feel is saved with the design', async () => {
    await open('look', { room_type: 'living', colour_mood: 'warm_neutrals', vastu: 'on' });
    const rows = [...host.querySelectorAll('[data-look-option] > summary')];
    expect(rows.map((r) => r.textContent)).toEqual([
      'Colour moodWarm neutrals',
      'Budget feelNot set',
      'Vastu guidanceOn',
    ]);
    await step(() => radio('Premium').click());
    expect(saveOptions).toHaveBeenCalledWith(ID(1), { budget_band: 'premium' });
    await step(() => radio('Earthy').click());
    expect(saveDraft).toHaveBeenLastCalledWith(expect.objectContaining({ colour_mood: 'earthy' }));
    expect(host.textContent).not.toMatch(/₹|\bRs\b|rupee|lakh/i);
    for (const d of host.querySelectorAll('details')) d.open = true;
    expect(await seriousViolations(host)).toEqual([]);
  });

  it('the last step says what the preset filled', async () => {
    options = { budget_band: 'mid', wall_facing: null, vastu: null };
    await open('go', { room_type: 'living', colour_mood: 'warm_neutrals', vastu: 'on' });
    const said = [...host.querySelectorAll('dl > div')].map((d) => d.textContent);
    expect(said).toEqual(
      expect.arrayContaining(['Colour moodWarm neutrals', 'Budget feelMid', 'Vastu guidanceOn']),
    );
  });

  it('a guest has the same rows, asks no direction, and sends nothing', async () => {
    ctx = guest(looks);
    await step(() => root.render(<DesignerPage sample="living-arch-serene.jpg" />));
    await press('[data-designer="next"]');
    await press('[data-designer="next"]');
    await step(() => radio('Simple').click());
    await step(() => q<HTMLInputElement>('[data-vastu-row] input')!.click());
    expect(host.textContent).toContain('once you have signed in');
    expect(q('[data-vastu-facing]')).toBeNull();
    await press('[data-designer="next"]');
    await press('[data-designer="sign-in"]');
    expect(readStoredDraft()).toMatchObject({ band: 'simple', settings: { vastu: 'on' } });
    expect(saveOptions).not.toHaveBeenCalled();
    expect(fetched).not.toHaveBeenCalled();
  });
});
