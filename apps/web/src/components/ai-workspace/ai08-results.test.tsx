// @vitest-environment jsdom
import type { RedesignVersion, WorkspaceProject } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stripGroups } from './ConceptStrip';
import { ANOTHER_LOOK_COUNT, AnotherLook, EXTRAS_COPY, ResultFeedback } from './ResultExtras';
import { VersionList, type VersionActions } from './VersionList';
import { feedbackTarget } from './workspace-model';

// AI-08 on the web: looks by letter, Another look (a paid press), feedback and the history words.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
type Call = {
  path: string;
  method: string;
  body?: unknown;
  key?: string;
};
const calls: Call[] = [];
let answers: unknown[] = [];
vi.mock('@/lib/member-api', async (original) => ({
  ...(await original<object>()),
  memberFetch: (
    path: string,
    _schema: unknown,
    init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
  ) => {
    calls.push({
      path,
      method: init.method ?? 'GET',
      body: init.body,
      key: init.headers?.['Idempotency-Key'],
    });
    return Promise.resolve(answers.shift());
  },
}));
const ok = { ok: true, status: 202, data: {} };
const lost = { ok: false, status: 0, code: 'NETWORK', details: {} };
const limit = { ok: false, status: 429, code: 'AI_LIMIT_REACHED', details: {} };

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  calls.length = 0;
  answers = [];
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
    for (let i = 0; i < 6; i += 1) await new Promise((r) => setTimeout(r, 0));
  });
const q = <T extends Element = HTMLElement>(s: string) => host.querySelector<T>(s);
const press = (s: string) => step(() => q(s)!.click());

describe('AI-08 Another look on the web', () => {
  const started = vi.fn();
  const show = (n: number) =>
    step(() =>
      root.render(
        <AnotherLook
          projectId={ID(1)}
          versionId={ID(n)}
          cost="This uses 1 design. 5 of 10 designs left."
          disabled={false}
          withConsent={(run) => run()}
          onStarted={started}
        />,
      ),
    );

  it('shows the cost first, Not now spends nothing, and a double press is one request', async () => {
    started.mockReset();
    await show(2);
    await press('[data-look-action="ask"]');
    expect(q('[data-look-cost]')!.textContent).toContain('This uses 1 design.');
    await press('[data-look-action="not-now"]');
    expect(calls).toHaveLength(0);
    await press('[data-look-action="ask"]');
    answers = [ok, ok];
    const make = q('[data-look-action="make"]')!;
    await step(() => {
      make.click();
      make.click();
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      path: `/workspace/projects/${ID(1)}/variations`,
      body: { version_id: ID(2), count: ANOTHER_LOOK_COUNT },
    });
    expect(started).toHaveBeenCalledTimes(1);
  });

  it('a retry after a lost answer is the same request; after a refusal it is a new one', async () => {
    await show(3);
    await press('[data-look-action="ask"]');
    answers = [lost, limit, ok];
    await press('[data-look-action="make"]');
    expect(q('[role="alert"]')).toBeTruthy();
    await press('[data-look-action="make"]');
    await press('[data-look-action="make"]');
    const keys = calls.map((c) => c.key);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });
});

describe('AI-08 feedback on the web', () => {
  it('sends a thumbs up, or a reason after thumbs down, and says when it did not send', async () => {
    await step(() =>
      root.render(<ResultFeedback runId={ID(4)} outputId={ID(5)} disabled={false} />),
    );
    await press('[data-feedback="down"]');
    expect(calls).toHaveLength(0);
    answers = [lost, ok, ok];
    await press('[data-feedback="changed_structure"]');
    expect(q('[role="alert"]')!.textContent).toBe(EXTRAS_COPY.failed);
    await press('[data-feedback="changed_structure"]');
    expect(calls[1]).toMatchObject({
      path: `/ai/runs/${ID(4)}/outputs/${ID(5)}`,
      method: 'PATCH',
      body: { feedback: 'changed_structure' },
    });
    expect(q('[role="status"]')!.textContent).toBe(EXTRAS_COPY.thanks);
    await press('[data-feedback="up"]');
    expect(calls[2]!.body).toEqual({ feedback: 'liked' });
  });
});

