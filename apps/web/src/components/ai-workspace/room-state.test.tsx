// @vitest-environment jsdom
import { WorkspaceRoomState, type WorkspaceSettings } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomStatePicker, roomStateChoices } from './RoomTypePicker';
import { SettingsPanel } from './SettingsPanel';
import { WS } from './workspace-copy';

/** AHS-P06.1: the "What is this room now?" step, shown only while `ahs_photo_tools` is on. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const radios = () => [...host.querySelectorAll('[role="radio"]')];
const click = (el: Element | undefined) =>
  act(() => {
    if (!el) throw new Error('element not found');
    (el as HTMLElement).click();
  });

describe('RoomStatePicker', () => {
  it('Not sure first, then the four states in the contract order, in Tatva words', () => {
    expect(roomStateChoices().map((c) => c.value)).toEqual([null, ...WorkspaceRoomState.options]);
    const onChange = vi.fn();
    act(() => root.render(<RoomStatePicker value={null} onChange={onChange} disabled={false} />));
    expect(radios().map((r) => r.textContent)).toEqual([
      'Not sure',
      'Bare shell',
      'Finished, empty',
      'Furnished',
      'Old, needs renewal',
    ]);
    expect(host.querySelector('[role="radiogroup"]')?.getAttribute('aria-label')).toBe(
      WS['ws.room_state.title'],
    );
    click(radios().find((r) => r.textContent === 'Bare shell'));
    expect(onChange).toHaveBeenCalledWith('bare_shell');
  });

  it('its copy names Tatva AI, never a bare AI', () => {
    for (const [k, v] of Object.entries(WS).filter(([k]) => k.startsWith('ws.room_state.')))
      expect(v, k).not.toMatch(/\bAI\b(?<!Tatva AI)/);
    expect(WS['ws.room_state.help']).toContain('Tatva AI');
  });
});

describe('SettingsPanel: the room state step', () => {
  const panel = (draft: WorkspaceSettings, roomState: boolean | undefined, onChange = vi.fn()) => {
    act(() =>
      root.render(
        <SettingsPanel
          draft={draft}
          onChange={onChange}
          roomTypes={[]}
          styleLoad={{ state: 'ready', items: [], auto: null }}
          cap={1}
          promptMax={1000}
          seedShown={false}
          disabled={false}
          photo={null}
          {...(roomState === undefined ? {} : { roomState })}
        />,
      ),
    );
    return onChange;
  };

  it('is hidden by default and while the switch is off', () => {
    panel({}, undefined);
    expect(host.textContent).not.toContain(WS['ws.room_state.title']);
    panel({ room_state: 'old' }, false);
    expect(host.textContent).not.toContain(WS['ws.room_state.title']);
  });

  it('shows under the room type when on; picking sets it and Not sure removes it', () => {
    const onChange = panel({ room_type: 'living' }, true);
    const titles = [...host.querySelectorAll('h3')].map((h) => h.textContent);
    // Step 3 of the fixed order: photo, room type, room state, style.
    expect(titles.slice(0, 4)).toEqual([
      WS['ws.photo.title'],
      WS['ws.room.title'],
      WS['ws.room_state.title'],
      WS['ws.style.title'],
    ]);
    click(radios().find((r) => r.textContent === 'Finished, empty'));
    expect(onChange).toHaveBeenLastCalledWith({
      room_type: 'living',
      room_state: 'finished_empty',
    });
    const again = panel({ room_type: 'living', room_state: 'old' }, true);
    click(radios().find((r) => r.textContent === 'Not sure'));
    expect(again).toHaveBeenLastCalledWith({ room_type: 'living' });
  });
});
