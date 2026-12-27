import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import type { HomeRequirements, Me, Message } from '@tatva/contracts';
import { applyRequirementPatch, emptyRequirements } from '@tatva/design';
import type * as ReactModule from 'react';
import type * as RN from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import NewEnquiryRoute from '@/app/messages/new/[slug]';
import SharedProjectRoute from '@/app/messages/shared/[shareId]';
import { ProjectShareSheet } from '@/components/messaging/ProjectShareSheet';
import { renderMessage } from '@/components/messaging/MessageRenderer';
import { ToastProvider } from '@/components/Overlays';
import type * as ApiModule from '@/lib/api';
import type * as ClientModule from '@/lib/api/client';
import { resetDiscoveryCache } from '@/lib/discovery';
import {
  choiceSummary,
  defaultChoice,
  shareBody,
  willSeeLines,
  type ShareOptions,
} from '@/lib/enquiry-share';
import { refreshFeatures, resetFeatures } from '@/lib/features';
import { homePlan } from '@/lib/plan-test-fixtures';
import { fetchPrivateLink } from '@/lib/private-link-fetch';

/**
 * P2.5 design parity (screens 083 to 087): sharing a home project with an enquiry. The checklist
 * offers only what the project has, the "will see" box lists exactly what the send carries, the
 * request body carries only offered ids, the thread draws the card, and the Shared project screen
 * opens a board through its conversation share. With the switch off nothing of it shows.
 */

type RequestOpts = { method?: string; body?: unknown };
/**
 * The fake server. Screens call the real API client (`createApiClient`, with its contract schema
 * check and error envelope handling); only `fetch` is replaced, and it routes here.
 */
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  const client = jest.requireActual<typeof ClientModule>('@/lib/api/client');
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const fetchImpl = async (url: string, init?: RequestInit) => {
    const path = url.replace('http://api.test/api/v1', '');
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    try {
      return reply(200, await mockRequest(path, { method: init?.method ?? 'GET', body }));
    } catch (e) {
      const err = e as { status?: number; code?: string };
      const status = err.status ?? 500;
      const code = err.code ?? 'INTERNAL_ERROR';
      return reply(status, { error: { code, message: code, details: {}, request_id: 'r' } });
    }
  };
  return {
    ...actual,
    api: client.createApiClient({
      baseUrl: 'http://api.test/api/v1',
      getToken: () => Promise.resolve('tok'),
      appVersion: '1.0.0',
      platform: 'ios',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    }),
  };
});

const mockPush = jest.fn<void, unknown[]>();
const mockReplace = jest.fn<void, unknown[]>();
let mockParams: Record<string, string> = { slug: 'meera-nair' };
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof ReactModule>('react');
  return {
    router: {
      push: (...a: unknown[]) => mockPush(...a),
      replace: (...a: unknown[]) => mockReplace(...a),
      back: jest.fn(),
      canGoBack: () => true,
    },
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void | (() => void)) => useEffect(cb, [cb]),
  };
});
jest.mock('@/components/RoleSwitchSheet', () => {
  const { Text } = jest.requireActual<typeof RN>('react-native');
  return {
    RoleSwitchSheet: ({ visible }: { visible: boolean }) => (visible ? <Text>R</Text> : null),
  };
});
jest.mock('expo-file-system', () => ({
  Paths: { cache: {}, document: {} },
  File: class {
    get exists() {
      return false;
    }
    create() {}
    write() {}
    text() {
      return Promise.resolve('');
    }
    delete() {}
  },
}));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const homeowner = {
  id: id(1),
  name: 'Ananya Rao',
  roles: ['homeowner'],
  active_role: 'homeowner',
  status: 'active',
} as unknown as Me;
const professional = {
  ...homeowner,
  roles: ['professional'],
  active_role: 'professional',
} as unknown as Me;
const mockAuth = {
  state: { kind: 'signed_in', me: homeowner } as { kind: string; me?: Me },
  setMe: jest.fn(),
};
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth }));
const { ApiError } = jest.requireActual<typeof ApiModule>('@/lib/api');

