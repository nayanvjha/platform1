import {
  REVIEW_RATING_MIN_COUNT,
  type DirectoryCard,
  type ProfessionalCard as Card,
  type TrustBadge,
} from '@tatva/contracts';
import { istMonth, PROFESSIONAL_RATE_BASIS_LABEL } from '@tatva/core';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { useFailedPhoto } from '@/lib/failed-photo';
import { inr } from '@/lib/project-record';
import { REVIEW_COPY } from '@/lib/reviews';
import { color, radius, size, space } from '@/theme';
import { Avatar, SampleTag, VerifiedBadge } from '../Display';
import { Bone } from '../pro/parts';
import { Text } from '../Text';
import { CardBadgeRow } from './BadgeSheet';
import { monogram, repliesIn, shortList } from './copy';

/** The cover box is 4:3 on the rail card (kit k-procard__cover). */
const COVER = 4 / 3;
/** The list card leads with a wide portfolio photograph (prototype 9, founder approved 21 Dec 2026). */
const COVER_WIDE = 1 / 0.62;
/** The rail card is 240 wide (prompt 07.1; 220 at 360). */
export const COMPACT_WIDTH = 240;

type Variant = 'list' | 'lead' | 'compact';

/**
 * ProfessionalCard (kit k-procard, DISCOVERY-007; layout from prototype 9, founder approved
 * 21 Dec 2026, TATVA-UX-BLUEPRINT/05c): a wide portfolio photo leads, then the name beside the
 * initials, and one quiet block of facts. Cover, name, business, trades, the compact
 * Verified mark, area and years, and "Usually replies in" when known. The whole card is one
 * target named "{name}, {trade}, verified {month}"; the verified mark is not a separate button. An
 * HZ-11 badge is one, beside that target, and opens what it means. No phone or "featured" label exists; a price, checked claims and the reasons show on directory v2 cards. A cover that fails, or none, shows the trade monogram
 * on the subtle ground (H-30 "Long names, failed cover").
 */
