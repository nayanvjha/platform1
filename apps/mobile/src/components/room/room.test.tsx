import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import {
  BEDROOM_LOOKS,
  LOOK_PICTURE_LABEL,
  ROOM_DESIGN_LINE,
  ROOM_FURNISH_LINE,
  ROOM_PICTURE_LABEL,
  type AppFeatures,
  type FeatureFlagId,
} from '@tatva/contracts';
import { bedroom } from '@tatva/core';
import { router } from 'expo-router';
import type * as ReactModule from 'react';
import type * as ApiModule from '@/lib/api';
import RoomRoute from '@/app/room';
import { roomFaces, roomShapes } from '@/lib/bedroom-3d';
import { roomHref } from '@/lib/bedroom';
import { refreshFeatures, resetFeatures } from '@/lib/features';
import { setCacheScope, wipeCache } from '@/lib/offline-cache';
import { startChoices } from '@/lib/start-choices';
import { emitConnection, show } from '@/lib/testing/fixtures';
import { CONSENT } from '../ai/copy';
import { KEEP, LIVE, LOOK, NEXT, PICTURE, ROOM, SHUT, THREE_D } from './copy';
import { KeptRooms } from './KeptRooms';
// Three steps on one example room and its 3D shapes, as Tatva's server answered them.
import DESIGNS from '../../../../../packages/core/testing/room-designs.json';
import fixture from '../../../../../packages/core/testing/bedroom-steps.json';
// A look on that same room, before and after the yes.
import looked from '../../../../../packages/core/testing/bedroom-look.json';

type Opts = {
  method?: string;
  body?: { job?: { do: string; words?: string }; revision?: unknown };
};
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: {
      // Every answer is read through the page's own schema, as the real client does.
      request: async (path: string, o?: Opts & { schema?: { parse: (v: unknown) => unknown } }) => {
        const r = await mockRequest(path, o);
        return o?.schema ? o.schema.parse(r) : r;
      },
    },
  };
});
const { ApiError, NetworkError } = jest.requireActual<typeof ApiModule>('@/lib/api');
const mockAuth = { state: { kind: 'signed_in' } };
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth }));
let mockParams: { id?: string } = {};
jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof ReactModule>('react');
  const listeners = new Set<() => void>();
  return {
    router: {
      push: jest.fn(),
      replace: jest.fn(),
      back: jest.fn(),
      canGoBack: () => true,
      setParams: jest.fn((p: { id?: string }) => {
        mockParams = p;
        listeners.forEach((l) => l());
      }),
    },
    useLocalSearchParams: () => {
      const [, again] = React.useReducer((n: number) => n + 1, 0);
      React.useEffect(() => {
        listeners.add(again);
        return () => void listeners.delete(again);
      }, []);
      return mockParams;
    },
  };
});
jest.mock('expo-file-system', () => {
  const files = new Map<string, string>();
  class File {
    name: string;
    constructor(_dir: unknown, name: string) {
      this.name = name;
    }
    get exists() {
      return files.has(this.name);
    }
    create() {
      files.set(this.name, '');
    }
    write(t: string) {
      files.set(this.name, t);
    }
    text() {
      return Promise.resolve(files.get(this.name) ?? '');
    }
    delete() {
      files.delete(this.name);
    }
  }
  class Directory {
    list() {
      return [...files.keys()].map((n) => new File(null, n));
    }
  }
  return { File, Directory, Paths: { cache: '', document: '' } };
});

const PROJECT = '00000000-0000-4000-8000-0000000e1001';
const ID = fixture.start.project.id;
const saved = (revision: number) => ({
  project_id: PROJECT,
  plan_id: '00000000-0000-4000-8000-0000000e1002',
  revision,
  saved_at: '2026-12-27T00:00:00.000Z',
});
type Routes = Record<string, (o?: Opts) => Promise<unknown>>;
let puts = 0;
async function serve(over: Routes = {}, on: FeatureFlagId[] = ['lab_room_page', 'lab_room_save']) {
  const flags: AppFeatures = {
    flags: Object.fromEntries(on.map((f) => [f, { state: 'on', missing: [] }])),
  };
  mockRequest.mockImplementation((path, o) => {
    const key = `${o?.method ?? 'GET'} ${path}`;
    if (over[key]) return over[key](o);
    if (path === '/app/features') return Promise.resolve(flags);
    if (key === 'POST /room/drawing') return Promise.resolve({ drawing: fixture.drawing });
    if (key === `PUT /home-rooms/${ID}`) return Promise.resolve(saved(++puts));
    if (key === 'POST /room/step') {
      const job = o!.body!.job!.do;
      return Promise.resolve(
        job === 'start' || job === 'drop'
          ? fixture.start
          : job === 'accept'
            ? fixture.accepted
            : fixture.change,
      );
    }
    return Promise.reject(new Error(`not served: ${key}`));
  });
  await act(() => refreshFeatures());
}
const sent = (key: string) =>
  mockRequest.mock.calls.filter(([p, o]) => `${o?.method ?? 'GET'} ${p}` === key).map(([, o]) => o);
