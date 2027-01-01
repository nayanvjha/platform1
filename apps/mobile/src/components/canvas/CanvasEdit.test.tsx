import { scene } from '@tatva/core';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { BackHandler, Image } from 'react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { hold } from '@/lib/canvas/clipboard';
import { CanvasImage } from './CanvasImage';
import { CanvasScreen } from './CanvasScreen';
import { CropMode } from './CropMode';
import { styleOf, wrap } from './test-utils';

/** SMC-04 on the phone: crop mode, opacity, copy and paste, and how a cropped picture is drawn. */
jest.mock('expo-router', () => ({ router: { back: jest.fn() } }));
const mockFocus = jest.fn();
const mockPaste = jest.fn();
jest.mock('@/lib/canvas/api', () => ({
  canvasDocsApi: {
    focus: (...a: unknown[]) => mockFocus(...a) as unknown,
    paste: (...a: unknown[]) => mockPaste(...a) as unknown,
  },
}));
jest.mock('@/lib/session/store', () => ({
  sessionStore: { get: () => Promise.resolve('token') },
}));
let mockFlags: Record<string, boolean> = {};
jest.mock('@/lib/features', () => ({
  useFeatures: () => mockFlags,
  featureOn: (f: Record<string, boolean>, k: string) => !!f[k],
}));
const mockApply = jest.fn();
const mockReload = jest.fn(() => Promise.resolve());
let mockDoc: object = {};
jest.mock('@/lib/canvas/use-canvas-doc', () => ({
  useCanvasDoc: () => ({ onPage: () => () => undefined, settle: () => null, ...mockDoc }),
}));

const A = '33333333-3333-4333-8333-333333333333';
const el = (o: Partial<scene.SceneElement> = {}): scene.SceneElement => ({
  id: A,
  type: 'image',
  parent_id: null,
  z: 1,
  x: 0,
  y: 0,
  w: 400,
  h: 200,
  rotation: 0,
  props: { file_id: 'f' },
  locked: false,
  version: 1,
  ...o,
});
const show = (...els: scene.SceneElement[]) => {
  mockDoc = {
    doc: {
      scene: new Map(els.map((e) => [e.id, e])),
      files: new Map(),
      status: 'saved',
      history: { past: [], future: [] },
    },
    meta: { title: 'Living room', role: 'owner' },
    load: 'ready',
    apply: mockApply,
    reload: mockReload,
    canEdit: true,
    canComment: true,
  };
};
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const pan = (id: string, x: number, y: number) =>
  act(async () => {
    fireGestureHandler(getByGestureTestId(id), [
      { state: State.BEGAN, translationX: 0, translationY: 0 },
      { state: State.ACTIVE, translationX: 0, translationY: 0 },
      { translationX: x, translationY: y },
      { state: State.END, translationX: x, translationY: y },
    ]);
    // The gesture library takes the new callbacks on the next tick.
    await Promise.resolve();
  });

beforeEach(() => {
  jest.clearAllMocks();
  hold(null);
  mockFlags = { canvas_phone: true, smc_canvas_edit: true };
  mockFocus.mockResolvedValue({ focus_box: { x: 0.7, y: 0.2, w: 0.2, h: 0.4 } });
  jest.spyOn(Image, 'getSizeWithHeaders').mockImplementation(((
    _u: string,
    _h: object,
    ok: (w: number, h: number) => void,
  ) => {
    ok(800, 400);
  }) as never);
});

