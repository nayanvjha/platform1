import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import type * as StatesModule from '@/components/States';
import { ApiError, NetworkError } from '@/lib/api';
import type * as SiteVisitModule from '@/lib/site-visit';
import { SITE_VISIT_COPY, SiteVisitScreen } from './SiteVisitScreen';

/** PS-03 section 6 and FR-2 on the visit screen. Every length is a TEST FIXTURE. */
let mockOffline = false;
const mockDetail = jest.fn<Promise<unknown>, []>();
const mockSave = jest.fn<Promise<object>, [string, Record<string, object>]>(() =>
  Promise.resolve({}),
);
const mockSubmit = jest.fn<Promise<object>, []>(() =>
  Promise.resolve({ verified_count: 1, outside_count: 0 }),
);
const mockPick = jest.fn<Promise<unknown>, []>();
const mockUpload = jest.fn<Promise<unknown>, []>();
const mockTop = jest.fn<void, [number | undefined]>();
const mockWrite = jest.fn<void, [string, Record<string, { room_id?: string | null }>]>();
jest.mock('expo-file-system', () => ({ File: class {}, Paths: { document: '' } }));
jest.mock('expo-router', () => ({ router: { back: jest.fn() } }));
jest.mock('@/lib/room-photo', () => ({ pickRoomPhoto: () => mockPick() }));
jest.mock('@/lib/upload', () => ({ uploadFile: () => mockUpload() }));
jest.mock('@/components/States', () => ({
  ...jest.requireActual<typeof StatesModule>('@/components/States'),
  useOffline: () => mockOffline,
}));
jest.mock('@/components/PushedScreen', () => ({
  PushedScreen: (p: { children: ReactNode; footer?: ReactNode; topOn?: number }) => {
    mockTop(p.topOn);
    return (
      <>
        {p.children}
        {p.footer}
      </>
    );
  },
}));
jest.mock('@/lib/site-visit', () => ({
  ...jest.requireActual<typeof SiteVisitModule>('@/lib/site-visit'),
  visitDrafts: {
    read: () => Promise.resolve({}),
    write: (id: string, d: Record<string, object>) => mockWrite(id, d),
    clear: jest.fn(),
  },
  siteVisitApi: {
    detail: () => mockDetail(),
    save: (id: string, d: Record<string, object>) => mockSave(id, d),
    submit: () => mockSubmit(),
  },
}));

const wall = (n: number, ends: [number, number, number, number]) => ({
  wall_id: `w${n}`,
  level_id: 'l1',
  level_name: 'Ground floor',
  rooms: ['Bedroom', 'Kitchen'],
  drawn_mm: 4000,
  room_options: [
    { room_id: 'r1', name: 'Bedroom', inside_mm: 3770 },
    { room_id: 'r2', name: 'Kitchen', inside_mm: 3800 },
  ],
  open_wall: false,
  line: { ax_mm: ends[0], ay_mm: ends[1], bx_mm: ends[2], by_mm: ends[3] },
});
const detail = (measurement: object = {}) => ({
  visit: { version: 3 },
  plan_title: 'Our home',
  owner_first_name: 'Asha',
  walls: [wall(1, [0, 0, 4000, 0]), wall(2, [4000, 0, 4000, 3000])],
  measurements: [
    { element_id: 'w1', measured_mm: 3960, note: null, photo_file_ids: ['f1'], ...measurement },
  ],
  limits: { tolerance_mm: 20, photos_min_per_wall: 1, photos_max_per_wall: 5 },
  measurement_basis_supported: true,
});
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const show = async (d: object = detail()) => {
  mockDetail.mockResolvedValue(d);
  render(<SiteVisitScreen visitId="visit" />);
  await settle();
};
const send = () => screen.getByRole('button', { name: 'Send the measurements' });

beforeEach(() => {
  mockOffline = false;
  mockSave.mockClear();
  mockWrite.mockClear();
});

