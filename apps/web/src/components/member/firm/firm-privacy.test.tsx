// @vitest-environment jsdom
import type { FirmDataExport, FirmPrivacy } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FirmDeletedPage, FirmPrivacyPage } from './FirmPrivacyPage';

/** The screen, on a stand-in server. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Object.assign(HTMLDialogElement.prototype, {
  showModal(this: HTMLDialogElement) {
    this.open = true;
  },
  close(this: HTMLDialogElement) {
    this.open = false;
  },
});
const DAY = '2026-12-26T10:00:00.000Z';
const ID = '00000000-0000-4000-8000-000000000001';
const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, status: 200, data });
const copy = (over: Partial<FirmDataExport>): FirmDataExport => ({
  id: ID,
  status: 'queued',
  created_at: DAY,
  expires_at: null,
  byte_size: null,
  error_code: null,
  url: null,
  ...over,
});
let state: FirmPrivacy;
const none = { allowed: false, decided_at: null, decided_by: null };
const api = {
  get: vi.fn(() => ok(state)),
  decide: vi.fn((_: string, purpose: 'ai' | 'support' | 'measure', allowed: boolean) => {
    state = { ...state, [purpose]: { allowed, decided_at: DAY, decided_by: 'Asha' } };
    return ok(state);
  }),
  history: vi.fn(() =>
    ok({
      data: [
        {
          at: DAY,
          what: 'looked at the firm for support',
          who: 'Tatva support',
          reason: 'Ticket 42',
        },
      ],
    }),
  ),
  makeCopy: vi.fn(() => ok(copy({}))),
  copy: vi.fn(() => ok(copy({}))),
  preview: vi.fn(() =>
    ok({
      firm_name: 'Neem Interiors',
      wait_days: 14,
      counts: [{ what: 'Jobs', rows: 3 }],
      people: 2,
      backup_days: null,
    }),
  ),
  askDeletion: vi.fn(() => {
    state = {
      ...state,
      deletion: {
        id: ID,
        requested_at: DAY,
        execute_after: '2027-01-09T10:00:00.000Z',
        requested_by: 'Asha',
      },
    };
    return ok(state);
  }),
  keep: vi.fn(() => {
    state = { ...state, deletion: null };
    return ok(state);
  }),
  report: vi.fn(() =>
    ok({
      id: ID,
      completed_at: DAY,
      counts: [{ what: 'Jobs', rows: 1 }],
      files_marked: 2,
      backups_gone_on: null,
    }),
  ),
};
let host: HTMLDivElement;
let root: Root;
const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i += 1) await new Promise((r) => setTimeout(r, 0));
  });
const text = () => host.textContent ?? '';
const button = (name: string) => {
  const b = [...host.querySelectorAll('button')].filter(
    (x) => x.textContent === name || x.getAttribute('aria-label') === name,
  );
  if (b.length === 0) throw new Error(`No button ${name}`);
  return b.at(-1)!;
};
const press = async (name: string) => {
  act(() => button(name).click());
  await settle();
};
const draw = async (page = <FirmPrivacyPage firmId={ID} api={api} />) => {
  act(() => root.render(page));
  await settle();
};

beforeEach(() => {
  vi.clearAllMocks();
  state = {
    ai: none,
    support: none,
    measure: null,
    ai_providers: [],
    ai_text_days: 30,
    last_export: null,
    deletion: null,
  };
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('the privacy page of a firm', () => {
  it('starts with both choices off, and gives no way to allow training or measurement', async () => {
    await draw();
    const switches = [...host.querySelectorAll('[role=switch]')];
    expect(switches.map((s) => s.getAttribute('aria-label'))).toEqual([
      'Use Tatva AI for our work',
      'Let Tatva support look in',
    ]);
    expect(switches.map((s) => s.getAttribute('aria-checked'))).toEqual(['false', 'false']);
    expect(text()).toContain('This cannot be turned on.');
    expect(text()).toContain('nothing is sent even when this is on');
    expect(text()).toContain('A lawyer has not read them yet.');
    expect(text()).toContain('Reason: Ticket 42');
  });

  it('offers the timer only when it is there, and says what it keeps', async () => {
    state = { ...state, measure: none };
    await draw();
    await press('Let us time tasks');
    expect(api.decide).toHaveBeenCalledExactlyOnceWith(ID, 'measure', true);
    expect(text()).toContain('No client, price or drawing is in it.');
  });

  it('changes one choice at a time, and shows who answered only after the server did', async () => {
    await draw();
    await press('Use Tatva AI for our work');
    expect(api.decide).toHaveBeenCalledExactlyOnceWith(ID, 'ai', true);
    expect(button('Use Tatva AI for our work').getAttribute('aria-checked')).toBe('true');
    expect(button('Let Tatva support look in').getAttribute('aria-checked')).toBe('false');
    expect(text()).toContain('Allowed by Asha on 26 Dec 2026.');
    api.decide.mockResolvedValueOnce({
      ok: false,
      status: 500,
      code: 'INTERNAL',
      details: {},
    } as never);
    await press('Use Tatva AI for our work');
    expect(button('Use Tatva AI for our work').getAttribute('aria-checked')).toBe('true');
    expect(host.querySelector('[role=alert]')!.textContent).toContain('did not go through');
  });

  it('says how the copy is getting on, and when there is one to download', async () => {
    await draw();
    await press('Make a copy');
    expect(text()).toContain('Your copy is being made.');
    expect(button('Make a new copy').disabled).toBe(true);
    act(() => root.render(null));
    state = {
      ...state,
      last_export: copy({
        status: 'ready',
        byte_size: 2_400_000,
        expires_at: '2026-12-29T10:00:00.000Z',
      }),
    };
    await draw();
    expect(text()).toContain('2.4 MB. It is removed on 29 Dec 2026.');
    expect(button('Download').disabled).toBe(false);
  });

  it('deletes only after a look at what goes and the name typed, and can be stopped', async () => {
    await draw();
    await press('See what would be deleted');
    expect(text()).toContain('Jobs3 records');
    expect(text()).toContain('for a time that Tatva has not set yet');
    await press('Delete the firm');
    const type = (value: string) =>
      act(() => {
        const el = host.querySelector<HTMLInputElement>('dialog input')!;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
    type('Neem');
    await press('Ask for deletion');
    expect(api.askDeletion).not.toHaveBeenCalled();
    type('Neem Interiors');
    await press('Ask for deletion');
    expect(api.askDeletion).toHaveBeenCalledExactlyOnceWith(ID, 'Neem Interiors');
    expect(text()).toContain('This firm will be deleted on 9 Jan 2027');
    await press('Keep the firm');
    expect(text()).not.toContain('will be deleted on');
  });

  it('shows the report of a deletion', async () => {
    await draw(<FirmDeletedPage deletionId={ID} api={api} />);
    expect(text()).toContain('Your firm was deleted on 26 Dec 2026');
    expect(text()).toContain('Jobs1 record');
    expect(text()).toContain('2 files are removed from');
  });
});
