import type { Approval } from '@tatva/contracts';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { isReturnPath } from '@/lib/sign-in-flow';
import { CardList } from '../discovery/ResultParts';
import { useMessageAction } from '../discovery/MessageAction';
import { ProjectShortlists } from './ProjectShortlists';
import { SavedProfessionals } from './SavedProfessionals';
import { ProfileShortlist, HubFindPros, selectedConcept } from './ShortlistActions';

/** INT-03 and HZ-08: the project page's way in, a message about one photo, and Saved professionals. */
let mockFlags: Record<string, { state: string }> = {};
const mockRequest = jest.fn<Promise<unknown>, [string, { method?: string }?]>();
const mockToast = jest.fn();
const mockStartGated = jest.fn<void, unknown[]>();
let mockMe: object | null = null;
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<object>('@/lib/api'),
  api: { request: (...a: [string, { method?: string }?]) => mockRequest(...a) },
}));
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => mockFlags,
}));
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual<object>('@/lib/auth'),
  useAuth: () => ({
    state: mockMe ? { kind: 'signed_in', me: mockMe } : { kind: 'signed_out' },
  }),
}));
jest.mock('@/lib/sign-in-flow', () => ({
  ...jest.requireActual<object>('@/lib/sign-in-flow'),
  signInFlow: { startGated: (...a: unknown[]) => mockStartGated(...a) },
}));
jest.mock('@/components/Overlays', () => ({
  ...jest.requireActual<object>('@/components/Overlays'),
  useToast: () => mockToast,
}));
jest.mock('../discovery/ProfessionalCard', () => ({ ProfessionalCard: () => null }));
jest.mock('@/components/RoleSwitchSheet', () => ({ RoleSwitchSheet: () => null }));
/** What each open page does when it comes to the front, so a test can go away and come back. */
const mockOnFocus = new Set<() => void>();
jest.mock('expo-router', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require('react') as { useEffect: (f: () => void, d: unknown[]) => void };
  return {
    router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
    useFocusEffect: (cb: () => void) =>
      useEffect(() => {
        mockOnFocus.add(cb);
        const leave = cb() as unknown as (() => void) | undefined;
        return () => {
          mockOnFocus.delete(cb);
          leave?.();
        };
      }, [cb]),
  };
});

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const row = (subject: number, decision: string, kind = 'redesign') =>
  ({ subject_kind: kind, subject_id: id(subject), decision }) as Approval;

beforeEach(() => {
  jest.clearAllMocks();
  mockFlags = { mvx_look_search: { state: 'on' } };
  mockMe = { active_role: 'homeowner', roles: ['homeowner'] };
});

describe('the project page', () => {
  it('starts from the design approved last that still stands', () => {
    expect(selectedConcept([])).toBeUndefined();
    expect(selectedConcept([row(1, 'approved', 'plan')])).toBeUndefined();
    expect(selectedConcept([row(1, 'withdrawn'), row(1, 'approved'), row(2, 'approved')])).toBe(
      id(2),
    );
    expect(selectedConcept([row(1, 'superseded'), row(1, 'approved')])).toBe(id(1));
  });

  it('needs only the look switch, and passes the approved design', () => {
    const view = render(<HubFindPros projectId={id(5)} approvals={[row(1, 'approved')]} />);
    fireEvent.press(screen.getByTestId('project-find-pros'));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/discover/look',
      params: { project: id(5), concept: id(1) },
    });
    mockFlags = { mvx_shortlist: { state: 'on' } };
    view.rerender(<HubFindPros projectId={id(5)} approvals={[]} />);
    expect(screen.queryByTestId('project-find-pros')).toBeNull();
  });
});