const AT = '2026-12-12T05:30:00.000Z';
const ref = (n: number, name: string) => ({ id: id(n), slug: name.toLowerCase(), name });
const PROFILE = {
  id: id(10),
  slug: 'meera-nair',
  display_name: 'Meera Nair',
  business_name: null,
  headline: null,
  bio: null,
  primary_category: ref(100, 'Interior'),
  categories: [ref(100, 'Interior')],
  services: [],
  localities: [],
  years_experience: 9,
  team_size: null,
  cover: null,
  verification: {
    verified_at: AT,
    checked_doc_types: [],
    coa_checked_at: null,
    references_confirmed: 2,
    checks: [],
  },
  first_reply_median_s: null,
  is_sample: false,
  projects: [],
  share_url: 'https://tatva.example/professionals/meera-nair',
  viewer: null,
};
const PROJECT = id(500);
const BOARD = id(600);
const PLAN = id(700);
const BRIEF = {
  home: 'apartment',
  plot_width_mm: 12000,
  plot_depth_mm: 15000,
  facing: 'east',
  bedrooms: 3,
  bathrooms: 2,
  kitchen: 'open',
  extras: [],
  priorities: [],
  vastu: false,
  budget: 'comfort',
  floors: [{ bedrooms: 3, bathrooms: 2, kitchen: 'open', extras: [] }],
};
const asset = (n: number, ref_id: string, title: string) => ({
  id: id(n),
  project_id: PROJECT,
  kind: 'board',
  ref_id,
  plan_version: null,
  title,
  file_id: null,
  source_kind: 'board',
  made_with_ai: false,
  credit: null,
  available: true,
  provenance: { origin: 'board' },
  added_by_first_name: 'Ananya',
  created_at: AT,
});

let projectNeeds: HomeRequirements | null = null;
let projectBrief: unknown = BRIEF;
let flags: Record<string, { state: string; missing: string[] }> = {};
const on = { state: 'on', missing: [] };
function routes() {
  mockRequest.mockImplementation((path, opts) => {
    if (path === '/app/features') return Promise.resolve({ flags });
    if (path.startsWith('/professionals/')) return Promise.resolve(PROFILE);
    if (path.startsWith('/locations')) return Promise.resolve({ data: [] });
    if (path === '/me/projects')
      return Promise.resolve({
        data: [
          {
            id: PROJECT,
            name: 'Rao residence, Sector 54',
            role: 'owner',
            invite_id: null,
            cover_file_id: null,
            asset_count: 2,
            last_activity_at: AT,
            owner_first_name: 'Ananya',
          },
          {
            id: id(501),
            name: 'Not mine',
            role: 'editor',
            invite_id: null,
            cover_file_id: null,
            asset_count: 0,
            last_activity_at: AT,
            owner_first_name: 'Kabir',
          },
        ],
      });
    if (path === `/home-projects/${PROJECT}`)
      return Promise.resolve({
        id: PROJECT,
        name: 'Rao residence, Sector 54',
        archived: false,
        plan_count: 2,
        updated_at: AT,
        cover: null,
        brief: projectBrief,
        requirements: projectNeeds,
        design: null,
        plans: [
          {
            id: PLAN,
            title: 'Ground floor',
            current_version: 7,
            status: 'user_edited',
            errors: 0,
            warnings: 0,
            updated_at: AT,
            project_id: PROJECT,
            based_on_plan_id: null,
          },
          {
            id: id(701),
            title: 'Never saved',
            current_version: 0,
            status: 'user_edited',
            errors: 0,
            warnings: 0,
            updated_at: AT,
            project_id: PROJECT,
            based_on_plan_id: null,
          },
        ],
      });
    if (path.startsWith(`/home-projects/${PROJECT}/assets`))
      return Promise.resolve({
        data: [asset(1, BOARD, 'Living room warm neutrals')],
        next_cursor: null,
        counts: { board: 1 },
        viewer_role: 'owner',
      });
    if (path === '/conversations' && opts?.method === 'POST')
      return Promise.resolve({ conversation: { id: id(900) }, message: { id: id(901) } });
    return Promise.reject(new Error(`unexpected ${path}`));
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  resetFeatures();
  resetDiscoveryCache();
  mockParams = { slug: 'meera-nair' };
  mockAuth.state = { kind: 'signed_in', me: homeowner };
  projectBrief = BRIEF;
  flags = { enquiry_project_share: on, project_spine: on };
  routes();
});

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const wrap = (el: React.ReactElement) =>
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ToastProvider>{el}</ToastProvider>
    </SafeAreaProvider>,
  );
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  });
};
const press = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name }));
    await Promise.resolve();
  });
  await flush();
};
const HIDDEN = { includeHiddenElements: true } as const;
const MESSAGE = 'Hello Meera, we would like help with Rao residence, Sector 54.';

