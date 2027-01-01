import { ProfessionalPreview, ProfessionalPreviewFacts } from '@tatva/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '@/components/Button';
import { ProfessionalCard } from '@/components/discovery/ProfessionalCard';
import { ProfileBody } from '@/components/discovery/ProfileBody';
import { useToast } from '@/components/Overlays';
import { Bone, Bones } from '@/components/pro/parts';
import { Banner, ErrorState, useOffline } from '@/components/States';
import { professionalOnly } from '@/components/pro/professionalOnly';
import { Text } from '@/components/Text';
import { usePublicRead } from '@/lib/discovery';
import { formatDay } from '@/lib/dates';
import { useFeatures } from '@/lib/features';
import { usePortfolioWords } from '@/lib/portfolio-words';
import { profileV2On } from '@/lib/profile-page';
import { cardOf, completenessOn, fetchPreview, fetchPreviewFacts } from '@/lib/pro-completeness';
import { color, space } from '@/theme';

/**
 * HZ-02 SCR-51 "Preview as client": the owner's profile exactly as the public route builds it
 * (`GET /professionals/me/preview`), listed or not, under a sticky banner "Only you can see this
 * preview". It shows the directory card, then the very page clients see (`ProfileBody`), projects included. Nothing here can be
 * shared, messaged or counted as a view. Offline it shows the last copy, labelled "Saved copy".
 */
function PreviewAsClient() {
  const features = useFeatures();
  const on = completenessOn(features);
  const offline = useOffline();
  const toast = useToast();
  const w = usePortfolioWords();
  const read = usePublicRead(on ? 'pro-preview:me' : null, fetchPreview, ProfessionalPreview);
  // The page's facts, claims and prices, which an unlisted owner cannot read from the public routes.
  const facts = usePublicRead(
    on ? 'pro-preview-facts:me' : null,
    fetchPreviewFacts,
    ProfessionalPreviewFacts,
  );
  // Once the page is drawn, reading its facts again never takes it away.
  const [settled, setSettled] = useState(false);
  if (!settled && facts.status !== 'loading') setSettled(true);
  // As on the page itself: with its switch off, or no facts for it, the older order.
  const v2 = profileV2On(features) && (facts.status !== 'ready' || !!facts.data?.page);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/pro/completeness'));
  const p = read.data?.profile ?? null;
  const card = p ? cardOf(p) : null;
  const banner = read.data?.banner ?? 'Only you can see this preview';

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
      <View style={styles.bar} accessibilityLiveRegion="polite">
        <Banner
          tone="info"
          title={banner}
          message={
            read.fromCache && read.loadedAt
              ? `Saved copy from ${formatDay(read.loadedAt)}`
              : read.fromCache
                ? 'Saved copy'
                : undefined
          }
          action={
            <Button
              label="Close preview"
              variant="secondary"
              size="sm"
              fullWidth={false}
              onPress={close}
            />
          }
        />
      </View>
      {!on || read.status === 'not_found' ? (
        <View style={styles.center}>
          <ErrorState
            variant="page"
            title="Preview not available"
            message="Finish starting your profile, then try again."
            action={<Button label="Back" onPress={close} />}
          />
        </View>
      ) : read.status === 'failed' ? (
        <View style={styles.center}>
          <ErrorState
            variant="page"
            title="Couldn't load your preview"
            message={
              offline ? 'You are offline and there is no saved copy yet.' : 'Try again in a moment.'
            }
            error={read.problem}
            onRetry={read.retry}
          />
        </View>
      ) : !p || !card || !settled ? (
        <View style={styles.column}>
          <Bones label="Loading your preview">
            <Bone height={space[48] * 4} />
            <Bone width="60%" height={space[24]} />
            <Bone width="80%" height={space[16]} />
          </Bones>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.column}>
          <Text variant="caption" tone="secondary" accessibilityRole="header">
            Your card in search results
          </Text>
          <ProfessionalCard card={card} unverified={!card.verified} />

          <Text variant="caption" tone="secondary" accessibilityRole="header">
            Your profile
          </Text>
          <View style={styles.page} testID="preview-profile">
            <ProfileBody
              p={p}
              own
              v2={v2}
              page={{
                data: facts.data?.page ?? null,
                failed: facts.status === 'failed',
                retry: facts.retry,
              }}
              claims={v2 ? (facts.data?.claims ?? null) : null}
              extras={facts.data?.extras ?? null}
              reviews={card.verified}
              unverified="Not verified yet. Clients see your profile once Tatva verifies it."
              onProject={(projectId) =>
                card.verified
                  ? router.push({
                      pathname: '/professionals/[slug]/work/[projectId]',
                      params: { slug: p.slug, projectId, from: 'H-32' },
                    })
                  : toast(w('Clients can open your projects once your profile is listed.'))
              }
            />
          </View>
          {p.projects.length === 0 ? (
            <Text variant="body" tone="secondary">
              No published project yet. Clients choose by real work: publish one with at least 3
              photos.
            </Text>
          ) : null}
          <Text variant="small" tone="tertiary" style={styles.footnote}>
            Your phone number and documents are never shown to clients.
          </Text>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  bar: { paddingHorizontal: space[16], paddingTop: space[8], paddingBottom: space[8] },
  center: { flex: 1, justifyContent: 'center', padding: space[16] },
  column: { padding: space[16], gap: space[12], paddingBottom: space[48] },
  // The page runs edge to edge, as clients see it.
  page: { marginHorizontal: -space[16] },
  footnote: { marginTop: space[16] },
});

export default professionalOnly('Preview', completenessOn, PreviewAsClient);