const start = async () => {
  show(<RoomRoute />);
  fireEvent.changeText(await screen.findByTestId('room-width-ft'), '12');
  fireEvent.changeText(screen.getByTestId('room-length-ft'), '14');
  fireEvent.press(screen.getByTestId('room-make'));
  await screen.findByTestId('room-total');
};

beforeEach(() => {
  jest.clearAllMocks();
  resetFeatures();
  wipeCache();
  setCacheScope('member-1');
  mockAuth.state = { kind: 'signed_in' };
  mockParams = {};
  puts = 0;
  act(() => emitConnection(true, true));
});

describe('a bedroom on the phone', () => {
  it('is not there while the switch is off', async () => {
    await serve({}, []);
    show(<RoomRoute />);
    expect(screen.queryByText(ROOM.startTitle)).toBeNull();
    expect(startChoices({}).map((c) => c.id)).not.toContain('bedroom');
  });

  it('starts from two sizes, and says beside the field what is wrong with one', async () => {
    await serve();
    show(<RoomRoute />);
    fireEvent.changeText(await screen.findByTestId('room-width-ft'), '3');
    fireEvent.press(screen.getByTestId('room-make'));
    expect(screen.getByText('This works for walls from 7 to 24 feet')).toBeTruthy();
    expect(sent('POST /room/step')).toHaveLength(0);
    fireEvent.changeText(screen.getByTestId('room-width-ft'), '12');
    // Too many inches are said at once, and the feet are not blamed for them.
    fireEvent.changeText(screen.getByTestId('room-width-in'), '65');
    expect(screen.getAllByText('Use inches below 12, for example 6')).toHaveLength(1);
    expect(screen.queryByText('This works for walls from 7 to 24 feet')).toBeNull();
    fireEvent.changeText(screen.getByTestId('room-width-in'), '');
    fireEvent.changeText(screen.getByTestId('room-length-ft'), '14');
    fireEvent.press(screen.getByTestId('room-make'));
    await screen.findByTestId('room-total');
    expect(sent('POST /room/step')[0]!.body!.job!.words).toMatch(
      /^My bedroom is 3658 mm by 4267 mm\./,
    );
    expect(screen.getByText(/Example rates, not a quotation/)).toBeTruthy();
    expect(screen.getByText(/Tatva assumed where the door and window are/)).toBeTruthy();
  });

  it('puts the door and the window on the walls that were picked, never in one place', async () => {
    await serve();
    show(<RoomRoute />);
    await screen.findByText(ROOM.whereNoSize);
    fireEvent.changeText(screen.getByTestId('room-width-ft'), '7');
    fireEvent.changeText(screen.getByTestId('room-length-ft'), '14');
    const pick = (kind: 'door' | 'window', side: keyof typeof ROOM.wall) =>
      fireEvent.press(screen.getByLabelText(`${ROOM[kind]}: ${ROOM.wall[side]}`));
    pick('door', 'top');
    pick('window', 'top');
    fireEvent.press(screen.getByTestId('room-make'));
    expect(screen.getByText(/in the same place on the top wall/)).toBeTruthy();
    expect(sent('POST /room/step')).toHaveLength(0);
    pick('window', 'left');
    fireEvent.press(screen.getByTestId('room-make'));
    await screen.findByTestId('room-total');
    expect(sent('POST /room/step')[0]!.body!.job!.words).toMatch(
      /The door on the top wall is 1084 mm from the left corner\. The window on the left wall is 1384 mm from the top corner\.$/,
    );
  });

  it('says who answered, and asks once before Tatva AI reads what a person writes', async () => {
    const live = (says: string) => () =>
      Promise.resolve({ ...fixture.start, reply: { ...fixture.start.reply, live: says } });
    await serve({
      'POST /room/step': live('consent'),
      'GET /ai/status': () => Promise.reject(new NetworkError('r', false)),
    });
    await start();
    fireEvent.press(screen.getByText(LIVE.let));
    expect(screen.getByText(LIVE.sent)).toBeTruthy();
    fireEvent.press(screen.getByTestId('room-live-agree'));
    expect(await screen.findByText(CONSENT.failed)).toBeTruthy();
    fireEvent.press(screen.getByText(CONSENT.notNow));
    expect(screen.queryByText(LIVE.sent)).toBeNull();
    await serve({ 'POST /room/step': live('limit') });
    fireEvent.changeText(screen.getByTestId('room-ask'), 'A wider wardrobe');
    fireEvent.press(screen.getByText(ROOM.askButton));
    expect(await screen.findByText(LIVE.limit)).toBeTruthy();
  });

  it('makes a picture only on a press, and names what is only for the look', async () => {
    const none = { state: 'none', file_id: null, note: '', added: [], left: 1, full: false, designs: [] }; // prettier-ignore
    const note = 'For the look only. Not in your plan and not in the price:';
    const file_id = '00000000-0000-4000-8000-00000000f11e';
    const picture = jest
      .fn<Promise<unknown>, []>()
      .mockResolvedValueOnce(none)
      .mockResolvedValue({ ...none, state: 'ready', file_id, note, added: ['curtains', 'a rug'] });
    await serve({ 'POST /room/picture': () => picture() }, ['lab_room_page', 'lab_room_picture']);
    await start();
    expect(picture).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText(ROOM.picture));
    expect(await screen.findByText(PICTURE.left(1))).toBeTruthy();
    fireEvent.press(screen.getByTestId('room-picture-make'));
    expect(await screen.findByTestId('room-picture-added')).toHaveTextContent(
      `${note} curtains, a rug.`,
    );
    expect(screen.getByText(ROOM_PICTURE_LABEL)).toBeTruthy();
    expect(sent('POST /room/picture').map((o) => (o!.body as { make?: boolean }).make)).toEqual([
      false,
      true,
    ]);
  });

  it('shows three designs with their reasons, and asks again in the person’s words', async () => {
    const designs = jest.fn<Promise<unknown>, []>().mockResolvedValue(DESIGNS);
    await serve({ 'POST /room/designs': () => designs() }, ['lab_room_page', 'lab_room_designs']);
    await start();
    expect(designs).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText(ROOM.look));
    expect(await screen.findByText('Example three')).toBeTruthy();
    expect(screen.getByText('Walls: moss')).toBeTruthy();
    expect(screen.getByText(ROOM_DESIGN_LINE)).toBeTruthy();
    expect(screen.getByLabelText('Drawing of your room as “Example one”')).toBeTruthy();
    fireEvent.press(screen.getByTestId('room-why-0'));
    expect(screen.getByText('Moss walls. An example reason.')).toBeTruthy();
    fireEvent.press(screen.getByText('Deep and quiet'));
    await waitFor(() => expect(designs).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByTestId('room-designs-others')).not.toBeDisabled());
    fireEvent.press(screen.getByTestId('room-designs-others'));
    await waitFor(() => expect(designs).toHaveBeenCalledTimes(3));
    expect(
      sent('POST /room/designs').map((o) => {
        const b = o!.body as { words: string; round: number };
        return [b.words, b.round];
      }),
    ).toEqual([['', 0], ['Deep and quiet', 0], ['Deep and quiet', 1]]); // prettier-ignore
  });

  it('asks for furniture and ceiling too only where that is on, and says who has to confirm them', async () => {
    const full = {
      ...DESIGNS,
      designs: DESIGNS.designs.map((d) => ({
        ...d,
        pieces: [{ what: 'a made-up table', size_mm: { width: 1200, depth: 600, height: 740 }, why: ['room for the knees'] }], // prettier-ignore
        surfaces: [{ where: 'Ceiling', what: 'made-up beams' }],
      })),
    };
    // A design kept from an earlier look at this room is shown without an ask.
    const furnished = () =>
      (sent('POST /room/designs').at(-1)!.body as { furnish?: boolean }).furnish;
    await serve({ 'POST /room/designs': () => Promise.resolve(furnished() ? full : DESIGNS) }, ['lab_room_page', 'lab_room_designs', 'lab_room_furnish']); // prettier-ignore
    await start();
    fireEvent.press(screen.getByText(ROOM.look));
    expect(await screen.findByText(ROOM_DESIGN_LINE)).toBeTruthy();
    fireEvent.press(screen.getByText('Furniture and ceiling too'));
    expect(await screen.findByText(ROOM_FURNISH_LINE)).toBeTruthy();
    expect(furnished()).toBe(true);
    fireEvent.press(screen.getByTestId('room-pieces-0'));
    expect(screen.getByText('A made-up table. Room for the knees.')).toBeTruthy();
    fireEvent.press(screen.getByTestId('room-surfaces-0'));
    expect(screen.getByText('Made-up beams.')).toBeTruthy();
  });

  it('makes a picture of the design that was pressed, and stops when none are left', async () => {
    const none = { state: 'none', file_id: null, note: '', added: [], left: 1, full: false, designs: [] }; // prettier-ignore
    const made = { title: 'Example two', state: 'ready', file_id: '00000000-0000-4000-8000-00000000f11e', note: 'For the look only:', added: ['curtains'] }; // prettier-ignore
    const picture = jest
      .fn<Promise<unknown>, []>()
      .mockResolvedValueOnce(none)
      .mockResolvedValue({ ...none, left: 0, designs: [made] });
    await serve(
      { 'POST /room/designs': () => Promise.resolve(DESIGNS), 'POST /room/picture': () => picture() },
      ['lab_room_page', 'lab_room_designs', 'lab_room_picture'],
    ); // prettier-ignore
    await start();
    expect(screen.queryByText(ROOM.picture)).toBeNull();
    fireEvent.press(screen.getByText(ROOM.look));
    fireEvent.press(await screen.findByTestId('room-picture-1'));
    expect(await screen.findByText(ROOM_PICTURE_LABEL)).toBeTruthy();
    expect(screen.getByText('For the look only: curtains.')).toBeTruthy();
    expect(sent('POST /room/picture')[1]!.body).toMatchObject({
      make: true,
      design: { pick: 1, title: 'Example two', round: 0 },
    });
    expect(screen.getByText(/You have had all your pictures/)).toBeTruthy();
    expect(screen.getByTestId('room-picture-0')).toBeDisabled();
  });

  it('has ideas written only on a press, and makes a picture of one', async () => {
    const none = { state: 'none', file_id: null, note: '', added: [], left: 1, full: false, designs: [] }; // prettier-ignore
    const id = '00000000-0000-4000-8000-0000000000dd';
    const idea = { pick: 2, title: 'Two readers', leads: 'a very large quilt', why: ['it is calm'], colours: ['pale pink'], things: [], care: [] }; // prettier-ignore
    const write = jest
      .fn<Promise<unknown>, []>()
      .mockResolvedValueOnce({ state: 'limit', id: null, ideas: [] })
      .mockResolvedValue({ state: 'ready', id, ideas: [idea] });
    await serve(
      { 'POST /room/designs': () => Promise.resolve(DESIGNS), 'POST /room/picture': () => Promise.resolve(none), 'POST /room/ideas': () => write() },
      ['lab_room_page', 'lab_room_designs', 'lab_room_picture', 'lab_room_ideas'],
    ); // prettier-ignore
    await start();
    fireEvent.press(screen.getByText(ROOM.look));
    fireEvent.press(await screen.findByText(bedroom.IDEAS.choose));
    expect(write).not.toHaveBeenCalled();
    fireEvent.press(screen.getByTestId('room-designs-show'));
    expect(await screen.findByText(bedroom.IDEAS.limit)).toBeTruthy();
    fireEvent.press(screen.getByText(bedroom.DESIGNS.again));
    expect(await screen.findByText('Two readers')).toBeTruthy();
    expect(screen.queryByText('Example two')).toBeNull();
    fireEvent.press(screen.getByTestId('room-idea-picture-2'));
    await waitFor(() =>
      expect(sent('POST /room/picture').at(-1)!.body).toMatchObject({
        make: true,
        design: { ideas: id, pick: 2, title: 'Two readers' },
      }),
    );
  });

  it('offers no picture to a person who is not signed in', async () => {
    mockAuth.state = { kind: 'guest' };
    await serve({}, ['lab_room_page', 'lab_room_picture']);
    await start();
    expect(screen.queryByText(ROOM.picture)).toBeNull();
  });

  it('shows a change first, sends the room back whole, and changes only on a yes', async () => {
    await serve();
    await start();
    const before = screen.getByTestId('room-total').props.children as string;
    fireEvent.changeText(screen.getByTestId('room-ask'), 'make the wardrobe narrower');
    fireEvent.press(screen.getByLabelText(ROOM.askButton));
    await screen.findByTestId('room-accept');
    expect(screen.getByTestId('room-total').props.children).toBe(before);
    expect(sent('POST /room/step')[1]!.body).toMatchObject({ project: fixture.start.project });
    fireEvent.press(screen.getByTestId('room-accept'));
    await waitFor(() => expect(screen.queryByTestId('room-accept')).toBeNull());
    expect(screen.getByTestId('room-total').props.children).not.toBe(before);
    expect(screen.getByTestId('room-version-1')).toBeTruthy();
  });

  it('says nothing was changed when the answer does not come, and tries the same again', async () => {
    let up = false;
    await serve({
      'POST /room/step': (o) =>
        o!.body!.job!.do === 'start'
          ? Promise.resolve(fixture.start)
          : up
            ? Promise.resolve(fixture.change)
            : Promise.reject(new ApiError('SERVICE_UNAVAILABLE', 503, 'r')),
    });
    await start();
    fireEvent.press(screen.getByText('Change to sliding doors'));
    await screen.findByText(/Tatva could not work this out just now. Nothing was changed./);
    up = true;
    fireEvent.press(screen.getByText(ROOM.tryAgain));
    await screen.findByTestId('room-accept');
    expect(sent('POST /room/step')[2]!.body!.job!.words).toBe('Change to sliding doors');
  });

  it('stays on this phone and opens again without a connection', async () => {
    await serve();
    await start();
    expect(screen.getByText(KEEP.phone)).toBeTruthy();
    screen.unmount();
    show(<RoomRoute />);
    act(() => emitConnection(false, false));
    await screen.findByTestId('room-total');
    fireEvent.press(screen.getByText('Change to sliding doors'));
    expect(sent('POST /room/step')).toHaveLength(1);
  });

  it('a room made before signing in comes along, and does not stay for the next person', async () => {
    setCacheScope(null);
    mockAuth.state = { kind: 'signed_out' };
    await serve();
    await start();
    expect(screen.queryByTestId('room-keep')).toBeNull();
    fireEvent.press(screen.getByText(KEEP.signIn));
    expect(router.push).toHaveBeenCalledWith('/sign-in');
    screen.unmount();
    setCacheScope('member-1');
    mockAuth.state = { kind: 'signed_in' };
    show(<RoomRoute />);
    await screen.findByTestId('room-keep');
    screen.unmount();
    setCacheScope('member-2');
    show(<RoomRoute />);
    await screen.findByText(ROOM.startTitle);
  });

  it('keeps the room in a project, then sends every change there with the last revision', async () => {
    await serve();
    await start();
    fireEvent.press(screen.getByTestId('room-keep'));
    await screen.findByText(KEEP.says.saved);
    expect(router.setParams).toHaveBeenCalledWith({ id: ID });
    expect(sent(`GET /home-rooms/${ID}`)).toHaveLength(0);
    fireEvent.press(screen.getByText('Change to sliding doors'));
    await screen.findByTestId('room-accept');
    await waitFor(() => expect(sent(`PUT /home-rooms/${ID}`)).toHaveLength(2));
    expect(sent(`PUT /home-rooms/${ID}`).map((o) => o!.body!.revision)).toEqual([null, 1]);
    fireEvent.press(screen.getByText(KEEP.openProject));
    expect(router.push).toHaveBeenCalledWith(`/home-projects/${PROJECT}`);
  });

  it('sends a kept room or checks a quotation, each behind its switch and only once kept', async () => {
    await serve({}, ['lab_room_page', 'lab_room_save', 'lab_send_room', 'lab_quote_check']);
    await start();
    expect(screen.queryByText(NEXT.send)).toBeNull();
    fireEvent.press(screen.getByTestId('room-keep'));
    fireEvent.press(await screen.findByText(NEXT.send));
    expect(router.push).toHaveBeenLastCalledWith(`/room/send?id=${ID}`);
    fireEvent.press(screen.getByText(NEXT.quotation));
    expect(router.push).toHaveBeenLastCalledWith(`/room/quotation?id=${ID}`);
  });

  it('does not write over a change made on another device', async () => {
    let first = true;
    await serve({
      [`PUT /home-rooms/${ID}`]: () => {
        if (!first) return Promise.reject(new ApiError('DESIGN_VERSION_CONFLICT', 409, 'r'));
        first = false;
        return Promise.resolve(saved(1));
      },
      [`GET /home-rooms/${ID}`]: () =>
        Promise.resolve({ ...saved(5), project: fixture.accepted.project, plan_edited: false }),
    });
    await start();
    fireEvent.press(screen.getByTestId('room-keep'));
    await screen.findByText(KEEP.says.saved);
    fireEvent.press(screen.getByText('Change to sliding doors'));
    await screen.findByText(KEEP.says.elsewhere);
    fireEvent.press(screen.getByText(KEEP.openNewer));
    await screen.findByText(KEEP.says.saved);
    expect(screen.getByTestId('room-version-1')).toBeTruthy();
  });

  it('opens a kept room, and carries on with a change that had not reached the account', async () => {
    mockParams = { id: ID };
    let up = false;
    await serve({
      [`GET /home-rooms/${ID}`]: () =>
        Promise.resolve({ ...saved(3), project: fixture.start.project, plan_edited: true }),
      [`PUT /home-rooms/${ID}`]: () =>
        up ? Promise.resolve(saved(4)) : Promise.reject(new NetworkError('r', false)),
    });
    show(<RoomRoute />);
    await screen.findByText(KEEP.says.saved);
    expect(screen.getByText(/also changed in Plan Studio/)).toBeTruthy();
    fireEvent.press(screen.getByText('Change to sliding doors'));
    await screen.findByText(KEEP.says['not-saved']);
    screen.unmount();
    up = true;
    show(<RoomRoute />);
    await screen.findByText(KEEP.says.saved);
    expect(sent(`PUT /home-rooms/${ID}`).at(-1)!.body).toMatchObject({
      project: fixture.change.project,
      revision: 3,
    });
  });

  it('says why a room does not open, and what to do', async () => {
    mockParams = { id: ID };
    await serve({
      [`GET /home-rooms/${ID}`]: () => Promise.reject(new ApiError('NOT_FOUND', 404, 'r')),
    });
    show(<RoomRoute />);
    await screen.findByText(SHUT.gone.title);
    fireEvent.press(screen.getByText(KEEP.projects));
    expect(router.replace).toHaveBeenCalledWith('/projects');
  });

  it('draws the room in 3D, turns it with a button, and asks the server once', async () => {
    await serve();
    await start();
    fireEvent.press(screen.getByText(ROOM.threeD));
    await screen.findByTestId('room-3d');
    fireEvent.press(screen.getByText(THREE_D.left));
    expect(sent('POST /room/drawing')).toHaveLength(1);
    // Walking through it has a switch of its own.
    expect(screen.queryByText(THREE_D.stand)).toBeNull();
  });

  it('has no looks while their switch is off', async () => {
    await serve();
    await start();
    expect(screen.queryByText(ROOM.look)).toBeNull();
  });

  it('labels every picture, and puts a look on the room only on a yes', async () => {
    const asked = {
      reply: looked.reply,
      project: {
        ...fixture.start.project,
        proposal: looked.proposal,
        proposal_options: looked.proposal_options,
      },
    };
    const done = {
      reply: fixture.accepted.reply,
      project: {
        ...fixture.start.project,
        versions: [...fixture.start.project.versions, looked.version],
        current: 2,
      },
    };
    await serve(
      {
        'POST /room/step': (o) => {
          const job = o!.body!.job!.do;
          return Promise.resolve(job === 'look' ? asked : job === 'accept' ? done : fixture.start);
        },
      },
      ['lab_room_page', 'lab_room_looks'],
    );
    await start();
    const before = screen.getByTestId('room-total').props.children as string;
    fireEvent.press(screen.getByText(ROOM.look));
    expect(screen.getAllByText(LOOK_PICTURE_LABEL)).toHaveLength(12);
    for (const p of BEDROOM_LOOKS.flatMap((l) => l.pictures))
      expect(screen.getByLabelText(p.alt)).toBeTruthy();

    fireEvent.press(screen.getByTestId('look-walnut-grey'));
    await screen.findByTestId('room-accept');
    expect(sent('POST /room/step')[1]!.body!.job).toEqual({ do: 'look', look: 'walnut-grey' });
    expect(screen.getByText(LOOK.seen)).toBeTruthy();
    expect(screen.getByText(bedroom.LOOK_STAYS)).toBeTruthy();
    expect(screen.getByText(/^A new floor is not in this price/)).toBeTruthy();
    expect(screen.getByTestId('room-total').props.children).toBe(before);
    expect(sent('POST /room/drawing')[0]!.body).toMatchObject({ finish: 'walnut-dark' });

    fireEvent.press(screen.getByTestId('room-accept'));
    await waitFor(() => expect(screen.queryByTestId('room-accept')).toBeNull());
    expect(screen.getByTestId('room-total').props.children).toBe(
      bedroom.money(looked.version.estimate.total_paise),
    );
    // It is seen on the measured room, and is marked as the look of this room.
    await screen.findByTestId('room-3d');
    fireEvent.press(screen.getByText(ROOM.look));
    expect(screen.getAllByText(LOOK.has)).toHaveLength(1);
  });

  it('lists the rooms of a project, and opens one', async () => {
    await serve({
      [`GET /home-rooms?project_id=${PROJECT}`]: () =>
        Promise.resolve({
          data: [
            { id: ID, plan_id: PROJECT, total_paise: 14_742_100, version: 2, saved_at: 'now' },
          ],
        }),
    });
    show(<KeptRooms projectId={PROJECT} />);
    fireEvent.press(await screen.findByText('Version 2, Rs\u00a01,47,421 at example rates'));
    expect(router.push).toHaveBeenCalledWith(roomHref(ID));
  });
});

