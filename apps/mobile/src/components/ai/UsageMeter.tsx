import type { AiAllowanceEntry, AiCapabilityStatus } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { StyleSheet, View } from 'react-native';
import { formatDay, noticeTime } from '@/lib/dates';
import { color, size, space } from '@/theme';
import { Text } from '../Text';
import { ALLOWANCE, USAGE } from './copy';

/**
 * UsageMeter (prompt 68.6): uses left this period. It renders only when the API sends
 * `capabilities[c].remaining` (limits exist, OD-08); while limits are undecided there is no meter
 * and never an invented number. Low (at or under `warn_at`) turns to the warning tone with the
 * gauge icon and words, never colour alone; none is the AI-11 "Limit reached" panel, so the meter
 * draws nothing. No buy or upgrade control, ever.
 */
export function UsageMeter({
  status,
  kind = 'designs',
  allowance,
  savedAt,
}: {
  status: AiCapabilityStatus | undefined | null;
  kind?: 'designs' | 'drafts';
  /** AI-10 (`mvx_ai_allowance` on): the server allowance; the meter then shows "X of N left". */
  allowance?: AiAllowanceEntry | null;
  /** AI-10: when the allowance came from the offline copy, the time it was saved. */
  savedAt?: string | null;
}) {
  if (allowance) return <AllowanceMeter entry={allowance} savedAt={savedAt ?? null} />;
  const n = status?.remaining;
  if (n === undefined || n === null || n <= 0) return null;
  const reset = status?.reset_at ? formatDay(status.reset_at) : null;
  const low = status?.warn_at !== undefined && n <= status.warn_at;
  if (low) {
    return (
      <View
        style={styles.row}
        testID="usage-meter"
        accessible
        accessibilityLabel={[USAGE.low(n), reset ? USAGE.resets(reset) : null]
          .filter(Boolean)
          .join('. ')}
      >
        <Icon name="score" size={size.iconSm} color={color.warningText} />
        <Text variant="caption" style={styles.warn}>
          {USAGE.low(n)}
        </Text>
        {reset ? (
          <Text variant="caption" tone="tertiary">
            {USAGE.resets(reset)}
          </Text>
        ) : null}
      </View>
    );
  }
  return (
    <View style={styles.row} testID="usage-meter">
      <Text variant="caption" tone="secondary" style={styles.tabular}>
        {USAGE.plenty(n, kind, reset)}
      </Text>
    </View>
  );
}

/**
 * AI-10 (FR-2): "7 of 10 designs left. More free up on 14 Jan." At or under `warn_at` the words turn
 * to the warning tone with the gauge icon, never colour alone. None left draws nothing: the limit
 * panel says it with the date. An offline copy adds "Last updated".
 */
function AllowanceMeter({ entry, savedAt }: { entry: AiAllowanceEntry; savedAt: string | null }) {
  if (entry.remaining <= 0) return null;
  const left = ALLOWANCE.left(entry.remaining, entry.limit, ALLOWANCE.noun(entry.limit));
  const frees = ALLOWANCE.frees(formatDay(entry.next_free_at));
  const updated = savedAt ? ALLOWANCE.lastUpdated(noticeTime(savedAt)) : null;
  const low = entry.remaining <= entry.warn_at;
  return (
    <View
      style={styles.row}
      testID="usage-meter"
      accessible
      accessibilityLabel={[left, frees, updated].filter(Boolean).join(' ')}
    >
      {low ? <Icon name="score" size={size.iconSm} color={color.warningText} /> : null}
      <Text
        variant="caption"
        tone={low ? undefined : 'secondary'}
        style={low ? styles.warn : styles.tabular}
      >
        {left}
      </Text>
      <Text variant="caption" tone="tertiary">
        {frees}
      </Text>
      {updated ? (
        <Text variant="caption" tone="tertiary" testID="usage-meter-updated">
          {updated}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: space[8],
    minHeight: size.target,
  },
  warn: { color: color.warningText, fontVariant: ['tabular-nums'] },
  tabular: { fontVariant: ['tabular-nums'] },
});
