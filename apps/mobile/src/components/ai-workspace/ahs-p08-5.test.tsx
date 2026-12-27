import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { workspaceRoomTypeList, type WorkspaceSettings } from '@tatva/contracts';
import { useState } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { State } from 'react-native-gesture-handler';
import type { Features } from '@/lib/features';
import { ProjectPayload, type StyleLoad } from '@/lib/workspace';
import {
  WS_AUTO_STYLE,
  wsEdit,
  wsProject,
  wsStyles,
  wsVersion,
} from '@/lib/testing/workspace-fixtures';
import { DesignCanvas } from './DesignCanvas';
import { GenerateBar } from './GenerateBar';
import { OutsideMarkLine } from './OutsideMarkLine';
import { ResultActionRow } from './ResultActions';
import { RoomStatePicker, roomStateChoices } from './RoomTypePicker';
import { SettingsPanel } from './SettingsPanel';
import { VersionList } from './VersionList';
import { ideaStep, photoToolsOn, staleFrom } from './photo-tools';
import { generateRequest, type GenState, type ResultActions } from './workspace-model';

// AHS-P08.5: the AHS-P06 photo tools on the phone, behind `ahs_photo_tools`. Every id, plan
// version and picture below is a TEST FIXTURE, not Tatva AI output.

jest.mock('@/lib/session/store', () => ({ sessionStore: { get: () => Promise.resolve('token') } }));
jest.mock('@/components/ai/PrivateImage', () => ({ PrivateImage: () => null }));

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const wrap = (ui: React.ReactElement) =>
  render(<SafeAreaProvider initialMetrics={metrics}>{ui}</SafeAreaProvider>);
const checked = (el: { props: unknown }) =>
  (el.props as { accessibilityState: { checked?: boolean } }).accessibilityState.checked;
const isDisabled = (el: { props: unknown }) =>
  (el.props as { accessibilityState: { disabled?: boolean } }).accessibilityState.disabled;
const ready = (): StyleLoad => ({
  state: 'ready',
  items: wsStyles(),
  auto: WS_AUTO_STYLE,
  retry: () => undefined,
});
const state = (s: 'on' | 'off' | 'not_set_up'): Features => ({
  ahs_photo_tools: { state: s, missing: [] },
});

describe('the switch (fails closed)', () => {
  it('on only when the server answers on; not set up, off and no answer yet are off', () => {
    expect(photoToolsOn({})).toBe(false);
    expect(photoToolsOn(state('off'))).toBe(false);
    expect(photoToolsOn(state('not_set_up'))).toBe(false);
    expect(photoToolsOn(state('on'))).toBe(true);
  });
});

describe('payload (an installed phone reads the photo tools fields)', () => {
  it('room_state, source, stale and outside_mark parse through the phone schema', () => {
    const v = wsVersion(2, { source: { plan_id: wsVersion(9).id, plan_version: 12 }, stale: true });
    const payload = wsProject({
      settings: { room_state: 'bare_shell' },
      versions: [wsVersion(1, { kind: 'original', made_with_ai: false, run_id: null }), v],
      edits_state: 'on',
      edits: [wsEdit({ outside_mark: 'repainted' })],
    });
    const parsed = ProjectPayload.safeParse(payload);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.settings.room_state).toBe('bare_shell');
    expect(parsed.data.versions[1]?.stale).toBe(true);
    expect(parsed.data.edits[0]?.outside_mark).toBe('repainted');
  });
});

