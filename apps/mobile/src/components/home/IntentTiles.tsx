import type { UserRole } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { router } from 'expo-router';
import {
  Image,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type ImageSourcePropType,
} from 'react-native';
import { useFeatures } from '@/lib/features';
import { useLatestProjectLoad } from '@/lib/latest-project';
import { createChoices, type CreateChoice, type CreateChoiceId } from '@/lib/nav-v3';
import { spineOn } from '@/lib/project-spine';
import { color, radius, size, space } from '@/theme';
import { Text } from '../Text';
import canvasPhoto from '../../../assets/home/canvas.jpg';
import professionalsPhoto from '../../../assets/home/professionals.jpg';

/**
 * UX-04 FR-1 and FR-6: the intents on Home, from the same `createChoices` the Create sheet uses
 * (UX-02), never a second list. One whose flow is off is absent, not greyed, and no line is cut
 * short: every entry grows with its words (UX-03 phone walk, 21 Dec).
 *
 * UX w2-home (05c): no more six equal cards. "Redesign my room" is Home's photo lead (`HomeLead`)
 * and is left out here with `lead`; the two intents about looking at rooms and people carry a
 * photograph with its words underneath; the rest are quiet hairline rows.
 */
// Android's "1.3" text size reaches the app as a little under 1.3 (phone walk, 21 Dec), so the
// line sits just below it.
export const INTENT_STACK_SCALE = 1.25;

/** The two photographs sit side by side at normal text and stack at large text. */
export function intentsStack(fontScale: number): boolean {
  return fontScale >= INTENT_STACK_SCALE;
}

/** Tatva placeholder art, never a professional's own work or name (70.1 acceptance). */
const PHOTO: Partial<Record<CreateChoiceId, ImageSourcePropType>> = {
  inspiration: canvasPhoto,
  professional: professionalsPhoto,
};

export function IntentTiles({
  boards,
  role,
  lead = false,
}: {
  boards: boolean;
  role: UserRole;
  /** Home's photo lead already carries the redesign intent. */
  lead?: boolean;
}) {
  const features = useFeatures();
  const { fontScale } = useWindowDimensions();
  const stack = intentsStack(fontScale);
  const projectsOn = spineOn(features);
  const { latest } = useLatestProjectLoad(role === 'homeowner' && projectsOn);
  const choices = createChoices(features, boards, role, { latestProject: latest, projectsOn })
    .slice(0, 6)
    .filter((c) => !(lead && c.id === 'redesign'));
  if (choices.length === 0) return null;
  const pictured = choices.filter((c) => PHOTO[c.id]);
  const rows = choices.filter((c) => !PHOTO[c.id]);
  return (
    <View style={styles.wrap} accessibilityRole="list" testID="intent-tiles">
      {pictured.length > 0 ? (
        <View style={[styles.pair, stack && styles.stacked]}>
          {pictured.map((c) => (
            <PhotoIntent key={c.id} choice={c} photo={PHOTO[c.id]!} half={!stack} />
          ))}
        </View>
      ) : null}
      {rows.length > 0 ? (
        <View>
          {rows.map((c, i) => (
            <IntentRow key={c.id} choice={c} first={i === 0} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function PhotoIntent({
  choice,
  photo,
  half,
}: {
  choice: CreateChoice;
  photo: ImageSourcePropType;
  half: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={choice.title}
      accessibilityHint={choice.body}
      onPress={() => router.push(choice.route)}
      style={({ pressed }) => [styles.pictured, half && styles.half, pressed && styles.pressed]}
    >
      <Image
        source={photo}
        resizeMode="cover"
        style={styles.photo}
        accessible={false}
        accessibilityIgnoresInvertColors
      />
      <Text variant="label">{choice.title}</Text>
    </Pressable>
  );
}

function IntentRow({ choice, first }: { choice: CreateChoice; first: boolean }) {
  return (
    <Pressable
      hitSlop={space[2]}
      accessibilityRole="button"
      accessibilityLabel={choice.title}
      accessibilityHint={choice.body}
      onPress={() => router.push(choice.route)}
      style={({ pressed }) => [styles.row, !first && styles.rule, pressed && styles.pressed]}
    >
      <Icon name={choice.icon} size={size.iconLg} color={color.textPrimary} />
      <View style={styles.words}>
        <Text variant="label">{choice.title}</Text>
        <Text variant="small" tone="secondary">
          {choice.body}
        </Text>
      </View>
      <Icon name="chevron-right" size={size.iconSm} color={color.textTertiary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[12] },
  pair: { flexDirection: 'row', gap: space[12] },
  stacked: { flexDirection: 'column', gap: space[20] },
  pictured: { gap: space[8] },
  half: { flex: 1, minWidth: 0 },
  photo: {
    width: '100%',
    height: undefined,
    aspectRatio: 5 / 4,
    borderRadius: radius.img,
    backgroundColor: color.bgSunken,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[16],
    minHeight: size.target,
    paddingVertical: space[16],
  },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.borderSubtle },
  words: { flex: 1, gap: space[2] },
  pressed: { opacity: 0.6 },
});
