// @vitest-environment jsdom
import type { GenerateConceptsRequest, WorkspaceSettings } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seriousViolations } from '@/components/plan-studio/a11y/axe-check';
import {
  FlowIntro,
  PassBar,
  buildingStateChoices,
  flowFromParam,
  flowRequest,
  generateStep,
} from './PhotoFlows';
import { FLOW_NAMES, PHOTO_FLOWS_COPY, pictureCountLine } from './photo-flows-copy';
import { SettingsPanel } from './SettingsPanel';
import { StudioStart } from './StudioStart';
import { WS } from './workspace-copy';

/**
 * AHS-P06.6: the guided photo flows on the web (switch-gated). Nothing is uploaded or generated:
 * the presses call what the test passes in.
 */

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/studio/ai/workspace',
  useSearchParams: () => new URLSearchParams(),
}));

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
const click = (el: Element | null | undefined) =>
  act(() => {
    if (!el) throw new Error('element not found');
    (el as HTMLElement).click();
  });
const BODY: GenerateConceptsRequest = {
  settings: { photo_flow: 'room_renovation', concepts: 2 },
  concepts: 2,
  regenerate: false,
};

describe('Start a design: the three guided photo starts', () => {
  it('are not listed while the switch is off', () => {
    act(() => root.render(<StudioStart plan={false} />));
    expect(host.querySelector('[data-start="room_renovation"]')).toBeNull();
    act(() => root.render(<StudioStart plan={false} photoFlows={false} />));
    expect(host.querySelectorAll('[data-start]')).toHaveLength(1);
  });

  it('are listed after the photo start with the switch on, each opening a new design', () => {
    act(() => root.render(<StudioStart plan={false} photoFlows />));
    const starts = [...host.querySelectorAll('[data-start]')];
    expect(starts.map((a) => a.getAttribute('data-start'))).toEqual([
      'photo',
      'room_renovation',
      'old_home_renewal',
      'exterior_redesign',
    ]);
    expect(starts[3]?.getAttribute('href')).toBe(
      '/studio/ai/workspace?new=1&flow=exterior_redesign',
    );
    expect(host.textContent).toContain(FLOW_NAMES.old_home_renewal);
  });

  it('a ?flow= value is read only when it names a flow', () => {
    expect(flowFromParam('room_renovation')).toBe('room_renovation');
    expect(flowFromParam('storefront')).toBeNull();
    expect(flowFromParam(null)).toBeNull();
  });
});

describe('what each press sends', () => {
  it('Generate in a two-pass flow is the first pass; an old home without clean-up is one pass', () => {
    expect(generateStep('room_renovation', false)).toEqual({ kind: 'first' });
    expect(generateStep('old_home_renewal', true)).toEqual({ kind: 'first' });
    expect(generateStep('old_home_renewal', false)).toEqual({ kind: 'one' });
    expect(generateStep('exterior_redesign', true)).toEqual({ kind: 'one' });
    expect(generateStep(null, true)).toEqual({ kind: 'one' });
  });

  it('the first pass, Continue and Skip; a one-pass flow never carries a pass or a base', () => {
    expect(flowRequest(BODY, 'room_renovation', { kind: 'first' })).toEqual({
      ...BODY,
      photo_pass: 'clear',
    });
    expect(flowRequest(BODY, 'room_renovation', { kind: 'continue', versionId: 'v1' })).toEqual({
      ...BODY,
      base_version_id: 'v1',
    });
    expect(flowRequest(BODY, 'room_renovation', { kind: 'skip' })).toEqual(BODY);
    expect(flowRequest(BODY, 'exterior_redesign', { kind: 'first' })).toEqual(BODY);
    expect(flowRequest(BODY, null, { kind: 'continue', versionId: 'v1' })).toEqual(BODY);
  });
});

