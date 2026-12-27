import { AI_SELECTION_COPY as C, aiConceptLabelLine, type AiSelection } from '@tatva/contracts';
import { StyleSheet, View } from 'react-native';
import { color, radius, space } from '@/theme';
import { PrivateImage } from '../ai/PrivateImage';
import { BottomSheet } from '../Overlays';
import { HonestyLabel } from '../states/StateKit';
import { Text } from '../Text';

/**
 * AI-12 FR-3: how a Tatva AI picture on the project was made: the room photo it came from, its style,
 * the settings that were chosen and what Tatva AI was asked to change, with the label and its date.
 * Everyone in the household may read it. Never a size, a cost or a scale.
 */
export function SelectionFacts({
  projectId,
  selection: s,
  onClose,
}: {
  projectId: string;
  /** Null while closed, or once the picture has left the project. */
  selection: AiSelection | null;
  onClose: () => void;
}) {
  const f = s?.facts;
  return (
    <BottomSheet visible={!!f} onClose={onClose} title={C.details}>
      {s && f ? (
        <View style={styles.sheet} testID="selection-facts-sheet">
          <Text variant="label">{s.room_name}</Text>
          {f.source_file_id ? (
            <View style={styles.before}>
              <PrivateImage
                fileId={f.source_file_id}
                variant="thumb"
                via={`/home-projects/${projectId}/assets/${s.asset_id}/link?of=source`}
                style={styles.photo}
                resizeMode="cover"
                label={C.before}
              />
              <Text variant="caption" tone="secondary">
                {C.before}
              </Text>
            </View>
          ) : null}
          {f.style ? (
            <Text testID="selection-facts-style">
              {C.style}: {f.style}
            </Text>
          ) : null}
          <Lines title={C.settings} lines={f.settings} />
          <Lines title={C.changed} lines={f.changed} />
          <HonestyLabel
            kind="ai_concept"
            line={aiConceptLabelLine(f.made_at)}
            testID="selection-facts-label"
          />
        </View>
      ) : null}
    </BottomSheet>
  );
}

function Lines({ title, lines }: { title: string; lines: readonly string[] }) {
  if (lines.length === 0) return null;
  return (
    <View style={styles.lines}>
      <Text variant="label" accessibilityRole="header">
        {title}
      </Text>
      {lines.map((l) => (
        <Text key={l} variant="small">
          {l}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { gap: space[12] },
  before: { gap: space[4] },
  photo: {
    width: 160,
    aspectRatio: 1,
    borderRadius: radius.img,
    backgroundColor: color.bgSunken,
    overflow: 'hidden',
  },
  lines: { gap: space[4] },
});
