import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { STAGE_SIDE } from './MaskEditor';
import {
  EditKeepSurface,
  WorkspacePhotoFlow,
  WorkspaceBaseKind,
  WorkspaceRedesignTool,
  type EditRegionRequest,
  type WorkspaceProject,
  type WorkspaceSettings,
} from '@tatva/contracts';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { wsId, wsProject, wsVersion } from '@/lib/testing/workspace-fixtures';
import { ProjectPayload, type WsResult } from '@/lib/workspace';
import { useRegionEdit } from './RegionEdit';
import {
  RedesignToolSections,
  baseKindChoices,
  redesignToolChoices,
  redesignToolHelp,
} from './RedesignToolPicker';
import { t } from './workspace-copy';

// AHS-P08.5b: the web's photo tools on the phone (AHS-P06.3 keep unchanged and soft edge, AHS-P06.5
// part 2 redesign tool picker, AHS-P06.6 `photo_flow` in the phone's strict project schema). Every
// id and word below is a TEST FIXTURE, not Tatva AI output.

jest.mock('@/lib/session/store', () => ({ sessionStore: { get: () => Promise.resolve('token') } }));
jest.mock('@/components/ai/PrivateImage', () => ({ PrivateImage: () => null }));

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const checked = (el: { props: unknown }) =>
  (el.props as { accessibilityState: { checked?: boolean } }).accessibilityState.checked;
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
};

describe('photo_flow in the phone project schema (gate on turning ahs_photo_tools on)', () => {
  it.each(WorkspacePhotoFlow.options)('a project carrying photo_flow %s parses', (flow) => {
    const parsed = ProjectPayload.safeParse(wsProject({ settings: { photo_flow: flow } }));
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.settings.photo_flow).toBe(flow);
  });

  it('a project carrying every photo tools setting parses and keeps each value', () => {
    const settings: WorkspaceSettings = {
      room_state: 'old',
      photo_tool: 'furnish_with_items',
      base_kind: 'sketch',
      photo_flow: 'old_home_renewal',
    };
    const parsed = ProjectPayload.safeParse(wsProject({ settings }));
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.settings).toMatchObject(settings);
  });

  it('a project without photo_flow still parses, and the key stays absent', () => {
    const parsed = ProjectPayload.safeParse(wsProject({ settings: { room_state: 'furnished' } }));
    expect(parsed.success).toBe(true);
    if (parsed.success) expect('photo_flow' in parsed.data.settings).toBe(false);
  });

  it('the schema is the contracts one: a flow the contracts do not know is refused', () => {
    const bad = wsProject({ settings: { photo_flow: 'garden' as never } });
    expect(ProjectPayload.safeParse(bad).success).toBe(false);
  });
});

describe('redesign tool picker', () => {
  const wrap = (ui: React.ReactElement) =>
    render(<SafeAreaProvider initialMetrics={metrics}>{ui}</SafeAreaProvider>);

  function Harness({
    start,
    seen,
  }: {
    start: WorkspaceSettings;
    seen: { last: WorkspaceSettings };
  }) {
    const [draft, setDraft] = useState<WorkspaceSettings>(start);
    seen.last = draft;
    return <RedesignToolSections draft={draft} onChange={setDraft} disabled={false} />;
  }

  it('the choices are the contracts values, a photo and restyle first', () => {
    expect(baseKindChoices().map((c) => c.value)).toEqual(['unset', ...WorkspaceBaseKind.options]);
    expect(redesignToolChoices().map((c) => c.value)).toEqual([
      'unset',
      ...WorkspaceRedesignTool.options,
    ]);
    expect(redesignToolHelp(undefined)).toBe(t('ws.redesign.help_restyle'));
    expect(redesignToolHelp('soft_furnishing')).toBe(t('ws.redesign.help_soft_furnishing'));
  });

  it('picking sets the key, "A photo" and "Restyle" remove it, and photo_flow is kept', () => {
    const seen = { last: {} as WorkspaceSettings };
    wrap(<Harness start={{ photo_flow: 'room_renovation' }} seen={seen} />);
    expect(checked(screen.getByRole('radio', { name: 'A photo' }))).toBe(true);
    expect(checked(screen.getByRole('radio', { name: 'Restyle the whole room' }))).toBe(true);
    fireEvent.press(screen.getByRole('radio', { name: 'A hand sketch' }));
    fireEvent.press(screen.getByRole('radio', { name: 'Furnish with my items' }));
    expect(seen.last).toEqual({
      photo_flow: 'room_renovation',
      base_kind: 'sketch',
      photo_tool: 'furnish_with_items',
    });
    expect(screen.getByTestId('ws-photo-tool-help')).toHaveTextContent(
      t('ws.redesign.help_furnish_with_items'),
    );
    fireEvent.press(screen.getByRole('radio', { name: 'A photo' }));
    fireEvent.press(screen.getByRole('radio', { name: 'Restyle the whole room' }));
    expect(seen.last).toEqual({ photo_flow: 'room_renovation' });
  });

  it('says "Tatva AI", never a bare "AI"', () => {
    const words = [
      ...WorkspaceBaseKind.options.map((v) => t(`ws.redesign.base_${v}`)),
      t('ws.redesign.base_help'),
      t('ws.redesign.tool_title'),
      ...WorkspaceRedesignTool.options.map((v) => t(`ws.redesign.help_${v}`)),
    ].join(' ');
    expect(words.replace(/Tatva AI/g, '')).not.toMatch(/\bAI\b/);
    expect(words).not.toContain('—');
  });
});

