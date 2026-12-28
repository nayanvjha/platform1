import type {
  ProfessionalExtras as Extras,
  ProfessionalPage,
  ProfessionalPreview,
  PublicClaims,
  PublicReview,
  ReviewSummary,
} from '@tatva/contracts';
import { istMonth, profilePhotoOf } from '@tatva/core';
import { useCallback, useState, type ReactNode } from 'react';
import { Image, Linking, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Avatar, SampleTag, Tag } from '@/components/Display';
import { Button } from '@/components/Button';
import { Bone, Bones } from '@/components/pro/parts';
import { ProfileReviews } from '@/components/reviews/ProfileReviews';
import { AFTER } from '@/components/safety/copy';
import { BottomSheet } from '@/components/Overlays';
import { Banner, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { formatDay } from '@/lib/dates';
import { lastOrderingText, type peekOf } from '@/lib/discovery';
import { siteUrl } from '@/lib/links';
import { priceBandText } from '@/lib/profile-page';
import { REVIEW_COPY } from '@/lib/reviews';
import { useProfileBadges } from '@/lib/trust-badges';
import { color, radius, size, space } from '@/theme';
import { CONTACT, firstName, monogram, PROFILE, repliesIn } from './copy';
import { FactsSheet } from './FactsSheet';
import { OrderingSheet } from './OrderingSheet';
import { ExtrasSection, ProfessionalExtras } from './ProfessionalExtras';
import { ProfileClaims } from './ProfileClaims';
import { ProfilePageFacts } from './ProfilePageFacts';
import { ProjectCard } from './ProjectCard';
import { ProfileBadges } from './TrustBadges';
import { VerificationRow } from './VerificationRow';

/** Areas named before "and n more" (H-32 "Long content"). */
const AREAS_SHOWN = 3;
/** Projects shown before "Show all n projects" (W4). */
const WORK_SHOWN = 6;

/** The public profile, or the owner's own before Tatva has verified it (`verified_at` empty). */
type ProfileShown = ProfessionalPreview['profile'];

/**
 * The profile page itself, from the cover to the reviews (H-32, HZ-07). The live page and the
 * owner's "Preview as client" (HZ-02 FR-4) both draw it, so the preview can never be another page.
 * What surrounds it (bars, sheets, safety, contact) belongs to the screen.
 */
export function ProfileBody({
  p,
  peek = null,
  own,
  v2,
  page,
  claims,
  extras,
  updated = null,
  promise = false,
  reviews = true,
  unverified = '',
  onChecks,
  onProject,
  onReportReview,
  foot = null,
}: {
  /** Null while it loads; what the list already knew (`peek`) shows meanwhile. */
  p: ProfileShown | null;
  peek?: ReturnType<typeof peekOf>;
  own: boolean;
  /** The page v2 order (HZ-07 FR-1); else the work comes first. */
  v2: boolean;
  page: { data: ProfessionalPage | null; failed: boolean; retry: () => void };
  claims: PublicClaims | null;
  /** Given by the owner's preview; read from the public route when absent. */
  extras?: Extras | null;
  /** "Last updated ..." for a saved copy. */
  updated?: string | null;
  /** Says here that Tatva never shares phone numbers, when the contact bar has no room for it. */
  promise?: boolean;
  /** False where the public reviews cannot be read: an unlisted owner's preview. */
  reviews?: boolean;
  /** In place of the verified line, for an owner not verified yet. */
  unverified?: string;
  /** The verified line was pressed (its sheet opens by itself). */
  onChecks?: () => void;
  onProject: (id: string) => void;
  onReportReview?: (review: PublicReview) => void;
  foot?: ReactNode;
}) {
  const { width } = useWindowDimensions();
  const coverH = (width * 3) / 4;
  const offline = useOffline();
  const [sheet, setSheet] = useState<'facts' | 'ordering' | 'areas' | null>(null);
  const [allWork, setAllWork] = useState(false);
  const [bioOpen, setBioOpen] = useState(false);
  const [summary, setSummary] = useState<ReviewSummary | null>(null);
  const onSummary = useCallback((s: ReviewSummary) => setSummary(s), []);
  const badges = useProfileBadges(p?.slug ?? peek?.slug ?? '');
  const name = p?.display_name ?? peek?.display_name ?? '';
  const first = firstName(name);
  const cover = p ? (p.cover ?? null) : (peek?.cover ?? null);
  const trade = p?.primary_category.name ?? peek?.primary_category.name ?? '';
  const areas = p?.localities.map((l) => l.name) ?? [];
  const projects = p?.projects ?? [];
  const shown = allWork ? projects : projects.slice(0, WORK_SHOWN);
  const replies = p ? repliesIn(p.first_reply_median_s) : null;
  const priceBand = page.data ? priceBandText(page.data.budget_bands) : null;
  // FR-2: the count always beside the rating; "New on Tatva" below the minimum (HZ-05).
  const ratingLine = summary
    ? summary.rating_avg !== null
      ? REVIEW_COPY.ratingLine(summary.rating_avg, summary.review_count)
      : `${REVIEW_COPY.newOnTatva} · ${REVIEW_COPY.count(summary.review_count)}`
    : null;

  // The projects section; the old page shows it first, the page v2 after the rates (FR-1).
  const work = p ? (
    <View style={styles.section}>
      <Text variant="title2" accessibilityRole="header">
        {PROFILE.work}
      </Text>
      {projects.length === 0 ? (
        <View style={styles.empty}>
          <Text variant="body" tone="secondary">
            {PROFILE.noWork(first)}
          </Text>
        </View>
      ) : projects.length <= 3 ? (
        projects.map((pr) => (
          <ProjectCard
            key={pr.id}
            project={pr}
            trade={trade}
            compact={false}
            onPress={() => onProject(pr.id)}
          />
        ))
      ) : (
        <>
          <ProjectCard
            project={shown[0]!}
            trade={trade}
            compact={false}
            onPress={() => onProject(shown[0]!.id)}
          />
          <View style={styles.grid}>
            {shown.slice(1).map((pr) => (
              <View key={pr.id} style={styles.cell}>
                <ProjectCard project={pr} trade={trade} compact onPress={() => onProject(pr.id)} />
              </View>
            ))}
          </View>
          {projects.length > WORK_SHOWN && !allWork ? (
            <Button
              label={PROFILE.showAllProjects(projects.length)}
              accessibilityHint={`${projects.length - WORK_SHOWN} more`}
              variant="tertiary"
              fullWidth={false}
              onPress={() => setAllWork(true)}
            />
          ) : null}
        </>
      )}
    </View>
  ) : null;

  return (
    <>
      <View style={[styles.cover, { height: coverH }, !cover && styles.coverMark]}>
        {/* The list's small copy stays underneath, so the picture never blanks while the large one loads. */}
        {cover && peek?.cover && peek.cover.url !== cover.url ? (
          <Image
            testID="cover-small"
            source={{ uri: peek.cover.url }}
            style={StyleSheet.absoluteFill}
            accessible={false}
            accessibilityIgnoresInvertColors
          />
        ) : null}
        {cover ? (
          <Image
            source={{ uri: cover.url }}
            style={styles.fill}
            accessibilityLabel={cover.alt}
            accessibilityIgnoresInvertColors
          />
        ) : trade ? (
          <Text variant="display" tone="secondary" accessible={false}>
            {monogram(trade)}
          </Text>
        ) : null}
      </View>
      <View style={styles.column}>
        <View style={styles.avatar}>
          {/* MVP-T5: the professional's own approved photo, else initials. */}
          <Avatar
            name={name || ' '}
            uri={p ? (profilePhotoOf(p)?.url ?? null) : null}
            size="lg"
            loading={!name}
          />
        </View>
        {name ? (
          <Text variant="title1" accessibilityRole="header">
            {name}
          </Text>
        ) : null}
        {!p ? (
          <Bones label={PROFILE.loading}>
            <Bone width="55%" height={space[16]} />
            <Bone width="80%" height={space[40]} round />
            <Bone width="70%" height={space[16]} />
            <Bone width="60%" height={space[16]} />
            <Bone width="50%" height={space[16]} />
            <Bone height={coverH * 0.8} />
            <Bone height={coverH * 0.8} />
          </Bones>
        ) : (
          <>
            {p.is_sample ? <SampleTag /> : null}
            {p.business_name ? (
              <Text variant="body" tone="secondary">
                {p.business_name}
              </Text>
            ) : null}
            {p.viewer?.reported_at ? (
              <Banner tone="info" title={AFTER.reportedProfile(formatDay(p.viewer.reported_at))} />
            ) : null}
            {p.is_sample ? (
              <Text variant="small" tone="secondary">
                {PROFILE.sampleNote}
              </Text>
            ) : p.verification.verified_at ? (
              <VerificationRow
                checks={p.verification.checks}
                verifiedAt={p.verification.verified_at}
                onPress={() => {
                  onChecks?.();
                  setSheet('facts');
                }}
              />
            ) : (
              <Text variant="small" tone="secondary">
                {unverified}
              </Text>
            )}
            <ProfileBadges badges={badges} />
            {claims ? <ProfileClaims claims={claims} /> : null}
            <View style={styles.facts}>
              {v2 && ratingLine ? (
                <Text variant="label" testID="profile-rating">
                  {ratingLine}
                </Text>
              ) : null}
              <Text variant="body">{p.categories.map((c) => c.name).join(', ')}</Text>
              {priceBand ? (
                <Text variant="body" testID="profile-price-band">
                  {priceBand}
                </Text>
              ) : null}
              {areas.length > 0 ? (
                <Text variant="body">
                  {PROFILE.worksIn(areas.slice(0, AREAS_SHOWN).join(', '))}
                  {areas.length > AREAS_SHOWN ? (
                    <Text
                      variant="body"
                      tone="link"
                      accessibilityRole="button"
                      onPress={() => setSheet('areas')}
                    >
                      {` ${PROFILE.andMore(areas.length - AREAS_SHOWN)}`}
                    </Text>
                  ) : null}
                </Text>
              ) : null}
              {p.years_experience !== null ? (
                <Text variant="body">{PROFILE.years(p.years_experience)}</Text>
              ) : null}
              {p.team_size !== null ? (
                <Text variant="body">{PROFILE.team(p.team_size)}</Text>
              ) : null}
              {replies ? (
                <Text variant="small" tone="secondary">
                  {replies}
                </Text>
              ) : null}
              {updated ? (
                <Text variant="caption" tone="tertiary">
                  {updated}
                </Text>
              ) : null}
            </View>

            {!v2 ? work : null}

            {p.bio ? (
              <View style={styles.section}>
                <Text variant="title2" accessibilityRole="header">
                  {PROFILE.about}
                </Text>
                <Text variant="bodyLg" numberOfLines={bioOpen ? undefined : 4}>
                  {p.bio}
                </Text>
                {!bioOpen && p.bio.length > 160 ? (
                  <Button
                    label={PROFILE.readMore}
                    variant="tertiary"
                    size="sm"
                    fullWidth={false}
                    onPress={() => setBioOpen(true)}
                  />
                ) : null}
              </View>
            ) : null}
            {p.services.length > 0 ? (
              <View style={styles.section}>
                <Text variant="title2" accessibilityRole="header">
                  {PROFILE.services}
                </Text>
                <View style={styles.tags}>
                  {p.services.map((s) => (
                    <Tag key={s.id} label={s.name} />
                  ))}
                </View>
              </View>
            ) : null}
            {v2 ? (
              <ProfilePageFacts page={page.data} failed={page.failed} onRetry={page.retry} />
            ) : null}
            {extras === undefined ? (
              <ProfessionalExtras pro={p} />
            ) : extras ? (
              <ExtrasSection pro={p} data={extras} />
            ) : null}
            {v2 ? work : null}
            {reviews ? (
              <ProfileReviews slug={p.slug} onSummary={onSummary} onReport={onReportReview} />
            ) : null}
            {promise ? (
              // The bar holds three actions, so its caption (MVP-D-084) stands here instead.
              <Text variant="caption" tone="secondary" style={styles.promise}>
                {CONTACT.never(first)}
              </Text>
            ) : null}
            {foot}
          </>
        )}
      </View>
      {p ? (
        <>
          {p.verification.verified_at ? (
            <FactsSheet
              visible={sheet === 'facts'}
              onClose={() => setSheet(null)}
              firstName={first}
              checks={p.verification.checks}
              verifiedAt={p.verification.verified_at}
              verifiedMonth={istMonth(p.verification.verified_at)}
              onOrdering={() => setSheet('ordering')}
              onHowItWorks={() => void Linking.openURL(siteUrl('/trust')).catch(() => undefined)}
              offline={offline}
            />
          ) : null}
          <OrderingSheet
            visible={sheet === 'ordering'}
            onClose={() => setSheet(null)}
            text={lastOrderingText()}
          />
          <BottomSheet
            visible={sheet === 'areas'}
            onClose={() => setSheet(null)}
            title={PROFILE.areasTitle}
          >
            {areas.map((a) => (
              <Text key={a} variant="body" style={styles.areaRow}>
                {a}
              </Text>
            ))}
          </BottomSheet>
        </>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  cover: {
    width: '100%',
    backgroundColor: color.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverMark: { backgroundColor: color.bgSubtle },
  fill: { width: '100%', height: '100%' },
  column: {
    width: '100%',
    maxWidth: size.readingMax,
    alignSelf: 'center',
    paddingHorizontal: size.gutter,
    gap: space[12],
  },
  avatar: { marginTop: -size.avatar.lg / 2 },
  // Prototype 9 (05c): the facts sit between two hairlines, one quiet block under the name.
  facts: {
    gap: space[4],
    paddingVertical: space[12],
    borderTopWidth: size.hairline,
    borderBottomWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
  section: { gap: space[16], paddingTop: space[40] - space[12] },
  empty: { padding: space[20], borderRadius: radius.tile, backgroundColor: color.bgSubtle },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[12] },
  cell: { width: '47%', flexGrow: 1 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  areaRow: { paddingVertical: space[12] },
  promise: { paddingTop: space[16] },
});
