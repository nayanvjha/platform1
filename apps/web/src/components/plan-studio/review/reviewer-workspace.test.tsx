// @vitest-environment jsdom
import { PLAN_GATE_COPY } from '@tatva/contracts';
import { applyPlanCommand, createBlankPlan, deviceReport } from '@tatva/design';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * PS-05 (section 6): a review the approval gate refuses leads the reviewer to the finding's own
 * card, or to the checks, on the page behind the dialog. Every name is a TEST FIXTURE.
 */
let scene = createBlankPlan('Small');
for (const [name, x] of [
  ['Bedroom', 0],
  ['Study', 1_500],
] as const)
  scene = applyPlanCommand(scene, {
    type: 'add_rect_room',
    x_mm: x,
    y_mm: 0,
    w_mm: 1_500,
    h_mm: 1_500,
    name,
    room_type: 'bedroom',
  });
const report = deviceReport(scene, '2026-12-27T05:00:00.000Z');
const named = report.sections.flatMap((s) => s.findings).filter((f) => f.element_ids.length > 0);
const last = named.at(-1)!;

const detail = {
  review: { id: 'r', version: 2, status: 'accepted', scope: ['layout'] },
  plan_title: 'Small',
  owner_first_name: 'Asha',
  scene,
  report,
  comments: [],
};
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string) =>
    Promise.resolve(
      path === '/plan-reviews/r'
        ? { ok: true, data: detail }
        : {
            ok: false,
            status: 409,
            code: 'PLAN_APPROVAL_NOT_READY',
            details: {
              reason: 'plan_has_errors',
              transition: 'submit_review',
              version: 2,
              rule_ids: [last.rule_id],
              blockers: [
                { rule_id: last.rule_id, message: last.message, element_ids: last.element_ids },
              ],
              more: 0,
            },
          },
    ),
}));
const { ReviewerWorkspace } = await import('./ReviewerWorkspace');

let root: Root;
let host: HTMLElement;
const wait = () => act(async () => new Promise((r) => setTimeout(r, 5)));
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  Element.prototype.scrollIntoView = () => undefined;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  window.history.replaceState(null, '', '/');
});
const button = (text: string) =>
  [...document.querySelectorAll('button')].filter((b) => b.textContent === text).at(-1)!;
function type(el: HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
const focusedElements = () => (document.activeElement as HTMLElement).dataset.elements ?? '';

async function refuse() {
  act(() => root.render(<ReviewerWorkspace reviewId="r" />));
  await wait();
  act(() => host.querySelector<HTMLElement>('[data-testid="review-submit-open"]')!.click());
  const dialog = document.querySelector('dialog')!;
  act(() => type(dialog.querySelector('textarea')!, 'Looked at the rooms.'));
  act(() => dialog.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  act(() => button('Submit review').click());
  await wait();
}

describe('PS-05 the reviewer workspace', () => {
  it('a blocker closes the dialog and goes to the card that names its element', async () => {
    await refuse();
    expect(document.querySelector('[data-testid="gate-refusal"]')).not.toBeNull();
    act(() => button(last.message).click());
    await wait();
    expect(document.querySelector('[data-testid="gate-refusal"]')).toBeNull();
    expect(focusedElements().split(' ')).toEqual(expect.arrayContaining([last.element_ids[0]]));
  });

  it('"Open Checks" closes the dialog and goes to the checks', async () => {
    await refuse();
    act(() => button(PLAN_GATE_COPY.openChecks).click());
    await wait();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Checks on this version');
  });

  it("the approval page's link opens at the element's card; a plain address moves nothing", async () => {
    act(() => root.render(<ReviewerWorkspace reviewId="r" />));
    await wait();
    expect(document.activeElement).toBe(document.body);
    act(() => root.render(null));
    window.history.replaceState(null, '', `/?checks=1&show=${last.element_ids[0]}`);
    act(() => root.render(<ReviewerWorkspace reviewId="r" />));
    await wait();
    expect(focusedElements().split(' ')).toContain(last.element_ids[0]);
  });
});
