// @vitest-environment jsdom
import { applyPlanCommands, createBlankPlan } from '@tatva/design';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memberFetch } from '@/lib/member-api';
import { CONSULT_COPY } from './consultation-copy';
import { NO_TICKS, projectBody, projectRefusal, type ProjectBody } from './consultation-project';
import { ProjectPart } from './ProjectPart';

/** HZ-09 FR-2, FR-3 on the web: nothing about the project is sent without its own tick. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('@/lib/member-api', () => ({ memberFetch: vi.fn() }));
const fetcher = vi.mocked(memberFetch);

const SCENE = applyPlanCommands(createBlankPlan('Our home'), [
  {
    type: 'add_rect_room',
    room_type: 'kitchen',
    x_mm: 0,
    y_mm: 0,
    w_mm: 4_000,
    h_mm: 3_600,
    name: 'Kitchen',
  },
]);

let host: HTMLDivElement;
let root: Root;
let sent: ProjectBody;
const onChange = (b: ProjectBody) => {
  sent = b;
};
const box = (name: string) =>
  [...host.querySelectorAll('label')]
    .find((l) => l.textContent === name)
    ?.querySelector<HTMLInputElement>('input');
const show = (share: boolean, concepts: boolean, startWith?: string, conceptId?: string) =>
  act(async () => {
    root.render(
      <ProjectPart
        share={share}
        concepts={concepts}
        startWith={startWith}
        conceptId={conceptId}
        onChange={onChange}
      />,
    );
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
const answer = (role: string) =>
  fetcher.mockImplementation((path) => {
    const asset = (id: string, title: string) => ({ ref_id: id, title, available: true });
    const data = path.startsWith('/me/projects')
      ? {
          data: ['p1', 'p2'].map((id) => ({ id, name: `Home ${id}`, role, invite_id: null })),
        }
      : path.startsWith('/boards') || path.includes('/versions/')
        ? null
        : path.includes('kind=board')
          ? { data: [asset('b1', 'Warm neutrals')] }
          : path.includes('kind=redesign_version')
            ? { data: [asset('v1', 'Warm study'), asset('v2', 'Blue study')] }
            : {
                brief: { any: 1 },
                plans: [{ id: 'pl1', title: 'Ground floor', current_version: 2 }],
              };
    // No picture can be read here: the ticks must stand without one.
    return Promise.resolve(
      (data ? { ok: true, status: 200, data } : { ok: false, status: 404 }) as never,
    );
  });

beforeEach(() => {
  fetcher.mockReset();
  sent = {};
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('the project part of the request', () => {
  it('HZ-09 FR-3: shows a small picture beside each thing that can be shared', async () => {
    answer('owner');
    const base = fetcher.getMockImplementation()!;
    fetcher.mockImplementation((path, schema, init) => {
      const ok = (data: unknown) => Promise.resolve({ ok: true, status: 200, data } as never);
      if (path === '/boards?limit=50')
        return ok({
          data: [{ id: 'b1', cover: { url: '/board.webp' }, thumbs: [], cover_swatches: [] }],
        });
      if (path === '/plans/pl1/versions/2') return ok({ scene: SCENE });
      if (path.includes('kind=redesign_version'))
        return ok({
          data: [
            {
              id: 'a1',
              project_id: 'p1',
              kind: 'redesign_version',
              ref_id: 'v1',
              file_id: 'f1',
              title: 'Warm study',
              available: true,
            },
          ],
        });
      return base(path, schema, init);
    });
    await show(true, true);
    const picture = (kind: string) => host.querySelector(`[data-preview=${kind}]`)!;
    expect(picture('board').querySelector('img')!.getAttribute('src')).toBe('/board.webp');
    expect(picture('plan').querySelectorAll('polygon').length).toBeGreaterThan(0);
    expect(picture('concept').querySelector('img')!.getAttribute('src')).toBe(
      '/api/v1/home-projects/p1/assets/a1/image?variant=thumb',
    );
    for (const kind of ['board', 'plan', 'concept'])
      expect(picture(kind).getAttribute('aria-hidden')).toBe('true');
    // A picture that does not load goes; the tick stays.
    act(() => {
      picture('concept').querySelector('img')!.dispatchEvent(new Event('error'));
    });
    expect(picture('concept').querySelector('img')).toBeNull();
    expect(box('Tatva AI concept: Warm study')).toBeTruthy();
  });

  it('starts with nothing ticked and sends only what is ticked', async () => {
    answer('owner');
    await show(true, true);
    expect([...host.querySelectorAll('input')].some((i) => i.checked)).toBe(false);
    expect(sent).toEqual({ home_project_id: 'p1' });
    act(() => box('Tatva AI concept: Warm study')!.click());
    expect(sent).toEqual({ home_project_id: 'p1', concept_version_ids: ['v1'] });
    act(() => box(CONSULT_COPY.shareBrief)!.click());
    act(() => box(CONSULT_COPY.updateProject)!.click());
    expect(sent).toEqual({
      home_project_id: 'p1',
      update_project: true,
      project_share: { project_id: 'p1', brief: true, board_ids: [], plan_ids: [] },
      concept_version_ids: ['v1'],
    });
  });

  it('starts on the project the member came from, and on none if they cannot edit it', async () => {
    answer('owner');
    await show(false, false, 'p2');
    expect(sent).toEqual({ home_project_id: 'p2' });
    act(() => root.unmount());
    root = createRoot(host);
    await show(false, false, 'someone-elses');
    expect(sent).toEqual({});
  });

  it('AI-12 FR-9: the concept that came along starts ticked, alone, on the project it is in', async () => {
    answer('owner');
    const base = fetcher.getMockImplementation()!;
    fetcher.mockImplementation((path, schema, init) =>
      path.startsWith('/me/ai-selections/target')
        ? Promise.resolve({ ok: true, status: 200, data: { project: { id: 'p2' } } } as never)
        : base(path, schema, init),
    );
    await show(true, true, undefined, 'v2');
    expect(sent).toEqual({ home_project_id: 'p2', concept_version_ids: ['v2'] });
    act(() => box('Tatva AI concept: Blue study')!.click());
    expect(sent).toEqual({ home_project_id: 'p2' });
  });

  it('AI-12 FR-9: a concept in no project is saved only when pressed, then ticked', async () => {
    answer('owner');
    const base = fetcher.getMockImplementation()!;
    let saved: unknown = null;
    fetcher.mockImplementation((path, schema, init) => {
      if (path.startsWith('/me/ai-selections/target'))
        return Promise.resolve({ ok: true, status: 200, data: { project: null } } as never);
      if (path.endsWith('/ai-selections')) {
        saved = init?.body;
        return Promise.resolve({ ok: true, status: 201, data: {} } as never);
      }
      if (path.includes('kind=redesign_version') && saved)
        return Promise.resolve({
          ok: true,
          status: 200,
          data: { data: [{ ref_id: 'v9', title: 'New study', available: true }] },
        } as never);
      return base(path, schema, init);
    });
    await show(true, true, undefined, 'v9');
    expect(sent).toEqual({ home_project_id: 'p1' });
    const save = host.querySelector<HTMLButtonElement>(
      '[data-testid="consult-save-concept"] button',
    )!;
    expect(save.textContent).toBe('Save to Home p1');
    expect(saved).toBeNull();
    await act(async () => {
      save.click();
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    });
    expect(saved).toEqual({ redesign_version_id: 'v9', role: 'concept' });
    expect(sent).toEqual({ home_project_id: 'p1', concept_version_ids: ['v9'] });
  });

  it('starts every tick again when the project changes', async () => {
    answer('owner');
    await show(true, true);
    act(() => box('Tatva AI concept: Warm study')!.click());
    act(() => box(CONSULT_COPY.shareBrief)!.click());
    act(() => box(CONSULT_COPY.updateProject)!.click());
    const pick = (id: string) =>
      act(async () => {
        const select = host.querySelector('select')!;
        select.value = id;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        for (let i = 0; i < 10; i += 1) await Promise.resolve();
      });
    // Both projects offer the same items here, so a tick that carried over would be sent.
    for (const id of ['p2', 'p1']) {
      await pick(id);
      expect(box('Tatva AI concept: Warm study')).toBeTruthy();
      expect([...host.querySelectorAll('input')].some((i) => i.checked)).toBe(false);
      expect(sent).toEqual({ home_project_id: id });
    }
  });

  it('offers no sharing with the switch off or to an editor, and no concepts without theirs', async () => {
    answer('owner');
    await show(false, false);
    expect(host.querySelectorAll('input')).toHaveLength(1);
    await show(true, false);
    expect(box('Board: Warm neutrals')).toBeTruthy();
    expect(box('Tatva AI concept: Warm study')).toBeUndefined();
    act(() => root.unmount());
    root = createRoot(host);
    answer('editor');
    await show(true, true);
    expect(host.querySelectorAll('input')).toHaveLength(1);
  });

  it('draws nothing for a member with no project', async () => {
    answer('viewer');
    await show(true, true);
    expect(host.textContent).toBe('');
    expect(sent).toEqual({});
  });
});

describe('the rules', () => {
  it('never sends an item that is not offered', () => {
    const options = { brief: false, boards: [], plans: [], concepts: [{ id: 'v1', title: 'A' }] };
    expect(
      projectBody('p1', false, options, {
        ...NO_TICKS,
        brief: true,
        boards: ['x'],
        concepts: ['x'],
      }),
    ).toEqual({ home_project_id: 'p1' });
  });
  it('says in words why a ticked thing was refused', () => {
    const project = { home_project_id: 'p1' };
    const why = (status: number, code: string, details = {}, p: ProjectBody = project) =>
      projectRefusal({ status, code, details }, p);
    expect(why(409, 'AI_OUTPUT_UNDER_REVIEW')).toBe(CONSULT_COPY.conceptChecking);
    expect(why(409, 'PROJECT_ARCHIVED')).toBe(CONSULT_COPY.archived);
    const details = { fields: [{ path: 'concept_version_ids', rule: 'not_on_project' }] };
    expect(why(400, 'VALIDATION_FAILED', details)).toBe(CONSULT_COPY.notOnProject);
    // Not found: the project when one is linked, else the whole feature (the form says that).
    expect(why(404, 'NOT_FOUND')).toBe(CONSULT_COPY.projectGone);
    expect(why(404, 'NOT_FOUND', {}, {})).toBeNull();
    expect(why(409, 'CONVERSATION_CLOSED')).toBeNull();
  });
});