describe('Ask about this photo', () => {
  const LOOK = `source=idea&image=${id(7)}`;
  const TO = `/messages/new/test-pro?from=look&${LOOK}`;
  function Ask() {
    const { askAbout, dialogs } = useMessageAction('Test', '/professionals/test-pro', {
      slug: 'test-pro',
    });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Text } = require('react-native') as {
      Text: React.ComponentType<{ onPress: () => void; children: React.ReactNode }>;
    };
    return (
      <>
        <Text onPress={() => askAbout(LOOK)}>ask</Text>
        {dialogs}
      </>
    );
  }

  it('opens a new message with the photo, without asking whether one is open', () => {
    render(<Ask />);
    fireEvent.press(screen.getByText('ask'));
    expect(router.push).toHaveBeenCalledWith(TO);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('a guest signs in and comes back to the same photo', () => {
    mockMe = null;
    render(<Ask />);
    fireEvent.press(screen.getByText('ask'));
    expect(mockStartGated).toHaveBeenCalledWith(expect.any(String), TO);
    expect(router.push).toHaveBeenCalledWith('/sign-in');
    expect(isReturnPath(TO)).toBe(true);
    expect(isReturnPath('/messages/new/test-pro?from=look&next=https://x.example')).toBe(false);
  });
});

describe('Saved professionals', () => {
  const entry = {
    professional_id: id(9),
    available: true,
    slug: 'test-pro',
    display_name: 'TEST Pro',
    business_name: null,
    trade: 'Carpenter',
    note: null,
    added_at: '2026-12-01T00:00:00Z',
  };

  it('lists them, opens a profile, and removes with an undo', async () => {
    mockRequest.mockResolvedValue({ entries: [entry], limit: 10, can_edit: true });
    render(<SavedProfessionals showEmpty />);
    await flush();
    expect(
      screen.getByText(/move into your next project\. People you invite to it can see them/),
    ).toBeTruthy();
    fireEvent.press(screen.getByText('TEST Pro'));
    expect(router.push).toHaveBeenCalled();
    fireEvent.press(screen.getByLabelText('Remove TEST Pro from saved'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/me/saved-professionals/${id(9)}`,
      expect.objectContaining({ method: 'DELETE' }),
    );
    (mockToast.mock.calls[0] as [string, { onPress: () => void }])[1].onPress();
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/me/saved-professionals/${id(9)}`,
      expect.objectContaining({ method: 'PUT' }),
    );
  });

  it('points to the shortlist of each project that has one', async () => {
    const project = (n: number, name: string, invite: string | null = null) => ({
      id: id(n),
      name,
      invite_id: invite,
      last_activity_at: `2026-12-2${n}T00:00:00Z`,
    });
    mockRequest.mockImplementation((path) => {
      if (path === '/me/projects')
        return Promise.resolve({
          data: [project(1, 'Flat'), project(2, 'Villa'), project(3, 'Not mine yet', id(8))],
        });
      if (path === `/home-projects/${id(2)}/shortlist`)
        return Promise.resolve({ entries: [entry, entry], limit: 10, can_edit: true });
      return Promise.resolve({ entries: [], limit: 10, can_edit: true });
    });
    render(<ProjectShortlists />);
    await flush();
    await flush();
    expect(screen.queryByText('Flat')).toBeNull();
    expect(screen.queryByText('Not mine yet')).toBeNull();
    expect(screen.getByText('2 professionals')).toBeTruthy();
    fireEvent.press(screen.getByText('Villa'));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/home-projects/shortlist',
      params: { project: id(2) },
    });
  });

  it('says when there are none, and offers a retry when it fails', async () => {
    mockRequest.mockResolvedValue({ entries: [], limit: 10, can_edit: true });
    const view = render(<SavedProfessionals showEmpty />);
    await flush();
    expect(screen.getByText(/Nobody saved outside a project/)).toBeTruthy();
    view.unmount();
    mockRequest.mockRejectedValue(new Error('down'));
    render(<SavedProfessionals showEmpty />);
    await flush();
    expect(screen.getByText('Try again')).toBeTruthy();
  });
});