const OPTIONS: ShareOptions = {
  projectId: PROJECT,
  projectName: 'Rao residence',
  brief: null,
  needs: [],
  boards: [{ id: BOARD, title: 'Living room warm neutrals' }],
  plans: [{ id: PLAN, title: 'Ground floor', version: 7 }],
  concepts: [{ id: id(777), title: 'Warm study' }],
};

describe('choice rules (lib)', () => {
  it('ticks what exists, never the missing brief, and sends only offered ids', () => {
    const c = defaultChoice(OPTIONS);
    // A Tatva AI concept is never ticked for the person.
    expect(c).toEqual({
      brief: false,
      needs: false,
      boardIds: [BOARD],
      planIds: [PLAN],
      conceptIds: [],
    });
    const forged = {
      brief: true,
      needs: false,
      boardIds: [BOARD, id(999)],
      planIds: [],
      conceptIds: [],
    };
    expect(shareBody(OPTIONS, forged)).toEqual({
      project_id: PROJECT,
      brief: false,
      board_ids: [BOARD],
      plan_ids: [],
    });
    expect(willSeeLines(OPTIONS, c)).toEqual([
      'Board, Living room warm neutrals',
      'Plan version 7, Ground floor',
    ]);
    expect(choiceSummary(OPTIONS, c)).toBe('1 board, plan version 7');
  });
});

describe('HZ-09 FR-3: a small picture beside each tick', () => {
  const picture = id(740);
  const openItems = async (concepts: number) => {
    wrap(
      <ProjectShareSheet
        visible
        counterpartFirst="Meera"
        current={null}
        startAt="project"
        tickedFirst={false}
        maxConcepts={concepts}
        onClose={jest.fn()}
        onDone={jest.fn()}
      />,
    );
    await flush();
    await press('Rao residence, Sector 54');
  };

  it('says nothing about a missing brief: the request carries its own answers', async () => {
    projectBrief = null;
    await openItems(0);
    expect(screen.getByRole('checkbox', { name: 'Living room warm neutrals' })).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: 'The brief' })).toBeNull();
    expect(screen.queryByText('This project has no brief yet.')).toBeNull();
  });

  it('draws the board cover, the saved plan and the concept, and no name is spoken twice', async () => {
    const base = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path, opts) => {
      if (path === '/boards?limit=50')
        return Promise.resolve({
          data: [
            {
              id: BOARD,
              name: 'Living room warm neutrals',
              room_type: 'living',
              cover: {
                file_id: id(741),
                url: 'https://img.test/board.webp',
                width: null,
                height: null,
                alt: '',
              },
              cover_kind: 'chosen',
              thumbs: [],
              cover_swatches: [],
              item_count: 3,
              tag: null,
              last_edited_at: AT,
            },
          ],
          next_cursor: null,
        });
      if (path === `/plans/${PLAN}/versions/7`)
        return Promise.resolve({
          version: 7,
          kind: 'save',
          note: null,
          status: 'user_edited',
          errors: 0,
          warnings: 0,
          author: { id: id(742), label: 'You' },
          created_at: AT,
          restored_from: null,
          label: null,
          scene: homePlan('user'),
          findings: [],
          ladder: [],
          locks: [],
        });
      if (path.includes('kind=redesign_version'))
        return Promise.resolve({
          data: [
            {
              ...asset(41, id(777), 'Warm study'),
              kind: 'redesign_version',
              made_with_ai: true,
              file_id: picture,
            },
          ],
          next_cursor: null,
          counts: { redesign_version: 1 },
          viewer_role: 'owner',
        });
      return base(path, opts);
    });
    await openItems(3);
    const inside = (testID: string) => within(screen.getByTestId(testID, HIDDEN));
    expect(inside(`preview-board-${BOARD}`).getByTestId('board-cover-image', HIDDEN)).toBeTruthy();
    expect(inside(`preview-plan-${PLAN}`).getByTestId(/^plan-thumb-/, HIDDEN)).toBeTruthy();
    // The concept is read through the project's own signed link.
    expect(fetchPrivateLink).toHaveBeenCalledWith(
      picture,
      'thumb',
      `/home-projects/${PROJECT}/assets/${id(41)}/link`,
    );
    expect(screen.queryByTestId(`preview-plan-${PLAN}`)).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Ground floor, version 7' })).toBeTruthy();
  });

  it('keeps every tick when no picture can be read', async () => {
    await openItems(0);
    expect(screen.getByTestId(`preview-board-${BOARD}`, HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('board-cover-image', HIDDEN)).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByRole('checkbox', { name: 'Ground floor, version 7' }));
      await Promise.resolve();
    });
    expect(screen.getByText('• Plan version 7, Ground floor')).toBeTruthy();
  });
});

