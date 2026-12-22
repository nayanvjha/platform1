import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { DesignProject, DesignScene } from '@tatva/contracts';
import { adaptRoom, createBlankScene, measurement, validateScene } from '@tatva/design';
import type { ReactNode } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AdaptToRoom } from '@/components/design/AdaptToRoom';
import { BenchSizer } from '@/components/design/BenchSizer';
import { DesignEditor } from '@/components/design/DesignEditor';
import { DesignEditorRoute } from '@/components/design/DesignEditorRoute';
import {
  DesignProjectScreen,
  DesignProjectsScreen,
  NewDesignProject,
  SharedDesignScreen,
} from '@/components/design/DesignScreens';
import { RoomRealScreen } from '@/components/design/RoomRealScreen';
import { ToastProvider } from '@/components/Overlays';
import type * as ApiModule from '@/lib/api';
import { color } from '@/theme';
import { resetDesignStatus } from './design';

/**
 * Design studio slice (26-AI-DESIGN-PLATFORM doc 07 §3): the idea entry, a new project, the room
 * form with measurement states, adapt and pick, the editor (select, resize in feet, undo, save,
 * conflict) and the shared view. The API is mocked by path; the engine is the real one.
 */

type Opts = { method?: string; body?: unknown; idempotencyKey?: string };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, opts?: Opts) => mockRequest(path, opts) } };
});
const { ApiError, NetworkError } = jest.requireActual<typeof ApiModule>('@/lib/api');

const mockPush = jest.fn<void, unknown[]>();
const mockReplace = jest.fn<void, unknown[]>();
const mockBack = jest.fn<void, []>();
jest.mock('expo-router', () => ({
  router: {
    push: (...a: unknown[]) => mockPush(...a),
    replace: (...a: unknown[]) => mockReplace(...a),
    back: () => mockBack(),
    canGoBack: () => true,
  },
  Redirect: () => null,
  useFocusEffect: () => undefined,
}));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ state: { kind: 'signed_out' }, setMe: jest.fn() }),
  useActiveRole: () => null,
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));

const ID = '00000000-0000-4000-8000-000000000901';
const IDEA = '00000000-0000-4000-8000-000000000902';
const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const wrap = (node: ReactNode) =>
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ToastProvider>{node}</ToastProvider>
    </SafeAreaProvider>,
  );
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  });
};

function room(): DesignScene {
  const s = createBlankScene({
    name: 'Our bedroom',
    roomType: 'bedroom',
    width: measurement(3_600, 'tape'),
    depth: measurement(4_200, 'tape'),
    ceilingHeight: measurement(2_900, 'tape'),
  });
  s.room.openings = [
    {
      id: 'door-1',
      kind: 'door',
      wall: 'south',
      offset_mm: 2_300,
      width: measurement(900, 'tape'),
      height_mm: 2_100,
      sill_mm: 0,
      swing: 'in_right',
    },
    {
      id: 'window-1',
      kind: 'window',
      wall: 'north',
      offset_mm: 1_000,
      width: measurement(1_500, 'tape'),
      height_mm: 1_200,
      sill_mm: 900,
      swing: null,
    },
  ];
  return s;
}

function project(scene: DesignScene | null, version = scene ? 1 : 0): DesignProject {
  return {
    id: ID,
    title: 'Our bedroom',
    room_type: 'bedroom',
    visibility: 'private',
    version,
    scene,
    validation: scene ? validateScene(scene) : null,
    attribution: {
      idea_id: IDEA,
      professional_name: 'Meera Shah',
      professional_slug: 'meera-shah',
      line: 'Inspired by a project by Meera Shah on Tatva. This design is yours; Meera Shah did not make it.',
    },
    created_at: '2026-10-30T08:00:00.000Z',
    updated_at: '2026-10-30T08:00:00.000Z',
  };
}

beforeEach(() => {
  mockRequest.mockReset();
  mockPush.mockReset();
  mockReplace.mockReset();
  resetDesignStatus();
});

