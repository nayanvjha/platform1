// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** INT-01: the project named under the web tools' own picker, and nothing at all while off. */
const api = vi.hoisted(() => ({ memberFetch: vi.fn() }));
vi.mock('@/lib/member-api', () => api);
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('../canvas/canvas-client', () => ({
  listDocuments: () => Promise.resolve({ ok: true, data: { data: [] } }),
  listMoodboards: () => Promise.resolve({ ok: true, data: { data: [] } }),
}));
vi.mock('../canvas/templates/TemplateGallery', () => ({ TemplateGallery: () => null }));
vi.mock('../canvas/templates/use-boards', () => ({ useBoards: () => [] }));
import { CanvasList } from '../canvas/CanvasList';
import { TemplatesPage } from '../canvas/templates/TemplatesPage';
import { forgetProjectContext } from '@/lib/project-context';
import { ProjectContextChip } from './ProjectContextChip';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const context = (id: string, name: string) => ({
  ok: true,
  data: { context_version: 1, project: { id, name, kind: 'project' }, place: { city: 'Indore' } },
});
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  forgetProjectContext();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  api.memberFetch.mockImplementation((path: string) =>
    Promise.resolve(
      path === '/me/projects'
        ? { ok: true, data: { data: [{ id: A, name: 'My home', role: 'owner', invite_id: null }] } }
        : path.includes(A)
          ? context(A, 'My home')
          : context(B, 'Lake house'),
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});
const show = (el: React.ReactElement) =>
  act(async () => {
    root.render(el);
    await new Promise((r) => setTimeout(r, 0));
  });
const chip = () => host.querySelector('[data-testid="project-context-chip"]');
const contextReads = () =>
  api.memberFetch.mock.calls.filter(([p]) => String(p).includes('/context')).length;

describe('ProjectContextChip', () => {
  it('names the project and its city, links to it, and follows the picker', async () => {
    await show(<ProjectContextChip projectId={A} />);
    expect(chip()?.textContent).toBe('Open My home, Indore');
    expect(chip()?.getAttribute('href')).toBe(`/projects/${A}`);
    await show(<ProjectContextChip projectId={B} />);
    expect(chip()?.textContent).toBe('Open Lake house, Indore');
    await show(<ProjectContextChip projectId={null} />);
    expect(chip()).toBeNull();
  });
  it('says so when the project cannot be read', async () => {
    api.memberFetch.mockResolvedValue({ ok: false, status: 404, code: 'NOT_FOUND', details: {} });
    await show(<ProjectContextChip projectId={A} />);
    expect(host.textContent).toBe('Project unavailable');
  });
  it.each([
    ['Canvas', (on: boolean) => <CanvasList projectContext={on} />],
    ['Canvas templates', (on: boolean) => <TemplatesPage projectContext={on} />],
  ])('%s: names the chosen project when on, reads nothing when off', async (_, page) => {
    await show(page(false));
    expect(chip()).toBeNull();
    expect(contextReads()).toBe(0);
    await show(page(true));
    expect(chip()?.textContent).toBe('Open My home, Indore');
  });
});
