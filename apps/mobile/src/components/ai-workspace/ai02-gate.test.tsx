import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, type ViewStyle } from 'react-native';
import { AI_GATE_COPY, WorkspaceRun, type GateVerdict } from '@tatva/contracts';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { wsConcept, wsProject, wsRun } from '@/lib/testing/workspace-fixtures';
import { ConceptStrip } from './ConceptStrip';
import { HeldDesignCard } from './HeldDesignCard';
import { RoomVerdict } from './RoomChip';
import { StageIndicator } from './StageIndicator';
import { askedConcepts, runErrorLine, runView, stageLine } from './workspace-model';

// AI-02: what the phone says about the room check. Every id below is a TEST FIXTURE.

jest.mock('@/lib/session/store', () => ({ sessionStore: { get: () => Promise.resolve('token') } }));

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const wrap = (ui: React.ReactElement) =>
  render(<SafeAreaProvider initialMetrics={metrics}>{ui}</SafeAreaProvider>);
const looked = (verdict: GateVerdict) => ({
  size: true,
  aspect: true,
  blank: false,
  unchanged: false,
  preservation: {
    verdict,
    reason: verdict === 'drifted' ? ('layout_changed' as const) : null,
    checked: verdict === 'unreadable' ? [] : ['room_lines' as const],
    thresholds_version: 'placeholder-p06.7-1',
  },
});
const heldRun = (over: Partial<WorkspaceRun> = {}) =>
  wsRun({
    status: 'failed',
    stage: 'failed',
    of: 1,
    error_code: 'IMAGE_GATE_HELD',
    use_returned: true,
    held_count: 1,
    held_reason: 'window_moved',
    ...over,
  });

describe('the chip under each design (FR-7)', () => {
  const run = (verdicts: GateVerdict[]) =>
    wsRun({
      status: 'done',
      stage: 'done',
      of: verdicts.length,
      concepts: verdicts.map((v, i) => wsConcept(i + 1, false, { checks: looked(v) })),
    });

  it('says each verdict in words with an icon, and to a screen reader', () => {
    const project = wsProject({ runs: [run(['kept', 'drifted', 'unreadable'])] });
    expect(WorkspaceRun.safeParse(project.runs[0]).success).toBe(true);
    wrap(<ConceptStrip project={project} selectedOutputId={null} onSelect={jest.fn()} />);
    for (const v of ['kept', 'drifted', 'unreadable'] as const) {
      expect(screen.getByText(AI_GATE_COPY.chip[v])).toBeTruthy();
      expect(screen.getByTestId(`ws-room-${v}`).children.length).toBe(2);
    }
    expect(
      screen.getByRole('button', { name: 'Concept 1, Not kept, Room check: room kept' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Concept 2, Not kept, Room check: some layout change' }),
    ).toBeTruthy();
  });

  it('shows no chip when the server says nothing', () => {
    const project = wsProject({
      runs: [wsRun({ status: 'done', stage: 'done', of: 1, concepts: [wsConcept(1)] })],
    });
    wrap(<ConceptStrip project={project} selectedOutputId={null} onSelect={jest.fn()} />);
    expect(screen.queryByTestId(/^ws-room-/)).toBeNull();
  });

  it('the chosen design says what was compared, and that the check hid nothing', () => {
    const view = wrap(<RoomVerdict check={looked('drifted').preservation} />);
    expect(screen.getByText('Some changes to the room layout')).toBeTruthy();
    expect(screen.getByText('Compared with your photo: the lines of the room.')).toBeTruthy();
    expect(screen.getByText(AI_GATE_COPY.reportOnly)).toBeTruthy();
    view.unmount();
    wrap(<RoomVerdict check={looked('kept').preservation} />);
    expect(screen.getByText('Walls and openings kept')).toBeTruthy();
    expect(screen.queryByText(AI_GATE_COPY.reportOnly)).toBeNull();
    screen.unmount();
    // Another design of the same run may have been held, so "hid nothing" is not said here.
    wrap(<RoomVerdict check={looked('unreadable').preservation} />);
    expect(screen.getByText(AI_GATE_COPY.panel.unreadable)).toBeTruthy();
    expect(screen.queryByText(AI_GATE_COPY.reportOnly)).toBeNull();
  });
});

describe('the held design (FR-6)', () => {
  it('says what changed and that nothing was used, and both buttons work', () => {
    const again = jest.fn();
    const stays = jest.fn();
    wrap(
      <HeldDesignCard run={heldRun()} disabled={false} onTryAgain={again} onChangeStays={stays} />,
    );
    const said = screen.getByRole('alert');
    expect(said).toHaveTextContent(/This one moved your window, so we did not show it\./);
    expect(said).toHaveTextContent(/used/i);
    fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    fireEvent.press(screen.getByRole('button', { name: 'Change what stays' }));
    expect(again).toHaveBeenCalledTimes(1);
    expect(stays).toHaveBeenCalledTimes(1);
    for (const id of ['ws-held-again', 'ws-held-stays', 'ws-held-why']) {
      const style = StyleSheet.flatten(screen.getByTestId(id).props.style as ViewStyle);
      expect(style.minHeight).toBeGreaterThanOrEqual(48);
    }
  });

  it('"Why was this not shown?" opens two plain lines and closes', async () => {
    wrap(
      <HeldDesignCard
        run={heldRun()}
        disabled={false}
        onTryAgain={jest.fn()}
        onChangeStays={jest.fn()}
      />,
    );
    expect(screen.queryByTestId('ws-held-why-lines')).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Why was this not shown?' }));
    expect(screen.getByText(AI_GATE_COPY.whyHow)).toBeTruthy();
    expect(screen.getByText(AI_GATE_COPY.whyWhat.window_moved)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await act(() => Promise.resolve());
    expect(screen.queryByText(AI_GATE_COPY.whyHow)).toBeNull();
  });

  it('has its own failure line, and a use that did not come back is not claimed', () => {
    expect(runErrorLine(heldRun())).toContain('moved your window');
    expect(runErrorLine(heldRun({ use_returned: false }))).not.toMatch(/used/i);
    expect(runErrorLine(heldRun({ held_count: 3 }))).toContain(AI_GATE_COPY.noneKept);
  });
});

describe('the run while it is checked', () => {
  it('"Trying once more" on both stage lines, and only while it runs', () => {
    const run = wsRun({ trying_again: true, of: 1 });
    const view = wrap(<StageIndicator run={run} />);
    expect(screen.getByText('Trying once more')).toBeTruthy();
    view.unmount();
    wrap(<StageIndicator run={run} progress={{ typicalSeconds: null, onCancel: null }} />);
    expect(screen.getByText('Trying once more')).toBeTruthy();
    expect(stageLine({ ...run, status: 'done', stage: 'done', concepts: [wsConcept(1)] })).toBe(
      'Your design is ready',
    );
  });

  it('a design held back is not a slot that failed', () => {
    const run = wsRun({
      status: 'done',
      stage: 'done',
      of: 2,
      held_count: 1,
      concepts: [wsConcept(1)],
    });
    expect(askedConcepts(run)).toBe(1);
    expect(runView(run)).toBe('success');
    // The phone reads the ended run while its last stage was still "partial" (30 Dec 2026).
    expect(runView({ ...run, stage: 'partial' })).toBe('success');
    expect(stageLine({ ...run, stage: 'partial' })).toBe('Your design is ready');
    expect(runView({ ...run, stage: 'partial', held_count: undefined })).toBe('partial_final');
    expect(askedConcepts(wsRun({ of: 3 }))).toBe(3);
  });
});
