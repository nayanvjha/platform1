import type { AiRun } from '@tatva/contracts';
import { Icon, type IconName } from '@tatva/icons/native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { aiApi } from '@/lib/ai';
import { useIsOffline } from '@/lib/connection';
import { color, radius, size, space } from '@/theme';
import { Button } from '../Button';
import { StatusPill } from '../Display';
import { Banner } from '../States';
import { Text } from '../Text';
import { CAPABILITY_NAME, RUN_STATUS, runErrorText } from './copy';
import { stepIndex } from './GenerationProgress';

/** The kinds that start from a photo: their first and last steps are about the picture. */
const FROM_PHOTO: readonly AiRun['capability'][] = [
  'room_redesign',
  'room_analysis',
  'room_edit',
  'image_outpaint',
  'image_enhance',
  'image_upscale',
];

/** True when the run ended and gave its use back: nothing was stored (the worker's own rule). */
const gaveBack = (run: AiRun) => run.outputs.length === 0;

/**
 * One Tatva AI design while it is being made (design 047) and when it did not work (design 048).
 * The steps are the server's own stages, never a timer. `onTryAgain` leads to where a new one
 * starts: a run that ended cannot be run again, so reading it twice would change nothing.
 */
export function RunStatus({
  run,
  onTryAgain,
  onCancelled,
}: {
  run: AiRun;
  onTryAgain: () => void;
  /** After "Cancel" was accepted: read the run again. */
  onCancelled: () => void;
}) {
  const working = run.status === 'queued' || run.status === 'running';
  return working ? (
    <Making run={run} onCancelled={onCancelled} />
  ) : (
    <DidNotWork run={run} onTryAgain={onTryAgain} />
  );
}

function Making({ run, onCancelled }: { run: AiRun; onCancelled: () => void }) {
  const offline = useIsOffline();
  const [cancel, setCancel] = useState<'no' | 'asking' | 'failed'>('no');
  const name = CAPABILITY_NAME[run.capability];
  const steps = RUN_STATUS.steps(name.noun, FROM_PHOTO.includes(run.capability));
  const at = run.status === 'queued' ? -1 : stepIndex(run.progress.stage);

  async function stop() {
    setCancel('asking');
    try {
      await aiApi.cancel(run.id);
      onCancelled();
    } catch {
      setCancel('failed');
    }
  }

  return (
    <View style={styles.root} testID="run-making">
      <View style={styles.head}>
        <View style={styles.start}>
          <StatusPill
            tone="info"
            icon="refresh"
            label={at < 0 ? RUN_STATUS.waiting : RUN_STATUS.making}
          />
        </View>
        <Text variant="title1" accessibilityRole="header">
          {name.title}
        </Text>
        {run.project_name ? (
          <Text variant="body" tone="secondary" testID="run-project">
            {RUN_STATUS.forProject(run.project_name)}
          </Text>
        ) : null}
      </View>
      <View style={styles.steps} accessibilityLiveRegion="polite">
        {steps.map((label, i) => {
          const state = i < at ? 'done' : i === at ? 'now' : 'next';
          const icon: IconName =
            state === 'done'
              ? 'status-success'
              : state === 'now'
                ? 'refresh'
                : 'status-not-started';
          return (
            <View
              key={label}
              accessible
              accessibilityLabel={`${label}, ${RUN_STATUS[state]}`}
              style={[styles.step, i > 0 && styles.rule, state === 'now' && styles.now]}
            >
              <Icon
                name={icon}
                size={size.iconMd}
                color={
                  state === 'done'
                    ? color.successText
                    : state === 'now'
                      ? color.actionPrimary
                      : color.textTertiary
                }
              />
              <Text
                variant={state === 'now' ? 'label' : 'body'}
                tone={state === 'next' ? 'secondary' : 'primary'}
                style={styles.flex}
              >
                {label}
              </Text>
              <Text
                variant="caption"
                style={[
                  styles.tag,
                  state === 'done' && {
                    color: color.successText,
                    backgroundColor: color.successBg,
                  },
                ]}
              >
                {RUN_STATUS[state]}
              </Text>
            </View>
          );
        })}
      </View>
      <View style={styles.line}>
        <Icon name="status-info" size={size.iconMd} color={color.textSecondary} />
        <Text variant="body" style={styles.flex}>
          {RUN_STATUS.leave}
        </Text>
      </View>
      {cancel === 'failed' ? <Banner tone="danger" title={RUN_STATUS.cancelFailed} /> : null}
      <Button
        testID="run-cancel"
        label={RUN_STATUS.cancel}
        variant="secondary"
        loading={cancel === 'asking'}
        disabled={offline}
        onPress={() => void stop()}
      />
    </View>
  );
}

