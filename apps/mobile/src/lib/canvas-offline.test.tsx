import type { CanvasElement } from '@tatva/contracts';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CanvasScreen } from '@/components/canvas/CanvasScreen';
import { OfflineBanner } from '@/components/States';

/**
 * A canvas is for looking at while offline (MVP-D-053). Only a change already made is kept and sent
 * later, and the page says so itself: the app's strip used to cover it and say the opposite.
 */
let mockState: 'online' | 'offline' = 'online';
jest.mock('@/lib/connection', () => ({
  ...jest.requireActual<object>('@/lib/connection'),
  useConnection: () => mockState,
  useIsOffline: () => mockState !== 'online',
}));
jest.mock('./canvas/store', () => ({
  readKeptDoc: () => Promise.resolve(null),
  writeKeptDoc: jest.fn(),
  dropKeptDoc: jest.fn(),
}));
const mockOps = jest.fn<Promise<unknown>, unknown[]>();
const mockRead = jest.fn<Promise<unknown>, []>();
jest.mock('./canvas/api', () => ({
  canvasDocsApi: { read: () => mockRead(), ops: (...a: unknown[]) => mockOps(...a) },
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({}),
  useFocusEffect: (run: () => void | (() => void)) =>
    jest
      .requireActual<{ useEffect: (f: typeof run, d: unknown[]) => void }>('react')
      .useEffect(run, [run]),
}));

const SHAPE: CanvasElement = {
  id: '00000000-0000-4000-8000-000000000012',
  type: 'shape',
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
  props: { shape: 'rectangle', fill: 'sage' },
};
const Page = () => (
  <SafeAreaProvider
    initialMetrics={{
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 47, left: 0, right: 0, bottom: 34 },
    }}
  >
    <CanvasScreen id="d" />
    <OfflineBanner />
  </SafeAreaProvider>
);
const LOOK = 'You can look at this canvas. To change it, reconnect.';
const KEPT = /Your last change is kept on this phone and is sent when you are back/;

beforeEach(() => {
  mockState = 'online';
  mockOps.mockReset();
  mockRead.mockResolvedValue({
    document: { id: 'd', title: 'Our home', version: 1, role: 'owner', project_id: null },
    elements: [SHAPE],
  });
});

it('says once that the canvas can only be looked at, and gives the app strip back afterwards', async () => {
  const view = render(<Page />);
  await screen.findByText('Our home');
  mockState = 'offline';
  view.rerender(<Page />);
  expect(screen.getByText(LOOK)).toBeTruthy();
  expect(screen.getAllByText('You are offline')).toHaveLength(1);
  expect(screen.queryByText(/Changes are not saved/)).toBeNull();
  mockState = 'online';
  view.rerender(<Page />);
  expect(screen.queryByText(LOOK)).toBeNull();
});

it('a change made just before the connection went is said to be kept', async () => {
  mockOps.mockReturnValue(new Promise(() => {}));
  const view = render(<Page />);
  await screen.findByText('Our home');
  fireEvent.press(screen.getByLabelText('More options'));
  fireEvent.press(screen.getByText('Layers'));
  fireEvent.press(screen.getAllByText(/Shape|Rectangle/i)[0]!);
  fireEvent.press(screen.getByLabelText('Delete'));
  mockState = 'offline';
  view.rerender(<Page />);
  await waitFor(() => expect(screen.getByText(KEPT)).toBeTruthy());
  expect(screen.queryByText(LOOK)).toBeNull();
});