describe('M-03 with project sharing (083 to 086)', () => {
  it('switched off, the enquiry screen has no project block', async () => {
    flags = {};
    wrap(<NewEnquiryRoute />);
    await act(async () => void (await refreshFeatures()));
    await flush();
    expect(screen.queryByText('Share a project, optional')).toBeNull();
  });

  it('picks an owned project, offers only what exists, previews and sends exactly that', async () => {
    projectBrief = null; // 084: "This project has no brief yet."
    wrap(<NewEnquiryRoute />);
    await act(async () => void (await refreshFeatures()));
    await flush();
    await press(/Share a project, optional/);
    // Only the owner's project is listed.
    expect(screen.queryByText('Not mine')).toBeNull();
    await press('Rao residence, Sector 54');
    const brief = screen.getByRole('checkbox', { name: 'The brief' });
    expect(brief.props.accessibilityState).toMatchObject({ disabled: true, checked: false });
    expect(screen.getByText('This project has no brief yet.')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Living room warm neutrals' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Ground floor, version 7' })).toBeTruthy();
    // An unsaved plan is never offered.
    expect(screen.queryByText(/Never saved/)).toBeNull();
    expect(screen.getByText('Meera will see')).toBeTruthy();
    // Untick everything: Done is refused with the reason.
    await act(async () => {
      fireEvent.press(screen.getByRole('checkbox', { name: 'Living room warm neutrals' }));
      fireEvent.press(screen.getByRole('checkbox', { name: 'Ground floor, version 7' }));
      await Promise.resolve();
    });
    expect(screen.getByText('Tick at least one thing to share.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Done' }).props.accessibilityState).toMatchObject({
      disabled: true,
    });
    await act(async () => {
      fireEvent.press(screen.getByRole('checkbox', { name: 'Ground floor, version 7' }));
      await Promise.resolve();
    });
    await press('Done');
    // 085: the chosen project with its summary and the preview of what Meera will see.
    expect(screen.getByText('plan version 7')).toBeTruthy();
    expect(screen.getAllByText('• Plan version 7, Ground floor').length).toBeGreaterThan(0);
    expect(screen.getByText('No contact details are shared.')).toBeTruthy();
    await act(async () => {
      fireEvent.changeText(screen.getByLabelText(/^Your message/), MESSAGE);
      await Promise.resolve();
    });
    await press('Send enquiry');
    const call = mockRequest.mock.calls.find(
      ([p, o]) => p === '/conversations' && o?.method === 'POST',
    )!;
    expect((call[1]!.body as { project_share: unknown }).project_share).toEqual({
      project_id: PROJECT,
      brief: false,
      board_ids: [],
      plan_ids: [PLAN],
    });
  });

  it('needs the owner wrote go into the message, in view, and come out when unticked', async () => {
    projectBrief = null;
    projectNeeds = applyRequirementPatch(
      emptyRequirements(),
      {
        bedrooms: 3,
        extras: ['pooja'],
        quotes: [
          { field: 'bedrooms', quote: '3' },
          { field: 'extras', quote: 'pooja room' },
        ],
      },
      'answered',
    ).requirements;
    wrap(<NewEnquiryRoute />);
    await act(async () => void (await refreshFeatures()));
    await flush();
    await act(async () => {
      fireEvent.changeText(screen.getByLabelText(/^Your message/), MESSAGE);
      await Promise.resolve();
    });
    await press(/Share a project, optional/);
    await press('Rao residence, Sector 54');
    expect(screen.queryByText('This project has no brief yet.')).toBeNull();
    expect(screen.getByText('3 bedrooms; A pooja room')).toBeTruthy();
    await press('Done');
    const said = `${MESSAGE}\n\nWhat I need: 3 bedrooms; A pooja room.`;
    expect(screen.getByLabelText(/^Your message/).props.value).toBe(said);
    await press('Remove');
    expect(screen.getByLabelText(/^Your message/).props.value).toBe(MESSAGE);
    projectNeeds = null;
  });

  it('Remove takes the project off and the send carries no share', async () => {
    wrap(<NewEnquiryRoute />);
    await act(async () => void (await refreshFeatures()));
    await flush();
    await press(/Share a project, optional/);
    await press('Rao residence, Sector 54');
    await press('Done');
    expect(screen.getByText('Brief, 1 board, plan version 7')).toBeTruthy();
    await press('Remove');
    expect(screen.getByText('Share a project, optional')).toBeTruthy();
    await act(async () => {
      fireEvent.changeText(screen.getByLabelText(/^Your message/), MESSAGE);
      await Promise.resolve();
    });
    await press('Send enquiry');
    const call = mockRequest.mock.calls.find(
      ([p, o]) => p === '/conversations' && o?.method === 'POST',
    )!;
    expect(call[1]!.body).not.toHaveProperty('project_share');
  });
});

