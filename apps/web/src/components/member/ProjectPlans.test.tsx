// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROJECT_PLANS_COPY, ProjectPlans, uploadPlanHref } from './ProjectPlans';

/**
 * PS-06 (FR-1, FR-5, FR-8, AC-5): the project hub's plans open in one tap, "Upload a plan" starts
 * the upload with the project chosen, and the owner restores a recently deleted plan.
 */
const P = '66666666-6666-4666-8666-666666666666';
const PLAN = '55555555-5555-4555-8555-555555555555';
const calls = vi.hoisted(() => ({ list: [] as { path: string; method: string }[], trash: true }));
vi.mock('@/lib/member-api', () => ({
  memberFetch: vi.fn(async (path: string, _s: unknown, init: { method?: string } = {}) => {
    await Promise.resolve();
    calls.list.push({ path, method: init.method ?? 'GET' });
    if (path.startsWith('/plans/trash'))
      return {
        ok: true,
        status: 200,
        data: {
          items: calls.trash
            ? [
                {
                  id: PLAN,
                  title: 'Old plan',
                  current_version: 2,
                  status: 'user_edited',
                  errors: 0,
                  warnings: 0,
                  updated_at: '2026-12-18T10:00:00.000Z',
                  project_id: P,
                  deleted_at: '2026-12-18T10:00:00.000Z',
                  restore_until: '2027-01-17T10:00:00.000Z',
                },
              ]
            : [],
        },
      };
    return { ok: true, status: 200, data: undefined };
  }),
}));

const plan = {
  id: PLAN,
  title: 'Builder plan',
  current_version: 1,
  status: 'user_edited' as const,
  errors: 0,
  warnings: 0,
  updated_at: '2026-12-18T10:00:00.000Z',
  project_id: P,
  based_on_plan_id: null,
};
let root: Root | null = null;
let host: HTMLDivElement;
const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  calls.list = [];
  calls.trash = true;
  host = document.createElement('div');
  document.body.appendChild(host);
});
afterEach(() => {
  act(() => root?.unmount());
  host.remove();
});
const render = async (node: React.ReactNode) => {
  act(() => {
    root = createRoot(host);
    root.render(node);
  });
  await flush();
};

describe('ProjectPlans (PS-06)', () => {
  it('each plan opens in one tap; Upload a plan carries the project', async () => {
    await render(<ProjectPlans projectId={P} plans={[plan]} canAdd />);
    const open = host.querySelector(`a[aria-label="${PROJECT_PLANS_COPY.open('Builder plan')}"]`);
    expect(open?.getAttribute('href')).toBe(`/studio/plan?plan=${PLAN}`);
    const up = host.querySelector('[data-testid="project-upload-plan"]');
    expect(up?.getAttribute('href')).toBe(uploadPlanHref(P));
    expect(uploadPlanHref(P)).toBe(`/studio/plan?upload=1&project=${P}`);
  });

  it("shows the server's level words on a plan, and nothing when none were sent", async () => {
    await render(<ProjectPlans projectId={P} plans={[plan]} canAdd />);
    expect(host.querySelector('[data-testid="project-plan-label"]')).toBeNull();
    act(() =>
      root?.render(
        <ProjectPlans
          projectId={P}
          plans={[{ ...plan, plan_label: 'Level 2: Sizes not measured' }]}
          canAdd
        />,
      ),
    );
    expect(host.querySelector('[data-testid="project-plan-label"]')?.textContent).toBe(
      'Level 2: Sizes not measured',
    );
  });

  it('no plans: the empty line; a viewer gets no upload and no trash', async () => {
    await render(<ProjectPlans projectId={P} plans={[]} canAdd={false} />);
    expect(host.textContent).toContain(PROJECT_PLANS_COPY.empty);
    expect(host.querySelector('[data-testid="project-upload-plan"]')).toBeNull();
    expect(calls.list.some((c) => c.path.startsWith('/plans/trash'))).toBe(false);
  });

  it('the owner restores a recently deleted plan', async () => {
    const onRestored = vi.fn();
    await render(
      <ProjectPlans projectId={P} plans={[plan]} canAdd owner onRestored={onRestored} />,
    );
    expect(host.querySelector('[data-testid="project-plans-trash"]')).not.toBeNull();
    calls.trash = false;
    act(() => {
      (
        host.querySelector(
          `button[aria-label="${PROJECT_PLANS_COPY.restoreLabel('Old plan')}"]`,
        ) as HTMLButtonElement
      ).click();
    });
    await flush();
    expect(calls.list).toContainEqual({ path: `/plans/${PLAN}/restore`, method: 'POST' });
    expect(onRestored).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain(PROJECT_PLANS_COPY.restored('Old plan'));
    expect(host.querySelector('[data-testid="project-plans-trash"]')).toBeNull();
  });
});