describe('crop mode', () => {
  const open = async (e = el()) => {
    const onApply = jest.fn();
    const onCancel = jest.fn();
    wrap(<CropMode docId="doc" el={e} onApply={onApply} onCancel={onCancel} />);
    await screen.findByTestId('crop-window');
    return { onApply, onCancel };
  };

  it('a shape and the suggested crop, applied only when asked', async () => {
    const { onApply } = await open();
    fireEvent.press(screen.getByRole('radio', { name: '1:1' }));
    await screen.findByTestId('crop-suggested');
    press('Apply');
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ x: 100, w: 200, h: 200 }));
    press('Use suggested crop');
    press('Apply');
    expect(onApply).toHaveBeenLastCalledWith(
      expect.objectContaining({
        x: 200,
        w: 200,
        props: { file_id: 'f', crop: { t: 0, r: 0, b: 0, l: 0.5 } },
      }),
    );
  });

  it('a corner drag and a drag of the window follow the finger', async () => {
    mockFocus.mockResolvedValue({ focus_box: null });
    const { onApply } = await open();
    // Half way across and half way down, whatever size the stage was given.
    const stage = Number(styleOf(screen.getByTestId('crop-picture')).width);
    expect(stage).toBeGreaterThan(100);
    await pan('crop-corner-2', -stage / 2, -stage / 4);
    await pan('crop-move', stage / 4, 0);
    press('Apply');
    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({
        props: { file_id: 'f', crop: { t: 0, r: 0.25, b: 0.5, l: 0.25 } },
      }),
    );
  });

  it('every step has a button, and a flip turns the window with the picture', async () => {
    const { onApply } = await open(
      el({ w: 200, props: { file_id: 'f', crop: { t: 0, r: 0, b: 0, l: 0.5 } } }),
    );
    press('Flip horizontally');
    press('Apply');
    expect(onApply).toHaveBeenLastCalledWith({
      props: { file_id: 'f', flip_x: true, crop: { t: 0, r: 0, b: 0, l: 0.5 } },
    });
    press('Move right');
    press('Apply');
    expect(onApply).toHaveBeenLastCalledWith(
      expect.objectContaining({
        props: expect.objectContaining({ crop: { t: 0, r: 0.05, b: 0, l: 0.45 } }) as unknown,
      }),
    );
  });

  it('back leaves the item alone; applying no change sends nothing', async () => {
    let back: (() => unknown) | undefined;
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e, fn) => {
      back = fn as () => unknown;
      return { remove: jest.fn() };
    });
    const { onApply, onCancel } = await open();
    press('Smaller window');
    act(() => {
      expect(back!()).toBe(true);
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onApply).not.toHaveBeenCalled();
    press('Whole picture');
    press('Apply');
    expect(onApply).toHaveBeenCalledWith(null);
  });

  it('a picture that does not open says so and can be tried again', async () => {
    jest.spyOn(Image, 'getSizeWithHeaders').mockImplementationOnce(((
      _u: string,
      _h: object,
      _ok: unknown,
      no: (e: Error) => void,
    ) => {
      no(new Error('404'));
    }) as never);
    wrap(<CropMode docId="doc" el={el()} onApply={jest.fn()} onCancel={jest.fn()} />);
    await screen.findByText('This picture could not be opened');
    press('Try again');
    await screen.findByTestId('crop-window');
  });
});