describe('keep unchanged and soft edge on the edit', () => {
  type StartEdit = (b: EditRegionRequest) => Promise<WsResult<{ edit_id: string; run_id: string }>>;
  const base = wsVersion(1, { is_current: true });
  const project = (): WorkspaceProject =>
    wsProject({
      versions: [base],
      current_version_id: base.id,
      edits_state: 'on',
      edit_uses: { remaining: 3, reset_at: '2026-11-30T00:00:00.000Z' },
    });

  function Flow({
    p,
    ws,
    photoTools,
  }: {
    p: WorkspaceProject;
    ws: { startEdit: StartEdit; startSegments: jest.Mock; select: jest.Mock };
    photoTools: boolean;
  }) {
    const edit = useRegionEdit({
      ws,
      online: true,
      withConsent: (run) => run(),
      askConsent: jest.fn(),
      reloadAi: () => undefined,
      onCompare: () => undefined,
      photoTools,
    });
    const pc = edit.pieces(p);
    return (
      <View>
        <Pressable testID="open" onPress={() => edit.start(p.versions[0]!)} />
        {pc.canvas}
        {pc.settings()}
        {pc.footer()}
      </View>
    );
  }

  const setup = (photoTools: boolean) => {
    const ws = {
      startEdit: jest.fn<ReturnType<StartEdit>, Parameters<StartEdit>>(),
      startSegments: jest.fn(),
      select: jest.fn(),
    };
    render(<Flow p={project()} ws={ws} photoTools={photoTools} />);
    fireEvent.press(screen.getByTestId('open'));
    act(() => {
      fireEvent(screen.getByTestId('ws-mask-stage'), 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 400 + 2 * STAGE_SIDE, height: 300 } },
      });
    });
    act(() => {
      fireGestureHandler(getByGestureTestId('ws-mask-paint'), [
        { state: State.BEGAN, x: STAGE_SIDE + 100, y: 150 },
        { state: State.ACTIVE, x: STAGE_SIDE + 100, y: 150 },
        { x: STAGE_SIDE + 300, y: 150 },
        { state: State.END, x: STAGE_SIDE + 300, y: 150 },
      ]);
    });
    fireEvent.changeText(screen.getByTestId('ws-edit-instruction'), 'make the sofa deep olive');
    return ws;
  };
  const apply = async () => {
    await act(async () => {
      fireEvent.press(screen.getByTestId('ws-edit-apply'));
      await Promise.resolve();
    });
    await flush();
  };
  const ok = { ok: true, data: { edit_id: wsId(200), run_id: wsId(201) } } as const;

  it('switch off: no controls and neither field is sent', async () => {
    const ws = setup(false);
    expect(screen.queryByTestId('ws-edit-keep')).toBeNull();
    expect(screen.queryByTestId('ws-edit-soft-edge')).toBeNull();
    ws.startEdit.mockResolvedValueOnce(ok);
    await apply();
    const body = ws.startEdit.mock.calls[0]![0];
    expect(body).not.toHaveProperty('soft_edge');
    expect(body).not.toHaveProperty('keep');
  });

  it('switch on: soft edge starts on, nothing is kept, and the web request fields are sent', async () => {
    const ws = setup(true);
    expect(checked(screen.getByTestId('ws-edit-soft-edge'))).toBe(true);
    EditKeepSurface.options.forEach((k) =>
      expect(checked(screen.getByTestId(`ws-edit-keep-${k}`))).toBe(false),
    );
    ws.startEdit.mockResolvedValueOnce(ok);
    await apply();
    const body = ws.startEdit.mock.calls[0]![0];
    expect(body.soft_edge).toBe(true);
    expect(body).not.toHaveProperty('keep');
  });

  it('kept surfaces go in the contracts order and soft edge off sends false', async () => {
    const ws = setup(true);
    fireEvent.press(screen.getByTestId('ws-edit-keep-floor'));
    fireEvent.press(screen.getByTestId('ws-edit-keep-walls'));
    fireEvent.press(screen.getByTestId('ws-edit-soft-edge'));
    expect(checked(screen.getByTestId('ws-edit-soft-edge'))).toBe(false);
    expect(screen.queryByTestId('ws-edit-soft-edge-help')).toBeNull();
    ws.startEdit.mockResolvedValueOnce(ok);
    await apply();
    const body = ws.startEdit.mock.calls[0]![0];
    expect(body.keep).toEqual(['walls', 'floor']);
    expect(body.soft_edge).toBe(false);
    expect(() => EditKeepSurface.array().parse(body.keep)).not.toThrow();
  });

  it('un-ticking a surface removes it; changing a choice after a lost answer gets a fresh nonce', async () => {
    const ws = setup(true);
    fireEvent.press(screen.getByTestId('ws-edit-keep-ceiling'));
    ws.startEdit.mockResolvedValueOnce({ ok: false, status: 0, code: 'NETWORK', details: {} });
    await apply();
    const first = ws.startEdit.mock.calls[0]![0];
    fireEvent.press(screen.getByTestId('ws-edit-keep-ceiling'));
    ws.startEdit.mockResolvedValueOnce(ok);
    await apply();
    const second = ws.startEdit.mock.calls[1]![0];
    expect(first.keep).toEqual(['ceiling']);
    expect(second).not.toHaveProperty('keep');
    expect(second.nonce).not.toBe(first.nonce);
  });
});
