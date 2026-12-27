import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useAppFlags } from '@/lib/boards';
import { featureOn, useFeatures } from '@/lib/features';
import { discoverHref } from '@/lib/nav-v3';
import { space } from '@/theme';
import { Button } from '../Button';
import { Text } from '../Text';
import { SAVED_ITEMS } from './saved-items-copy';

/**
 * UX-06 section 6: a Saved with nothing in it, and the three ways to begin. "Describe a room" is
 * there only while Tatva AI's designer can open, as on Home; "Find ideas" only while Ideas can.
 * Products leads with the product shelf instead of the ideas.
 */
export function SavedEmpty({ kind }: { kind: 'all' | 'idea' | 'product' }) {
  const features = useFeatures();
  const flags = useAppFlags();
  const describe =
    featureOn(features, 'ai_workspace') && featureOn(features, 'mvx_ai_designer_entry');
  const title =
    kind === 'idea'
      ? SAVED_ITEMS.emptyIdeas
      : kind === 'product'
        ? SAVED_ITEMS.emptyProducts
        : SAVED_ITEMS.emptyTitle;
  return (
    <View style={styles.root} testID="saved-empty">
      <Text variant="title1" accessibilityRole="header">
        {title}
      </Text>
      <Text variant="body" tone="secondary">
        {SAVED_ITEMS.emptyBody}
      </Text>
      {kind === 'product' ? (
        <Button label={SAVED_ITEMS.findProducts} onPress={() => router.push('/products/browse')} />
      ) : flags.canvas ? (
        <Button label={SAVED_ITEMS.findIdeas} onPress={() => router.navigate('/canvas')} />
      ) : null}
      {describe ? (
        <Button
          label={SAVED_ITEMS.describeRoom}
          variant="secondary"
          onPress={() => router.push('/ai/designer')}
        />
      ) : null}
      <Button
        label={SAVED_ITEMS.findProfessionals}
        variant="secondary"
        onPress={() => router.navigate(discoverHref())}
      />
    </View>
  );
}

const styles = StyleSheet.create({ root: { gap: space[12], paddingTop: space[8] } });