describe('Adapt to my room on an idea', () => {
  it('shows only while the switch is on, and never to the idea maker', async () => {
    // EC-003: the switch comes from GET /app/features (`design_canvas`).
    mockRequest.mockResolvedValue({ flags: { design_canvas: { state: 'off', missing: [] } } });
    const off = wrap(<AdaptToRoom ideaId={IDEA} own={false} />);
    await flush();
    expect(screen.queryByText('Adapt to my room')).toBeNull();
    off.unmount();

    resetDesignStatus();
    mockRequest.mockResolvedValue({ flags: { design_canvas: { state: 'on', missing: [] } } });
    const own = wrap(<AdaptToRoom ideaId={IDEA} own />);
    await flush();
    expect(screen.queryByText('Adapt to my room')).toBeNull();
    own.unmount();

    wrap(<AdaptToRoom ideaId={IDEA} own={false} />);
    await flush();
    fireEvent.press(screen.getByText('Adapt to my room'));
    expect(mockPush).toHaveBeenCalledWith(`/design/new?idea=${IDEA}`);
  });
});

describe('new room design', () => {
  it('creates a project from the idea with an idempotency key', async () => {
    mockRequest.mockResolvedValue(project(null));
    wrap(<NewDesignProject ideaId={IDEA} />);
    fireEvent.changeText(screen.getByTestId('design-title'), 'Our bedroom');
    fireEvent.press(screen.getByText('Create'));
    await flush();
    const [path, opts] = mockRequest.mock.calls[0]!;
    expect(path).toBe('/design/projects');
    expect(opts).toMatchObject({
      method: 'POST',
      body: { title: 'Our bedroom', room_type: 'bedroom', source_idea_id: IDEA },
    });
    expect(opts?.idempotencyKey).toEqual(expect.any(String));
    expect(mockReplace).toHaveBeenCalledWith(`/design/${ID}`);
  });
});