describe('the flow intro under the photo', () => {
  it('states formats and size, the picture count, and for a house front what to leave out', () => {
    act(() =>
      root.render(
        <FlowIntro
          control={{ flow: 'exterior_redesign', concepts: 3, firstPass: true, onFirstPass: null }}
          disabled={false}
        />,
      ),
    );
    expect(host.querySelector('[data-flow-intake]')?.textContent).toBe(
      'JPEG, PNG or WebP, up to 12 MB, at least 640 pixels on the short side.',
    );
    expect(host.querySelector('[data-flow-privacy]')?.textContent).toContain('house numbers');
    expect(host.querySelector('[data-flow-count]')?.textContent).toBe('This makes 3 pictures.');
  });

  it('two passes double the count; turning an old home clean-up off makes it one pass', () => {
    const onFirstPass = vi.fn();
    const render = (firstPass: boolean) =>
      act(() =>
        root.render(
          <FlowIntro
            control={{ flow: 'old_home_renewal', concepts: 1, firstPass, onFirstPass }}
            disabled={false}
          />,
        ),
      );
    render(true);
    expect(host.querySelector('[data-flow-count]')?.textContent).toBe(
      'This makes 2 pictures. 1 in each of 2 steps.',
    );
    click(host.querySelector('input[type="checkbox"]'));
    expect(onFirstPass).toHaveBeenCalledWith(false);
    render(false);
    expect(host.querySelector('[data-flow-count]')?.textContent).toBe('This makes 1 picture.');
    expect(pictureCountLine(3, 2)).toBe('This makes 6 pictures. 3 in each of 2 steps.');
  });

  it('room renovation has no clean-up switch: its first pass always runs', () => {
    act(() =>
      root.render(
        <FlowIntro
          control={{ flow: 'room_renovation', concepts: 1, firstPass: false, onFirstPass: vi.fn() }}
          disabled={false}
        />,
      ),
    );
    expect(host.querySelector('input[type="checkbox"]')).toBeNull();
    expect(host.querySelector('[data-flow-count]')?.textContent).toContain('2 pictures');
  });
});

describe('the pass bar under a first-pass picture', () => {
  it('never starts the design pass by itself; Continue needs a picked picture', async () => {
    const onContinue = vi.fn();
    const onSkip = vi.fn();
    const bar = (versionId: string | null, running = false) =>
      act(() =>
        root.render(
          <PassBar
            flow="room_renovation"
            running={running}
            versionId={versionId}
            disabled={false}
            onContinue={onContinue}
            onSkip={onSkip}
          />,
        ),
      );
    bar(null, true);
    expect(host.querySelector('[data-pass-bar="running"]')?.textContent).toBe(
      PHOTO_FLOWS_COPY.pass_one_running,
    );
    bar(null);
    expect(onContinue).not.toHaveBeenCalled();
    expect(onSkip).not.toHaveBeenCalled();
    // Disabled uses aria-disabled (the reason stays reachable); a press does nothing.
    const cont = host.querySelector<HTMLButtonElement>('[data-pass-action="continue"]');
    expect(cont?.getAttribute('aria-disabled')).toBe('true');
    click(cont);
    expect(onContinue).not.toHaveBeenCalled();
    bar('version-1');
    click(host.querySelector('[data-pass-action="continue"]'));
    expect(onContinue).toHaveBeenCalledWith('version-1');
    click(host.querySelector('[data-pass-action="skip"]'));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(await seriousViolations(host)).toEqual([]);
  });
});

describe('SettingsPanel with a flow', () => {
  const panel = (draft: WorkspaceSettings) =>
    act(() =>
      root.render(
        <SettingsPanel
          draft={draft}
          onChange={vi.fn()}
          roomTypes={[]}
          styleLoad={{ state: 'ready', items: [], auto: null }}
          cap={1}
          promptMax={1000}
          seedShown={false}
          disabled={false}
          photo={null}
          roomState
          photoFlow={
            draft.photo_flow
              ? { flow: draft.photo_flow, concepts: 1, firstPass: true, onFirstPass: vi.fn() }
              : null
          }
        />,
      ),
    );
  const titles = () => [...host.querySelectorAll('h3')].map((h) => h.textContent);

  it('a house front: photo, "What is this building now?", style, then the rest; no room type', () => {
    panel({ photo_flow: 'exterior_redesign' });
    expect(titles().slice(0, 3)).toEqual([
      WS['ws.photo.title'],
      PHOTO_FLOWS_COPY.building_state_title,
      WS['ws.style.title'],
    ]);
    expect(titles()).not.toContain(WS['ws.room.title']);
    expect(titles()).not.toContain(WS['ws.room_state.title']);
    expect(buildingStateChoices().map((c) => c.label)).toEqual([
      'Not sure',
      'Bare structure',
      'Finished, plain',
      'Old, needs renewal',
    ]);
  });

  it('a room renovation keeps the fixed order: photo, room type, room state, style', async () => {
    panel({ photo_flow: 'room_renovation' });
    expect(titles().slice(0, 4)).toEqual([
      WS['ws.photo.title'],
      WS['ws.room.title'],
      WS['ws.room_state.title'],
      WS['ws.style.title'],
    ]);
    expect(host.querySelector('[data-photo-flow="room_renovation"]')).not.toBeNull();
    expect(await seriousViolations(host)).toEqual([]);
  });

  it('copy names Tatva AI, never a bare AI, and has no em dash', () => {
    const all = [...Object.values(PHOTO_FLOWS_COPY), ...Object.values(FLOW_NAMES)];
    for (const v of all) {
      expect(v).not.toMatch(/\bAI\b(?<!Tatva AI)/);
      expect(v).not.toMatch(/—/);
    }
  });
});