it('draws a sketch with the wall to measure thick, and moves to the next wall', async () => {
  await show();
  expect(screen.getByLabelText(/^Sketch of Ground floor\. .* is drawn thick\.$/)).toBeTruthy();
  expect(screen.getByTestId('site-wall-now-w1')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Next wall' }));
  expect(screen.getByTestId('site-wall-now-w2')).toBeTruthy();
  expect(screen.queryByTestId('site-wall-now-w1')).toBeNull();
});

it('draws no sketch from a server that does not say where the walls stand', async () => {
  const d = detail();
  await show({ ...d, walls: d.walls.map(({ line: _line, ...w }) => w) });
  expect(screen.queryByTestId('site-wall-sketch')).toBeNull();
});

it('turns Send off with a line while offline, and back on when connected', async () => {
  mockOffline = true;
  await show();
  expect(screen.getByText(SITE_VISIT_COPY.offline)).toBeTruthy();
  fireEvent.press(send());
  await settle();
  expect(mockSave).not.toHaveBeenCalled();
  mockOffline = false;
  screen.rerender(<SiteVisitScreen visitId="visit" />);
  expect(screen.queryByText(SITE_VISIT_COPY.offline)).toBeNull();
  fireEvent.press(send());
  await settle();
  expect(mockSave).toHaveBeenCalledTimes(1);
});

it('shows a loading picture of the page while the visit opens', async () => {
  mockDetail.mockReturnValue(new Promise(() => undefined));
  render(<SiteVisitScreen visitId="visit" />);
  await settle();
  expect(screen.getByLabelText(SITE_VISIT_COPY.loading)).toBeTruthy();
});

it('labels an older reading, compares it centre to centre, and never moves it into a room', async () => {
  await show();
  expect(screen.getByText('Drawn: 4,000 mm, centre to centre (older app)')).toBeTruthy();
  expect(
    screen.getByText(/^40 mm shorter than the plan, centre to centre \(older app\)/),
  ).toBeTruthy();
  // Picking a room does not turn the old reading into one taken from inside that room.
  fireEvent.press(screen.getByTestId('site-visit-room-r2'));
  expect(mockWrite).not.toHaveBeenCalled();
  // Measured again, it is an inside reading from the room picked.
  fireEvent.changeText(screen.getByLabelText(/^Measured length/), '3800');
  expect(screen.getByText('Drawn: 3,800 mm, inside to inside from Kitchen')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Next wall' }));
  expect(mockWrite.mock.calls.at(-1)![1].w1).toMatchObject({ measured_mm: 3800, room_id: 'r2' });
});

it('leaves a reading that names its room as it is', async () => {
  await show(detail({ measured_mm: 3770, basis: 'inside_face', room_id: 'r1' }));
  expect(screen.getByText('Drawn: 3,770 mm, inside to inside from Bedroom')).toBeTruthy();
  expect(screen.queryByText(/older app/)).toBeNull();
});

const length = (mm: string) => fireEvent.changeText(screen.getByLabelText(/^Measured length/), mm);

it('counts what is typed at once, and sends it from the last wall without another press', async () => {
  const d = detail();
  await show({
    ...d,
    walls: [d.walls[0]],
    limits: { ...d.limits, photos_min_per_wall: 0 },
    measurements: [],
  });
  expect(screen.getByText('Measure at least one wall first.')).toBeTruthy();
  length('3770');
  expect(screen.queryByText('Measure at least one wall first.')).toBeNull();
  expect(screen.getByText(/1 of 1 wall measured/)).toBeTruthy();
  fireEvent.press(send());
  await settle();
  expect(mockSave.mock.calls.at(-1)![1].w1).toMatchObject({ measured_mm: 3770, room_id: 'r1' });
});

it('a photo that arrives late leaves the reading entered meanwhile', async () => {
  let arrive: (v: object) => void = () => undefined;
  mockPick.mockResolvedValue({ uri: 'file://one' });
  mockUpload.mockReturnValue(new Promise((r) => (arrive = r)));
  await show({ ...detail(), measurements: [] });
  fireEvent.press(screen.getByRole('button', { name: 'Add a photo' }));
  await settle();
  length('3770');
  fireEvent.press(screen.getByRole('button', { name: 'Next wall' }));
  await act(async () => {
    arrive({ fileId: 'late' });
    await Promise.resolve();
  });
  expect(mockWrite.mock.calls.at(-1)![1].w1).toMatchObject({
    measured_mm: 3770,
    photo_file_ids: ['late'],
    pending: [],
  });
});

it('says a kept reading in words, and opens the next wall from its top', async () => {
  await show();
  expect(screen.getByText('Kept: 3,960 mm. Type a new length to change it.')).toBeTruthy();
  const before = mockTop.mock.lastCall![0]!;
  fireEvent.press(screen.getByRole('button', { name: 'Next wall' }));
  expect(mockTop.mock.lastCall![0]).toBe(before + 1);
  expect(screen.queryByText(/^Kept:/)).toBeNull();
});

it('after Send says so in place of the form, with nothing left to press or change', async () => {
  await show();
  fireEvent.press(send());
  await settle();
  expect(screen.getByText(SITE_VISIT_COPY.sentTitle)).toBeTruthy();
  expect(screen.getByText(/1 wall matched, 0 outside the tolerance\./)).toBeTruthy();
  expect(screen.getByText(/^Wall 1, Bedroom and Kitchen: 3,960 mm$/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Send the measurements' })).toBeNull();
  expect(screen.queryByLabelText(/^Measured length/)).toBeNull();
});

it('a visit already sent opens as sent', async () => {
  await show({ ...detail(), visit: { version: 3, status: 'submitted' } });
  expect(screen.getByText(SITE_VISIT_COPY.sentTitle)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Send the measurements' })).toBeNull();
});

it('says why it was refused, and speaks of signal only when the call never arrived', async () => {
  await show();
  const refused = (code: string) => new ApiError(code as never, 422, 'req-1');
  const cases: [Error, RegExp][] = [
    [refused('PLAN_SITE_NOT_ELIGIBLE'), /verified and has reviewed this plan/],
    [refused('PLAN_SITE_VERSION_STALE'), /the plan has changed.*Ask Asha for a visit/],
    [refused('PLAN_SITE_EXPIRED'), /this visit request has expired/],
    [refused('PLAN_SITE_STATE'), /no longer open/],
    [refused('PLAN_SITE_MEASUREMENT_INVALID'), /Check each wall/],
    [refused('INTERNAL'), /went wrong on our side/],
  ];
  for (const [error, words] of cases) {
    mockSubmit.mockRejectedValueOnce(error);
    fireEvent.press(send());
    await settle();
    expect(screen.getByText(words)).toBeTruthy();
    expect(screen.queryByText(/signal/)).toBeNull();
  }
  mockSubmit.mockRejectedValueOnce(new NetworkError('req-1', false));
  fireEvent.press(send());
  await settle();
  expect(screen.getByText(/Try again when you have signal/)).toBeTruthy();
});
