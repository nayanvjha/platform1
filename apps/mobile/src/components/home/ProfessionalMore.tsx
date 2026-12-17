import type { ApprovalInboxItem, MeHomeBrief, MeHomeMore } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { itemHref } from '@/components/project-record/ApprovalsInboxScreen';
import { localised } from '@/lib/i18n';
import { shortDate } from '@/lib/me-home';
import { color, size, space } from '@/theme';
import { Divider } from '../Display';
import { PersonRow } from '../studio/search/PersonRow';
import { Text } from '../Text';
import { SectionHead } from './HomeBlocks';

/**
 * The professional Home's later blocks, from `GET /me/home/more` (screens 088 and 016). Each draws
 * only when its source answered with something in it, as the blocks around it do; an older server
 * or a failed read leaves no hole.
 */

/** Hindi awaits review (TODO(P3.1-hi-review)); read inside render. */
export const HOME_MORE_COPY = localised({
  en: {
    sent: 'Waiting on the client',
    estimate: (v: number) => `Estimate version ${v}`,
    change: (v: number) => `Changed estimate, version ${v}`,
    milestone: (title: string | null) => (title ? `Milestone: ${title}` : 'Milestone'),
    handover: 'Handover',
    sentOn: (job: string, day: string) => `${job}, sent ${day}`,
    briefs: 'Briefs to read',
    sharedBrief: (who: string | null, project: string) =>
      `${who ?? 'A homeowner'} shared a brief: ${project}`,
    sharedProject: (who: string | null, project: string) =>
      `${who ?? 'A homeowner'} shared a project: ${project}`,
    sharedOn: (day: string) => `Shared ${day}`,
    people: 'Work with professionals',
    peopleLine: 'Professionals on your projects.',
    verified: 'Verified professional',
    verifiedLabel: 'Verified professional. See what was checked',
  },
  hi: {
    sent: 'ग्राहक के जवाब का इंतज़ार',
    estimate: (v: number) => `अनुमान, संस्करण ${v}`,
    change: (v: number) => `बदला हुआ अनुमान, संस्करण ${v}`,
    milestone: (title: string | null) => (title ? `पड़ाव: ${title}` : 'पड़ाव'),
    handover: 'हैंडओवर',
    sentOn: (job: string, day: string) => `${job}, ${day} को भेजा`,
    briefs: 'पढ़ने के लिए ज़रूरतें',
    sharedBrief: (who: string | null, project: string) =>
      `${who ?? 'एक घर मालिक'} ने अपनी ज़रूरतें भेजीं: ${project}`,
    sharedProject: (who: string | null, project: string) =>
      `${who ?? 'एक घर मालिक'} ने एक परियोजना भेजी: ${project}`,
    sharedOn: (day: string) => `${day} को भेजा`,
    people: 'प्रोफ़ेशनल के साथ काम करें',
    peopleLine: 'आपकी परियोजनाओं के प्रोफ़ेशनल।',
    verified: 'सत्यापित प्रोफ़ेशनल',
    verifiedLabel: 'सत्यापित प्रोफ़ेशनल। देखें कि क्या जाँचा गया',
  },
});

/** "Estimate version 3" (088 V9): what was sent, in its own words. */
export function sentTitle(i: ApprovalInboxItem): string {
  const c = HOME_MORE_COPY;
  if (i.kind === 'estimate') return i.change ? c.change(i.version) : c.estimate(i.version);
  return i.kind === 'milestone' ? c.milestone(i.milestone_title) : c.handover;
}

const briefTitle = (b: MeHomeBrief) =>
  b.has_brief
    ? HOME_MORE_COPY.sharedBrief(b.homeowner_first_name, b.project_name)
    : HOME_MORE_COPY.sharedProject(b.homeowner_first_name, b.project_name);