describe('room project', () => {
  it('saves an estimated room with that state, then adapts and uses a layout', async () => {
    let current = project(null);
    mockRequest.mockImplementation((path, opts) => {
      if (path === `/design/projects/${ID}` && !opts?.method) return Promise.resolve(current);
      if (path === `/design/projects/${ID}/scene`) {
        const body = opts!.body as { base_version: number; scene: DesignScene };
        current = project(body.scene, body.base_version + 1);
        return Promise.resolve(current);
      }
      if (path === `/design/projects/${ID}/adapt`) {
        return Promise.resolve({
          method: 'rule_based_layout_v1',
          dna: null,
          candidates: adaptRoom(current.scene!),
        });
      }
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    wrap(<DesignProjectScreen id={ID} />);
    await flush();
    expect(screen.getByTestId('attribution').props.children).toContain('did not make it');
    expect(screen.getByTestId('room-form')).toBeTruthy();

    fireEvent.press(screen.getByText('I am estimating (from a photo or memory)'));
    expect(screen.getByText(/^Estimated: /)).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('room-width'), '12 ft');
    fireEvent.changeText(screen.getByTestId('room-depth'), '420 cm');
    fireEvent.changeText(screen.getByTestId('room-height'), '2900');
    fireEvent.changeText(screen.getByTestId('door-offset'), '2300');
    fireEvent.changeText(screen.getByTestId('door-width'), '900');
    fireEvent.changeText(screen.getByTestId('window-offset'), '1000');
    fireEvent.changeText(screen.getByTestId('window-width'), '1500');
    fireEvent.changeText(screen.getByTestId('window-sill'), '900');
    fireEvent.press(screen.getByText('Save room'));
    await flush();
    const saved = mockRequest.mock.calls.find(([p]) => p.endsWith('/scene'))![1]!.body as {
      base_version: number;
      scene: DesignScene;
    };
    expect(saved.base_version).toBe(0);
    expect(saved.scene.room.width).toMatchObject({
      value_mm: 3_658,
      state: 'estimated',
      source: 'photo_estimate',
    });
    expect(saved.scene.room.depth.value_mm).toBe(4_200);
    expect(screen.getByText('Concept only')).toBeTruthy();

    fireEvent.press(screen.getByText('Adapt to my room'));
    await flush();
    expect(screen.getByTestId('candidates')).toBeTruthy();
    fireEvent.press(screen.getAllByText('Use this layout')[0]!);
    await flush();
    const picked = mockRequest.mock.calls.filter(([p]) => p.endsWith('/scene')).at(-1)![1]!
      .body as {
      base_version: number;
      scene: DesignScene;
    };
    expect(picked.base_version).toBe(1);
    expect(picked.scene.objects.map((o) => o.category)).toEqual(
      expect.arrayContaining(['bed', 'wardrobe']),
    );
    expect(mockPush).toHaveBeenCalledWith(`/design/${ID}/edit`);
  });

  it('sends a room it cannot lay out to the editor, and does not call it ready while empty', async () => {
    const scene = createBlankScene({
      name: 'Study',
      roomType: 'study',
      width: measurement(3_048, 'tape', { onSite: true }),
      depth: measurement(3_600, 'tape', { onSite: true }),
      ceilingHeight: measurement(2_900, 'tape', { onSite: true }),
    });
    mockRequest.mockResolvedValue(project(scene));
    wrap(<DesignProjectScreen id={ID} />);
    await flush();
    expect(screen.queryByText('Adapt to my room')).toBeNull();
    expect(screen.queryByText('Ready for a professional review')).toBeNull();
    expect(screen.getByTestId('plan-view')).toBeTruthy();
    fireEvent.press(screen.getByText('Open the editor'));
    expect(mockPush).toHaveBeenCalledWith(`/design/${ID}/edit`);
  });

  it('deletes the room only after the question, then goes back; a failure stays on the page', async () => {
    const scene = createBlankScene({
      name: 'Study',
      roomType: 'study',
      width: measurement(3_048, 'tape', { onSite: true }),
      depth: measurement(3_600, 'tape', { onSite: true }),
      ceilingHeight: measurement(2_900, 'tape', { onSite: true }),
    });
    let fail = true;
    const deletes = () => mockRequest.mock.calls.filter(([, o]) => o?.method === 'DELETE');
    mockRequest.mockImplementation((_path, o) =>
      o?.method === 'DELETE' && fail
        ? Promise.reject(new Error('down'))
        : Promise.resolve(o?.method === 'DELETE' ? undefined : project(scene)),
    );
    wrap(<DesignProjectScreen id={ID} />);
    await flush();
    fireEvent.press(screen.getByTestId('design-delete'));
    expect(deletes()).toHaveLength(0);
    fireEvent.press(screen.getByText('Delete'));
    await flush();
    expect(screen.getByText('It was not deleted. Try again.')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    fail = false;
    fireEvent.press(screen.getByText('Delete'));
    await flush();
    expect(deletes().at(-1)![0]).toBe(`/design/projects/${ID}`);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('opens a photo redesign where its pictures are, not on an empty room form', async () => {
    mockRequest.mockImplementation((path) =>
      path === `/design/projects/${ID}`
        ? Promise.resolve(project(null))
        : path === `/workspace/projects/${ID}`
          ? Promise.resolve({ id: ID })
          : Promise.reject(new Error(`unexpected ${path}`)),
    );
    wrap(<DesignProjectScreen id={ID} />);
    await flush();
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/ai/workspace/[projectId]',
      params: { projectId: ID },
    });
    expect(screen.queryByTestId('room-width')).toBeNull();
  });

  it('sends the on-site confirmation with a tape room (D-TB-03)', async () => {
    mockRequest.mockImplementation((path, opts) => {
      if (path === `/design/projects/${ID}` && !opts?.method) return Promise.resolve(project(null));
      if (path === `/design/projects/${ID}/scene`) {
        const body = opts!.body as { base_version: number; scene: DesignScene };
        return Promise.resolve(project(body.scene, body.base_version + 1));
      }
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    wrap(<DesignProjectScreen id={ID} />);
    await flush();
    fireEvent.press(screen.getByText('I measured the room with a tape or laser'));
    expect(screen.getByText(/^Measured on site: /)).toBeTruthy();
    for (const [id, value] of [
      ['room-width', '3600'],
      ['room-depth', '4200'],
      ['room-height', '2900'],
      ['door-offset', '2300'],
      ['door-width', '900'],
      ['window-offset', '1000'],
      ['window-width', '1500'],
      ['window-sill', '900'],
    ] as const) {
      fireEvent.changeText(screen.getByTestId(id), value);
    }
    fireEvent.press(screen.getByText('Save room'));
    await flush();
    const saved = mockRequest.mock.calls.find(([p]) => p.endsWith('/scene'))![1]!.body as {
      scene: DesignScene;
    };
    expect(saved.scene.room.width).toMatchObject({
      source: 'tape',
      state: 'site_verified',
      on_site_confirmed: true,
    });
    expect(saved.scene.room.openings[0]!.width.on_site_confirmed).toBe(true);
  });

  it('refuses an unreadable size without saving', async () => {
    mockRequest.mockImplementation((path) =>
      path === `/design/projects/${ID}`
        ? Promise.resolve(project(null))
        : Promise.reject(new Error(`unexpected ${path}`)),
    );
    wrap(<DesignProjectScreen id={ID} />);
    await flush();
    fireEvent.changeText(screen.getByTestId('room-width'), 'about twelve');
    fireEvent.press(screen.getByText('Save room'));
    await flush();
    expect(
      screen.getAllByText('Enter a length like 3600, 360 cm or 11 ft 10 in').length,
    ).toBeGreaterThan(0);
    expect(mockRequest.mock.calls.some(([p]) => p.endsWith('/scene'))).toBe(false);
    // Said beside Save too, and each size leaves the note once it is changed.
    expect(
      screen.getByText(/^Not saved\. Check these sizes: width, depth, ceiling height/),
    ).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('room-width'), '3600');
    expect(screen.getByText(/^Not saved\. Check these sizes: depth, ceiling height/)).toBeTruthy();
  });
});

describe('editor', () => {
  const laidOut = () => adaptRoom(room())[0]!.scene;

  it('selects, resizes in feet, revalidates, undoes and saves with the base version', async () => {
    const scene = laidOut();
    mockRequest.mockImplementation((_path, opts) => {
      const body = opts!.body as { base_version: number; scene: DesignScene };
      return Promise.resolve(project(body.scene, body.base_version + 1));
    });
    wrap(<DesignEditor project={project(scene, 3)} onSaved={() => undefined} />);
    expect(
      screen.getByText('No clashes or clearance problems found by the supported checks.'),
    ).toBeTruthy();

    const bed = scene.objects.find((o) => o.category === 'bed')!;
    // The first chip is in the room list; the library list below repeats labels.
    fireEvent.press(screen.getAllByText(bed.label)[0]!);
    expect(screen.getByTestId('inspector')).toBeTruthy();
    expect(screen.getByText('Demo size. Edit it to match the piece you buy.')).toBeTruthy();

    // A bed 12 ft wide cannot fit: the same engine flags it before any save.
    fireEvent.changeText(screen.getByTestId('size-width'), '12 ft');
    fireEvent(screen.getByTestId('size-width'), 'submitEditing');
    expect(screen.getAllByText(/goes through a wall|overlap/).length).toBeGreaterThan(0);

    fireEvent.press(screen.getByText('Undo'));
    expect(
      screen.getByText('No clashes or clearance problems found by the supported checks.'),
    ).toBeTruthy();
    fireEvent.press(screen.getByText('Redo'));
    fireEvent.press(screen.getByText('Undo'));

    fireEvent.changeText(screen.getByTestId('typed-edit'), 'darker wood');
    fireEvent.press(screen.getByText('Apply'));
    fireEvent.press(screen.getByText('Save'));
    await flush();
    const [path, opts] = mockRequest.mock.calls[0]!;
    expect(path).toBe(`/design/projects/${ID}/scene`);
    const body = opts!.body as { base_version: number; scene: DesignScene };
    expect(body.base_version).toBe(3);
    expect(body.scene.objects.find((o) => o.id === bed.id)?.material_id).not.toBe(bed.material_id);
    expect(body.scene.objects.find((o) => o.id === bed.id)?.width_mm).toBe(bed.width_mm);
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('explains a version conflict', async () => {
    const scene = laidOut();
    mockRequest.mockRejectedValue(
      new ApiError('DESIGN_VERSION_CONFLICT', 409, 'req', { current_version: 9 }),
    );
    wrap(<DesignEditor project={project(scene, 3)} onSaved={() => undefined} />);
    fireEvent.press(screen.getByText('Cove light'));
    fireEvent.press(screen.getByText('Save'));
    await flush();
    expect(
      screen.getByText('This design changed on another device. Reload to see the latest version.'),
    ).toBeTruthy();
  });
});

describe('shared view', () => {
  it('shows the plan and checks without the owner', async () => {
    const scene = adaptRoom(room())[0]!.scene;
    mockRequest.mockResolvedValue({
      title: 'Our bedroom',
      room_type: 'bedroom',
      scene,
      validation: validateScene(scene),
      attribution: null,
      updated_at: '2026-10-30T08:00:00.000Z',
    });
    wrap(<SharedDesignScreen token={'a'.repeat(43)} />);
    await flush();
    expect(mockRequest.mock.calls[0]![0]).toBe(`/design/shared/${'a'.repeat(43)}`);
    expect(
      screen.getByText('View only. Sizes and checks are as the owner saved them.'),
    ).toBeTruthy();
    expect(screen.getByTestId('plan-view')).toBeTruthy();
  });
});

/** The ink-filled buttons on screen: Atelier Refined allows one. */
const filled = () =>
  screen
    .getAllByRole('button')
    .filter(
      (n) =>
        StyleSheet.flatten(n.props.style as StyleProp<ViewStyle>)?.backgroundColor ===
        color.actionPrimary,
    )
    .map((n) => n.props.accessibilityLabel as string);

describe('U2: Room designs in Atelier Refined', () => {
  it('offline, the list and a design say why instead of guessing', async () => {
    mockRequest.mockRejectedValue(new NetworkError('r', false));
    const list = wrap(<DesignProjectsScreen />);
    await flush();
    expect(screen.getByText("You're offline. Connect to see your room designs.")).toBeTruthy();
    expect(screen.getByText('Try again')).toBeTruthy();
    list.unmount();

    wrap(<DesignProjectScreen id={ID} />);
    await flush();
    expect(screen.getByText("You're offline. Connect to see this design.")).toBeTruthy();
    expect(screen.queryByText('It may have been deleted.')).toBeNull();
  });

  it('a furnished room has one filled button, also while its size is edited and after adapting', async () => {
    const scene = adaptRoom(room())[0]!.scene;
    mockRequest.mockImplementation((path) => {
      if (path === '/app/features')
        return Promise.resolve({ flags: { room_visualise: { state: 'on', missing: [] } } });
      if (path === `/design/projects/${ID}/adapt`)
        return Promise.resolve({
          method: 'rule_based_layout_v1',
          dna: null,
          candidates: adaptRoom(room()),
        });
      if (path === `/design/projects/${ID}`) return Promise.resolve(project(scene, 2));
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    wrap(<DesignProjectScreen id={ID} />);
    await flush();
    expect(screen.getByTestId('design-real')).toBeTruthy();
    expect(filled()).toHaveLength(1);

    fireEvent.press(screen.getByText('Adapt to my room'));
    await flush();
    expect(screen.getByTestId('candidates')).toBeTruthy();
    expect(filled()).toHaveLength(1);

    fireEvent.press(screen.getByText('Edit room'));
    await flush();
    expect(filled()).toEqual(['Save room']);
  });
});

describe('U2: every other room design screen says when it is offline', () => {
  const offline = () => mockRequest.mockRejectedValue(new NetworkError('r', false));

  it('a shared link and the real-life page', async () => {
    offline();
    const shared = wrap(<SharedDesignScreen token={'a'.repeat(43)} />);
    await flush();
    expect(screen.getByText("You're offline. Connect to see this design.")).toBeTruthy();
    shared.unmount();

    wrap(<RoomRealScreen id={ID} />);
    await flush();
    expect(screen.getByText("You're offline. Connect to see this design.")).toBeTruthy();
    expect(screen.getByText('Try again')).toBeTruthy();
  });

  it('the editor that cannot load', async () => {
    offline();
    wrap(<DesignEditorRoute id={ID} />);
    await flush();
    expect(screen.getByText("You're offline. Connect to see this design.")).toBeTruthy();
  });

  it('creating a room design', async () => {
    offline();
    wrap(<NewDesignProject />);
    fireEvent.changeText(screen.getByTestId('design-title'), 'Our bedroom');
    fireEvent.press(screen.getByText('Create'));
    await flush();
    expect(screen.getByText("You're offline. Connect to create it.")).toBeTruthy();
  });

  it('saving in the editor, and asking for bench sizes', async () => {
    offline();
    const editor = wrap(
      <DesignEditor project={project(adaptRoom(room())[0]!.scene, 3)} onSaved={() => undefined} />,
    );
    fireEvent.press(screen.getByText('Cove light'));
    fireEvent.press(screen.getByText('Save'));
    await flush();
    expect(screen.getByText("You're offline. Connect to save your changes.")).toBeTruthy();
    editor.unmount();

    wrap(<BenchSizer projectId={ID} dirty={false} onPlace={() => undefined} />);
    fireEvent.press(screen.getByText('Show bench sizes'));
    await flush();
    expect(screen.getByText("You're offline. Connect to get bench sizes.")).toBeTruthy();
  });
});

describe('U2: the room page says why when offline', () => {
  it('a failed adapt, share or delete', async () => {
    const scene = createBlankScene({
      name: 'Our bedroom',
      roomType: 'bedroom',
      width: measurement(3_600, 'tape'),
      depth: measurement(4_200, 'tape'),
      ceilingHeight: measurement(2_900, 'tape'),
    });
    mockRequest.mockImplementation((path, o) =>
      path === `/design/projects/${ID}` && !o?.method
        ? Promise.resolve(project(scene))
        : Promise.reject(new NetworkError('r', false)),
    );
    wrap(<DesignProjectScreen id={ID} />);
    await flush();
    fireEvent.press(screen.getByText('Adapt to my room'));
    await flush();
    expect(screen.getByText("You're offline. Connect to lay out the room.")).toBeTruthy();
    fireEvent.press(screen.getByText('Share a view-only link'));
    await flush();
    expect(screen.getByText("You're offline. Connect to change sharing.")).toBeTruthy();
    fireEvent.press(screen.getByTestId('design-delete'));
    fireEvent.press(screen.getByText('Delete'));
    await flush();
    expect(screen.getByText("You're offline. Connect to delete it.")).toBeTruthy();
  });
});

describe('U2: one filled button on the real-life page', () => {
  it('leaves the ink to the picture, not to Send', async () => {
    const scene = adaptRoom(room())[0]!.scene;
    mockRequest.mockImplementation((path) => {
      if (path === `/design/projects/${ID}`) return Promise.resolve(project(scene, 2));
      if (path === `/design/projects/${ID}/visuals`) return Promise.resolve({ items: [], left: 3 });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    wrap(<RoomRealScreen id={ID} />);
    await flush();
    fireEvent.changeText(screen.getByTestId('real-ask'), 'darker wood');
    expect(screen.getByTestId('real-send')).toBeTruthy();
    expect(filled()).toHaveLength(1);
    expect(filled()).not.toContain('Send');
  });
});
