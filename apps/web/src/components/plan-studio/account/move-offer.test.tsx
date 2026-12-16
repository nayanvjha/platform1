// @vitest-environment jsdom
import { createBlankPlan } from '@tatva/design';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountFlag } from './account-flag';
import { moveAsked } from './link';
import type { DeviceDesign } from './move-to-account';
import { MOVE_COPY } from './move-to-account';
import type * as MoveModule from './move-to-account';
import { useAccountSaving } from './useAccountSaving';

/**
 * D-W7-T1 (AHS staging run 1, 14 Dec 2026): after a fresh sign-in, or on the first visit of a
 * signed-in member, the "Move your designs" dialog opened by itself even when this browser held no
 * design to move, and blocked the page. It now opens on its own only when at least one design in
 * this browser has no account copy yet. The menu entry and "Save to my account" still open it.
 */
const USER = '22222222-2222-4222-8222-222222222222';
const me = { id: USER, name: 'Asha Rao' };

const designs = vi.hoisted(() => ({ list: [] as DeviceDesign[] }));

vi.mock('./member-client', () => ({
  readMember: vi.fn(() => Promise.resolve({ kind: 'signed_in', me })),
}));
vi.mock('./move-to-account', async (orig) => ({
  ...(await orig<typeof MoveModule>()),
  deviceDesigns: vi.fn(() => Promise.resolve(designs.list)),
}));

const PLAN_ID = '44444444-4444-4444-8444-444444444444';
const scene = createBlankPlan('Sharma home');
const meta = (id: string) => ({ id, name: id, updated_at: '2026-12-14T10:00:00.000Z', rooms: 1 });

function Host() {
  const saving = useAccountSaving({
    planId: PLAN_ID,
    simple: true,
    doc: scene,
    locks: [],
    requirements: null,
    savedOnDevice: false,
    onReplaceScene: () => {},
  });
  return <>{saving.dialogs}</>;
}

let root: Root | null = null;

function polyfillDialog() {
  const proto = window.HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
}

async function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <AccountFlag.Provider value={{ enabled: true, openAccountPlanId: null }}>
        <Host />
      </AccountFlag.Provider>,
    ),
  );
  // Let readMember, the effect and deviceDesigns settle.
  for (let i = 0; i < 5; i += 1) await act(() => Promise.resolve());
}

const moveDialogOpen = () =>
  Array.from(document.querySelectorAll('dialog')).some(
    (d) => d.open && d.textContent?.includes(MOVE_COPY.title),
  ) || (document.body.textContent ?? '').includes(MOVE_COPY.none);

describe('D-W7-T1 the move dialog opens by itself only when there is something to move', () => {
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    polyfillDialog();
    localStorage.clear();
    designs.list = [];
  });
  afterEach(() => {
    if (root) act(() => root!.unmount());
    root = null;
    document.body.innerHTML = '';
    vi.clearAllMocks();
  });

  it('stays closed when this browser holds no design', async () => {
    await mount();
    expect(moveDialogOpen()).toBe(false);
    // Not marked as asked, so a later design still gets the offer once.
    expect(moveAsked(USER)).toBe(false);
  });

  it('stays closed when every design here already has an account copy', async () => {
    designs.list = [{ meta: meta('p1'), moved: true }];
    await mount();
    expect(moveDialogOpen()).toBe(false);
  });

  it('opens once when a design here has not been moved', async () => {
    designs.list = [{ meta: meta('p2'), moved: false }];
    await mount();
    expect(moveDialogOpen()).toBe(true);
    expect(moveAsked(USER)).toBe(true);
  });
});
