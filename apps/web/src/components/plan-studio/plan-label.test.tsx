// @vitest-environment jsdom
import {
  EXECUTION_APPROVAL_WORDING,
  OUTPUT_LEVEL_HINTS,
  OUTPUT_LEVEL_NOT_SCALED_HINT,
  OUTPUT_LEVEL_NOT_SCALED_LABEL,
  PLAN_NOT_CHECKED,
} from '@tatva/contracts';
import { applyPlanCommand, createBlankPlan } from '@tatva/design';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

/** PS-05 (FR-8, AC-7): the share page and the approval screen label an unscaled plan honestly. */

const scene = applyPlanCommand(createBlankPlan('Uploaded'), {
  type: 'set_underlay',
  underlay: {
    file_name: 'plan.png',
    width_px: 1_000,
    height_px: 800,
    mm_per_px: 10,
    calibrated: false,
    opacity: 0.6,
  },
});

const answers: Record<string, unknown> = {
  '/plans/shared/t': {
    title: 'Uploaded',
    version: 4,
    status: 'user_edited',
    scene,
    findings: [],
    ladder: [],
    updated_at: '2026-11-10T05:00:00.000Z',
  },
  '/plans/p/execution-approval': {
    enabled: true,
    ready: true,
    version: 3,
    wording: EXECUTION_APPROVAL_WORDING,
    owner: { name: 'Asha', approved_at: null },
    reviewer: null,
    completed_at: null,
  },
  '/plans/p/versions/3': { scene, status: 'user_edited', findings: [] },
  '/plan-reviews/r/execution-approval': {
    enabled: true,
    ready: true,
    version: 5,
    wording: EXECUTION_APPROVAL_WORDING,
    owner: { name: 'Asha', approved_at: null },
    reviewer: null,
    completed_at: null,
  },
  '/plan-reviews/r': {
    review: { version: 5 },
    scene,
    report: { status: 'user_edited', summary: { errors: 1, warnings: 2, info: 0 } },
  },
};

/** What the server answers a refused or failed press, by path. */
const refused: Record<string, unknown> = {};
let connected = true;
const asked: string[] = [];
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string) => {
    asked.push(path);
    if (!connected) return Promise.resolve({ ok: false, status: 0 });
    return Promise.resolve(
      path in answers
        ? { ok: true, data: answers[path] }
        : (refused[path] ?? { ok: false, status: 404 }),
    );
  },
}));

const { SharedPlanView } = await import('./share/SharedPlanView');
const { ApprovalScreen } = await import('./review/ApprovalScreen');

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  connected = true;
  asked.length = 0;
  for (const k of Object.keys(refused)) delete refused[k];
  vi.restoreAllMocks();
});
async function label(node: React.ReactNode): Promise<string> {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(() => {
    root!.render(node);
    return Promise.resolve();
  });
  await act(async () => new Promise((r) => setTimeout(r, 0)));
  return host.querySelector('[data-testid="plan-label"]')?.textContent ?? '';
}

function expectHonest(text: string, version: number) {
  expect(text).toContain(OUTPUT_LEVEL_NOT_SCALED_LABEL);
  expect(text).toContain(OUTPUT_LEVEL_NOT_SCALED_HINT);
  expect(text).toContain(`Plan version ${version}.`);
  expect(text).toContain(PLAN_NOT_CHECKED);
  expect(text).not.toContain('Measured layout');
}