function DidNotWork({ run, onTryAgain }: { run: AiRun; onTryAgain: () => void }) {
  const noun = CAPABILITY_NAME[run.capability].noun;
  const cancelled = run.status === 'cancelled';
  return (
    <View style={styles.root} testID="run-did-not-work">
      <View style={[styles.mark, cancelled && styles.markCalm]}>
        <Icon
          name={cancelled ? 'status-cancelled' : 'status-danger'}
          size={size.iconLg}
          color={cancelled ? color.neutralText : color.dangerText}
        />
      </View>
      <View style={styles.words} accessibilityLiveRegion="polite">
        <Text variant="title1" accessibilityRole="header">
          {cancelled ? RUN_STATUS.cancelledTitle : RUN_STATUS.failedTitle}
        </Text>
        <Text variant="body">
          {cancelled
            ? RUN_STATUS.cancelledBody(noun)
            : (runErrorText(run.error_code) ??
              (run.status === 'blocked_policy'
                ? RUN_STATUS.blockedBody(noun)
                : RUN_STATUS.failedBody(noun)))}
        </Text>
      </View>
      <View style={styles.kept}>
        {gaveBack(run) ? (
          <View style={styles.keptRow}>
            <Icon name="status-success" size={size.iconMd} color={color.successText} />
            <Text variant="body" style={[styles.flex, { color: color.successText }]}>
              {RUN_STATUS.nothingUsed}
            </Text>
          </View>
        ) : null}
        <View style={[styles.keptRow, gaveBack(run) && styles.rule]}>
          <Icon name="locked" size={size.iconMd} color={color.textPrimary} />
          <Text variant="body" style={styles.flex}>
            {RUN_STATUS.kept}
          </Text>
        </View>
      </View>
      <Button
        testID="run-try-again"
        label={cancelled ? RUN_STATUS.startAgain : RUN_STATUS.tryAgain}
        icon="refresh"
        onPress={onTryAgain}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: space[20], paddingTop: space[8] },
  head: { gap: space[12] },
  start: { alignItems: 'flex-start' },
  flex: { flex: 1 },
  // The steps run to the page edges, as drawn: the page pads its content by the gutter.
  steps: {
    marginHorizontal: -size.gutter,
    backgroundColor: color.surfaceCard,
    borderTopWidth: size.hairline,
    borderBottomWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[16],
    minHeight: size.target + space[16],
    paddingVertical: space[12],
    paddingHorizontal: size.gutter,
    borderLeftWidth: space[4],
    borderLeftColor: 'transparent',
  },
  now: { backgroundColor: color.surfaceSelected, borderLeftColor: color.actionPrimary },
  rule: { borderTopWidth: size.hairline, borderTopColor: color.borderSubtle },
  tag: {
    color: color.textPrimary,
    backgroundColor: color.bgSunken,
    paddingHorizontal: space[8],
    paddingVertical: space[4],
    borderRadius: radius.ctl,
    overflow: 'hidden',
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  mark: {
    width: size.target + space[16],
    height: size.target + space[16],
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.round,
    backgroundColor: color.dangerBg,
  },
  markCalm: { backgroundColor: color.neutralBg },
  words: { gap: space[8] },
  kept: {
    backgroundColor: color.surfaceCard,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    borderRadius: radius.card,
  },
  keptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[16],
    paddingHorizontal: space[20],
    paddingVertical: space[16],
  },
});
