// @vitest-environment jsdom
import { SAVE_SHARE_COPY, type RedesignVersion } from '@tatva/contracts';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SaveShareDialog } from './SaveShareDialog';
import { ShareDialog } from './ShareDialog';
import { t } from './workspace-copy';

// AI-12 on the web. Every name here is a TEST FIXTURE.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
const calls: { path: string; method: string; body?: unknown; key?: string }[] = [];
let answers: Record<string, unknown> = {};
vi.mock('@/lib/member-api', async (original) => ({
  ...(await original<object>()),
  memberFetch: (
    path: string,
    _s: unknown,
    init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
  ) => {
    const method = init.method ?? 'GET';
    calls.push({ path, method, body: init.body, key: init.headers?.['idempotency-key'] });
    return Promise.resolve(
      answers[`${method} ${path.split('/').at(-1)}`] ?? {
        ok: false,
        status: 0,
        code: 'NETWORK',
        details: {},
      },
    );
  },
}));
const ok = (data: unknown) => ({ ok: true, status: 200, data });
const version = {
  id: ID(9),
  number: 2,
  kind: 'ai_redesign',
  made_with_ai: true,
  created_at: '2026-12-19T10:00:00.000Z',
} as unknown as RedesignVersion;

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  calls.length = 0;
  answers = {};
  push.mockClear();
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
});
const step = (f: () => void) =>
  act(async () => {
    f();
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
const show = (n: ReactNode) => step(() => root.render(n));
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === text)!;
const sheet = (over: Partial<Parameters<typeof SaveShareDialog>[0]> = {}) => (
  <SaveShareDialog
    projectId={ID(1)}
    version={version}
    outputId={ID(41)}
    kept={false}
    online
    checking={false}
    records={false}
    onKeep={vi.fn()}
    onShare={vi.fn()}
    onDownload={vi.fn()}
    askHref={`/professionals/look?concept=${ID(9)}`}
    onClose={vi.fn()}
    {...over}
  />
);

describe('AI-12 Save and share on the web', () => {
  it('shows the one label and each row, and asks a professional with the picture', async () => {
    await show(sheet());
    expect(host.textContent).toContain('Tatva AI concept, not measured. Not to scale. 19 Dec 2026');
    expect(
      [...host.querySelectorAll('[data-save-share]')].map((e) => e.getAttribute('data-save-share')),
    ).toEqual(['keep', 'share', 'download', 'moodboard', 'ask']);
    await step(() => button(SAVE_SHARE_COPY.ask).click());
    expect(push).toHaveBeenCalledWith(`/professionals/look?concept=${ID(9)}`);
  });

  it('holds sharing, download, moodboard and asking while the picture is checked', async () => {
    const onShare = vi.fn();
    await show(sheet({ checking: true, onShare }));
    for (const w of [
      t('ws.saveshare.share'),
      t('ws.saveshare.download'),
      SAVE_SHARE_COPY.moodboard,
      SAVE_SHARE_COPY.ask,
    ])
      expect(button(w).disabled).toBe(true);
    expect(host.textContent).toContain(t('ws.saveshare.checking'));
    expect(button(t('ws.saveshare.keep')).disabled).toBe(false);
  });

  it('FR-10: offers to delete the picture only where that is possible, and never offline', async () => {
    const onRemove = vi.fn();
    await show(sheet());
    expect(host.querySelector('[data-save-share="remove"]')).toBeNull();
    await show(sheet({ onRemove }));
    await step(() => button(SAVE_SHARE_COPY.remove).click());
    expect(onRemove).toHaveBeenCalledTimes(1);
    await show(sheet({ onRemove, online: false }));
    expect(button(SAVE_SHARE_COPY.remove).disabled).toBe(true);
  });

  it('a lost moodboard answer is asked again with the same key', async () => {
    await show(sheet());
    await step(() => button(SAVE_SHARE_COPY.moodboard).click());
    expect(host.textContent).toContain(t('ws.saveshare.moodboard_failed'));
    answers = { 'POST moodboard': ok({ board_id: ID(70) }) };
    await step(() => button(SAVE_SHARE_COPY.moodboard).click());
    expect(calls).toHaveLength(2);
    expect(calls[0]!.key).toBe(calls[1]!.key);
    expect(push).toHaveBeenCalledWith(`/boards/${ID(70)}`);
  });
});

describe('AI-12 the link dialog on the web', () => {
  const sharing = {
    project_id: ID(1),
    approval: null,
    links: [
      {
        id: ID(50),
        version_id: ID(9),
        version_number: 2,
        created_at: '2026-12-19T10:00:00.000Z',
        expires_at: '2027-01-02T10:00:00.000Z',
      },
    ],
    conversations: [],
    limits: { links_per_project: 10 },
  };
  it('makes a 14-day link unless another life is picked, and stops them all at once', async () => {
    answers = {
      'GET sharing': ok(sharing),
      'POST shares': ok({ path: '/shared/room/x', expires_at: '2027-01-02T10:00:00.000Z' }),
      'POST revoke-all': ok({ revoked: 1 }),
    };
    await show(<ShareDialog projectId={ID(1)} version={version} onClose={vi.fn()} shortLinks />);
    await step(() => button(t('ws.share.link')).click());
    await step(() => host.querySelector<HTMLInputElement>('input[value="1"]')!.click());
    await step(() => button(t('ws.share.link')).click());
    expect(calls.filter((c) => c.path.endsWith('/shares')).map((c) => c.body)).toEqual([
      { expires_in_days: 14 },
      { expires_in_days: 1 },
    ]);
    expect(host.textContent).toContain(SAVE_SHARE_COPY.copiesStay);
    await step(() => button(SAVE_SHARE_COPY.stopAll).click());
    expect(calls.some((c) => c.path.endsWith('/revoke-all') && c.method === 'POST')).toBe(true);
    expect(host.textContent).toContain(SAVE_SHARE_COPY.stoppedAll);
    expect(host.querySelector('[data-share-link]')).toBeNull();
  });
  it('FR-5: sends to a person on the home project with a note, and "stop all" covers it', async () => {
    const people = (share: unknown) =>
      ok({
        project: { id: ID(2), name: 'TEST flat' },
        data: [{ user_id: ID(3), first_name: 'Ravi', role: 'viewer', share }],
      });
    answers = {
      'GET sharing': ok({
        project_id: ID(1),
        approval: null,
        links: [],
        conversations: [],
        limits: { links_per_project: 10 },
      }),
      'GET people': people(null),
      'POST people': people({ id: ID(4), sent_at: '2026-12-27T10:00:00.000Z' }),
      'POST revoke-all': ok({ revoked: 1 }),
    };
    await show(<ShareDialog projectId={ID(1)} version={version} onClose={vi.fn()} shortLinks />);
    const area = () => host.querySelector('[data-send-to-people]')!;
    expect(area().textContent).toContain('Family and professionals on TEST flat');
    expect(button(SAVE_SHARE_COPY.stopAll)).toBeUndefined();
    await step(() => area().querySelector<HTMLInputElement>('input[type="radio"]')!.click());
    const note = area().querySelector('textarea')!;
    await step(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        note,
        'Do you like it?',
      );
      note.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await step(() => button('Send').click());
    expect(calls.find((c) => c.method === 'POST' && c.path.endsWith('/people'))!.body).toEqual({
      user_id: ID(3),
      note: 'Do you like it?',
    });
    expect(area().textContent).toContain('Sent to Ravi.');
    answers['GET people'] = people(null);
    await step(() => button(SAVE_SHARE_COPY.stopAll).click());
    expect(area().querySelector('input[type="radio"]')).not.toBeNull();
  });
  it('with the switch off: a 30-day link and no "stop all"', async () => {
    answers = {
      'GET sharing': ok(sharing),
      'POST shares': ok({ path: '/shared/room/x', expires_at: '2027-01-02T10:00:00.000Z' }),
    };
    await show(<ShareDialog projectId={ID(1)} version={version} onClose={vi.fn()} />);
    await step(() => button(t('ws.share.link')).click());
    expect(calls.find((c) => c.path.endsWith('/shares'))!.body).toEqual({ expiry: '30_days' });
    expect(host.querySelector('[data-share-stop-all]')).toBeNull();
  });
});