function Row({
  title,
  sub,
  offline,
  onPress,
}: {
  title: string;
  sub: string;
  offline: boolean;
  onPress: () => void;
}) {
  return (
    <View>
      <Pressable
        style={styles.row}
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${sub}`}
        onPress={onPress}
      >
        <View style={styles.flex}>
          <Text variant="body" numberOfLines={2}>
            {title}
          </Text>
          <Text variant="caption" tone="secondary" numberOfLines={2}>
            {sub}
          </Text>
        </View>
        {offline ? null : (
          <Icon name="chevron-right" size={size.iconSm} color={color.textSecondary} />
        )}
      </Pressable>
      <Divider />
    </View>
  );
}

/** 088 V9 and V10: what waits on the client, then the briefs to read. */
export function ProfessionalWaits({ more, offline }: { more: MeHomeMore; offline: boolean }) {
  const { sent, briefs } = more;
  return (
    <>
      {sent.status === 'ok' && sent.items.length > 0 ? (
        <View style={styles.section} testID="home-sent">
          <SectionHead
            title={HOME_MORE_COPY.sent}
            count={sent.total}
            chevron={!offline}
            onSeeAll={sent.total > sent.items.length ? () => router.push('/approvals') : undefined}
          />
          <View accessibilityRole="list">
            {sent.items.map((i) => (
              <Row
                key={`${i.kind}:${i.job_id}:${i.milestone_id ?? i.version}`}
                title={sentTitle(i)}
                sub={HOME_MORE_COPY.sentOn(i.job_title, shortDate(i.at))}
                offline={offline}
                onPress={() => router.push(itemHref(i))}
              />
            ))}
          </View>
        </View>
      ) : null}
      {briefs.status === 'ok' && briefs.items.length > 0 ? (
        <View style={styles.section} testID="home-briefs">
          <SectionHead title={HOME_MORE_COPY.briefs} count={briefs.total} chevron={false} />
          <View accessibilityRole="list">
            {briefs.items.map((b) => (
              // The thread, not the shared page: opening the thread is what marks it read.
              <Row
                key={b.share_id}
                title={briefTitle(b)}
                sub={HOME_MORE_COPY.sharedOn(shortDate(b.shared_at))}
                offline={offline}
                onPress={() =>
                  router.push({ pathname: '/messages/[id]', params: { id: b.conversation_id } })
                }
              />
            ))}
          </View>
        </View>
      ) : null}
    </>
  );
}

/** 016 V6: the other professionals on the caller's projects, each opening their public profile. */
export function WorkWithProfessionals({ more }: { more: MeHomeMore }) {
  const { professionals } = more;
  if (professionals.status !== 'ok' || professionals.items.length === 0) return null;
  return (
    <View style={styles.section} testID="home-people">
      <View>
        <SectionHead title={HOME_MORE_COPY.people} chevron={false} />
        <Text variant="caption" tone="secondary">
          {HOME_MORE_COPY.peopleLine}
        </Text>
      </View>
      {/* PersonRow carries the page gutter itself. */}
      <View style={styles.bleed} accessibilityRole="list">
        {professionals.items.map((card) => (
          <PersonRow
            key={card.id}
            card={card}
            onPress={() =>
              router.push({ pathname: '/professionals/[slug]', params: { slug: card.slug } })
            }
          />
        ))}
      </View>
    </View>
  );
}

/**
 * 088 V2: the line under the greeting. It opens what was checked instead of listing it here,
 * because the checks differ from one professional to the next.
 */
export function VerifiedLine() {
  return (
    <Pressable
      style={styles.verified}
      accessibilityRole="button"
      accessibilityLabel={HOME_MORE_COPY.verifiedLabel}
      onPress={() => router.push('/pro/verification')}
    >
      <Icon name="verified" size={size.iconSm} color={color.verifiedIcon} />
      <Text variant="small" tone="secondary">
        {HOME_MORE_COPY.verified}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { gap: space[12], paddingTop: space[24] },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    minHeight: size.row,
    paddingVertical: space[8],
  },
  flex: { flex: 1 },
  bleed: { marginHorizontal: -size.gutter },
  verified: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[8],
    minHeight: size.target,
    alignSelf: 'flex-start',
  },
});