describe('the shared-project card and screen (087)', () => {
  const SHARE = id(800);
  const CONV = id(900);
  const card = {
    type: 'project_share',
    share_id: SHARE,
    project_name: 'Rao residence, Sector 54',
    items: [
      { kind: 'brief' },
      { kind: 'board', board_id: BOARD, title: 'Living room warm neutrals' },
      { kind: 'plan', plan_id: PLAN, title: 'Ground floor', version: 7 },
    ],
  };

  it('draws the card in the thread and opens the screen', () => {
    const onOpen = jest.fn();
    const msg = {
      id: id(902),
      kind: 'project_share',
      sender: 'counterpart',
      body: null,
      call_link: null,
      system_event: null,
      attachments: [],
      hidden: false,
      hidden_state: null,
      reported_by_me: false,
      client_msg_id: null,
      created_at: AT,
      project_share: card,
    } as unknown as Message;
    render(
      <>
        {renderMessage(msg, {
          viewer: 'professional',
          counterpartFirst: 'Ananya',
          readOnly: false,
          offline: false,
          onOpenProjectShare: onOpen,
        })}
      </>,
    );
    expect(screen.getByText('Ananya shared a project with you')).toBeTruthy();
    expect(screen.getByText('• Plan version 7, Ground floor')).toBeTruthy();
    fireEvent.press(screen.getByTestId('project-share-card'));
    expect(onOpen).toHaveBeenCalledWith(SHARE);
  });

  it('the professional opens the shared board through the conversation; a revoked plan does not open', async () => {
    mockAuth.state = { kind: 'signed_in', me: professional };
    mockParams = { shareId: SHARE, conversationId: CONV };
    mockRequest.mockImplementation((path) =>
      path === `/conversations/${CONV}/project-shares/${SHARE}`
        ? Promise.resolve({
            id: SHARE,
            conversation_id: CONV,
            project_name: 'Rao residence, Sector 54',
            homeowner_first_name: 'Ananya',
            shared_at: AT,
            items: [
              { kind: 'brief', brief: BRIEF },
              {
                kind: 'board',
                board_id: BOARD,
                title: 'Living room warm neutrals',
                available: true,
              },
              { kind: 'plan', plan_id: PLAN, title: 'Ground floor', version: 7, available: false },
            ],
          })
        : Promise.reject(new Error(`unexpected ${path}`)),
    );
    wrap(<SharedProjectRoute />);
    await flush();
    expect(screen.getByText('Ananya shared a project with you')).toBeTruthy();
    expect(screen.getByText('Shared with you 3')).toBeTruthy();
    expect(screen.queryByText(/Join the project/)).toBeNull();
    await press('Brief, Rao residence, Sector 54');
    expect(screen.getByText(/3 bedrooms · 2 bathrooms · open kitchen/)).toBeTruthy();
    await press('Board, Living room warm neutrals');
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/boards/shared/[id]',
      params: { id: BOARD, conversationId: CONV },
    });
    expect(screen.queryByRole('button', { name: 'Plan version 7, Ground floor' })).toBeNull();
    expect(screen.getByText('No longer shared')).toBeTruthy();
  });

  it('a share the server will not show (404) says it is no longer available', async () => {
    mockParams = { shareId: SHARE, conversationId: CONV };
    mockRequest.mockImplementation(() => Promise.reject(new ApiError('NOT_FOUND', 404, 'r')));
    wrap(<SharedProjectRoute />);
    await flush();
    expect(screen.getByText('This share is no longer available.')).toBeTruthy();
  });
});
