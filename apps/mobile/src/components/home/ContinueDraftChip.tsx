import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { type DraftKind, useContinueDraft } from '@/lib/continue-draft';
import { jobHref } from '@/lib/project-routes';
import { color, radius, size, space } from '@/theme';
import { IconButton } from '../IconButton';
import { SHELL } from '../nav/shell-copy';
import { Text } from '../Text';

/**
 * INT-08 FR-4: words that were typed and not sent, offered back on Home for seven days: an enquiry to
 * a professional, or a quote. The cross hides the chip and keeps the words.
 */
export function ContinueDraftChip({ kind }: { kind: DraftKind }) {
  const { draft, dismiss } = useContinueDraft(kind);
  if (!draft) return null;
  const copy = SHELL.home.draft;
  const label = kind === 'quote' ? copy.quote(draft.name) : copy.enquiry(draft.name);
  return (
    <View style={styles.row} testID="continue-draft">
      <Pressable
        hitSlop={space[2]}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={({ pressed }) => [styles.words, pressed && styles.pressed]}
        onPress={() =>
          router.push(
            kind === 'quote'
              ? jobHref(draft.id, ['edit'])
              : { pathname: '/messages/new/[slug]', params: { slug: draft.id } },
          )
        }
      >
        <Text variant="label">{label}</Text>
      </Pressable>
      <IconButton icon="close" label={copy.hide} onPress={dismiss} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    borderWidth: 1,
    borderColor: color.borderDefault,
    borderRadius: radius.ctl,
    backgroundColor: color.surfaceCard,
  },
  words: {
    flexShrink: 1,
    minHeight: size.target,
    justifyContent: 'center',
    paddingLeft: space[16],
    paddingVertical: space[8],
  },
  pressed: { opacity: 0.7 },
});