describe('AI-08 reasons and where feedback shows', () => {
  it('offers the four reasons, in order', async () => {
    await step(() =>
      root.render(<ResultFeedback runId={ID(4)} outputId={ID(5)} disabled={false} />),
    );
    await press('[data-feedback="down"]');
    const group = q(`[aria-label="${EXTRAS_COPY.why}"]`)!;
    expect([...group.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Layout changed',
      'Style not right',
      'Looks fake',
      'Other',
    ]);
  });

  it('is about a look or the version made from it, never the photo, an edit or a held picture', () => {
    const made = (n: number, over: object = {}) => ({
      output_id: ID(n),
      file_id: ID(n + 100),
      version_id: ID(n + 200),
      ...over,
    });
    const p = {
      runs: [
        {
          run_id: ID(4),
          concepts: [made(5), made(6, { review: 'held' }), made(7, { file_id: null })],
        },
      ],
    } as unknown as WorkspaceProject;
    const version = (n: number, kind: RedesignVersion['kind']) => ({ id: ID(n), kind });
    const said = { runId: ID(4), outputId: ID(5) };
    expect(feedbackTarget(p, { outputId: ID(5) })).toEqual(said);
    expect(feedbackTarget(p, { version: version(205, 'ai_redesign') })).toEqual(said);
    expect(feedbackTarget(p, { version: version(205, 'ai_edit') })).toBeNull();
    expect(feedbackTarget(p, { version: version(205, 'original') })).toBeNull();
    expect(feedbackTarget(p, { version: version(999, 'ai_redesign') })).toBeNull();
    expect(feedbackTarget(p, { outputId: ID(6) })).toBeNull();
    expect(feedbackTarget(p, { outputId: ID(7) })).toBeNull();
    expect(feedbackTarget(p, {})).toBeNull();
  });
});

describe('AI-08 names and history on the web', () => {
  const run = (n: number, at: string, labels: (string | null)[]) => ({
    run_id: ID(n),
    status: 'done',
    of: labels.length,
    created_at: at,
    concepts: labels.map((concept_label, i) => ({
      output_id: ID(n * 10 + i),
      file_id: ID(n * 100 + i),
      concept_label,
      kept: false,
    })),
  });
  const p = {
    runs: [
      run(7, '2026-12-02T10:00:00.000Z', [null, null]),
      run(6, '2026-12-01T10:00:00.000Z', ['Warm teak', null]),
    ],
  } as unknown as WorkspaceProject;

  it('letters run on from the oldest look, so a look keeps its letter', () => {
    const names = (looks: boolean) => stripGroups(p, looks).map((g) => g.items.map((i) => i.label));
    expect(names(true)).toEqual([
      ['Look C', 'Look D'],
      ['Look A, Warm teak', 'Look B'],
    ]);
    expect(names(false)[1]![0]).toBe('Concept 1: Warm teak');
  });

  it('history says what was asked and how long pictures stay, and never names the model', async () => {
    const v = {
      id: ID(8),
      number: 2,
      kind: 'ai_edit',
      file_id: ID(9),
      original_file_id: ID(9),
      made_with_ai: true,
      run_id: ID(6),
      source_version_id: null,
      note: null,
      label: null,
      is_current: true,
      created_at: '2026-12-01T10:00:00.000Z',
      instruction_summary: 'Teak floor',
      model: { provider: 'fake', model_id: 'fake-image-1' },
    } as RedesignVersion;
    const list = (stay: boolean) =>
      step(() =>
        root.render(
          <VersionList
            versions={[v]}
            currentId={v.id}
            picked={[]}
            busy={false}
            readOnly={false}
            actions={{} as VersionActions}
            history
            stay={stay}
          />,
        ),
      );
    await list(true);
    expect(q('[data-version-asked]')!.textContent).toContain('Teak floor');
    expect(q('[data-versions-stay]')!.textContent).toContain('until you delete');
    expect(host.textContent).not.toContain('fake-image-1');
    await list(false);
    expect(q('[data-versions-stay]')).toBeNull();
  });
});