describe('on the canvas', () => {
  const select = async () => {
    fireEvent.press(screen.getByLabelText('More options'));
    fireEvent.press(screen.getByText('Layers'));
    fireEvent.press(screen.getAllByText(/^(Image|Shape)/)[0]!);
    await act(async () => {
      await Promise.resolve();
    });
  };

  it('shows no new control while the switch is off', async () => {
    mockFlags = { canvas_phone: true };
    show(el());
    wrap(<CanvasScreen id="doc" />);
    await select();
    expect(screen.getByLabelText('Delete')).toBeTruthy();
    for (const l of ['Crop', 'Opacity', 'Copy', 'Paste'])
      expect(screen.queryByLabelText(l)).toBeNull();
  });

  it('crop is one change; a shape has opacity and no crop; a locked item has neither', async () => {
    show(el());
    const view = wrap(<CanvasScreen id="doc" />);
    await select();
    fireEvent.press(screen.getByLabelText('Crop'));
    await screen.findByTestId('crop-window');
    fireEvent.press(screen.getByRole('radio', { name: '1:1' }));
    press('Apply');
    expect(mockApply).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('canvas-screen')).toBeTruthy();
    view.unmount();

    show(el({ type: 'shape', props: { shape: 'rectangle' } }));
    const shape = wrap(<CanvasScreen id="doc" />);
    await select();
    expect(screen.queryByLabelText('Crop')).toBeNull();
    fireEvent.press(screen.getByLabelText('Opacity'));
    press('Less opacity');
    expect(mockApply).toHaveBeenLastCalledWith([
      { op: 'update', id: A, fields: { props: { shape: 'rectangle', opacity: 0.9 } } },
    ]);
    shape.unmount();

    show(el({ locked: true }));
    wrap(<CanvasScreen id="doc" />);
    await select();
    expect(screen.queryByLabelText('Crop')).toBeNull();
    expect(screen.queryByLabelText('Opacity')).toBeNull();
  });

  it('a note opens its words, and saving keeps its other props', async () => {
    show(el({ type: 'sticky', props: { text: 'Note', colour: 'sand' } }));
    wrap(<CanvasScreen id="doc" />);
    fireEvent.press(screen.getByLabelText('More options'));
    fireEvent.press(screen.getByText('Layers'));
    fireEvent.press(screen.getByText('Note, Note'));
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.press(screen.getByLabelText('Edit words'));
    fireEvent.changeText(screen.getByTestId('canvas-words'), 'Teak shelves');
    fireEvent.press(screen.getByTestId('canvas-words-save'));
    expect(mockApply).toHaveBeenCalledWith([
      { op: 'update', id: A, fields: { props: { text: 'Teak shelves', colour: 'sand' } } },
    ]);
  });

  // On the phone every canvas picture failed: RN's Android Image drops the headers of a single
  // source and sends those of a list. This is the part a test can hold.
  it('a picture is asked for as a list, so Android sends its key', async () => {
    show(el());
    wrap(<CanvasScreen id="doc" />);
    await waitFor(() => {
      const withKey = screen
        .UNSAFE_getAllByType(Image)
        .map((i) => i.props.source as unknown)
        .filter((x) => JSON.stringify(x ?? null).includes('Authorization'));
      expect(withKey.length).toBeGreaterThan(0);
      expect(withKey.every(Array.isArray)).toBe(true);
    });
  });

  it('copies from one canvas and pastes on another through the server, naming what was left out', async () => {
    show(el({ props: { file_id: 'f', name: 'Cane chair' } }));
    const first = wrap(<CanvasScreen id="one" />);
    await select();
    fireEvent.press(screen.getByLabelText('Copy'));
    expect(screen.getByText('Copied')).toBeTruthy();
    first.unmount();

    mockPaste.mockImplementation((_id: string, b: { elements: { id: string }[] }) =>
      Promise.resolve({
        version: 2,
        elements: [],
        ops_applied: 0,
        refused: [{ element_id: b.elements[0]!.id, reason: 'licence_withdrawn' }],
      }),
    );
    show();
    wrap(<CanvasScreen id="two" />);
    fireEvent.press(screen.getByLabelText('Paste'));
    await screen.findByText('Cane chair was not pasted: it is no longer offered.');
    expect(mockPaste).toHaveBeenCalledWith(
      'two',
      expect.objectContaining({ from_document_id: 'one' }),
    );
    expect(mockApply).not.toHaveBeenCalled();
    expect(mockReload).not.toHaveBeenCalled();
  });

  it('a paste on the same canvas is an ordinary change', async () => {
    show(el());
    hold(scene.copyToClipboard(new Map([[A, el()]]), [A], 'doc'));
    wrap(<CanvasScreen id="doc" />);
    fireEvent.press(screen.getByLabelText('Paste'));
    await waitFor(() => expect(mockApply).toHaveBeenCalledTimes(1));
    expect(mockPaste).not.toHaveBeenCalled();
  });
});

describe('how it is drawn', () => {
  const draw = async (look: Record<string, unknown>) => {
    wrap(<CanvasImage docId="d" fileId="f" onScreen label="Picture" look={look} />);
    await act(async () => {
      await Promise.resolve();
    });
    const node = screen.getByLabelText('Picture');
    return { style: styleOf(node), mode: (node.props as { resizeMode: string }).resizeMode };
  };
  it('only the window shows, flipped with the picture, and faded', async () => {
    const d = await draw({ crop: { t: 0, r: 0, b: 0.5, l: 0.5 }, flip_x: true, opacity: 0.4 });
    expect(d.mode).toBe('stretch');
    // Seen flipped, the left half is out on the right: the window starts at the left edge.
    expect(d.style).toMatchObject({
      left: '0%',
      top: '0%',
      width: '200%',
      height: '200%',
      opacity: 0.4,
      transform: [{ scaleX: -1 }, { scaleY: 1 }],
    });
  });
  it('a picture without any of it is drawn as before', async () => {
    const d = await draw({});
    expect(d.mode).toBe('cover');
    expect(d.style).toMatchObject({ opacity: 1, position: 'absolute' });
    expect(d.style.transform).toBeUndefined();
  });

  it('the canvas hands each element its own look', async () => {
    const crop = { t: 0, r: 0.5, b: 0, l: 0 };
    show(
      el({ props: { file_id: 'f', crop } }),
      el({ id: 't', type: 'text', props: { text: 'Teak', opacity: 0.3 } }),
    );
    wrap(<CanvasScreen id="doc" />);
    await act(async () => {
      await Promise.resolve();
    });
    const picture = screen.UNSAFE_getAllByType(Image)[0]!;
    expect(styleOf(picture)).toMatchObject({ left: '0%', width: '200%' });
    expect(styleOf(screen.getByText('Teak'))).toMatchObject({ opacity: 0.3 });
  });
});
