import { router } from 'expo-router';
import { View } from 'react-native';
import { ListRow } from '@/components/Display';
import { BottomSheet } from '@/components/Overlays';
import { useFeatures } from '@/lib/features';
import { startChoices, type StartChoice } from '@/lib/start-choices';
import { catalogued } from '@/lib/t';

/** P3.1 (114): Hindi needs a native speaker's review before it is switched on (TODO(P3.1-hi-review)). */
export const START_COPY = catalogued({
  title: 'home.start.title',
  // Design parity 015 V3 and 016 V2: "Start".
  button: 'home.start.button',
});

/**
 * EC-S-06 Start chooser (spec 3.1, EC-003): the start choices as a bottom sheet, from any "Start
 * designing" button. Only choices whose feature is on appear (absent, never greyed), so every row
 * opens a working first screen.
 */
export function StartChooser({
  visible,
  onClose,
  onPick = (c) => router.push(c.route),
}: {
  visible: boolean;
  onClose: () => void;
  onPick?: (choice: StartChoice) => void;
}) {
  const choices = startChoices(useFeatures());
  return (
    <BottomSheet visible={visible} onClose={onClose} title={START_COPY.title}>
      <View accessibilityRole="list">
        {choices.map((c) => (
          <ListRow
            key={c.id}
            title={c.title}
            supporting={c.body}
            testID={`start-${c.id}`}
            onPress={() => {
              onClose();
              onPick(c);
            }}
          />
        ))}
      </View>
    </BottomSheet>
  );
}
