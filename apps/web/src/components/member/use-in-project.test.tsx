// @vitest-environment jsdom
import { AI_CONCEPT_LABEL, AI_SELECTION_COPY as C, type AiSelection } from '@tatva/contracts';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { designerProjectPath } from '@/components/ai-workspace/paths';
import { FromTatvaAi, UNDO_MS } from './FromTatvaAi';
import { UseInProject } from './UseInProject';

// INT-02 on the web. Every name here is a TEST FIXTURE.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const calls: { path: string; method: string; body?: unknown; headers?: unknown }[] = [];
let answers: Record<string, unknown> = {};
vi.mock('@/lib/member-api', async (original) => ({
  ...(await original<object>()),
  memberFetch: (
    path: string,
    _s: unknown,
    init: { method?: string; body?: unknown; headers?: unknown } = {},
  ) => {
    const method = init.method ?? 'GET';
    calls.push({ path, method, body: init.body, headers: init.headers });
    const hit = answers[`${method} ${path.split('?')[0]!.split('/').at(-1)}`];
    const next: unknown = Array.isArray(hit) ? hit.shift() : hit;
    return Promise.resolve(next ?? { ok: false, status: 500, code: 'INTERNAL_ERROR', details: {} });
  },
}));
const ok = (data: unknown) => ({ ok: true, status: 200, data });
const taken = {
  ok: false,
  status: 409,
  code: 'AI_SELECTION_ROOM_TAKEN',
  details: { room_name: 'Living room' },
};
const P = { id: ID(1), name: 'My home' };
const rooms = [
  { key: 't:living', name: 'Living room' },
  { key: 't:dining', name: 'Dining' },
];
const sel = (over: Partial<AiSelection> = {}): AiSelection => ({
  id: ID(20),
  asset_id: ID(30),
  role: 'selected',
  room_key: 't:living',
  room_name: 'Living room',
  title: 'Modern warm',
  label_key: 'ai_concept',
  version_number: 3,
  run_id: null,
  redesign_version_id: ID(9),
  note: null,
  available: true,
  file_id: ID(40),
  created_at: '2026-12-18T10:00:00.000Z',
  ...over,
});
const listOf = (selections: AiSelection[], can_edit = true) => ({
  project_id: P.id,
  project_name: P.name,
  selections,
  rooms,
  can_edit,
});
const wrote = (s: AiSelection) => ok({ selection_id: s.id, list: listOf([s]) });
const target = (over: object = {}) =>
  ok({ project: P, selection: null, rooms, projects: [P], ...over });

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  calls.length = 0;
  answers = {};
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});
const step = (f: () => void) =>
  act(async () => {
    f();
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
const show = (n: ReactNode) => step(() => root.render(n));
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === text)!;
const pick = (value: string) =>
  step(() => {
    const s = host.querySelector('select')!;
    s.value = value;
    s.dispatchEvent(new Event('change', { bubbles: true }));
  });
const writes = () => calls.filter((c) => c.method !== 'GET');

describe('Use in my project on the web', () => {
  it('one press files it, then the room can be changed', async () => {
    answers = {
      'GET target': target(),
      'POST ai-selections': wrote(sel()),
      [`PATCH ${ID(20)}`]: wrote(sel({ room_key: 't:dining', room_name: 'Dining' })),
    };
    await show(<UseInProject versionId={ID(9)} disabledReason={null} />);
    await step(() => {
      button(C.use).click();
      button(C.use).click();
    });
    expect(writes()).toEqual([
      {
        method: 'POST',
        path: `/home-projects/${P.id}/ai-selections`,
        body: { redesign_version_id: ID(9), replace: false },
        // AI-12 FR-3: every read and write asks for how the picture was made.
        headers: { 'x-tatva-client-features': 'selection_facts,selection_source' },
      },
    ]);
    expect(host.textContent).toContain('In My home');
    await pick('t:dining');
    expect(writes().at(-1)!.body).toEqual({ room_key: 't:dining', replace: false });
    expect(host.querySelector('select')!.value).toBe('t:dining');
  });

  it('asks before replacing the chosen one', async () => {
    answers = { 'GET target': target(), 'POST ai-selections': [taken, wrote(sel())] };
    await show(<UseInProject versionId={ID(9)} disabledReason={null} />);
    await step(() => button(C.use).click());
    expect(host.querySelector('dialog')!.textContent).toContain(C.replaceTitle('Living room'));
    expect(host.textContent).not.toContain('In My home');
    await step(() => button(C.replaceConfirm).click());
    expect(writes().map((w) => (w.body as { replace: boolean }).replace)).toEqual([false, true]);
    expect(host.textContent).toContain('In My home');
  });

  it('asks which project, says when there is none, and why it is closed offline', async () => {
    answers = {
      'GET target': [target({ project: null, projects: [P, { id: ID(2), name: 'Flat two' }] })],
      'POST ai-selections': wrote(sel()),
    };
    await show(<UseInProject key="a" versionId={ID(9)} disabledReason={null} />);
    await step(() => button(C.use).click());
    expect(writes()).toEqual([]);
    await step(() => button('Flat two').click());
    expect(writes()[0]!.path).toContain(ID(2));
    answers = { 'GET target': target({ project: null, projects: [] }) };
    await show(<UseInProject key="b" versionId={ID(9)} disabledReason={null} />);
    await step(() => button(C.use).click());
    expect(host.textContent).toContain(C.noProject);
    await show(<UseInProject key="c" versionId={ID(9)} disabledReason={C.offline} />);
    expect(button(C.use).disabled).toBe(true);
    expect(host.textContent).toContain(C.offline);
  });
});

describe('From Tatva AI on the web project page', () => {
  it('shows the label on every Tatva AI card, and says chosen, not approved', async () => {
    answers = {
      'GET ai-selections': ok(
        listOf([sel(), sel({ id: ID(21), role: 'concept', room_name: 'Dining', note: 'Lamp' })]),
      ),
    };
    await show(<FromTatvaAi projectId={P.id} toDesigner />);
    expect(host.querySelectorAll('[data-honesty-kind="ai_concept"]')).toHaveLength(2);
    expect(host.textContent).toContain(C.chosen);
    expect(host.textContent).not.toMatch(/approv/i);
    expect(host.querySelector('img')!.alt).toBe(
      `Living room concept, ${AI_CONCEPT_LABEL}, version 3`,
    );
  });

  it('INT-02 FR-4: links the maker to the design it came from, and nobody else', async () => {
    answers = {
      'GET ai-selections': ok(
        listOf([
          sel({ source: { kind: 'design', id: ID(50) } }),
          sel({ id: ID(21), source: { kind: 'idea', id: ID(51) } }),
          sel({ id: ID(22) }),
          // Opens in the app only.
          sel({ id: ID(23), source: { kind: 'room', id: ID(52) } }),
        ]),
      ),
    };
    await show(<FromTatvaAi projectId={P.id} toDesigner />);
    const links = [...host.querySelectorAll('a')].filter((a) =>
      a.textContent.startsWith(C.openSource),
    );
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      `/studio/ai/workspace/${ID(50)}`,
      `/studio/ai/workspace/idea/${ID(51)}`,
    ]);
    expect(links[0]!.textContent).toContain('Living room concept');
  });

  it('AI-12 FR-3: shows how the picture was made, and asks for it by name', async () => {
    answers = {
      'GET ai-selections': ok(
        listOf(
          [
            sel({
              facts: {
                style: 'Japandi',
                settings: ['What stays: Strict'],
                changed: ['Walls in paint, your choice'],
                source_file_id: ID(41),
                made_at: '2026-12-19T10:00:00.000Z',
              },
            }),
            sel({ id: ID(21) }),
          ],
          false,
        ),
      ),
    };
    await show(<FromTatvaAi projectId={P.id} toDesigner />);
    expect(calls[0]!.headers).toEqual({
      'x-tatva-client-features': 'selection_facts,selection_source',
    });
    expect(host.querySelectorAll('details')).toHaveLength(1);
    const facts = host.querySelector(`[data-testid="selection-facts-${ID(20)}"]`)!;
    for (const words of ['Style: Japandi', 'What stays: Strict', 'Walls in paint, your choice'])
      expect(facts.textContent).toContain(words);
    // FR-2: the dated mark stands on the card, once, without opening anything.
    const dated = `${AI_CONCEPT_LABEL}. Not to scale. 19 Dec 2026`;
    expect(host.textContent.split(dated)).toHaveLength(2);
    expect(facts.textContent).not.toContain(dated);
    expect(facts.querySelector('img')!.getAttribute('src')).toBe(
      `/api/v1/home-projects/${P.id}/assets/${ID(30)}/image?variant=thumb&of=source`,
    );
  });

  it('removes with eight seconds to undo, then the offer goes', async () => {
    vi.useFakeTimers();
    answers = {
      'GET ai-selections': ok(listOf([sel()])),
      [`DELETE ${ID(20)}`]: ok(null),
      'POST undo': wrote(sel()),
    };
    await show(<FromTatvaAi projectId={P.id} toDesigner />);
    await step(() => button(C.remove).click());
    expect(host.textContent).toContain(C.empty);
    expect(document.activeElement?.id).toBe('tatva-ai-title');
    await step(() => button(C.undo).click());
    expect(host.querySelectorAll('[data-selection]')).toHaveLength(1);
    await step(() => button(C.remove).click());
    await step(() => vi.advanceTimersByTime(UNDO_MS + 1));
    expect(button(C.undo)).toBeUndefined();
  });

  it('AI-01 FR-1: an empty list starts the guided flow in this project while that flow is on', async () => {
    answers = { 'GET ai-selections': ok(listOf([])) };
    const start = () =>
      [...host.querySelectorAll('a')]
        .find((a) => a.textContent === C.emptyAction)
        ?.getAttribute('href');
    await show(<FromTatvaAi key="on" projectId={P.id} toDesigner guided />);
    expect(start()).toBe(designerProjectPath(P.id));
    await show(<FromTatvaAi key="off" projectId={P.id} toDesigner />);
    expect(start()).toBe('/studio/ai');
  });

  it('a viewer reads only; someone it is not for sees nothing; a failure offers a retry', async () => {
    answers = { 'GET ai-selections': ok(listOf([sel()], false)) };
    await show(<FromTatvaAi key="a" projectId={P.id} toDesigner />);
    expect(host.querySelector('details')).toBeNull();
    answers = {
      'GET ai-selections': { ok: false, status: 404, code: 'PROJECT_NOT_FOUND', details: {} },
    };
    await show(<FromTatvaAi key="b" projectId={P.id} toDesigner />);
    expect(host.textContent).toBe('');
    answers = {};
    await show(<FromTatvaAi key="c" projectId={P.id} toDesigner />);
    answers = { 'GET ai-selections': ok(listOf([])) };
    await step(() => button(C.retry).click());
    expect(host.textContent).toContain(C.empty);
  });
});
