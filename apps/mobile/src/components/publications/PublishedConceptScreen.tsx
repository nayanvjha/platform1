import { AI_PICTURE_LEVEL, type PublicPublication } from '@tatva/contracts';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { startPolling } from '@/lib/poll-loop';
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

/** An open page is read again this often, so it closes soon after its owner withdraws it. */
export const PAGE_CHECK_MS = 30_000;

const isGone = (e: unknown) => e instanceof ApiError && e.status === 404;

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
  const signedIn = state.kind === 'signed_in';
  // Report waits for this answer, so it never shows and then goes on the owner's own page.
  const [answer, setAnswer] = useState<{ id: string; own: boolean } | null>(null);
  useEffect(() => {
    if (!signedIn) return undefined;
    let live = true;
    void publicationsApi
      .myConcepts()
      .then((list) => list.data.some((p) => p.id === id))
      // Unread means anyone may still report the page.
      .catch(() => false)
      .then((own) => live && setAnswer({ id, own }));
    return () => {
      live = false;
    };
  }, [id, signedIn]);
  const mine = !signedIn ? false : answer?.id === id ? answer.own : null;

  const load = useCallback(async () => {
    try {
      const next = await publicationsApi.page(id);
      // The first picture stays: each read signs a new address, which would load it again.
      setPage((shown) => (shown?.id === next.id ? shown : next));
      setError(null);
    } catch (e) {
      if (isGone(e)) setPage(null);
      setError(e);
      throw e;
    }
  }, [id]);
  useFocusEffect(useCallback(() => startPolling(load, { intervalMs: PAGE_CHECK_MS }), [load]));

  // A check that fails for another reason leaves an open page as it is.
  if (error && !page) {
    const gone = isGone(error);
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
              load().catch(() => {});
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
        {mine === false ? (
          <Button
            label={C.report}
            icon="report"
            variant="tertiary"
            onPress={() => report(page.title, picture.url)}
            testID="published-concept-report"
          />
        ) : null}
      </View>
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  gap: { gap: space[12] },
  picture: { width: '100%', backgroundColor: color.bgSunken },
});
