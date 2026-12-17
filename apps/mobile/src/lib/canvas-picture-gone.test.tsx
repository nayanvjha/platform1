import type { CanvasElement } from '@tatva/contracts';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CanvasScreen } from '@/components/canvas/CanvasScreen';
import { ApiError } from './api';

/** Undoing a delete after the picture's owner removed it: said once, and later changes still save. */
const mockRead = jest.fn<Promise<unknown>, []>();
const mockOps = jest.fn<Promise<unknown>, unknown[]>();
jest.mock('./canvas/store', () => ({
  readKeptDoc: () => Promise.resolve(null),
  writeKeptDoc: jest.fn(),
  dropKeptDoc: jest.fn(),
}));
jest.mock('./canvas/api', () => ({
  canvasDocsApi: { read: () => mockRead(), ops: (...a: unknown[]) => mockOps(...a) },
}));
jest.mock('@/lib/connection', () => ({
  ...jest.requireActual<object>('@/lib/connection'),
  useIsOffline: () => false,
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({}),
}));

const el = (id: string, o: Partial<CanvasElement>): CanvasElement => ({
  id,
  type: 'image',
  parent_id: null,
  z: 1,
  x: 0,
  y: 0,
  w: 100,
  h: 100,
  rotation: 0,
  locked: false,
  version: 1,
  file_id: null,
  props: {},
  ...o,
});
const PICTURE = '00000000-0000-4000-8000-000000000011';
const SHAPE = '00000000-0000-4000-8000-000000000012';
const GONE = 'That picture is no longer available';
const ok = (version: number) => Promise.resolve({ version, merged: false, elements: [] });
const choose = (name: RegExp) => {
  fireEvent.press(screen.getByLabelText('More options'));
  fireEvent.press(screen.getByText('Layers'));
  fireEvent.press(screen.getByText(name));
};
const sent = (n: number) =>
  waitFor(() => expect(mockOps).toHaveBeenCalledTimes(n), { timeout: 4000 });

it('a picture its owner removed does not come back, and does not stop the next save', async () => {
  mockRead.mockResolvedValue({
    document: { id: 'd', title: 'Our home', version: 1, role: 'owner', project_id: null },
    elements: [
      el(PICTURE, { props: { alt: 'Sofa' } }),
      el(SHAPE, { type: 'shape', z: 2, props: { shape: 'rectangle', fill: 'sage' } }),
    ],
  });
  mockOps
    .mockImplementationOnce(() => ok(2))
    .mockImplementationOnce(() =>
      Promise.reject(
        new ApiError('NOT_FOUND', 404, 'r1', {
          element_id: PICTURE,
          reason: 'picture_removed',
        }),
      ),
    )
    .mockImplementation(() => ok(3));
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 47, left: 0, right: 0, bottom: 34 },
      }}
    >
      <CanvasScreen id="d" />
    </SafeAreaProvider>,
  );
  await screen.findByText('Our home');
  choose(/Image|Picture|Sofa/);
  fireEvent.press(screen.getByLabelText('Delete'));
  await sent(1);
  await screen.findByText('Saved');
  fireEvent.press(screen.getByLabelText('Undo'));
  await sent(2);
  await screen.findByText(GONE);
  expect(screen.getByText('Saved')).toBeTruthy();

  choose(/Shape/);
  fireEvent.press(screen.getByLabelText('Duplicate'));
  expect(screen.queryByText(GONE)).toBeNull();
  await sent(3);
  expect(mockOps.mock.calls[2]![1]).toBe(2);
  expect(mockOps.mock.calls[2]![2]).toEqual([expect.objectContaining({ op: 'create' })]);
  await screen.findByText('Saved');
});
