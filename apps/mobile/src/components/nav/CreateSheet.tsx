import type { UserRole } from '@tatva/contracts';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { CreateTile } from '@/components/smc/SmcParts';
import { BottomSheet } from '@/components/Overlays';
import type { Features } from '@/lib/features';
import { createChoices } from '@/lib/nav-v3';
import { space } from '@/theme';

/** SMC-16 (3a.5): the Create sheet, opened by the centre tab. It closes before a choice opens. */
export function CreateSheet({
  visible,
  onClose,
  features,
  boards,
  role,
}: {
  visible: boolean;
  onClose: () => void;
  features: Features;
  boards: boolean;
  role: UserRole;
}) {
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Create" tabletPanel>
      <View style={styles.list} testID="create-sheet">
        {createChoices(features, boards, role).map((c) => (
          <CreateTile
            key={c.id}
            icon={c.icon}
            label={c.title}
            line={c.body}
            onPress={() => {
              onClose();
              router.push(c.route);
            }}
          />
        ))}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({ list: { gap: space[12] } });
