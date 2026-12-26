import type { BoardCheckResult } from '@tatva/contracts';
import type { scene } from '@tatva/core';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { BoardCheckSheet } from './BoardCheckSheet';
import { CanvasScreen } from './CanvasScreen';
import { wrap } from './test-utils';

/** SMC-09: the phone sheet, and the canvas that opens it only with `features.smc_board_check`. */
const A = '33333333-3333-4333-8333-333333333333';
const B = '44444444-4444-4444-8444-444444444444';
const result = (o: Partial<BoardCheckResult> = {}): BoardCheckResult => ({
  findings: [],
  left_out: 0,
  palette: [],
  palette_source: null,
  room_type: null,
  counted: 0,
  not_counted: 0,
  checked: ['duplicates', 'credits'],
  rules_version: 'board-check-1',
  ...o,
});
const twice = {
  id: 'd-1',
  kind: 'duplicate_image' as const,
  element_ids: [A, B],
  facts: { match: 'same_file', copies: 2 },
};
const noRug = {
  id: 'm-2',
  kind: 'missing_essential' as const,
  element_ids: [],
  facts: { slot: 'rug', label: 'Rug' },
};

jest.mock('expo-router', () => ({ router: { back: jest.fn() } }));
const mockCheck = jest.fn();
jest.mock('@/lib/canvas/api', () => ({
  canvasDocsApi: { check: (...a: unknown[]) => mockCheck(...a) as unknown },
}));
let mockFlags: Record<string, boolean> = {};
jest.mock('@/lib/features', () => ({
  useFeatures: () => mockFlags,
  featureOn: (f: Record<string, boolean>, k: string) => !!f[k],
}));
const mockApply = jest.fn();
let mockDoc: object = {};
jest.mock('@/lib/canvas/use-canvas-doc', () => ({
  useCanvasDoc: () => ({ onPage: () => () => undefined, settle: () => null, ...mockDoc }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockFlags = {};
});

describe('the sheet', () => {
  const props = { visible: true, onClose: jest.fn(), docId: 'doc', onSelect: jest.fn() };

  it('lists findings; a tap hands over the items; a missing essential is words only', async () => {
    mockCheck.mockResolvedValue(
      result({ findings: [twice, noRug], room_type: 'living', checked: ['duplicates'] }),
    );
    wrap(<BoardCheckSheet {...props} offline={false} />);
    fireEvent.press(await screen.findByRole('button', { name: 'The same picture appears twice' }));
    expect(props.onSelect).toHaveBeenCalledWith([A, B]);
    expect(screen.getByText('No rug yet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'No rug yet' })).toBeNull();
  });

  it('choosing a room checks again for it; an empty result names only the rules that ran', async () => {
    mockCheck.mockResolvedValue(result());
    wrap(<BoardCheckSheet {...props} offline={false} />);
    await screen.findByText('Nothing to fix on this board');
    expect(screen.getByText('Checked duplicates and credits.')).toBeTruthy();
    expect(screen.getByText('Choose a room to check essentials')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Study' }));
    await waitFor(() => expect(mockCheck).toHaveBeenLastCalledWith('doc', { room_type: 'study' }));
    await screen.findByText('Nothing to fix on this board');
  });

  it('offline it asks nothing; a failure says so and tries again', async () => {
    const view = wrap(<BoardCheckSheet {...props} offline />);
    expect(screen.getByText("You're offline. Try again when connected.")).toBeTruthy();
    expect(mockCheck).not.toHaveBeenCalled();
    view.unmount();
    mockCheck.mockRejectedValueOnce(new Error('500'));
    wrap(<BoardCheckSheet {...props} offline={false} />);
    await screen.findByText('The board could not be checked. Try again.');
    expect(screen.queryByText('Nothing to fix on this board')).toBeNull();
    mockCheck.mockResolvedValueOnce(result());
    fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText('Nothing to fix on this board');
  });
});

describe('on the canvas', () => {
  const el = (id: string, x: number): scene.SceneElement => ({
    id,
    type: 'shape',
    parent_id: null,
    z: x,
    x,
    y: 0,
    w: 100,
    h: 100,
    rotation: 0,
    props: { shape: 'rectangle', fill: 'sage' },
    locked: false,
    version: 1,
  });
  beforeEach(() => {
    mockDoc = {
      doc: {
        scene: new Map([A, B].map((id, i) => [id, el(id, i * 4000)])),
        files: new Map(),
        status: 'saved',
        history: { past: [], future: [] },
      },
      meta: { title: 'Living room', role: 'owner' },
      load: 'ready',
      apply: mockApply,
      canEdit: true,
      canComment: true,
    };
  });

  it('shows no control while the switch is off', () => {
    mockFlags = { canvas_phone: true };
    wrap(<CanvasScreen id="doc" />);
    expect(screen.getByTestId('canvas-screen')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('More options'));
    expect(screen.queryByTestId('canvas-check')).toBeNull();
    expect(mockCheck).not.toHaveBeenCalled();
  });

  it('a finding closes the sheet and selects its items, and changes nothing', async () => {
    const said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    mockFlags = { canvas_phone: true, smc_board_check: true };
    mockCheck.mockResolvedValue(result({ findings: [twice] }));
    wrap(<CanvasScreen id="doc" />);
    expect(mockCheck).not.toHaveBeenCalled();
    fireEvent.press(screen.getByLabelText('More options'));
    fireEvent.press(screen.getByTestId('canvas-check'));
    const finding = await screen.findByRole('button', { name: 'The same picture appears twice' });
    await act(async () => {
      fireEvent.press(finding);
      await Promise.resolve();
    });
    expect(said).toHaveBeenCalledWith('2 items selected');
    expect(screen.getByTestId('tool-duplicate')).toBeTruthy();
    expect(mockApply).not.toHaveBeenCalled();
  });
});
