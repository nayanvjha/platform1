import { Phone3DToPage, readPhone3D } from '@tatva/contracts';
import { createBlankPlan } from '@tatva/design';
import { describe, expect, it } from 'vitest';
import { EMPTY_PAGE, nativeBridge, onAppMessage } from './bridge';

const plan = {
  ...createBlankPlan('Bridge test'),
  cameras: [
    {
      name: 'Sofa corner',
      level_id: null,
      kind: 'orbit' as const,
      target: { x_mm: 1_000, y_mm: 1_000, z_mm: 0 },
      yaw_deg: 30,
      pitch_deg: 20,
      distance_mm: 6_000,
      eye: null,
    },
  ],
};
const level = plan.levels[0]!.id;
const show = JSON.stringify({ v: 1, type: 'show', scene: plan, level_id: level });

describe('AHS-P08.2 phone 3D page bridge', () => {
  it('a real plan round-trips the contract', () => {
    expect(readPhone3D(Phone3DToPage, show)).toMatchObject({ type: 'show', level_id: level });
  });

  it('shows the plan the app sends, one floor', () => {
    const r = onAppMessage(EMPTY_PAGE, show);
    expect(r.reply).toBeNull();
    expect(r.state.levelId).toBe(level);
    expect(r.state.scene?.name).toBe('Bridge test');
  });

  it('answers failed for an unreadable message meant for it, and ignores anything else', () => {
    const bad = JSON.stringify({ v: 1, type: 'show', scene: { nope: 1 }, level_id: level });
    expect(onAppMessage(EMPTY_PAGE, bad).reply).toEqual({
      v: 1,
      type: 'failed',
      reason: 'message',
    });
    const noFloor = JSON.stringify({ v: 1, type: 'show', scene: plan, level_id: 'missing' });
    expect(onAppMessage(EMPTY_PAGE, noFloor)).toMatchObject({
      state: EMPTY_PAGE,
      reply: { type: 'failed' },
    });
    expect(onAppMessage(EMPTY_PAGE, 'webpackHotUpdate')).toEqual({
      state: EMPTY_PAGE,
      reply: null,
    });
    expect(onAppMessage(EMPTY_PAGE, { v: 1, type: 'show' })).toEqual({
      state: EMPTY_PAGE,
      reply: null,
    });
  });

  it('frame rebuilds the view and a saved view is found by name', () => {
    const shown = onAppMessage(EMPTY_PAGE, show).state;
    const framed = onAppMessage(shown, JSON.stringify({ v: 1, type: 'frame' })).state;
    expect(framed.frame).toBe(shown.frame + 1);
    const view = onAppMessage(framed, JSON.stringify({ v: 1, type: 'view', name: 'Sofa corner' }));
    expect(view.state.view?.camera.name).toBe('Sofa corner');
    expect(view.state.view?.key).toBe(1);
    const again = onAppMessage(
      view.state,
      JSON.stringify({ v: 1, type: 'view', name: 'Sofa corner' }),
    );
    expect(again.state.view?.key).toBe(2);
    expect(
      onAppMessage(view.state, JSON.stringify({ v: 1, type: 'view', name: 'Nope' })).state,
    ).toBe(view.state);
  });

  it('"Picture from this view" is counted once the plan is up, and refused before it', () => {
    const ask = JSON.stringify({ v: 1, type: 'picture' });
    expect(onAppMessage(EMPTY_PAGE, ask)).toEqual({
      state: EMPTY_PAGE,
      reply: { v: 1, type: 'picture_failed' },
    });
    const shown = onAppMessage(EMPTY_PAGE, show).state;
    const r = onAppMessage(shown, ask);
    expect(r.reply).toBeNull();
    expect(r.state.picture).toBe(shown.picture + 1);
    // The view the person turned to is the one taken: asking never moves it.
    expect({ ...r.state, picture: 0 }).toEqual({ ...shown, picture: 0 });
  });

  it('only a WebView gives the page a way to answer', () => {
    expect(nativeBridge({})).toBeNull();
    expect(nativeBridge(null)).toBeNull();
    expect(nativeBridge({ ReactNativeWebView: { postMessage: () => undefined } })).not.toBeNull();
  });
});
