// @vitest-environment jsdom
import type {
  ProjectAsset,
  ProjectAssetList,
  ProjectMemberList,
  SpineProject as SpineProjectRow,
} from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** G-10: the web project and library screens in each state, against the member API mocked. */
type Reply = { ok: true; data: unknown; status: number } | { ok: false; status: number };
const memberFetch =
  vi.fn<
    (path: string, schema: unknown, init?: { method?: string; body?: unknown }) => Promise<Reply>
  >();
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string, schema: unknown, init?: { method?: string; body?: unknown }) =>
    memberFetch(path, schema, init),
}));
const nav = vi.hoisted(() => ({ query: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.query),
}));

const lib = await import('@/lib/project-spine');
const { SpineProjects } = await import('./SpineProjects');
const { SpineProject } = await import('./SpineProject');
const { leaveProjectNotice } = await import('@/lib/project-notice');
const { SpineLibrary } = await import('./SpineLibrary');
const { AssetCard } = await import('./AssetGrid');
const { renderToStaticMarkup } = await import('react-dom/server');

const T = '2026-11-25T06:00:00.000Z';
const PID = '00000000-0000-4000-8000-0000000000a1';
const asset = (o: Partial<ProjectAsset> = {}): ProjectAsset => ({
  id: '00000000-0000-4000-8000-0000000000b1',
  project_id: PID,
  kind: 'studio_design',
  ref_id: '00000000-0000-4000-8000-0000000000d1',
  plan_version: null,
  title: 'Sage L-shaped kitchen',
  file_id: '00000000-0000-4000-8000-0000000000f1',
  source_kind: 'collection',
  made_with_ai: false,
  credit: 'Photo: Tatva Environment',
  available: true,
  provenance: { origin: 'collection' },
  added_by_first_name: 'Asha',
  created_at: T,
  ...o,
});
const project = (o: Partial<SpineProjectRow> = {}): SpineProjectRow => ({
  id: PID,
  name: 'Our flat',
  role: 'owner',
  invite_id: null,
  cover_file_id: null,
  asset_count: 2,
  last_activity_at: T,
  owner_first_name: 'Asha',
  ...o,
});
const list = (
  data: ProjectAsset[],
  counts: ProjectAssetList['counts'] = { studio_design: data.length },
): ProjectAssetList => ({
  data,
  next_cursor: null,
  counts,
  viewer_role: 'owner',
});
const people = (o: Partial<ProjectMemberList> = {}): ProjectMemberList => ({
  owner_first_name: 'Asha',
  data: [
    {
      id: '00000000-0000-4000-8000-0000000000e1',
      role: 'editor',
      status: 'active',
      first_name: 'Ravi',
      phone_last4: null,
      pending_account: false,
      created_at: T,
    },
    {
      id: '00000000-0000-4000-8000-0000000000e2',
      role: 'viewer',
      status: 'invited',
      first_name: null,
      phone_last4: '4321',
      pending_account: true,
      created_at: T,
    },
  ],
  viewer_role: 'owner',
  viewer_member_id: null,
  max_members: 8,
  ...o,
});
const ok = (data: unknown): Reply => ({ ok: true, data, status: 200 });

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  // Anything a test does not answer is not there (as the project cards are on an older server).
  memberFetch.mockReset().mockResolvedValue({ ok: false, status: 404 });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const render = async (el: React.ReactElement) => {
  act(() => {
    root.render(el);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};

describe('helpers', () => {
  it('reads filters from the address and drops unknown values', () => {
    expect(
      lib.filtersFrom(new URLSearchParams('kind=plan_version&source=upload&made_with_ai=true&x=1')),
    ).toEqual({
      kind: 'plan_version',
      source: 'upload',
      made_with_ai: true,
    });
    expect(lib.filtersFrom(new URLSearchParams('kind=photo&source=pinterest'))).toEqual({});
    expect(lib.assetQuery({ kind: 'board', made_with_ai: true }, 'c1')).toBe(
      'kind=board&made_with_ai=true&cursor=c1&limit=24',
    );
  });

  it('draws only public pictures, links only what the web can open, and labels Tatva AI and unavailable items', () => {
    expect(lib.showsPicture(asset())).toBe(true);
    expect(lib.showsPicture(asset({ kind: 'redesign_version' }))).toBe(false);
    expect(lib.showsPicture(asset({ available: false }))).toBe(false);
    expect(lib.assetHref(asset({ kind: 'plan_version' }))).toBe(
      '/studio/plan?plan=00000000-0000-4000-8000-0000000000d1',
    );
    const canvas = asset({ kind: 'canvas_document' });
    expect(lib.assetHref(canvas)).toBe(`/canvas/${canvas.ref_id}`);
    expect(lib.assetHref({ ...canvas, available: false })).toBeNull();
    expect(lib.assetHref(asset())).toBeNull();
    expect(lib.assetMeta(asset({ made_with_ai: true, credit: null }))).toEqual([
      'From Collections',
      'Made with Tatva AI',
    ]);
    expect(lib.assetMeta(asset({ available: false }))).toEqual([
      'From Collections',
      'Photo: Tatva Environment',
      'No longer available',
    ]);
  });

  it('draws private pictures through the project signed read, and offers Make cover on pictures only', () => {
    const upload = asset({ kind: 'file', source_kind: 'upload', credit: null });
    expect(lib.showsMemberPicture(upload)).toBe(true);
    expect(lib.showsMemberPicture(asset())).toBe(false);
    expect(lib.showsMemberPicture(asset({ kind: 'ai_output', available: false }))).toBe(false);
    expect(lib.memberImageSrc(upload, 'thumb')).toBe(
      `/api/v1/home-projects/${PID}/assets/${upload.id}/image?variant=thumb`,
    );
    expect(lib.coverImageSrc(PID, 'display')).toBe(
      `/api/v1/home-projects/${PID}/cover/image?variant=display`,
    );
    const html = renderToStaticMarkup(<AssetCard asset={upload} onMakeCover={() => undefined} />);
    expect(html).toContain(
      `/api/v1/home-projects/${PID}/assets/${upload.id}/image?variant=display`,
    );
    expect(html).toContain('Make cover');
    expect(
      renderToStaticMarkup(<AssetCard asset={upload} onMakeCover={() => undefined} isCover />),
    ).toContain('Project cover');
    expect(
      renderToStaticMarkup(
        <AssetCard
          asset={asset({ kind: 'plan_version', file_id: null })}
          onMakeCover={() => undefined}
        />,
      ),
    ).not.toContain('Make cover');
    expect(renderToStaticMarkup(<AssetCard asset={upload} />)).not.toContain('Make cover');
  });

  it('has no placeholder actions on a card', () => {
    const html = renderToStaticMarkup(<AssetCard asset={asset()} />);
    expect(html).not.toMatch(/Open in Studio|Send to a moodboard|Animate/);
    expect(html).toContain('Photo: Tatva Environment');
  });
});

describe('/projects', () => {
  it('"Start a project" opens the sheet each time it is asked for, on this page too', async () => {
    memberFetch.mockResolvedValue(ok({ data: [] }));
    const sheet = () => document.querySelector('[role="dialog"]');
    const go = async (query: string) => {
      nav.query = query;
      window.history.replaceState(null, '', `/projects${query}`);
      await render(<SpineProjects />);
    };
    await go('');
    expect(sheet()).toBeNull();
    for (let time = 0; time < 2; time += 1) {
      await go('?new=1');
      expect(sheet()).not.toBeNull();
      // Taken out of the address, so the next press changes it again.
      expect(window.location.search).toBe('');
      await go('');
      expect(sheet()).not.toBeNull();
      act(() =>
        [...document.querySelectorAll('button')].find((b) => b.textContent === 'Close')!.click(),
      );
      expect(sheet()).toBeNull();
    }
  });

  it('loading, then the list with last activity; an invitation shows Accept and no project name', async () => {
    memberFetch.mockResolvedValueOnce(
      ok({
        data: [
          project(),
          project({
            id: '00000000-0000-4000-8000-0000000000a2',
            name: 'Secret',
            role: 'viewer',
            invite_id: '00000000-0000-4000-8000-0000000000e9',
          }),
        ],
      }),
    );
    await render(<SpineProjects />);
    const lead = host.querySelector('[data-testid="project-lead"]')!;
    expect(lead.textContent).toContain('Our flat');
    expect(lead.textContent).toContain('2 items');
    const invite = host.querySelector('[data-testid="project-invite"]')!;
    expect(invite.textContent).toContain('Asha invited you to a home project');
    expect(host.textContent).not.toContain('Secret');
    // An invitation waits on the person, so it comes before their own projects.
    expect(invite.compareDocumentPosition(lead) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    memberFetch.mockResolvedValueOnce(ok({})).mockResolvedValueOnce(ok({ data: [project()] }));
    await act(async () => {
      [...invite.querySelectorAll('button')].find((b) => b.textContent === 'Accept')!.click();
      await Promise.resolve();
    });
    expect(memberFetch).toHaveBeenCalledWith(
      '/me/project-invites/00000000-0000-4000-8000-0000000000e9/accept',
      expect.anything(),
      expect.objectContaining({ method: 'POST' }),
    );
    // The invitation is gone: focus moves to the page heading, not to nowhere.
    expect(document.activeElement).toBe(host.querySelector('h1'));
  });

  it('leads with the newest project’s own photo; one with no photo shows its letter, not a picture', async () => {
    const B = '00000000-0000-4000-8000-0000000000a2';
    memberFetch.mockResolvedValueOnce(
      ok({
        data: [
          project({ cover_file_id: '00000000-0000-4000-8000-0000000000f1' }),
          project({ id: B, name: 'villa', asset_count: 1 }),
        ],
      }),
    );
    await render(<SpineProjects />);
    const lead = host.querySelector('[data-testid="project-lead"]')!;
    expect(lead.querySelector('img')!.getAttribute('src')).toContain(
      `/home-projects/${PID}/cover/image`,
    );
    const cards = host.querySelectorAll('[data-testid="project-card"]');
    expect(cards).toHaveLength(1);
    expect(cards[0]!.querySelector('img')).toBeNull();
    expect(cards[0]!.querySelector('[aria-hidden="true"]')!.textContent).toBe('V');
    expect(cards[0]!.textContent).toContain('1 item');
    expect(cards[0]!.querySelector('a')!.getAttribute('href')).toBe(`/projects/${B}`);
  });

  it('UX-07: a card says its rooms and its one next step, and nothing when they cannot be read', async () => {
    const list = ok({ data: [project()] });
    memberFetch.mockResolvedValueOnce(list);
    await render(<SpineProjects key="a" />);
    const lead = () => host.querySelector('[data-testid="project-lead"]')!.textContent;
    expect(lead()).toContain('2 items');
    expect(lead()).not.toMatch(/room|Next/);
    memberFetch
      .mockResolvedValueOnce(list)
      .mockResolvedValueOnce(
        ok({ data: [{ id: PID, rooms: 3, next: { id: 'find_ideas', title: 'Find ideas' } }] }),
      );
    await render(<SpineProjects key="b" />);
    expect(memberFetch.mock.calls.at(-1)![0]).toBe('/me/project-cards');
    expect(lead()).toContain('3 rooms · 2 items');
    expect(lead()).toContain('Next: Find ideas');
  });

  it('an answer that does not go through says so and keeps the invitation', async () => {
    memberFetch.mockResolvedValueOnce(
      ok({ data: [project({ invite_id: '00000000-0000-4000-8000-0000000000e9' })] }),
    );
    await render(<SpineProjects />);
    memberFetch.mockResolvedValueOnce({ ok: false, status: 500 });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="project-invite"] button')!.click();
      await Promise.resolve();
    });
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('did not go through');
    expect(host.querySelector('[data-testid="project-invite"]')).not.toBeNull();
  });

  it('empty and error states', async () => {
    memberFetch.mockResolvedValueOnce(ok({ data: [] }));
    await render(<SpineProjects start={{ collections: true, plan: true }} />);
    expect(host.textContent).toContain('No projects yet');
    // Never a dead end, and only tools this site has on.
    const ways = () => [...host.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(ways()).toEqual(['/collections']);
    act(() => root.unmount());
    root = createRoot(host);
    memberFetch.mockResolvedValueOnce(ok({ data: [] }));
    await render(<SpineProjects start={{ collections: false, plan: true }} />);
    expect(ways()).toEqual(['/studio/plan']);
    act(() => root.unmount());
    root = createRoot(host);
    memberFetch.mockResolvedValueOnce(ok({ data: [] }));
    await render(<SpineProjects />);
    expect(ways()).toEqual([]);
    act(() => root.unmount());
    root = createRoot(host);
    memberFetch.mockResolvedValueOnce({ ok: false, status: 500 });
    await render(<SpineProjects />);
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    memberFetch.mockResolvedValueOnce(ok({ data: [project()] }));
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(host.querySelector('[data-testid="project-lead"]')).not.toBeNull();
    expect(document.activeElement).toBe(host.querySelector('h1'));
  });
});

describe('/projects/[id]', () => {
  const routes = (
    o: {
      role?: SpineProjectRow['role'];
      assets?: ProjectAsset[];
      members?: ProjectMemberList;
      jobs?: unknown[];
      brief?: unknown;
      approvals?: unknown[];
      next?: unknown;
      failing?: string[];
      archived?: boolean;
    } = {},
  ) =>
    memberFetch.mockImplementation((path: string) => {
      if (o.failing?.some((f) => path.includes(f)))
        return Promise.resolve({ ok: false, status: 500 });
      if (path.endsWith('/next-step') && o.next !== undefined)
        return Promise.resolve(ok({ step: o.next }));
      if (path === '/me/projects')
        return Promise.resolve(ok({ data: [project({ role: o.role ?? 'owner' })] }));
      if (path.endsWith('/members')) return Promise.resolve(ok(o.members ?? people()));
      if (path.endsWith('/jobs')) return Promise.resolve(ok({ data: o.jobs ?? [] }));
      if (path.endsWith('/approvals')) return Promise.resolve(ok({ data: o.approvals ?? [] }));
      if (path === `/home-projects/${PID}` || path === `/home-projects/${PID}?include=plan_label`)
        return Promise.resolve(
          ok({
            id: PID,
            name: 'Our flat',
            archived: o.archived ?? false,
            plan_count: 1,
            updated_at: T,
            cover: null,
            brief: o.brief ?? null,
            requirements: null,
            design: null,
            plans: [],
          }),
        );
      if (path.endsWith('/steps'))
        return Promise.resolve(
          ok({
            project_id: PID,
            items: [
              {
                id: '00000000-0000-4000-8000-0000000000c1',
                title: 'Measure the kitchen',
                who: null,
                due_on: null,
                done: false,
                done_at: null,
                done_by_first_name: null,
                created_at: T,
              },
            ],
            max: 50,
          }),
        );
      if (path.includes('/assets'))
        return Promise.resolve(
          ok(
            list(
              o.assets ?? [
                asset(),
                asset({
                  id: '00000000-0000-4000-8000-0000000000b2',
                  kind: 'plan_version',
                  title: 'Ground floor',
                  file_id: null,
                }),
              ],
              { studio_design: 1, plan_version: 1 },
            ),
          ),
        );
      return Promise.resolve({ ok: false, status: 404 });
    });

  it('asks for plan labels only while the plan card is shown (PS-06)', async () => {
    const asked = () =>
      memberFetch.mock.calls
        .map((c) => String(c[0]))
        .filter((p) => p.split('?')[0] === `/home-projects/${PID}`);
    routes();
    await render(<SpineProject id={PID} />);
    expect(asked()).toEqual([`/home-projects/${PID}`]);
    act(() => root.unmount());
    root = createRoot(host);
    memberFetch.mockClear();
    await render(<SpineProject id={PID} uploadPlan />);
    expect(asked()).toEqual([`/home-projects/${PID}?include=plan_label`]);
  });

  it('says once what the page before it did: "Project created with 3 boards" (UX-06)', async () => {
    routes();
    leaveProjectNotice(PID, 'Project created with 3 boards.');
    await render(<SpineProject id={PID} />);
    const said = () => [...host.querySelectorAll('[role="status"]')].map((e) => e.textContent);
    expect(said()).toContain('Project created with 3 boards.');
    act(() => root.unmount());
    root = createRoot(host);
    await render(<SpineProject id={PID} />);
    expect(said()).not.toContain('Project created with 3 boards.');
  });

  it('owner: assets with kind chips, people with roles and the invite form, and steps', async () => {
    routes();
    await render(<SpineProject id={PID} />);
    expect(host.querySelector('h1')!.textContent).toBe('Our flat');
    expect(host.querySelectorAll('[data-testid="asset-card"]')).toHaveLength(2);
    expect(host.textContent).toContain('All (2)');
    expect(host.textContent).toContain('Plans (1)');
    const ppl = host.querySelector('[data-testid="people"]')!.textContent;
    expect(ppl).toContain('Ravi');
    expect(ppl).toContain('Can edit');
    expect(ppl).toContain('Number ending 4321');
    expect(host.querySelector('input[name="phone"]')).not.toBeNull();
    expect(host.textContent).toContain('Measure the kitchen');
    expect(host.textContent).toContain('Remove from project');
  });

  const nextStep = {
    id: 'find_ideas',
    title: 'Find ideas for your home',
    line: 'Save the photos you like.',
    action: { label: 'Find ideas', route: `/canvas?project=${PID}` },
    reason: 'Suggested by your project',
  };
  const next = () => host.querySelector('[data-testid="project-next"]');

  it('stages come from the project’s own records; one that could not be read is left out', async () => {
    routes();
    await render(<SpineProject id={PID} />);
    const stage = () =>
      [...host.querySelectorAll('[data-testid="project-stages"] li')].map((l) => l.textContent);
    expect(stage()).toEqual([
      'Discover1 saved design',
      'CreateNot started',
      'DesignNot started',
      'Specify and estimateNot started',
      'ExecuteNot started',
    ]);
    act(() => root.unmount());
    root = createRoot(host);
    routes({ failing: ['/jobs'] });
    await render(<SpineProject id={PID} />);
    expect(stage()).toHaveLength(4);
    expect(stage().join()).not.toContain('Specify');
    act(() => root.unmount());
    root = createRoot(host);
    // The pictures could not be read: too little is known, so nothing claims "Not started".
    routes({ failing: ['/assets', '/jobs'] });
    await render(<SpineProject id={PID} />);
    expect(stage()).toHaveLength(0);
  });

  it.each([
    ['owner', false, `/studio/ai/designer?project=${PID}`],
    ['editor', false, `/studio/ai/designer?project=${PID}`],
    ['viewer', false, '/studio/ai'],
    ['owner', true, '/studio/ai'],
  ] as const)(
    'AI-01: "Create a concept" files into the project only where that is allowed (%s, archived %s)',
    async (role, archived, to) => {
      routes({ role, archived, next: { ...nextStep, id: 'create_concept' } });
      const tools = { ideas: true, canvas: false, design: true, designer: true };
      await render(<SpineProject id={PID} tools={tools} />);
      expect(next()!.querySelector('a')!.getAttribute('href')).toBe(to);
    },
  );

  it('shows the server’s next step with a link this site has, and "Not now" asks the server', async () => {
    routes({ next: nextStep });
    await render(<SpineProject id={PID} tools={{ ideas: true, canvas: false, design: false }} />);
    expect(next()!.textContent).toContain('Find ideas for your home');
    expect(next()!.querySelector('a')!.getAttribute('href')).toBe('/ideas');
    memberFetch.mockResolvedValueOnce(ok({ step: null }));
    await act(async () => {
      next()!.querySelector('button')!.click();
      await Promise.resolve();
    });
    expect(memberFetch).toHaveBeenCalledWith(
      `/home-projects/${PID}/next-step/dismiss`,
      expect.anything(),
      { method: 'POST', body: { step_id: 'find_ideas' } },
    );
    // The button pressed is gone: focus stays here, on the line that says what happened.
    expect(document.activeElement!.textContent).toBe('Hidden for a day.');
    expect(next()!.querySelector('button')).toBeNull();
  });

  it('a step the web cannot do names the app and has no link; with the switch off nothing shows', async () => {
    routes({ next: nextStep });
    await render(<SpineProject id={PID} />);
    expect(next()!.querySelector('a')).toBeNull();
    expect(next()!.textContent).toContain('in the Tatva app');
    act(() => root.unmount());
    root = createRoot(host);
    routes();
    await render(<SpineProject id={PID} />);
    expect(next()).toBeNull();
  });

  it('pictures that could not be read are never called "Nothing here yet"; Retry reads them again', async () => {
    routes({ failing: ['/assets'] });
    await render(<SpineProject id={PID} />);
    expect(host.textContent).not.toContain('Nothing here yet');
    expect(host.textContent).toContain('These could not be loaded.');
    routes();
    await act(async () => {
      [...host.querySelectorAll('button')].find((b) => b.textContent === 'Retry')!.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(host.querySelectorAll('[data-testid="asset-card"]')).toHaveLength(2);
    expect(document.activeElement).toBe(host.querySelector('#assets-title'));
  });

  it('there is a way back to the list when the project cannot be shown, and each Remove names its item', async () => {
    const back = () => host.querySelector('a[href="/projects"]');
    routes({ failing: ['/me/projects'] });
    await render(<SpineProject id={PID} />);
    expect(back()).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    routes();
    await render(<SpineProject id="00000000-0000-4000-8000-0000000000ff" />);
    expect(host.textContent).toContain('This project is not available');
    expect(back()).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    routes();
    await render(<SpineProject id={PID} />);
    const names = [...host.querySelectorAll('button[aria-label]')].map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(names).toContain('Remove from project: Ground floor');
    expect(names).toContain('Remove: Ravi');
  });

  it('keeps keyboard focus on the page when the pressed button goes away', async () => {
    routes({ failing: ['/me/projects'] });
    await render(<SpineProject id={PID} />);
    routes();
    const press = async (b: HTMLButtonElement) => {
      b.focus();
      await act(async () => {
        b.click();
        await new Promise((r) => setTimeout(r, 0));
      });
    };
    await press(host.querySelector<HTMLButtonElement>('[role="alert"] button')!);
    expect(document.activeElement).toBe(host.querySelector('#project-title'));
    const button = (scope: string, text: string) =>
      [...host.querySelectorAll<HTMLButtonElement>(`${scope} button`)].find(
        (b) => b.textContent === text,
      )!;
    memberFetch.mockResolvedValueOnce({ ok: true, status: 204, data: null });
    await press(button('[data-testid="asset-card"]', 'Remove from project'));
    expect(document.activeElement).toBe(host.querySelector('#assets-title'));
    memberFetch.mockResolvedValueOnce({ ok: true, status: 204, data: null });
    await press(button('[data-testid="people"]', 'Remove'));
    expect(document.activeElement).toBe(host.querySelector('#people-title'));
  });

  it('viewer: no invite form, no remove, a Leave button', async () => {
    routes({
      role: 'viewer',
      members: people({
        viewer_role: 'viewer',
        viewer_member_id: '00000000-0000-4000-8000-0000000000e1',
      }),
    });
    await render(<SpineProject id={PID} />);
    expect(host.querySelector('input[name="phone"]')).toBeNull();
    expect(host.textContent).not.toContain('Remove from project');
    expect(host.textContent).toContain('Leave this project');
  });

  it('W0.04: lists the approvals history in words, newest first, with an empty state', async () => {
    routes({
      approvals: [
        {
          id: '00000000-0000-4000-8000-0000000000c9',
          home_project_id: PID,
          subject_kind: 'estimate',
          subject_id: '00000000-0000-4000-8000-0000000000c8',
          subject_version: 2,
          scope: 'commercial',
          decision: 'superseded',
          approver_name: 'Asha Rao',
          approver_role: 'homeowner',
          wording_version: 'estimate-accept-v1',
          content_hash: 'a'.repeat(64),
          supersedes_id: null,
          backfilled: false,
          decided_at: T,
        },
      ],
    });
    await render(<SpineProject id={PID} />);
    const list = host.querySelector('[data-testid="approvals"]')!.textContent;
    expect(list).toContain('Quote, version 2. Replaced by a newer approval');
    expect(list).toContain('Asha Rao, Homeowner');
    act(() => root.unmount());
    root = createRoot(host);
    routes();
    await render(<SpineProject id={PID} />);
    expect(host.querySelector('[data-testid="approvals"]')!.textContent).toContain(
      'No approvals yet.',
    );
  });

  it('W0.03: lists the jobs linked to the project, with an empty state', async () => {
    routes({
      jobs: [
        {
          id: '00000000-0000-4000-8000-0000000000a9',
          title: 'Kitchen and living',
          status: 'active',
          professional_name: 'Sharma Interiors',
          accepted_estimate_version: 2,
          updated_at: T,
        },
      ],
    });
    await render(<SpineProject id={PID} />);
    // UX-07 section 6: the header counts them too, a cancelled one never.
    const count = () => host.querySelector('[data-testid="job-count"]')?.textContent;
    expect(count()).toBe('Jobs with professionals: 1');
    const jobs = host.querySelector('[data-testid="jobs"]')!.textContent;
    expect(jobs).toContain('Kitchen and living');
    expect(jobs).toContain('Sharma Interiors · In progress · quote version 2 accepted');
    act(() => root.unmount());
    root = createRoot(host);
    routes();
    await render(<SpineProject id={PID} />);
    expect(host.querySelector('[data-testid="jobs"]')!.textContent).toContain('No jobs yet');
  });

  it('W0.03: the brief shows read-only to a member; the invite offers Professional with its line', async () => {
    routes({
      role: 'professional',
      brief: {
        home: 'apartment',
        plot_width_mm: 9000,
        plot_depth_mm: 12000,
        facing: null,
        bedrooms: 2,
        bathrooms: 2,
        kitchen: 'open',
        extras: [],
        priorities: [],
        vastu: false,
      },
      members: people({
        viewer_role: 'professional',
        viewer_member_id: '00000000-0000-4000-8000-0000000000e1',
      }),
    });
    await render(<SpineProject id={PID} />);
    const brief = host.querySelector('[data-testid="brief"]')!.textContent;
    expect(brief).toContain('Apartment · 2 bedrooms · 2 bathrooms · open kitchen');
    expect(brief).toContain('Read only');
    expect(host.querySelector('input[name="phone"]')).toBeNull();
    expect(host.textContent).toContain('New moodboard in this project');
    act(() => root.unmount());
    root = createRoot(host);
    routes();
    await render(<SpineProject id={PID} />);
    expect(host.querySelector('option[value="professional"]')!.textContent).toBe('Professional');
    expect(host.textContent).toContain('Cannot add people, rename, archive or delete.');
    expect(host.querySelector('[data-testid="brief"]')!.textContent).not.toContain('Read only');
  });

  it('empty project and a project the person cannot use', async () => {
    routes({ assets: [] });
    await render(<SpineProject id={PID} />);
    expect(host.textContent).toContain('Nothing here yet');
    act(() => root.unmount());
    root = createRoot(host);
    memberFetch.mockImplementation((path: string) =>
      Promise.resolve(path === '/me/projects' ? ok({ data: [] }) : { ok: false, status: 404 }),
    );
    await render(<SpineProject id={PID} />);
    expect(host.textContent).toContain('This project is not available');
  });
});

describe('/library', () => {
  it('lists assets, filters by Made with Tatva AI through the API, and offers to clear an empty filter', async () => {
    memberFetch.mockResolvedValueOnce(
      ok(
        list([
          asset(),
          asset({
            id: '00000000-0000-4000-8000-0000000000b3',
            made_with_ai: true,
            credit: null,
            title: 'Tatva AI bedroom',
          }),
        ]),
      ),
    );
    await render(<SpineLibrary initial={{}} />);
    expect(host.querySelectorAll('[data-testid="asset-card"]')).toHaveLength(2);
    memberFetch.mockResolvedValueOnce(ok(list([])));
    await act(async () => {
      [...host.querySelectorAll('button')]
        .find((b) => b.textContent === 'Made with Tatva AI')!
        .click();
      await Promise.resolve();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(memberFetch).toHaveBeenLastCalledWith(
      '/me/library?made_with_ai=true&limit=24',
      expect.anything(),
      undefined,
    );
    expect(host.textContent).toContain('Nothing matches these filters');
  });

  it('an empty library', async () => {
    memberFetch.mockResolvedValueOnce(ok(list([], {})));
    await render(<SpineLibrary initial={{}} />);
    expect(host.textContent).toContain('Nothing saved yet');
  });
});
