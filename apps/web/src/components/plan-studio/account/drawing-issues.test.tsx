// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CloseThenGateLinks, GateLinksProvider } from '../review/GateRefusal';
import { DrawingIssues } from './DrawingIssues';

/** Scenario 2 W1.09: the issued drawings list says revision, purpose, state and what replaced it. */
const PLAN = '11111111-1111-4111-8111-111111111111';
const issue = (revision: string, over: object = {}) => ({
  id: `00000000-0000-4000-8000-00000000000${revision === 'A' ? 1 : 2}`,
  plan_id: PLAN,
  version: 3,
  revision,
  purpose: 'client_approval',
  note: null,
  paper: 'A3',
  lint_summary: { errors: 0, warnings: 1 },
  status_at_issue: 'rule_checked',
  issued_by: 'You',
  render_status: 'ready',
  approval: 'none',
  superseded_by: null,
  created_at: '2026-11-30T06:00:00.000Z',
  ...over,
});
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let host: HTMLDivElement;
let root: Root;
const posts: unknown[] = [];
let refuse = false;
beforeEach(() => {
  refuse = false;
  posts.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        posts.push(JSON.parse(init.body as string));
        if (refuse)
          return Promise.resolve(
            json(409, {
              error: {
                code: 'PLAN_APPROVAL_NOT_READY',
                message: 'x',
                request_id: 'r',
                details: {
                  reason: 'plan_has_errors',
                  transition: 'construction_issue',
                  version: 3,
                  rule_ids: ['PL-GEO-01'],
                  blockers: [
                    {
                      rule_id: 'PL-GEO-01',
                      message: 'Bedroom is not closed by walls.',
                      element_ids: ['r1'],
                    },
                  ],
                  more: 2,
                },
              },
            }),
          );
        return Promise.resolve(json(201, issue('B')));
      }
      return Promise.resolve(
        json(200, {
          items: [issue('B', { approval: 'approved' }), issue('A', { superseded_by: 'B' })],
        }),
      );
    }),
  );
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const wait = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });

describe('DrawingIssues (W1.09)', () => {
  it('lists revisions in words and issues the chosen purpose and paper', async () => {
    act(() => root.render(<DrawingIssues accountPlanId={PLAN} />));
    await wait();
    const text = document.body.textContent ?? '';
    expect(text).toContain('Revision B, For client approval, plan version 3. Ready. Approved.');
    expect(text).toContain(
      'Revision A, For client approval, plan version 3. Ready. Not approved yet. Superseded by B.',
    );
    act(() => (document.querySelector('form') as HTMLFormElement).requestSubmit());
    await wait();
    expect(posts).toEqual([
      {
        purpose: 'client_approval',
        paper: 'A3',
        schedules: { doors: true, windows: true, furniture: true, materials: true },
      },
    ]);
  });

  it('PS-05: a refused issue says "Fix these first" with the blocker in words', async () => {
    refuse = true;
    act(() => root.render(<DrawingIssues accountPlanId={PLAN} />));
    await wait();
    act(() => (document.querySelector('form') as HTMLFormElement).requestSubmit());
    await wait();
    const box = document.querySelector('[data-testid="gate-refusal"]');
    expect(box?.textContent).toContain('Fix these first');
    expect(box?.textContent).toContain('Version 3 has an error');
    expect(box?.textContent).toContain('Bedroom is not closed by walls.');
    expect(box?.textContent).toContain('And 2 more.');
    expect(box?.textContent).toContain('do not cover structure, plumbing or electrical');
  });

  it('PS-05: over the editor a blocker leads to its element, and Open Checks to the list', async () => {
    refuse = true;
    const went: string[] = [];
    act(() =>
      root.render(
        <GateLinksProvider
          value={{ show: (ids) => went.push(ids.join()), checks: () => went.push('checks') }}
        >
          <CloseThenGateLinks onClose={() => went.push('closed')}>
            <DrawingIssues accountPlanId={PLAN} />
          </CloseThenGateLinks>
        </GateLinksProvider>,
      ),
    );
    await wait();
    act(() => (document.querySelector('form') as HTMLFormElement).requestSubmit());
    await wait();
    const buttons = [...document.querySelectorAll('[data-testid="gate-refusal"] button')];
    expect(buttons.map((b) => b.textContent)).toEqual([
      'Bedroom is not closed by walls.',
      'Open Checks',
    ]);
    for (const b of buttons) act(() => (b as HTMLButtonElement).click());
    expect(went).toEqual(['closed', 'r1', 'closed', 'checks']);
  });
});
