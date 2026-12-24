import { ProfessionalPreview } from '@tatva/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '@/components/Button';
import { PROFILE, repliesIn } from '@/components/discovery/copy';
import { ProfessionalCard } from '@/components/discovery/ProfessionalCard';
import { ProjectCard } from '@/components/discovery/ProjectCard';
import { VerificationRow } from '@/components/discovery/VerificationRow';
import { useToast } from '@/components/Overlays';
import { Bone, Bones } from '@/components/pro/parts';
import { Banner, ErrorState, useOffline } from '@/components/States';
import { professionalOnly } from '@/components/pro/professionalOnly';
import { Text } from '@/components/Text';
import { usePublicRead } from '@/lib/discovery';
import { formatDay } from '@/lib/dates';
import { useFeatures } from '@/lib/features';
import { usePortfolioWords } from '@/lib/portfolio-words';
import { cardOf, completenessOn, fetchPreview } from '@/lib/pro-completeness';
import { color, space } from '@/theme';

/**
 * HZ-02 SCR-51 "Preview as client": the owner's profile exactly as the public route builds it
 * (`GET /professionals/me/preview`), listed or not, under a sticky banner "Only you can see this
 * preview". It shows the directory card, the profile and the first project. Nothing here can be
 * shared, messaged or counted as a view. Offline it shows the last copy, labelled "Saved copy".
 */
// TODO(HZ-07): when the profile page v2 renderer lands, render the profile body with it here.
function PreviewAsClient() {
  const on = completenessOn(useFeatures());
  const offline = useOffline();
  const toast = useToast();
  const w = usePortfolioWords();
  const read = usePublicRead(on ? 'pro-preview:me' : null, fetchPreview, ProfessionalPreview);
  const [bioOpen, setBioOpen] = useState(false);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/pro/completeness'));
  const p = read.data?.profile ?? null;
  const card = p ? cardOf(p) : null;
  const banner = read.data?.banner ?? 'Only you can see this preview';
  const replies = p ? repliesIn(p.first_reply_median_s) : null;
  const project = p?.projects[0] ?? null;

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
            onRetry={offline ? undefined : read.retry}
          />
        </View>
      ) : !p || !card ? (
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
          <View style={styles.section}>
            <Text variant="title1">{p.display_name}</Text>
            {p.business_name ? (
              <Text variant="body" tone="secondary">
                {p.business_name}
              </Text>
            ) : null}
            {p.headline ? <Text variant="body">{p.headline}</Text> : null}
            {p.verification.verified_at ? (
              <VerificationRow
                checks={p.verification.checks}
                verifiedAt={p.verification.verified_at}
                onPress={() => undefined}
              />
            ) : (
              <Text variant="small" tone="secondary">
                Not verified yet. Clients see your profile once Tatva verifies it.
              </Text>
            )}
            <Text variant="body">{p.categories.map((c) => c.name).join(', ')}</Text>
            {p.localities.length > 0 ? (
              <Text variant="body">
                {PROFILE.worksIn(p.localities.map((l) => l.name).join(', '))}
              </Text>
            ) : null}
            {replies ? (
              <Text variant="small" tone="tertiary">
                {replies}
              </Text>
            ) : null}
            {p.bio ? (
              <View style={styles.about}>
                <Text variant="title3">{PROFILE.about}</Text>
                <Text variant="body" numberOfLines={bioOpen ? undefined : 4}>
                  {p.bio}
                </Text>
                {p.bio.length > 200 ? (
                  <Text
                    variant="body"
                    tone="link"
                    accessibilityRole="button"
                    onPress={() => setBioOpen((o) => !o)}
                  >
                    {bioOpen ? 'Show less' : 'Read more'}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>

          <Text variant="caption" tone="secondary" accessibilityRole="header">
            Your first project
          </Text>
          {project ? (
            <ProjectCard
              project={project}
              trade={p.primary_category.name}
              compact={false}
              onPress={() =>
                card.verified
                  ? router.push({
                      pathname: '/professionals/[slug]/work/[projectId]',
                      params: { slug: p.slug, projectId: project.id, from: 'H-32' },
                    })
                  : toast(w('Clients can open your projects once your profile is listed.'))
              }
            />
          ) : (
            <Text variant="body" tone="secondary">
              No published project yet. Clients choose by real work: publish one with at least 3
              photos.
            </Text>
          )}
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
  section: { gap: space[8] },
  about: { gap: space[4], marginTop: space[8] },
  footnote: { marginTop: space[16] },
});

export default professionalOnly('Preview', completenessOn, PreviewAsClient);
