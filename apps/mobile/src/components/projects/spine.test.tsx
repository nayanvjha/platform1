import { act, fireEvent, screen } from '@testing-library/react-native';
import type {
  ErrorCode,
  HomeProjectDetail,
  ProjectAsset,
  ProjectAssetList,
  ProjectMemberList,
  SpineProject,
} from '@tatva/contracts';
import { router } from 'expo-router';
import type * as ReactModule from 'react';
import type * as ApiModule from '@/lib/api';
import { ApiError } from '@/lib/api';
import * as lib from '@/lib/project-spine';
import { flush, wrap } from '../project-record/testing';
import { Text } from '../Text';
import { inviteError } from './InvitePerson';
import { boardProjectRows, useBoardToProject } from './SaveToProject';
import { SpineLibraryScreen, SpineProjectScreen, SpineProjectsScreen } from './SpineScreens';

/** G-10: the phone project spine screens (HP-01 to HP-03) in each state, against fixtures. */
type Opts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, opts?: Opts) => mockRequest(path, opts) } };
});
let mockRefocus: () => void = () => undefined;
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  // Runs when the screen is first focused; `mockRefocus` is coming back to it.
  useFocusEffect: (fn: () => void) => {
    mockRefocus = fn;
    jest.requireActual<typeof ReactModule>('react').useEffect(fn, [fn]);
  },
  useLocalSearchParams: () => ({}),
}));
/** HP-01 "New project": whether `features.plan_generation` reads on for the "+" (020). */
const mockCanCreate = jest.fn(() => false);
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatureSnapshot: () =>
    mockCanCreate() ? { plan_generation: { state: 'on', missing: [] } } : {},
}));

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
const project = (o: Partial<SpineProject> = {}): SpineProject => ({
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
  ],
  viewer_role: 'owner',
  viewer_member_id: null,
  max_members: 8,
  ...o,
});

beforeEach(() => {
  mockRequest.mockReset();
  mockCanCreate.mockReturnValue(false);
  jest.mocked(router.push).mockClear();
});

describe('helpers (same words as the web)', () => {
  it('needs the spine switch; labels the source, Tatva AI and availability; opens boards, plans and pictures', () => {
    expect(lib.spineOn({ project_spine: { state: 'on', missing: [] } } as never)).toBe(true);
    expect(lib.spineOn({})).toBe(false);
    expect(lib.assetMeta(asset({ made_with_ai: true, credit: null }))).toBe(
      'From Collections · Made with Tatva AI',
    );
    expect(lib.assetMeta(asset({ available: false }))).toBe(
      'From Collections · Photo: Tatva Environment · No longer available',
    );
    expect(lib.assetRoute(asset({ kind: 'board' }))).toBe(
      '/boards/00000000-0000-4000-8000-0000000000d1',
    );
    expect(lib.assetRoute(asset({ kind: 'video_job' }))).toBeUndefined();
    expect(lib.spineQuery({ kind: 'board', made_with_ai: true })).toBe(
      'kind=board&made_with_ai=true&limit=24',
    );
    expect(lib.kindsWithItems({ board: 1, studio_design: 0, plan_version: 2 })).toEqual([
      'plan_version',
      'board',
    ]);
  });
});

