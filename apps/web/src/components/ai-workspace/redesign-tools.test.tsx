// @vitest-environment jsdom
import { WorkspaceBaseKind, WorkspaceRedesignTool, type WorkspaceSettings } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seriousViolations } from '@/components/plan-studio/a11y/axe-check';
import {
  BaseKindPicker,
  baseKindChoices,
  redesignToolChoices,
  redesignToolHelp,
} from './RedesignToolPicker';
import { REDESIGN_TOOLS_COPY } from './reference-tools-copy';
import { SettingsPanel } from './SettingsPanel';
import { WS } from './workspace-copy';

/**
 * AHS-P06.5 part 2: "What is the picture?" and "What should Tatva AI do?", shown only while
 * `ahs_photo_tools` is on. Nothing is uploaded or generated.
 */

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

describe('the redesign tool choices', () => {
  it('a photo and restyle first (absent), then the contract values in order', () => {
    expect(baseKindChoices().map((c) => c.value)).toEqual([null, ...WorkspaceBaseKind.options]);
    expect(redesignToolChoices().map((c) => c.value)).toEqual([
      null,
      ...WorkspaceRedesignTool.options,
    ]);
    expect(redesignToolChoices().map((c) => c.label)).toEqual([
      'Restyle the whole room',
      'Take the style from my picture',
      'Furnish with my items',
      'Change soft furnishings only',
    ]);
    for (const t of [null, ...WorkspaceRedesignTool.options])
      expect(redesignToolHelp(t).length).toBeGreaterThan(0);
  });

  it('its copy names Tatva AI, never a bare AI, and has no em dash', () => {
    for (const [k, v] of Object.entries(REDESIGN_TOOLS_COPY)) {
      expect(v, k).not.toMatch(/\bAI\b(?<!Tatva AI)/);
      expect(v, k).not.toMatch(/—/);
    }
    expect(REDESIGN_TOOLS_COPY.help_furnish_with_items).toContain('Tatva AI visual idea');
  });

  it('the base picker picks by click and is accessible', async () => {
    const onChange = vi.fn();
    act(() => root.render(<BaseKindPicker value={null} onChange={onChange} disabled={false} />));
    expect(radios().map((r) => r.textContent)).toEqual([
      'A photo',
      'A hand sketch',
      'A white 3D model',
    ]);
    click(radios().find((r) => r.textContent === 'A hand sketch'));
    expect(onChange).toHaveBeenCalledWith('sketch');
    expect(await seriousViolations(host)).toEqual([]);
  });
});

describe('SettingsPanel: the redesign tools', () => {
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
    expect(host.textContent).not.toContain(REDESIGN_TOOLS_COPY.tool_title);
    panel({ photo_tool: 'soft_furnishing', base_kind: 'sketch' }, false);
    expect(host.textContent).not.toContain(REDESIGN_TOOLS_COPY.tool_title);
    expect(host.textContent).not.toContain(REDESIGN_TOOLS_COPY.base_title);
  });

  it('shows after the style when on; picking sets it and the first choice removes it', () => {
    const onChange = panel({ room_type: 'living' }, true);
    const titles = [...host.querySelectorAll('h3')].map((h) => h.textContent);
    // The fixed order keeps photo, room type, room state, style first.
    expect(titles.slice(0, 6)).toEqual([
      WS['ws.photo.title'],
      WS['ws.room.title'],
      WS['ws.room_state.title'],
      WS['ws.style.title'],
      REDESIGN_TOOLS_COPY.base_title,
      REDESIGN_TOOLS_COPY.tool_title,
    ]);
    click(radios().find((r) => r.textContent === 'Furnish with my items'));
    expect(onChange).toHaveBeenLastCalledWith({
      room_type: 'living',
      photo_tool: 'furnish_with_items',
    });
    click(radios().find((r) => r.textContent === 'A white 3D model'));
    expect(onChange).toHaveBeenLastCalledWith({ room_type: 'living', base_kind: 'white_model' });
    const again = panel({ room_type: 'living', photo_tool: 'soft_furnishing' }, true);
    expect(host.textContent).toContain(REDESIGN_TOOLS_COPY.help_soft_furnishing);
    click(radios().find((r) => r.textContent === 'Restyle the whole room'));
    expect(again).toHaveBeenLastCalledWith({ room_type: 'living' });
  });
});
