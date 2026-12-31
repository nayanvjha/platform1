/*
 * 02-SCREEN-SPECS.md section 4.1 "Stage indicator" (05-DESIGN-SYSTEM section 9): the one stage line
 * over the canvas during a run and a static row of stage marks, in the pattern of
 * `components/ai/GenerationProgress.tsx` (a check per finished stage, a ring for the current one).
 * Driven only by `WorkspaceRun.stage`, `concept` and `of`: no percentage, no timer, no animation.
 * Changes are announced politely.
 */

import { AI_USAGE_COPY, type WorkspaceRun } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { radius, size, space } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import { runView, stageLine, tryingAgain } from './workspace-model';
import { WsButton, WsText } from './ws-kit';

/** Waiting, making, saving: one mark each. */
const STEPS = ['queued', 'generating', 'saving'] as const;

function stepIndex(run: WorkspaceRun): number {
  const v = runView(run);
  if (v === 'queued') return 0;
  if (v === 'preparing_brief' || v === 'generating' || v === 'partial') return 1;
  if (v === 'checking' || v === 'saving') return 2;
  return 3;
}

/** How long good news stays over the picture. */
export const PASSING_MS = 6000;

/** Shows its children for a few seconds, then nothing. A new `key` starts it again. */
export function Passing({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setShown(false), PASSING_MS);
    return () => clearTimeout(timer);
  }, []);
  return shown ? <>{children}</> : null;
}

/** AI-10 (`mvx_ai_allowance`): the plain stage words, the usual time and Cancel. */
export interface StageProgress {
  /** Null until the server has enough runs to say. */
  typicalSeconds: number | null;
  /** Asks the server to stop the run; true when it agreed. */
  onCancel: (() => Promise<boolean>) | null;
}

/** FR-8: one plain line for each stage; a run of several keeps "Making concept 2 of 3". */
export function progressLine(run: WorkspaceRun): string {
  const v = runView(run);
  if (tryingAgain(run) || (v === 'generating' && run.of && run.of > 1)) return stageLine(run);
  return v in AI_USAGE_COPY.stages
    ? AI_USAGE_COPY.stages[v as keyof typeof AI_USAGE_COPY.stages]
    : stageLine(run);
}
/** Cancel works until the picture is being saved. */
export const canCancelRun = (run: WorkspaceRun) =>
  ['queued', 'preparing_brief', 'generating', 'checking', 'partial'].includes(runView(run));

function CancelRun({ onCancel }: { onCancel: () => Promise<boolean> }) {
  const [state, setState] = useState<'idle' | 'asking' | 'asked' | 'failed'>('idle');
  return (
    <>
      <WsButton
        label={
          state === 'asking' || state === 'asked' ? AI_USAGE_COPY.cancelling : AI_USAGE_COPY.cancel
        }
        variant="secondary"
        disabled={state === 'asking' || state === 'asked'}
        onPress={() => {
          setState('asking');
          void onCancel().then((ok) => setState(ok ? 'asked' : 'failed'));
        }}
        testID="ws-stage-cancel"
      />
      {state === 'failed' ? (
        <WsText variant="caption" tone="secondary" live>
          {AI_USAGE_COPY.cancelFailed}
        </WsText>
      ) : null}
    </>
  );
}

/** Between the press and the server's answer: the first line comes with the press (AI-10 AC-1). */
export function StageStarting() {
  return (
    <View style={s.panel} testID="ws-stage-starting" accessibilityRole="summary">
      <WsText variant="body" live>
        {AI_USAGE_COPY.stages.preparing_brief}
      </WsText>
    </View>
  );
}

export function StageIndicator({
  run,
  note,
  progress,
}: {
  run: WorkspaceRun;
  note?: string | null;
  /** Absent while `mvx_ai_allowance` is off. */
  progress?: StageProgress;
}) {
  const at = stepIndex(run);
  // "Making concept 2 of 3" beside marks: they count what the line counts, one mark a concept.
  const several = runView(run) === 'generating' && run.of && run.of > 1 ? run.of : null;
  const marks = several
    ? { of: several, at: Math.min(several, Math.max(1, run.concept ?? 1)) - 1 }
    : { of: STEPS.length, at };
  return (
    <View style={s.panel} testID="ws-stage" accessibilityRole="summary">
      <WsText variant="body" live testID="ws-stage-line">
        {progress ? progressLine(run) : stageLine(run)}
      </WsText>
      {progress?.typicalSeconds && at < 3 ? (
        <WsText variant="caption" tone="secondary" testID="ws-stage-typical">
          {AI_USAGE_COPY.typical(progress.typicalSeconds)}
        </WsText>
      ) : null}
      {note ? (
        <WsText variant="caption" tone="secondary">
          {note}
        </WsText>
      ) : null}
      {at < 3 ? (
        <View
          style={s.steps}
          testID="ws-stage-marks"
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
        >
          {Array.from({ length: marks.of }, (_, i) =>
            i < marks.at ? (
              <Icon name="check" key={i} size={size.iconSm} color={c.borderSelected} />
            ) : (
              <Icon
                name="shape-ellipse"
                key={i}
                size={size.iconSm}
                color={i === marks.at ? c.textPrimary : c.borderDefault}
              />
            ),
          )}
        </View>
      ) : null}
      {progress?.onCancel && canCancelRun(run) ? (
        <CancelRun key={run.run_id} onCancel={progress.onCancel} />
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  panel: {
    gap: space[4],
    padding: space[12],
    borderRadius: radius.tile,
    backgroundColor: c.surfaceCard,
    borderWidth: size.hairline,
    borderColor: c.borderSubtle,
  },
  steps: { flexDirection: 'row', gap: space[8] },
});