describe('Add to shortlist', () => {
  const home = { id: id(5), name: 'Our flat', role: 'owner', invite_id: null };
  const calls = (method: string) =>
    mockRequest.mock.calls.filter(([, o]) => o?.method === method).map(([path]) => path);
  const BACK = '/professionals/test-pro';
  beforeEach(() => {
    mockFlags = { mvx_shortlist: { state: 'on' } };
    mockMe = {};
  });

  it.each([
    ['the project they can edit', [home], `/home-projects/${id(5)}/shortlist/${id(9)}`],
    ['Saved with no project', [], `/me/saved-professionals/${id(9)}`],
  ])('adds to %s, and Undo takes it off the same list', async (_, data, path) => {
    mockRequest.mockImplementation((p) =>
      Promise.resolve(p === '/me/projects' ? { data } : { entries: [], limit: 10, can_edit: true }),
    );
    render(<ProfileShortlist professionalId={id(9)} own={false} returnTo={BACK} />);
    fireEvent.press(screen.getByTestId('add-to-shortlist'));
    await flush();
    expect(calls('PUT')).toEqual([path]);
    // FR-1: the message names the project and carries Undo and the way to the list, because it lies
    // over the button.
    const [words, actions] = mockToast.mock.calls.at(-1) as [
      string,
      { label: string; onPress: () => void }[],
    ];
    expect(words).toBe(
      data.length
        ? 'Added to the shortlist for Our flat'
        : 'Saved. Start a project to build a shortlist.',
    );
    expect(actions.map((a) => a.label)).toEqual(['Undo', 'View shortlist']);
    actions[1]!.onPress();
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/home-projects/shortlist',
      params: { project: data.length ? id(5) : '' },
    });
    expect(screen.getByText('View shortlist')).toBeTruthy();
    fireEvent.press(screen.getByTestId('add-to-shortlist'));
    await flush();
    expect(calls('DELETE')).toEqual([path]);
  });

  it('the Undo in the message takes it off again', async () => {
    mockRequest.mockImplementation((p) =>
      Promise.resolve(
        p === '/me/projects' ? { data: [home] } : { entries: [], limit: 10, can_edit: true },
      ),
    );
    render(<ProfileShortlist professionalId={id(9)} own={false} returnTo={BACK} />);
    fireEvent.press(screen.getByTestId('add-to-shortlist'));
    await flush();
    act(() =>
      (mockToast.mock.calls.at(-1) as [string, { onPress: () => void }[]])[1][0]!.onPress(),
    );
    await flush();
    expect(calls('DELETE')).toEqual([`/home-projects/${id(5)}/shortlist/${id(9)}`]);
    expect(screen.queryByText('View shortlist')).toBeNull();
  });

  it('Undo after looking at the list and coming back offers to add again', async () => {
    let on: object[] = [];
    mockRequest.mockImplementation((p, o) => {
      if (p === '/me/projects') return Promise.resolve({ data: [home] });
      if (o?.method === 'PUT') on = [{ professional_id: id(9) }];
      if (o?.method === 'DELETE') on = [];
      return Promise.resolve({ entries: on, limit: 10, can_edit: true });
    });
    const back = async () => {
      act(() => [...mockOnFocus].forEach((f) => f()));
      await flush();
    };
    render(<ProfileShortlist professionalId={id(9)} own={false} returnTo={BACK} />);
    await flush();
    fireEvent.press(screen.getByTestId('add-to-shortlist'));
    await flush();
    await back();
    fireEvent.press(screen.getByText('Added. Undo'));
    await flush();
    expect(calls('DELETE')).toHaveLength(1);
    expect(screen.queryByText('On your shortlist')).toBeNull();
    expect(screen.getByText('Add to shortlist')).toBeTruthy();
    // The next read decides again.
    on = [{ professional_id: id(9) }];
    await back();
    expect(screen.getByText('On your shortlist')).toBeTruthy();
  });

  it('says so when they are already on it, and opens the list instead of adding again', async () => {
    mockRequest.mockImplementation((p) =>
      Promise.resolve(
        p === '/me/projects'
          ? { data: [home] }
          : { entries: [{ professional_id: id(9) }], limit: 10, can_edit: true },
      ),
    );
    render(<ProfileShortlist professionalId={id(9)} own={false} returnTo={BACK} />);
    await flush();
    expect(screen.queryByTestId('add-to-shortlist')).toBeNull();
    fireEvent.press(screen.getByText('On your shortlist'));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/home-projects/shortlist',
      params: { project: id(5) },
    });
    expect(calls('PUT')).toEqual([]);
  });

  it('under search results, the shortlist is read once for the whole list', async () => {
    mockRequest.mockImplementation((p) =>
      Promise.resolve(
        p === '/me/projects'
          ? { data: [home] }
          : { entries: [{ professional_id: id(9) }], limit: 10, can_edit: true },
      ),
    );
    const card = (n: number) => ({ id: id(n), slug: `test-${n}` }) as never;
    render(
      <CardList
        items={[card(8), card(9), card(10)]}
        shortlist
        more="idle"
        hasMore={false}
        onLoadMore={() => undefined}
      />,
    );
    await flush();
    expect(mockRequest.mock.calls.filter(([p]) => p === '/me/projects')).toHaveLength(1);
    expect(screen.getAllByText('On your shortlist')).toHaveLength(1);
    expect(screen.getAllByTestId('add-to-shortlist')).toHaveLength(2);
  });

  it('a guest signs in and comes back to the profile, and nothing is read before that', async () => {
    mockMe = null;
    render(<ProfileShortlist professionalId={id(9)} own={false} returnTo={BACK} />);
    await flush();
    fireEvent.press(screen.getByTestId('add-to-shortlist'));
    expect(mockStartGated).toHaveBeenCalledWith(expect.any(String), BACK);
    expect(router.push).toHaveBeenCalledWith('/sign-in');
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('adds the person a guest chose once they are signed in, and only once', async () => {
    const added = () => mockRequest.mock.calls.filter(([, o]) => o?.method === 'PUT').length;
    const me = mockMe ?? { id: id(1) };
    mockMe = null;
    const el = <ProfileShortlist professionalId={id(9)} own={false} returnTo={BACK} />;
    const view = render(el);
    await flush();
    fireEvent.press(screen.getByTestId('add-to-shortlist'));
    expect(added()).toBe(0);
    view.unmount();
    mockMe = me;
    const back = render(el);
    await flush();
    await flush();
    expect(added()).toBe(1);
    back.unmount();
    render(el);
    await flush();
    expect(added()).toBe(1);
  });

  // HZ-07 AC-7: five runs, each with someone new, so no run leans on the one before it.
  it.each([1, 2, 3, 4, 5])(
    'run %i: the shortlist add a guest chose survives sign-in',
    async (n) => {
      const who = id(20 + n);
      const added = () =>
        mockRequest.mock.calls.filter(([, o]) => o?.method === 'PUT').map(([path]) => path);
      mockRequest.mockImplementation((p) =>
        Promise.resolve(
          p === '/me/projects' ? { data: [home] } : { entries: [], limit: 10, can_edit: true },
        ),
      );
      mockMe = null;
      const el = <ProfileShortlist professionalId={who} own={false} returnTo={BACK} />;
      const view = render(el);
      fireEvent.press(screen.getByTestId('add-to-shortlist'));
      expect(mockStartGated).toHaveBeenCalledWith(expect.any(String), BACK);
      view.unmount();
      mockMe = { id: id(1) };
      render(el);
      await flush();
      await flush();
      expect(added()).toEqual([`/home-projects/${id(5)}/shortlist/${who}`]);
    },
  );

  it('is not on their own profile, or while the switch is off', () => {
    const view = render(<ProfileShortlist professionalId={id(9)} own returnTo={BACK} />);
    expect(screen.queryByTestId('add-to-shortlist')).toBeNull();
    mockFlags = {};
    view.rerender(<ProfileShortlist professionalId={id(9)} own={false} returnTo={BACK} />);
    expect(screen.queryByTestId('add-to-shortlist')).toBeNull();
  });
});
