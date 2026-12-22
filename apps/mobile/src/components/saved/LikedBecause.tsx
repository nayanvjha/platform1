import { StyleSheet, View } from 'react-native';
import { useLoad } from '@/lib/design';
import { featureOn, useFeatures } from '@/lib/features';
import { readSavedNotes } from '@/lib/from-boards';
import { space } from '@/theme';
import { Text } from '../Text';
import { SAVED } from './copy';

/**
 * UX-06 FR-7: "Liked because" on the project's brief, in the member's own words from the save
 * sheet. Nothing is drawn without notes, when they cannot be read, or while `smc_journey` is off.
 */
export function LikedBecause({ projectId }: { projectId: string }) {
  const on = featureOn(useFeatures(), 'smc_journey');
  const read = useLoad(
    () => (on ? readSavedNotes(projectId) : Promise.resolve(null)),
    `saved-notes:${projectId}:${on ? 1 : 0}`,
  );
  const notes = on ? (read.data?.notes ?? []) : [];
  if (notes.length === 0) return null;
  return (
    <View style={styles.block} testID="liked-because">
      <Text variant="title2" accessibilityRole="header">
        {SAVED.notesTitle}
      </Text>
      <Text variant="caption" tone="tertiary">
        {SAVED.notesLine}
      </Text>
      {notes.map((n) => (
        <Text key={n.item_id}>{SAVED.likedBecause(n.note)}</Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ block: { gap: space[8], paddingTop: space[16] } });
