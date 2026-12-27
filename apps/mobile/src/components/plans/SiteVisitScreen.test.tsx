import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import type * as StatesModule from '@/components/States';
import type * as SiteVisitModule from '@/lib/site-visit';
import { SITE_VISIT_COPY, SiteVisitScreen } from './SiteVisitScreen';

/** PS-03 section 6 and FR-2 on the visit screen. Every length is a TEST FIXTURE. */
let mockOffline = false;
const mockDetail = jest.fn<Promise<unknown>, []>();
const mockSave = jest.fn(() => Promise.resolve({}));
const mockWrite = jest.fn<void, [string, Record<string, { room_id?: string | null }>]>();
jest.mock('expo-file-system', () => ({ File: class {}, Paths: { document: '' } }));
jest.mock('expo-router', () => ({ router: { back: jest.fn() } }));
jest.mock('@/lib/room-photo', () => ({ pickRoomPhoto: jest.fn() }));
jest.mock('@/lib/upload', () => ({ uploadFile: jest.fn() }));
jest.mock('@/components/States', () => ({
  ...jest.requireActual<typeof StatesModule>('@/components/States'),
  useOffline: () => mockOffline,
}));
jest.mock('@/components/PushedScreen', () => ({
  PushedScreen: ({ children, footer }: { children: ReactNode; footer?: ReactNode }) => (
    <>
      {children}
      {footer}
    </>
  ),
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
    save: () => mockSave(),
    submit: () => Promise.resolve({ verified_count: 1, outside_count: 0 }),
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