export function ProfessionalCard({
  card,
  variant = 'list',
  onPress,
  unverified = false,
  badges,
}: {
  card: Card;
  variant?: Variant;
  onPress?: () => void;
  /**
   * No Verified mark: an HZ-02 preview Tatva has not verified yet, or a card from a saved copy,
   * where the check may no longer stand.
   */
  unverified?: boolean;
  /** HZ-11: up to three badges, when the card list read them; never from a saved copy. */
  badges?: readonly TrustBadge[];
}) {
  const [failed, setFailed] = useFailedPhoto<boolean>(false);
  const trades = card.categories.map((c) => c.name);
  const primary = card.primary_category.name;
  const areas = shortList(card.localities.map((l) => l.name));
  const n = card.years_experience;
  const years = n === null ? null : `${n} ${n === 1 ? 'year' : 'years'}`;
  const replies = repliesIn(card.first_reply_median_s);
  const compact = variant === 'compact';
  // HZ-06 directory v2 cards carry why they are shown and a starting price.
  const extra = card as Card &
    Partial<
      Pick<
        DirectoryCard,
        'why' | 'price_from_paise' | 'price_basis' | 'rating_avg' | 'review_count'
      >
    >;
  const rating =
    // HZ-05 FR-6: a null count means reviews are off, so the card says nothing about them.
    extra.review_count == null
      ? null
      : extra.rating_avg != null && extra.review_count >= REVIEW_RATING_MIN_COUNT
        ? REVIEW_COPY.ratingLine(extra.rating_avg, extra.review_count)
        : REVIEW_COPY.newOnTatva;
  const why = extra.why?.length ? extra.why.join(', ') : null;
  const price =
    extra.price_from_paise != null
      ? `From ${inr(extra.price_from_paise)}${
          extra.price_basis && extra.price_basis in PROFESSIONAL_RATE_BASIS_LABEL
            ? ` ${PROFESSIONAL_RATE_BASIS_LABEL[extra.price_basis as keyof typeof PROFESSIONAL_RATE_BASIS_LABEL].toLowerCase()}`
            : ''
        }`
      : null;
  // QA-04 FR-6: the mark says when, as the profile does. The narrow rail card has no room for it.
  const since = !unverified && !compact && card.verified_at ? istMonth(card.verified_at) : null;
  const uri = !failed ? card.cover?.url : undefined;
  const list = !compact;
  const body = (
    <>
      <View style={[styles.cover, list && styles.coverWide, !uri && styles.coverMark]}>
        {uri ? (
          <Image
            source={{ uri }}
            style={styles.image}
            onError={() => setFailed(true)}
            accessibilityIgnoresInvertColors
            accessible={false}
          />
        ) : (
          <Text variant="title1" tone="secondary" accessible={false}>
            {monogram(primary)}
          </Text>
        )}
      </View>
      <View style={list ? styles.row : styles.stack}>
        {list ? <Avatar name={card.display_name} size="sm" /> : null}
        <View style={styles.text}>
          <Text
            variant={variant === 'lead' ? 'title1' : compact ? 'title3' : 'title2'}
            numberOfLines={2}
          >
            {card.display_name}
          </Text>
          {card.business_name ? (
            <Text variant="small" tone="secondary" numberOfLines={1}>
              {card.business_name}
            </Text>
          ) : null}
          <Text variant="small" tone="secondary" numberOfLines={compact ? 1 : 2}>
            {shortList(trades, 3)}
          </Text>
          {years || areas ? (
            <View style={styles.meta}>
              {years ? (
                <Text variant="caption" tone="tertiary" style={styles.tabular}>
                  {years}
                </Text>
              ) : null}
              {years && areas ? (
                <Text variant="caption" tone="tertiary" accessible={false}>
                  ·
                </Text>
              ) : null}
              {areas ? (
                <Text
                  variant="caption"
                  tone="tertiary"
                  numberOfLines={compact ? 1 : 2}
                  style={styles.shrink}
                >
                  {areas}
                </Text>
              ) : null}
            </View>
          ) : null}
          <View style={styles.marks}>
            {unverified || card.is_sample ? null : <VerifiedBadge compact since={since} />}
            {card.is_sample ? <SampleTag /> : null}
          </View>
          {replies && !compact ? (
            <Text variant="caption" tone="tertiary">
              {replies}
            </Text>
          ) : null}
          {rating && !compact ? (
            <Text variant="small" tone="secondary">
              {rating}
            </Text>
          ) : null}
          {price && !compact ? (
            <Text variant="small" tone="secondary">
              {price}
            </Text>
          ) : null}
          {why && !compact ? (
            <Text variant="caption" tone="secondary">
              {`Why you see this: ${why}`}
            </Text>
          ) : null}
        </View>
      </View>
    </>
  );
  const label = `${card.display_name}, ${primary}${unverified || card.is_sample ? '' : since ? `, verified ${since}` : ', verified'}${card.is_sample ? ', sample' : ''}`;
  const style = [styles.card, compact && styles.compact];
  const main = onPress ? (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [...style, pressed && styles.pressed]}
    >
      {body}
    </Pressable>
  ) : (
    <View style={style} accessible accessibilityLabel={label}>
      {body}
    </View>
  );
  if (!badges?.length || compact) return main;
  return (
    <View>
      {main}
      <CardBadgeRow badges={badges} name={card.display_name} />
    </View>
  );
}

/**
 * The card while loading: blocks in the final layout, so nothing shifts (H-30 skeleton). Screens
 * wrap a list of these in `Bones`, which holds them back for 300 ms and names the region.
 */
export function ProfessionalCardSkeleton({ variant = 'list' }: { variant?: Variant }) {
  return (
    <View
      style={[styles.card, variant === 'compact' && styles.compact]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View
        style={[styles.cover, variant !== 'compact' && styles.coverWide, styles.coverSkeleton]}
      />
      <Bone width="80%" height={space[24]} />
      <Bone width="40%" height={space[16]} />
      <Bone width="30%" height={space[16]} />
      <Bone width="55%" height={space[16]} />
    </View>
  );
}

const styles = StyleSheet.create({
  // Prototype 9 (05c): photo first, no box around the list card; the rail card keeps a hairline.
  card: { gap: space[12], width: '100%' },
  compact: {
    width: COMPACT_WIDTH,
    padding: space[12],
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    borderRadius: radius.card,
    backgroundColor: color.surfaceCard,
  },
  pressed: { opacity: 0.85 },
  cover: {
    width: '100%',
    aspectRatio: COVER,
    borderRadius: radius.img,
    overflow: 'hidden',
    backgroundColor: color.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverWide: { aspectRatio: COVER_WIDE },
  coverMark: {
    backgroundColor: color.bgSubtle,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
  coverSkeleton: { backgroundColor: color.bgSunken },
  image: { width: '100%', height: '100%' },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space[12] },
  stack: { gap: space[4] },
  text: { flex: 1, minWidth: 0, gap: space[2] },
  meta: { flexDirection: 'row', alignItems: 'flex-start', gap: space[4] },
  marks: { flexDirection: 'row', alignItems: 'center', gap: space[8], paddingTop: space[4] },
  shrink: { flexShrink: 1 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  tabular: { fontVariant: ['tabular-nums'] },
});
