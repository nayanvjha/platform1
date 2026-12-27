import type { AiRunOutput, AiRunSummary } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { FilterChip } from '@/components/Display';
import { IconButton } from '@/components/IconButton';
import { Banner } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { color, radius, size, space } from '@/theme';
import { FEEDBACK_NOTE_MAX, FEEDBACK_REASONS, useAiFeedback } from './AiFeedbackSheet';
import { FEEDBACK } from './copy';

/**
 * 059: "Was this useful?" under the row it is about, so the result and the question are read
 * together and the rest of the list stays where it was. The same record as the sheet writes. The
 * line about a style shows only where the server acts on it: a redesign marked as the wrong style.
 */
export function AiFeedbackPanel({
  run,
  outputId,
  onClose,
  onSent,
}: {
  run: AiRunSummary;
  outputId: string;
  onClose: () => void;
  onSent?: (out: AiRunOutput) => void;
}) {
  const f = useAiFeedback({ runId: run.id, outputId, onClose, onSent });
  return (
    <View style={styles.panel} testID={`ai-feedback-${run.id}`}>
      <View style={styles.head}>
        <Text variant="title3" accessibilityRole="header" style={styles.flex}>
          {FEEDBACK.usefulTitle}
        </Text>
        <IconButton icon="close" label={FEEDBACK.close} onPress={onClose} disabled={f.busy} />
      </View>
      <View style={styles.chips} accessibilityRole="radiogroup">
        {FEEDBACK_REASONS.useful.map((r) => (
          <FilterChip
            key={r.value}
            single
            label={r.label}
            selected={f.reason === r.value}
            disabled={f.busy}
            onPress={() => f.setReason(r.value)}
          />
        ))}
      </View>
      {f.reason === 'wrong_style' && run.capability === 'room_redesign' ? (
        <View style={styles.line}>
          <Icon name="status-info" size={size.iconSm} color={color.textSecondary} />
          <Text variant="small" tone="secondary" style={styles.flex}>
            {FEEDBACK.fewer}
          </Text>
        </View>
      ) : null}
      <TextField
        label={FEEDBACK.noteLabelUseful}
        placeholder={FEEDBACK.notePlaceholder}
        optional
        multiline
        value={f.note}
        onChangeText={f.setNote}
        maxLength={FEEDBACK_NOTE_MAX}
        showCounter
        counterStyle="spaced"
        editable={!f.busy}
      />
      {f.error ? <Banner tone="danger" title={f.error} urgent /> : null}
      <Button
        label={FEEDBACK.save}
        variant="secondary"
        disabled={!f.reason || f.offline}
        reason={f.offline ? FEEDBACK.offline : !f.reason ? FEEDBACK.pickOne : undefined}
        loading={f.busy}
        onPress={() => void f.send()}
      />
      <Text variant="caption" tone="tertiary">
        {FEEDBACK.noOther}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  panel: {
    gap: space[12],
    padding: space[12],
    backgroundColor: color.bgSubtle,
    borderRadius: radius.tile,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: space[8] },
});