describe('the 3D shapes', () => {
  const shapes = roomShapes(fixture.drawing)!;
  const ids = (yaw_deg: number) => roomFaces(shapes, { yaw_deg, pitch_deg: 30 }).map((f) => f.id);

  it('leaves out the walls in front, with their door or window, from every side', () => {
    expect(ids(1)).toEqual(expect.arrayContaining(['wall-north', 'win1']));
    expect(ids(1)).not.toContain('wall-south');
    expect(ids(1)).not.toContain('door1');
    expect(ids(181)).toEqual(expect.arrayContaining(['wall-south', 'door1']));
    expect(ids(181)).not.toContain('win1');
    for (let yaw = 5; yaw < 360; yaw += 10)
      expect(ids(yaw)).toEqual(expect.arrayContaining(['floor', 'wardrobe-1', 'bed']));
  });

  it('draws the nearer of two boxes last, from every side', () => {
    const box = (id: string, x: number, z: number) => ({
      id,
      kind: 'piece',
      one_sided: false,
      patches: [],
      boards: {
        at: { x, z },
        turn_deg: 0,
        width_mm: 600,
        depth_mm: 600,
        boxes: [{ at: [0, 0, 0], size: [600, 600, 900] }],
      },
    });
    const two = roomShapes({
      key: 'two',
      pieces: [],
      size: { w: 3, d: 3, h: 3 },
      made: { hex: '#C9A777' },
      run: null,
      parts: [box('north-west', 1, 1), box('south-east', 1.7, 1.7)],
    })!;
    const last = (yaw_deg: number) => roomFaces(two, { yaw_deg, pitch_deg: 20 }).at(-1)!.id;
    expect([20, 45, 70].map(last)).toEqual(Array(3).fill('south-east'));
    expect([200, 225, 250].map(last)).toEqual(Array(3).fill('north-west'));
    // Three sides of a box show from anywhere above it.
    expect(roomFaces(two, { yaw_deg: 45, pitch_deg: 20 })).toHaveLength(6);
  });

  it('says so when the shapes cannot be read', () => {
    expect(roomShapes(null)).toBeNull();
    expect(roomShapes({ key: 'x', pieces: [], parts: [] })).toBeNull();
  });
});