describe('room state step', () => {
  function Panel({
    roomState,
    onLatest,
  }: {
    roomState?: boolean;
    onLatest: (s: WorkspaceSettings) => void;
  }) {
    const [draft, setDraft] = useState<WorkspaceSettings>({});
    return (
      <SettingsPanel
        roomState={roomState}
        draft={draft}
        onChange={(n) => {
          onLatest(n);
          setDraft(n);
        }}
        roomTypes={workspaceRoomTypeList().items}
        styleLoad={ready()}
        cap={4}
        promptMax={1000}
        seedShown={false}
        disabled={false}
        photo={null}
      />
    );
  }

  it('switch off: the settings are as before (no room state step)', () => {
    wrap(<Panel onLatest={() => undefined} />);
    expect(screen.queryByTestId('ws-room-state')).toBeNull();
    expect(screen.queryByText('What is this room now?')).toBeNull();
  });

  it('switch on: Not sure first, then the four states; a choice goes in the request', () => {
    let latest: WorkspaceSettings = {};
    wrap(<Panel roomState onLatest={(s) => (latest = s)} />);
    expect(roomStateChoices().map((c) => c.label)).toEqual([
      'Not sure',
      'Bare shell',
      'Finished, empty',
      'Furnished',
      'Old, needs renewal',
    ]);
    expect(checked(screen.getByRole('radio', { name: 'Not sure' }))).toBe(true);
    fireEvent.press(screen.getByRole('radio', { name: 'Old, needs renewal' }));
    expect(latest.room_state).toBe('old');
    expect(
      generateRequest(latest, { cap: 4, seedSupported: false, regenerate: false }).settings
        .room_state,
    ).toBe('old');
    // "Not sure" removes the key, as on the web.
    fireEvent.press(screen.getByRole('radio', { name: 'Not sure' }));
    expect('room_state' in latest).toBe(false);
  });

  it('read only: the choices do not change', () => {
    const onChange = jest.fn();
    wrap(<RoomStatePicker value="furnished" onChange={onChange} disabled />);
    fireEvent.press(screen.getByRole('radio', { name: 'Bare shell' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(checked(screen.getByRole('radio', { name: 'Furnished' }))).toBe(true);
  });
});

describe('sticky bar', () => {
  const gen: GenState = {
    label: 'Generate',
    line: 'Uses 1 of 4 left until 30 Nov',
    disabled: false,
    action: 'generate',
  };

  it('switch off: Generate alone, as before', () => {
    wrap(<GenerateBar state={gen} onPress={jest.fn()} />);
    expect(screen.queryByTestId('ws-change-photo')).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('switch on: Change photo (secondary) beside Generate, the quota as one line', () => {
    const change = jest.fn();
    const press = jest.fn();
    wrap(
      <GenerateBar
        state={gen}
        onPress={press}
        changePhoto={{ disabled: false, onPress: change }}
      />,
    );
    expect(
      screen
        .getAllByRole('button')
        .map((b) => (b.props as { accessibilityLabel: string }).accessibilityLabel),
    ).toEqual(['Change photo', 'Generate']);
    expect(screen.getAllByTestId('ws-generate-line')).toHaveLength(1);
    fireEvent.press(screen.getByTestId('ws-change-photo'));
    fireEvent.press(screen.getByTestId('ws-generate'));
    expect(change).toHaveBeenCalledTimes(1);
    expect(press).toHaveBeenCalledTimes(1);
  });

  it('not set up: Generate is off with the reason', () => {
    wrap(
      <GenerateBar
        state={{ label: 'Generate', line: 'Not set up yet', disabled: true, action: 'none' }}
        onPress={jest.fn()}
        changePhoto={{ disabled: false, onPress: jest.fn() }}
      />,
    );
    expect(isDisabled(screen.getByTestId('ws-generate'))).toBe(true);
    expect(screen.getByTestId('ws-generate-line').props.children).toBe('Not set up yet');
  });
});

describe('result actions', () => {
  const actions = (over: Partial<ResultActions> = {}): ResultActions => ({
    save: 'save',
    share: false,
    download: false,
    refine: true,
    moreLike: true,
    ...over,
  });
  const handlers = () => ({
    onSave: jest.fn(),
    onShare: jest.fn(),
    onDownload: jest.fn(),
    onRefine: jest.fn(),
    onMoreLike: jest.fn(),
  });

  it('switch on: Save, Continue from this and More; Refine and More like this in More', () => {
    const h = handlers();
    const onAdd = jest.fn();
    const onContinue = jest.fn();
    const onEdit = jest.fn();
    wrap(
      <ResultActionRow
        actions={actions()}
        readOnly={false}
        review={undefined}
        saving={false}
        moreLike={{ disabled: false, line: 'Uses 1 of 4 left until 30 Nov' }}
        edit={{ notSetUp: false, onEdit }}
        photo={{ onContinue, notSetUp: false }}
        project={{ note: 'Saved to My home.', onAdd }}
        {...h}
      />,
    );
    expect(
      screen
        .getAllByRole('button')
        .map((b) => (b.props as { accessibilityLabel: string }).accessibilityLabel),
    ).toEqual(['Save design', 'Continue from this', 'More for this design']);
    // Said even when More is closed again.
    expect(screen.getByText('Saved to My home.')).toBeTruthy();
    fireEvent.press(screen.getByTestId('ws-continue'));
    expect(onContinue).toHaveBeenCalledTimes(1);
    fireEvent.press(screen.getByTestId('ws-more'));
    expect(screen.getByRole('button', { name: 'Refine with Tatva AI' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'More like this' })).toBeTruthy();
    // "Change one part" is the main row's Continue from this, not offered twice.
    expect(screen.queryByRole('button', { name: 'Change one part' })).toBeNull();
    fireEvent.press(screen.getByTestId('ws-more-like'));
    expect(h.onMoreLike).toHaveBeenCalledTimes(1);
    fireEvent.press(screen.getByRole('button', { name: 'Add to a home project' }));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('switch on, edits not set up: Continue from this is off with the reason', () => {
    wrap(
      <ResultActionRow
        actions={actions()}
        readOnly={false}
        review={undefined}
        saving={false}
        moreLike={{ disabled: false, line: null }}
        photo={{ onContinue: jest.fn(), notSetUp: true }}
        {...handlers()}
      />,
    );
    const b = screen.getByTestId('ws-continue');
    expect(isDisabled(b)).toBe(true);
    expect(b.props.accessibilityHint).toBe('Changing one part is not set up yet.');
  });
});

describe('stale mark', () => {
  const plan = wsVersion(9).id;
  const V1 = wsVersion(1, { kind: 'original', made_with_ai: false, run_id: null });
  const V2 = wsVersion(2, { source: { plan_id: plan, plan_version: 12 }, stale: true });
  const V3 = wsVersion(3, { source: { plan_id: plan, plan_version: 13 }, stale: false });

  it('staleFrom: the plan version only when the server marked it stale', () => {
    expect(staleFrom(V2)).toBe(12);
    expect(staleFrom(V3)).toBeNull();
    expect(staleFrom(wsVersion(4, { stale: true, source: null }))).toBeNull();
  });

  const list = (photoTools: boolean) =>
    wrap(
      <VersionList
        versions={[V1, V2, V3]}
        currentId={V3.id}
        selectedId={V2.id}
        onView={jest.fn()}
        photoTools={photoTools}
      />,
    );

  it('switch on: "Out of date, made from v12" in words on the thumbnail and the selected line', () => {
    list(true);
    expect(screen.getByTestId(`ws-version-${V2.id}`).props.accessibilityLabel).toContain(
      'Out of date, made from v12',
    );
    expect(screen.getByTestId(`ws-version-${V3.id}`).props.accessibilityLabel).not.toContain(
      'Out of date',
    );
    expect(screen.getByTestId('ws-version-stale').props.children).toBe(
      'Out of date, made from v12',
    );
  });

  it('switch off: no stale words', () => {
    list(false);
    expect(screen.queryByTestId('ws-version-stale')).toBeNull();
    expect(screen.queryByText(/Out of date/)).toBeNull();
  });
});

describe('preservation line', () => {
  it('unchanged and repainted in words with an icon; nothing when the check did not run', () => {
    const a = wrap(<OutsideMarkLine mark="unchanged" />);
    expect(screen.getByText('Outside your mark: unchanged.')).toBeTruthy();
    a.unmount();
    const b = wrap(<OutsideMarkLine mark="repainted" />);
    expect(screen.getByTestId('ws-outside-mark-repainted')).toBeTruthy();
    expect(screen.getByText(/Tatva kept them as they were/)).toBeTruthy();
    b.unmount();
    wrap(<OutsideMarkLine mark={undefined} />);
    expect(screen.queryByText(/Outside your mark/)).toBeNull();
  });
});

describe('results: the label and swiping between ideas', () => {
  const image = { fileId: wsVersion(5).file_id, label: 'Concept 2', ai: true };

  it('switch off: the same label line and no swipe hint', () => {
    wrap(<DesignCanvas image={image} beforeFileId={null} compare={false} />);
    expect(screen.getByText('Tatva AI image')).toBeTruthy();
    expect(screen.getByTestId('ws-canvas-stage').props.accessibilityHint).toBeUndefined();
  });

  it('switch on: what the picture is, under it; a swipe left is the next idea', () => {
    const onSwipe = jest.fn();
    wrap(
      <DesignCanvas
        image={image}
        beforeFileId={null}
        compare={false}
        photo={{ beforeIsOriginal: true, onSwipe }}
      />,
    );
    expect(screen.getByText('Tatva AI image')).toBeTruthy();
    expect(screen.getByText('Level 1: Visual idea only')).toBeTruthy();
    expect(screen.getByTestId('ws-canvas-stage').props.accessibilityHint).toMatch(/^Swipe left/);
    act(() =>
      fireGestureHandler(getByGestureTestId('ws-canvas-swipe-next'), [
        { state: State.BEGAN },
        { state: State.ACTIVE },
        { state: State.END },
      ]),
    );
    expect(onSwipe).toHaveBeenCalledWith(1);
    act(() =>
      fireGestureHandler(getByGestureTestId('ws-canvas-swipe-previous'), [
        { state: State.BEGAN },
        { state: State.ACTIVE },
        { state: State.END },
      ]),
    );
    expect(onSwipe).toHaveBeenLastCalledWith(-1);
  });

  it('ideaStep: next and previous, null at the ends or when not in the list', () => {
    const ids = ['a', 'b', 'c'];
    expect(ideaStep(ids, 'a', 1)).toBe('b');
    expect(ideaStep(ids, 'b', -1)).toBe('a');
    expect(ideaStep(ids, 'c', 1)).toBeNull();
    expect(ideaStep(ids, 'a', -1)).toBeNull();
    expect(ideaStep(ids, 'x', 1)).toBeNull();
    expect(ideaStep(ids, null, 1)).toBeNull();
  });
});

describe('AI-08 FR-2: before and after works with pinch zoom', () => {
  const ID = '00000000-0000-4000-8000-000000000001';
  const image = { fileId: ID.replace(/1$/, '2'), label: 'Concept 1', ai: true };
  const hidden = { includeHiddenElements: true };
  const styleOf = (id: string): ViewStyle =>
    StyleSheet.flatten(screen.getByTestId(id, hidden).props.style as StyleProp<ViewStyle>);
  const zoomOf = (id: string) =>
    Object.assign({}, ...(styleOf(id).transform as unknown as object[])) as {
      scale: number;
      translateX: number;
      translateY: number;
    };
  const divider = () =>
    (
      screen.getByTestId('before-after-divider').props as {
        accessibilityValue: { now: number };
      }
    ).accessibilityValue.now;
  // The gestures of a new render are taken up just after it, as on the phone.
  const settle = () =>
    act(async () => {
      for (let i = 0; i < 4; i += 1) await Promise.resolve();
    });
  const compare = async () => {
    wrap(<DesignCanvas image={image} beforeFileId={ID} compare />);
    fireEvent(screen.getByTestId('before-after-frame'), 'layout', {
      nativeEvent: { layout: { width: 400, height: 300 } },
    });
    await settle();
  };
  const pinch = (from: number, to: number, scale: number) =>
    act(() => {
      fireGestureHandler(getByGestureTestId('before-after-pinch'), [
        { state: State.BEGAN, focalX: from, focalY: 150, scale: 1 },
        { state: State.ACTIVE, focalX: from, focalY: 150, scale: 1 },
        { state: State.ACTIVE, focalX: to, focalY: 150, scale },
        { state: State.END, focalX: to, focalY: 150, scale },
      ]);
    });

  it('two fingers zoom both pictures as one and leave the divider where it was', async () => {
    await compare();
    pinch(200, 250, 2);
    // What was in the middle of the two fingers is still there: 50 to the right.
    expect(zoomOf('before-after-under')).toEqual({ translateX: 50, translateY: 0, scale: 2 });
    expect(zoomOf('before-after-over')).toEqual(zoomOf('before-after-under'));
    expect(divider()).toBe(50);
  });

  it('zoomed, a finger beside the divider moves the pictures and one on it moves the divider', async () => {
    await compare();
    act(() => {
      fireEvent(screen.getByTestId('before-after-divider'), 'accessibilityAction', {
        nativeEvent: { actionName: 'zoom_in' },
      });
    });
    act(() => {
      fireEvent(screen.getByTestId('before-after-divider'), 'accessibilityAction', {
        nativeEvent: { actionName: 'zoom_in' },
      });
    });
    expect(zoomOf('before-after-under')).toEqual({ translateX: 0, translateY: 0, scale: 2 });
    await settle();
    act(() => {
      fireGestureHandler(getByGestureTestId('before-after-pan'), [
        { state: State.BEGAN, x: 60, translationX: 0, translationY: 0 },
        { state: State.ACTIVE, x: 60, translationX: 0, translationY: 0 },
        { state: State.ACTIVE, x: 100, translationX: 40, translationY: 10 },
        { state: State.END, x: 100, translationX: 40, translationY: 10 },
      ]);
    });
    expect(zoomOf('before-after-under')).toEqual({ translateX: 40, translateY: 10, scale: 2 });
    expect(divider()).toBe(50);
    await settle();
    act(() => {
      fireGestureHandler(getByGestureTestId('before-after-pan'), [
        { state: State.BEGAN, x: 205, translationX: 0, translationY: 0 },
        { state: State.ACTIVE, x: 205, translationX: 0, translationY: 0 },
        { state: State.ACTIVE, x: 300, translationX: 95, translationY: 0 },
        { state: State.END, x: 300, translationX: 95, translationY: 0 },
      ]);
    });
    // The photo is the clipped side, so its share is 75 and the design's is 25.
    expect(divider()).toBe(25);
    expect(zoomOf('before-after-under')).toEqual({ translateX: 40, translateY: 10, scale: 2 });
  });
});