describe('HP-01 Projects', () => {
  it('lists projects and an invitation (no project name until accepted); accept answers it', async () => {
    mockRequest.mockResolvedValueOnce({
      data: [
        project(),
        project({
          id: '00000000-0000-4000-8000-0000000000a2',
          name: 'Secret',
          role: 'viewer',
          invite_id: '00000000-0000-4000-8000-0000000000e9',
        }),
      ],
    });
    wrap(<SpineProjectsScreen />);
    await flush();
    expect(screen.getByText('Our flat')).toBeTruthy();
    expect(screen.getByText('Asha invited you to a home project')).toBeTruthy();
    expect(screen.queryByText('Secret')).toBeNull();
    mockRequest.mockResolvedValue({ data: [project()] });
    fireEvent.press(screen.getByText('Accept'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      '/me/project-invites/00000000-0000-4000-8000-0000000000e9/accept',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('empty', async () => {
    mockRequest.mockResolvedValueOnce({ data: [] });
    wrap(<SpineProjectsScreen />);
    await flush();
    expect(screen.getByText('No projects yet')).toBeTruthy();
  });

  it('hides the "+" while features.plan_generation reads off', async () => {
    mockRequest.mockResolvedValueOnce({ data: [] });
    wrap(<SpineProjectsScreen />);
    await flush();
    expect(screen.queryByLabelText('New project')).toBeNull();
  });

  it('020 "New project": the "+" opens the sheet; creating refetches the list and opens the new project', async () => {
    mockCanCreate.mockReturnValue(true);
    const NEW_ID = '00000000-0000-4000-8000-0000000000a9';
    const newDetail: HomeProjectDetail = {
      id: NEW_ID,
      name: 'Our new flat',
      archived: false,
      plan_count: 0,
      updated_at: T,
      cover: null,
      brief: null,
      requirements: null,
      design: null,
      plans: [],
    };
    mockRequest.mockImplementation((path, opts) => {
      if (path === '/me/projects') return Promise.resolve({ data: [project()] });
      if (path === '/home-projects' && opts?.method === 'POST') return Promise.resolve(newDetail);
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    wrap(<SpineProjectsScreen />);
    await flush();
    fireEvent.press(screen.getByLabelText('New project'));
    await flush();
    fireEvent.changeText(screen.getByTestId('new-project-name'), 'Our new flat');
    fireEvent.press(screen.getByTestId('new-project-create'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      '/home-projects',
      expect.objectContaining({ method: 'POST', body: { name: 'Our new flat' } }),
    );
    expect(router.push).toHaveBeenCalledWith(`/home-projects/${NEW_ID}`);
    // The list behind the sheet refetches on success, so going back never shows a stale list.
    expect(mockRequest.mock.calls.filter(([p]) => p === '/me/projects').length).toBeGreaterThan(1);
  });
});

describe('HP-02 a project', () => {
  const routes = (
    o: { assets?: ProjectAsset[]; members?: ProjectMemberList; projects?: SpineProject[] } = {},
  ) =>
    mockRequest.mockImplementation((path: string) => {
      if (path === '/me/projects') return Promise.resolve({ data: o.projects ?? [project()] });
      if (path.endsWith('/members')) return Promise.resolve(o.members ?? people());
      if (path.includes('/assets'))
        return Promise.resolve(
          list(
            o.assets ?? [
              asset(),
              asset({
                id: '00000000-0000-4000-8000-0000000000b2',
                kind: 'plan_version',
                title: 'Ground floor',
              }),
            ],
            { studio_design: 1, plan_version: 1 },
          ),
        );
      return Promise.reject(new ApiError('PROJECT_NOT_FOUND', 404, 'r'));
    });

  it('shows assets with kind chips and a People section with roles', async () => {
    routes();
    wrap(<SpineProjectScreen id={PID} />);
    await flush();
    expect(screen.getByText('Sage L-shaped kitchen')).toBeTruthy();
    expect(screen.getByText('Ground floor')).toBeTruthy();
    expect(screen.getByText('All (2)')).toBeTruthy();
    expect(screen.getByText('Ravi')).toBeTruthy();
    // Ravi's role, and the same words as a choice in the owner's invite form.
    expect(screen.getAllByText('Can edit')).toHaveLength(2);
    expect(screen.queryByText('Leave this project')).toBeNull();
    expect(screen.queryByText(/Open in Studio|Send to Canvas|Animate/)).toBeNull();
  });

  it('a saved plan leads to its own page, where it can be taken off; not for a viewer', async () => {
    routes();
    const first = wrap(<SpineProjectScreen id={PID} />);
    await flush();
    fireEvent.press(screen.getByLabelText('Options for Ground floor'));
    expect(router.push).toHaveBeenCalledWith(
      `/home-projects/item/00000000-0000-4000-8000-0000000000b2?project=${PID}`,
    );
    first.unmount();
    routes({ projects: [project({ role: 'viewer' })] });
    wrap(<SpineProjectScreen id={PID} />);
    await flush();
    expect(screen.getByText('Ground floor')).toBeTruthy();
    expect(screen.queryByLabelText('Options for Ground floor')).toBeNull();
  });

  it('opened to invite someone, the people come before the saved items', async () => {
    routes();
    wrap(<SpineProjectScreen id={PID} peopleFirst />);
    await flush();
    const seen = JSON.stringify(screen.toJSON());
    expect(seen.indexOf('Ravi')).toBeGreaterThan(0);
    expect(seen.indexOf('Ravi')).toBeLessThan(seen.indexOf('Sage L-shaped kitchen'));
  });

  it('coming back to it reads the saved items again', async () => {
    routes();
    wrap(<SpineProjectScreen id={PID} />);
    await flush();
    routes({ assets: [] });
    act(() => mockRefocus());
    await flush();
    expect(screen.queryByText('Sage L-shaped kitchen')).toBeNull();
  });

  it('the owner invites someone by number, and a member is never offered that', async () => {
    routes();
    const first = wrap(<SpineProjectScreen id={PID} />);
    await flush();
    fireEvent.changeText(screen.getByTestId('invite-phone'), '+91 98765 43210');
    fireEvent.press(screen.getByText('Can comment'));
    fireEvent.press(screen.getByText('Invite'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/home-projects/${PID}/members`,
      expect.objectContaining({
        method: 'POST',
        body: { phone: '9876543210', role: 'commenter' },
      }),
    );
    expect(screen.getByText(/^Invitation added\./)).toBeTruthy();
    first.unmount();
    routes({ projects: [project({ role: 'viewer' })] });
    wrap(<SpineProjectScreen id={PID} />);
    await flush();
    expect(screen.queryByTestId('invite-person')).toBeNull();
  });

  it('the owner removes someone who has joined, after a confirmation', async () => {
    routes();
    wrap(<SpineProjectScreen id={PID} />);
    await flush();
    const path = `/home-projects/${PID}/members/00000000-0000-4000-8000-0000000000e1`;
    const removed = () =>
      mockRequest.mock.calls.filter(([p, o]) => p === path && o?.method === 'DELETE').length;
    fireEvent.press(screen.getByRole('button', { name: 'Remove Ravi' }));
    expect(removed()).toBe(0);
    expect(screen.getByText('Remove Ravi from this project?')).toBeTruthy();
    // The row's button and the dialog's share the word; the dialog's is drawn last.
    fireEvent.press(screen.getAllByRole('button', { name: 'Remove' }).at(-1)!);
    await flush();
    expect(removed()).toBe(1);
  });

  it('a refused invitation says why, by the server code', () => {
    const refused = (code: ErrorCode, status = 422) => inviteError(new ApiError(code, status, 'r'));
    expect(refused('PLAN_INVITE_OWN_NUMBER')).toBe('That is your own number.');
    expect(refused('PLAN_MEMBER_EXISTS', 409)).toMatch(/already on this project/);
    expect(refused('MEMBER_LIMIT_REACHED')).toMatch(/as many people as it can hold/);
    // Any other 422 is not "full".
    expect(refused('VALIDATION_FAILED')).toMatch(/could not be added/);
  });

  it('a member can leave', async () => {
    routes({
      projects: [project({ role: 'viewer' })],
      members: people({
        viewer_role: 'viewer',
        viewer_member_id: '00000000-0000-4000-8000-0000000000e1',
      }),
    });
    wrap(<SpineProjectScreen id={PID} />);
    await flush();
    fireEvent.press(screen.getByText('Leave this project'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/home-projects/${PID}/members/00000000-0000-4000-8000-0000000000e1`,
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('empty project, and a project the person cannot use', async () => {
    routes({ assets: [] });
    const first = wrap(<SpineProjectScreen id={PID} />);
    await flush();
    expect(screen.getByText('Nothing here yet')).toBeTruthy();
    first.unmount();
    routes({ projects: [] });
    wrap(<SpineProjectScreen id={PID} />);
    await flush();
    expect(screen.getByText('This project is not available')).toBeTruthy();
  });
});

describe('HP-03 Library', () => {
  it('lists, filters by Made with Tatva AI through the API, and offers to clear an empty filter', async () => {
    mockRequest.mockResolvedValueOnce(
      list([
        asset(),
        asset({
          id: '00000000-0000-4000-8000-0000000000b3',
          made_with_ai: true,
          credit: null,
          title: 'Tatva AI bedroom',
        }),
      ]),
    );
    wrap(<SpineLibraryScreen />);
    await flush();
    expect(screen.getByText('Tatva AI bedroom')).toBeTruthy();
    mockRequest.mockResolvedValueOnce(list([]));
    fireEvent.press(screen.getByTestId('made-with-ai-filter'));
    await flush();
    expect(mockRequest).toHaveBeenLastCalledWith(
      '/me/library?made_with_ai=true&limit=24',
      expect.anything(),
    );
    expect(screen.getByText('Nothing matches these filters')).toBeTruthy();
  });

  it('empty library', async () => {
    mockRequest.mockResolvedValueOnce(list([], {}));
    wrap(<SpineLibraryScreen />);
    await flush();
    expect(screen.getByText('Your library is empty')).toBeTruthy();
  });
});

describe('MVP-T15 a board in a home project', () => {
  const BOARD = '00000000-0000-4000-8000-0000000000c1';
  const P2 = '00000000-0000-4000-8000-0000000000a2';
  const boardAsset = asset({
    id: '00000000-0000-4000-8000-0000000000b9',
    kind: 'board',
    ref_id: BOARD,
  });

  it('lists only projects the member can edit, each with the board asset when it is there', async () => {
    const rows = await boardProjectRows(BOARD, {
      projects: () =>
        Promise.resolve({
          data: [
            project(),
            project({ id: P2, name: 'Parents home', role: 'editor' }),
            project({ id: '00000000-0000-4000-8000-0000000000a3', role: 'viewer' }),
            project({ id: '00000000-0000-4000-8000-0000000000a4', invite_id: 'x' }),
          ],
        }),
      assets: (id: string) => Promise.resolve(list(id === PID ? [boardAsset] : [asset()])),
    });
    expect(rows.map((r) => [r.project.id, r.assetId])).toEqual([
      [PID, boardAsset.id],
      [P2, null],
    ]);
  });

  function Harness() {
    const t = useBoardToProject(BOARD);
    return (
      <>
        <Text onPress={t.open}>open</Text>
        {t.sheet}
      </>
    );
  }

  it('adds the board to a project with one keyed request, and takes it out of another', async () => {
    let attached = false;
    mockRequest.mockImplementation((path, opts) => {
      const answer = (): unknown => {
        if (path === '/me/projects')
          return { data: [project(), project({ id: P2, name: 'Parents home' })] };
        if (path.startsWith(`/home-projects/${PID}/assets?`)) return list([boardAsset]);
        if (path.startsWith(`/home-projects/${P2}/assets?`))
          return list(attached ? [asset({ ...boardAsset, project_id: P2 })] : []);
        if (path === `/home-projects/${P2}/assets` && opts?.method === 'POST') {
          attached = true;
          return asset({ ...boardAsset, project_id: P2 });
        }
        if (path === `/home-projects/${PID}/assets/${boardAsset.id}` && opts?.method === 'DELETE')
          return undefined;
        throw new Error(`unexpected ${path}`);
      };
      return Promise.resolve().then(answer);
    });
    wrap(<Harness />);
    fireEvent.press(screen.getByText('open'));
    await flush();
    expect(screen.getByText('In this project. Tap to take it out.')).toBeTruthy();
    fireEvent.press(screen.getByTestId(`board-project-${P2}`));
    await flush();
    const post = mockRequest.mock.calls.find(
      ([p, o]) => p === `/home-projects/${P2}/assets` && o?.method === 'POST',
    );
    expect(post?.[1]?.body).toEqual({ kind: 'board', board_id: BOARD });
    expect(screen.getByText('Added to Parents home.')).toBeTruthy();
    fireEvent.press(screen.getByTestId(`board-project-${PID}`));
    await flush();
    expect(
      mockRequest.mock.calls.some(
        ([p, o]) => p === `/home-projects/${PID}/assets/${boardAsset.id}` && o?.method === 'DELETE',
      ),
    ).toBe(true);
    expect(screen.getByText('Taken out of Our flat. The board itself is kept.')).toBeTruthy();
  });
});
