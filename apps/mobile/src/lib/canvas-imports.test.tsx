import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AddSheet } from '@/components/canvas/AddSheet';
import { IMPORT_WORDS as W } from '@/components/canvas/editing-copy';
import { addTabs, clusterPositions, importBody, importsApi, MULTI_MAX } from './canvas/imports';

/**
 * MB-03: the phone's Add sheet. Tabs follow the switches, a tap adds one at the middle of the view,
 * a long press picks several (at most 12) laid out in a three-column cluster, camera refusal says
 * how to allow it.
 */
jest.mock('@/lib/session/store', () => ({ sessionStore: { get: () => Promise.resolve('token') } }));
const placed = { version: 2, merged: false, elements: [] };
const DOC = '11111111-1111-4111-8111-111111111111';
const cand = (n: number, o: object = {}) => ({
  source: 'board_item' as const,
  id: `00000000-0000-4000-8000-00000000000${n}`,
  title: `Idea ${n}`,
  file_id: null,
  hex: null,
  credit: null,
  made_with_ai: false,
  ...o,
});

describe('imports logic', () => {
  it('tabs: Saved and Products need the interior tools; Project needs a project', () => {
    expect(addTabs(false, false).map((t) => t.label)).toEqual(['My photos']);
    expect(addTabs(true, true).map((t) => t.label)).toEqual([
      'Saved',
      'Products',
      'My photos',
      'Project',
    ]);
  });

  it('lays out up to 12 in three columns around the centre', () => {
    const spots = clusterPositions(5, { x: 1000, y: 1000 });
    expect(new Set(spots.map((s) => s.x)).size).toBe(3);
    expect(new Set(spots.map((s) => s.y)).size).toBe(2);
    expect(clusterPositions(20, { x: 0, y: 0 })).toHaveLength(MULTI_MAX);
  });

  it('maps each candidate to its import, and offers no plan here', () => {
    expect(importBody(cand(1), { x: 1, y: 2 })).toEqual({
      source: 'board_item',
      item_id: cand(1).id,
      x: 1,
      y: 2,
    });
    expect(importBody(cand(2, { source: 'plan' }), { x: 0, y: 0 })).toBeNull();
  });
});

describe('AddSheet', () => {
  const add = jest.spyOn(importsApi, 'add');
  beforeEach(() => {
    jest.spyOn(importsApi, 'candidates').mockResolvedValue({
      tab: 'boards',
      data: [cand(1), cand(2), cand(3, { made_with_ai: true })],
    });
    add.mockReset().mockResolvedValue(placed);
  });
  const show = (props: Partial<Parameters<typeof AddSheet>[0]> = {}) => {
    const onAdded = jest.fn();
    const metrics = {
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 0, left: 0, right: 0, bottom: 0 },
    };
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <AddSheet
          visible
          onClose={() => undefined}
          docId={DOC}
          interior
          inProject={false}
          centre={{ x: 500, y: 500 }}
          offline={false}
          onAdded={onAdded}
          onCamera={() => Promise.resolve()}
          {...props}
        />
      </SafeAreaProvider>,
    );
    return onAdded;
  };

  it('a tap adds one at the middle of the view', async () => {
    const onAdded = show();
    fireEvent.press(await screen.findByTestId(`canvas-add-${cand(1).id}`));
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith([placed], 1));
    expect(add.mock.calls[0]!.slice(0, 2)).toEqual([
      DOC,
      { source: 'board_item', item_id: cand(1).id, x: 390, y: 390 },
    ]);
  });

  it('press and hold picks several, then Add 2 adds both as a cluster', async () => {
    const onAdded = show();
    fireEvent(await screen.findByTestId(`canvas-add-${cand(1).id}`), 'longPress');
    fireEvent.press(screen.getByTestId(`canvas-add-${cand(2).id}`));
    fireEvent.press(screen.getByText(W.addMany(2)));
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith([placed, placed], 2));
    const [a, b] = add.mock.calls.map((c) => c[1] as { x: number; y: number });
    expect(a!.y).toBe(b!.y);
    expect(b!.x).toBeGreaterThan(a!.x);
  });

  it('names Tatva AI pictures, and a refused camera says how to allow it', async () => {
    show({ onCamera: () => Promise.resolve('denied' as const) });
    expect(await screen.findByLabelText('Idea 3, made with Tatva AI')).toBeTruthy();
    fireEvent.press(screen.getByTestId('canvas-add-camera'));
    expect(await screen.findByText(W.cameraDenied)).toBeTruthy();
  });

  it('offline: nothing can be added', async () => {
    const onAdded = show({ offline: true });
    expect(screen.getByText(W.offline)).toBeTruthy();
    fireEvent.press(await screen.findByTestId(`canvas-add-${cand(1).id}`));
    expect(add).not.toHaveBeenCalled();
    expect(onAdded).not.toHaveBeenCalled();
  });
});
