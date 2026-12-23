import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { designerOn } from '@/components/ai-workspace/designer-model';
import { useFeatures } from '@/lib/features';
import type { CreateChoice } from '@/lib/nav-v3';
import { space } from '@/theme';
import { BeforeAfter } from '../ai/BeforeAfter';
import { Button } from '../Button';
import { SHELL } from '../nav/shell-copy';
import { Text } from '../Text';
import aiAfterPhoto from '../../../assets/home/ai-after.jpg';
import aiBeforePhoto from '../../../assets/home/ai-before.jpg';

/** Width over height: tall enough to read as the page's picture, with the button above the fold. */
const LEAD_ASPECT = 5 / 4;

/**
 * UX w2-home (05c, approved prototype 1): the one lead on the homeowner Home, a sample room to drag
 * from before to after, then Home's one filled button. It is the `redesign` choice of the Create
 * sheet's list, so it is absent when that choice is. It folds in the doors Home used to repeat: with
 * the guided designer on, the button opens it directly and "More with Tatva AI" keeps the way to
 * the Tatva AI page. The sample is Tatva's own picture and says the after was made with Tatva AI.
 */
export function HomeLead({
  choice,
  status,
}: {
  choice: CreateChoice;
  /** Why Tatva AI cannot run now, in the server's words; null when it can. */
  status: string | null;
}) {
  const guided = designerOn(useFeatures());
  const copy = SHELL.home;
  return (
    <View style={styles.lead} testID="home-lead">
      <BeforeAfter
        captioned
        perFrame
        sample={{ before: aiBeforePhoto, after: aiAfterPhoto }}
        aspect={LEAD_ASPECT}
        afterLabel={copy.sampleAfter}
        labels={{
          before: copy.before,
          after: copy.after,
          divider: copy.divider,
          showBefore: copy.showBefore,
          showAfter: copy.showAfter,
        }}
        ideaLabel={copy.sampleLine}
      />
      <Button
        label={choice.title}
        accessibilityHint={choice.body}
        icon="camera"
        onPress={() => router.push(guided ? '/ai/designer' : choice.route)}
        testID="home-lead-action"
      />
      {status ? (
        <Text variant="small" tone="secondary">
          {status}
        </Text>
      ) : null}
      {guided ? (
        <Button
          label={copy.leadMore}
          variant="tertiary"
          size="sm"
          // `choice.route` is the designer too while it is on; this one is the way to everything else.
          onPress={() => router.push('/ai')}
          testID="home-lead-more"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ lead: { gap: space[16] } });