describe('PS-05 plan labels on the web', () => {
  const source = { kind: 'token', token: 't' } as const;
  const party = { kind: 'owner', planId: 'p' } as const;
  const reviewer = { kind: 'reviewer', reviewId: 'r' } as const;

  it('the share page', async () => {
    expectHonest(await label(<SharedPlanView source={source} />), 4);
  });

  it('the approval screen', async () => {
    expectHonest(await label(<ApprovalScreen party={party} />), 3);
  });

  it('offers no approval when the version cannot be read', async () => {
    const version = answers['/plans/p/versions/3'];
    delete answers['/plans/p/versions/3'];
    await label(<ApprovalScreen party={party} />);
    expect(host!.querySelector('[data-testid="approval-approve"]')).toBeNull();
    expect(host!.textContent).toContain('cannot be approved yet');
    answers['/plans/p/versions/3'] = version;
  });

  it('an approved plan reads its recorded approval', async () => {
    const version = answers['/plans/p/versions/3'];
    answers['/plans/p/versions/3'] = { scene, status: 'professionally_reviewed', findings: [] };
    answers['/plans/p'] = { project_id: 'h' };
    answers['/home-projects/h/approvals'] = {
      data: [
        {
          id: 'a1',
          supersedes_id: null,
          subject_kind: 'plan_version',
          subject_id: 'p',
          subject_version: 3,
          approver_role: 'professional',
          decision: 'approved',
        },
      ],
    };
    expect(await label(<ApprovalScreen party={party} />)).toContain(OUTPUT_LEVEL_HINTS[4]);
    answers['/plans/p/versions/3'] = version;
  });

  it('the reviewer approval screen', async () => {
    expectHonest(await label(<ApprovalScreen party={reviewer} />), 5);
  });

  const finding = (severity: 'error' | 'warning' | 'info') => ({ severity });
  const summary = () => host!.querySelector('[data-testid="findings-summary"]')?.textContent;
  /** Ticks the wording and presses the approval button. */
  async function approve() {
    act(() => host!.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    await act(async () => {
      host!.querySelector<HTMLButtonElement>('[data-testid="approval-approve"]')!.click();
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  const refusal = {
    ok: false,
    status: 409,
    code: 'PLAN_APPROVAL_NOT_READY',
    details: {
      reason: 'plan_has_errors',
      transition: 'execution_approval',
      version: 3,
      rule_ids: ['R-1'],
      blockers: [
        {
          rule_id: 'R-1',
          message: 'Bedroom is not closed by walls.',
          element_ids: ['room1', 'w2'],
        },
        { rule_id: 'R-2', message: 'The plan has no door.', element_ids: [] },
      ],
      more: 0,
    },
  };
  const links = () =>
    [...host!.querySelectorAll('[data-testid="gate-refusal"] a')].map((a) => [
      a.textContent,
      a.getAttribute('href'),
    ]);

  it('section 6: the findings summary sits under the label, in words', async () => {
    await label(<ApprovalScreen party={party} />);
    expect(summary()).toBe('No findings');
    act(() => root!.unmount());
    const version = answers['/plans/p/versions/3'];
    answers['/plans/p/versions/3'] = {
      scene,
      status: 'user_edited',
      findings: [finding('error'), finding('warning'), finding('warning'), finding('info')],
    };
    await label(<ApprovalScreen party={party} />);
    expect(summary()).toBe('1 error, 2 warnings');
    act(() => root!.unmount());
    // Notes are findings too: "No findings" is said only when there are none at all.
    answers['/plans/p/versions/3'] = { scene, status: 'user_edited', findings: [finding('info')] };
    await label(<ApprovalScreen party={party} />);
    expect(summary()).toBe('No errors or warnings');
    act(() => root!.unmount());
    answers['/plans/p/versions/3'] = version;
    await label(<ApprovalScreen party={reviewer} />);
    expect(summary()).toBe('1 error, 2 warnings');
  });

  it("section 6: a refusal links the homeowner to the plan's Checks and elements", async () => {
    refused['/plans/p/execution-approval/approve'] = refusal;
    await label(<ApprovalScreen party={party} />);
    await approve();
    expect(links()).toEqual([
      ['Bedroom is not closed by walls.', '/studio/plan?plan=p&checks=1&show=room1,w2'],
      ['Open Checks', '/studio/plan?plan=p&checks=1'],
    ]);
  });

  it("section 6: a refusal links the reviewer to their workspace's checks", async () => {
    refused['/plan-reviews/r/execution-approval/approve'] = refusal;
    answers['/plan-reviews/r/execution-approval'] = {
      ...(answers['/plan-reviews/r/execution-approval'] as object),
      reviewer: { name: 'Rohit', approved_at: null },
    };
    await label(<ApprovalScreen party={reviewer} />);
    await approve();
    expect(links()).toEqual([
      ['Bedroom is not closed by walls.', '/studio/plan/review/r?checks=1&show=room1,w2'],
      ['Open Checks', '/studio/plan/review/r?checks=1'],
    ]);
  });

  it('section 6: offline says "Needs a connection" and sends nothing', async () => {
    await label(<ApprovalScreen party={party} />);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    act(() => void window.dispatchEvent(new Event('offline')));
    expect(host!.querySelector('[data-testid="approval-offline"]')?.textContent).toBe(
      'Needs a connection.',
    );
    await approve();
    expect(asked).not.toContain('/plans/p/execution-approval/approve');
  });

  it('section 6: an approval that could not load offline says so and tries again', async () => {
    connected = false;
    await label(<ApprovalScreen party={party} />);
    expect(host!.querySelector('[role="alert"]')?.textContent).toContain('Needs a connection.');
    connected = true;
    await act(async () => {
      host!.querySelector('button')!.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(host!.querySelector('[data-testid="approval-screen"]')).not.toBeNull();
  });

  it('AC-7: a card in "Your plans" never calls an unscaled plan measured', async () => {
    const { PlanCardLabel } = await import('./PlanLabel');
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(<PlanCardLabel scene={scene} />));
    expect(host.textContent).toBe(OUTPUT_LEVEL_NOT_SCALED_LABEL);
    act(() => root!.render(<PlanCardLabel scene={createBlankPlan('Drawn')} />));
    expect(host.textContent).not.toBe(OUTPUT_LEVEL_NOT_SCALED_LABEL);
  });
});
