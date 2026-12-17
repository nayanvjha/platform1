// @vitest-environment jsdom
import { BENCHMARK_HOME } from '@tatva/design';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { View3DExtras, View3DPick } from '../View3D';
import { Phone3DPage } from './Phone3DPage';

let props: { pick: View3DPick; extras: View3DExtras };
vi.mock('../View3DLazy', () => ({
  View3D: (p: typeof props) => {
    props = p;
    return <p>{p.pick.words ?? 'Nothing marked'}</p>;
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLElement;
const sent: { type: string }[] = [];
const app = (msg: unknown) =>
  act(() => {
    document.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(msg) }));
  });

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  sent.length = 0;
  vi.useFakeTimers();
  (window as unknown as { ReactNativeWebView: unknown }).ReactNativeWebView = {
    postMessage: (s: string) => sent.push(JSON.parse(s) as { type: string }),
  };
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const LEVEL = BENCHMARK_HOME.levels[0]!.id;
const room = BENCHMARK_HOME.rooms.find((r) => r.level_id === LEVEL)!;

describe('the phone 3D page: what a tap marks (065)', () => {
  const open = () => {
    act(() => root.render(<Phone3DPage testHook={false} />));
    app({ v: 1, type: 'show', scene: BENCHMARK_HOME, level_id: LEVEL });
  };

  it('keeps its own controls, marks what is tapped and says it', () => {
    open();
    expect(props.pick.viewer).toBe(true);
    expect(host.textContent).toBe('Nothing marked');
    act(() => props.pick.onSelect([{ kind: 'room', id: room.id }], false));
    expect(host.textContent).toBe(`${room.name} selected`);
    act(() => props.pick.onSelect([], false));
    expect(host.textContent).toBe('Nothing marked');
  });

  it('a picture is taken without the mark', () => {
    open();
    act(() => props.pick.onSelect([{ kind: 'room', id: room.id }], false));
    const words: (string | null)[] = [];
    props.extras.onCaptureReady?.(() => {
      words.push(props.pick.words);
      return null;
    });
    app({ v: 1, type: 'picture' });
    expect(words).toEqual([]);
    act(() => void vi.advanceTimersByTime(200));
    expect(words).toEqual([null]);
    expect(sent.map((m) => m.type)).toContain('picture_failed');
  });
});
