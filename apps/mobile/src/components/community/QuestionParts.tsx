import type { PhotoQuestionStatus, QuestionPhoto } from '@tatva/contracts';
import type { IconName } from '@tatva/icons/native';
import type { ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { StatusPill } from '@/components/Display';
import { Text } from '@/components/Text';
import { formatDay, formatTime } from '@/lib/dates';
import { color, radius, size, space, type Tone } from '@/theme';
import { HOMES, STATUS_LABEL } from './homes-copy';

/** Status by icon and word, never by colour alone. */
const LOOK: Record<PhotoQuestionStatus, { tone: Tone; icon: IconName }> = {
  waiting: { tone: 'info', icon: 'status-pending' },
  answered: { tone: 'success', icon: 'status-success' },
  declined: { tone: 'neutral', icon: 'status-cancelled' },
  expired: { tone: 'neutral', icon: 'status-unavailable' },
};

/** "Fri 26 Dec 2026, 5:00 pm" */
export const momentWords = (iso: string) => `${formatDay(iso)}, ${formatTime(iso)}`;

/** A question on either side: its photo, whose home, where it stands, then the words. */
export function QuestionCard({
  photo,
  who,
  status,
  children,
}: {
  photo: QuestionPhoto;
  who: string;
  status: PhotoQuestionStatus;
  children: ReactNode;
}) {
  return (
    <View style={styles.card} testID="question-card">
      <View style={styles.head}>
        {photo.image ? (
          <Image
            source={{ uri: photo.image.url }}
            style={styles.thumb}
            accessibilityLabel={photo.image.alt}
            accessibilityIgnoresInvertColors
          />
        ) : (
          <View style={styles.thumb} />
        )}
        <View style={styles.headText}>
          <StatusPill {...LOOK[status]} label={STATUS_LABEL[status]} />
          <Text variant="label">{photo.project_title}</Text>
          <Text variant="small" tone="secondary">
            {who}
          </Text>
        </View>
      </View>
      {photo.image ? null : (
        <Text variant="caption" tone="secondary">
          {HOMES.photoGone}
        </Text>
      )}
      {children}
    </View>
  );
}

/** An answer, set apart from the question by a rule. */
export function AnswerBlock({ who, children }: { who: string; children: ReactNode }) {
  return (
    <View style={styles.answer}>
      <Text variant="caption" tone="secondary">
        {who}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: space[12],
    paddingBottom: space[20],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  head: { flexDirection: 'row', gap: space[12] },
  headText: { flex: 1, gap: space[4], alignItems: 'flex-start' },
  thumb: {
    width: space[80],
    height: space[80],
    borderRadius: radius.img,
    backgroundColor: color.bgSunken,
  },
  answer: {
    gap: space[4],
    paddingLeft: space[12],
    borderLeftWidth: size.hairline,
    borderLeftColor: color.borderStrong,
  },
});
