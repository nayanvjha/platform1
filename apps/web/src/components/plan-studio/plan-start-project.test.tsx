// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** INT-01 FR-5: the plan start names the project an uploaded plan will be offered for. */
const api = vi.hoisted(() => ({ memberFetch: vi.fn() }));
vi.mock('@/lib/member-api', () => api);
vi.mock('next/navigation', () => ({}));
import { forgetProjectContext } from '@/lib/project-context';
import { PlanStartProject, PLAN_START_PROJECT_COPY } from './account/PlanStartProject';
import { UPLOAD_PROJECT_KEY } from './account/UploadToProject';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const A = '11111111-1111-4111-8111-111111111111';
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  forgetProjectContext();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/studio/plan');
  api.memberFetch.mockReset().mockImplementation((path: string) =>
    Promise.resolve({
      ok: true,
      data:
        path === '/me/projects'
          ? { data: [{ id: A, name: 'My home', role: 'owner', invite_id: null }] }
          : { context_version: 1, project: { id: A, name: 'My home', kind: 'project' } },
    }),
  );
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const settle = () => act(async () => new Promise((r) => setTimeout(r, 0)));
const show = async () => {
  act(() => root.render(<PlanStartProject />));
  await settle();
};

describe('PlanStartProject', () => {
  it('chooses the project the save panel then starts with', async () => {
    await show();
    act(() => host.querySelector('button')!.click());
    await settle();
    const mine = [...host.querySelectorAll('button')].find((b) => b.textContent === 'My home')!;
    act(() => mine.click());
    await settle();
    expect(host.textContent).toBe(`Open My home${PLAN_START_PROJECT_COPY.chosen}`);
    expect(window.sessionStorage.getItem(UPLOAD_PROJECT_KEY)).toBe(A);
  });

  it('starts with the project in the address', async () => {
    window.history.replaceState(null, '', `/studio/plan?project=${A}`);
    await show();
    expect(host.textContent).toContain('Open My home');
    expect(window.sessionStorage.getItem(UPLOAD_PROJECT_KEY)).toBe(A);
  });

  it('does not promise a project that is gone, and lets another be chosen', async () => {
    window.sessionStorage.setItem(UPLOAD_PROJECT_KEY, A);
    api.memberFetch.mockResolvedValue({ ok: false, status: 404, code: 'NOT_FOUND', details: {} });
    await show();
    expect(host.textContent).toBe('Project unavailableChoose a project');
  });

  it('an upload with no project does not show one chosen earlier', async () => {
    window.sessionStorage.setItem(UPLOAD_PROJECT_KEY, A);
    window.history.replaceState(null, '', '/studio/plan?upload=1');
    await show();
    expect(host.textContent).toBe('Choose a project');
  });
});
