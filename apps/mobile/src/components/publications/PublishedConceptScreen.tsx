import { AI_PICTURE_LEVEL, type PublicPublication } from '@tatva/contracts';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { publicationsApi } from '@/lib/publications';
import { signInFlow } from '@/lib/sign-in-flow';
import { color, space } from '@/theme';
import { OutputLevelBadge } from '../ai/OutputLevelBadge';
import { Button } from '../Button';
import { EmptyState } from '../EmptyState';
import { PushedScreen } from '../PushedScreen';
import { AFTER } from '../safety/copy';
import { useBlockReport } from '../safety/useBlockReport';
import { ErrorState, Skeleton } from '../States';
import { Text } from '../Text';
import { SharePublished } from './LivePublication';
import { PUBLISH_CONCEPT as C } from './publish-copy';

/**
 * PT-08 FR-5: a Tatva AI concept a member published, opened from the "Made with Tatva AI" chip in
 * Ideas. The same words as its web page: the picture, its label, what it is not, and the display name.
 */
export function PublishedConceptScreen({ id }: { id: string }) {
  const [page, setPage] = useState<PublicPublication | null>(null);
  const [error, setError] = useState<unknown>(null);
  const { state } = useAuth();
  const safety = useBlockReport('C-01');
  const report = (title: string, thumbUri: string) => {
    if (state.kind !== 'signed_in') {
      signInFlow.startGated(AFTER.signIn, `/ideas/member/${id}`);
      router.push('/sign-in');
      return;
    }
    safety.open({
      target: { kind: 'publication', first: '', title, thumbUri },
      report: { target_type: 'publication', target_id: id },
      // Its maker is only a chosen name here, so there is nobody to block.
      promise: null,
      onDone: () => router.back(),
    });
  };
  const load = useCallback(() => {
    publicationsApi.page(id).then(setPage, setError);
  }, [id]);
  useEffect(load, [load]);

  if (error) {
    const gone = error instanceof ApiError && error.status === 404;
    return (
      <PushedScreen title={C.label}>
        {gone ? (
          <EmptyState icon="image" title={C.page_gone} body={C.page_gone_body} />
        ) : (
          <ErrorState
            title={C.load_failed}
            message={C.retry_message}
            error={error}
            onRetry={() => {
              setError(null);
              load();
            }}
            variant="page"
          />
        )}
      </PushedScreen>
    );
  }
  const picture = page?.items.find((i) => i.kind === 'picture');
  if (!page || !picture) {
    return (
      <PushedScreen title={C.label}>
        <View accessibilityLabel={C.label} style={styles.gap}>
          <Skeleton />
          <Skeleton />
        </View>
      </PushedScreen>
    );
  }
  return (
    <PushedScreen title={page.title} sheet={safety.sheet}>
      <View style={styles.gap} testID="published-concept">
        <Image
          source={{ uri: picture.url }}
          style={[
            styles.picture,
            {
              aspectRatio: picture.width && picture.height ? picture.width / picture.height : 4 / 3,
            },
          ]}
          accessible
          accessibilityRole="image"
          accessibilityLabel={`${page.title}. ${picture.label}`}
        />
        <Text variant="label" testID="published-concept-label">
          {picture.label}
        </Text>
        <OutputLevelBadge level={1} reason={AI_PICTURE_LEVEL.output_level_reason} />
        <Text tone="secondary">{C.statement}</Text>
        <Text>{C.by(page.display_name)}</Text>
        <SharePublished
          title={`${page.title} (${picture.label})`}
          path={`/p/${page.id}`}
          copy={C}
        />
        <Button
          label={C.report}
          icon="report"
          variant="tertiary"
          onPress={() => report(page.title, picture.url)}
          testID="published-concept-report"
        />
      </View>
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  gap: { gap: space[12] },
  picture: { width: '100%', backgroundColor: color.bgSunken },
});
