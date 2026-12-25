import type { AiRunStatus, AiRunSummary } from '@tatva/contracts';
import { Icon, type IconName } from '@tatva/icons/native';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { IMAGE_CAPABILITIES } from '@/lib/ai';
import { formatDay } from '@/lib/dates';
import { color, size, space, type Tone } from '@/theme';
import { StatusPill } from '../Display';
import { Text } from '../Text';
import { CAPABILITY_NAME, HISTORY, RECENT, RUN_STATUS } from './copy';

const PICTURE_RUNS: readonly AiRunSummary['capability'][] = [
  'image_generate',
  'image_outpaint',
  'image_enhance',
  'image_upscale',
];

/**
 * TB-3: a finished brief, moodboard or room reading opens its own screen from AI-10 (AI-05, AI-06,
 * AI-03). ARD 04B: a finished or partial room redesign opens `/ai/redesign/<runId>`, which hands off
 * into the AI Redesign workspace while `ai_workspace` is on, or shows the old run view while off.
 */
export function openHref(run: AiRunSummary): string | null {
  if (run.capability === 'room_redesign' && (run.status === 'done' || run.status === 'partial'))
    return `/ai/redesign/${run.id}`;
  if (run.status !== 'done') return null;
  if (run.capability === 'design_brief') return `/ai/brief/${run.id}`;
  if (run.capability === 'moodboard') return `/ai/moodboard/${run.id}`;
  if (run.capability === 'room_analysis') return `/ai/room/${run.id}`;
  // "Start from an idea" (AI3-07) and the picture tools: the pictures screen reads all of them.
  if (PICTURE_RUNS.includes(run.capability)) return `/ai/workspace/idea/${run.id}`;
  return null;
}

/** The state in words and an icon, never colour alone (044 V5, 058 V5). */
export function runPill(status: AiRunStatus): { tone: Tone; icon: IconName; label: string } {
  switch (status) {
    case 'done':
      return { tone: 'success', icon: 'check', label: RECENT.ready };
    case 'partial':
      return { tone: 'info', icon: 'status-pending', label: RECENT.partly };
    case 'queued':
      return { tone: 'info', icon: 'status-pending', label: RUN_STATUS.waiting };
    case 'running':
      return { tone: 'info', icon: 'status-pending', label: RUN_STATUS.making };
    case 'cancelled':
      return { tone: 'neutral', icon: 'status-cancelled', label: RECENT.cancelled };
    case 'unclear_photo':
      return { tone: 'warning', icon: 'image', label: RECENT.unclear };
    default:
      return { tone: 'danger', icon: 'status-attention', label: RECENT.didNotWork };
  }
}

/** 058: what the run was made for, when it was made for a project, and the day. */
export function runPlace(run: AiRunSummary): string {
  const date = formatDay(run.created_at);
  return run.project_name ? HISTORY.forProject(run.project_name, date) : date;
}

/** One run as a line that opens it: its own screen when finished, its status (047, 048) when not. */
export function RunRow({ run }: { run: AiRunSummary }) {
  const pill = runPill(run.status);
  const name = CAPABILITY_NAME[run.capability].title;
  const date = runPlace(run);
  return (
    <Pressable
      hitSlop={space[2]}
      style={styles.row}
      accessibilityRole="button"
      accessibilityLabel={[name, pill.label, date].join(', ')}
      onPress={() => router.push(openHref(run) ?? `/ai/designs/${run.id}`)}
      testID={`ai-line-${run.id}`}
    >
      <Icon
        name={IMAGE_CAPABILITIES.includes(run.capability) ? 'ai' : 'document'}
        size={size.iconMd}
        color={color.textSecondary}
      />
      <View style={styles.words}>
        <Text variant="body">{name}</Text>
        <Text variant="caption" tone="secondary">
          {date}
        </Text>
      </View>
      <StatusPill tone={pill.tone} icon={pill.icon} label={pill.label} />
      <Icon name="chevron-right" size={size.iconMd} color={color.textTertiary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    minHeight: size.target,
    paddingVertical: space[12],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  words: { flex: 1, minWidth: 0 },
});
