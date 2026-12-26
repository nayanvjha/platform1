import { PublicPhotoAnswers, type AskControl, type PublicProjectImage } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Button } from '@/components/Button';
import type { BlockReportRequest } from '@/components/safety/useBlockReport';
import { Text } from '@/components/Text';
import { communityFollowsApi } from '@/lib/community-follows';
import { usePublicRead } from '@/lib/discovery';
import { color, radius, size, space } from '@/theme';
import { HOMES } from './homes-copy';
import { onSafetyChange } from '@/lib/safety';

/** Above this text size two columns would break the words into slivers. */
const ONE_COLUMN_FROM = 1.3;

/**
 * PT-09 FR-3: a home's photos in a fixed grid, every one at 4:3, each with the one control the
 * server picked: ask, request a consultation, or nothing. A tap opens the photo as elsewhere.
 */
export function StoryPhotos({
  images,
  title,
  ask,
  answers,
  offline,
  onOpen,
  onAsk,
  onConsult,
  onReport,
}: {
  images: readonly PublicProjectImage[];
  title: string;
  ask: AskControl;
  /** The public switch is on: answers the professional published show under their photo. */
  answers: boolean;
  offline: boolean;
  onOpen: (image: PublicProjectImage) => void;
  onAsk: (image: PublicProjectImage, alt: string) => void;
  onConsult: () => void;
  onReport?: (request: BlockReportRequest) => void;
}) {
  const { fontScale } = useWindowDimensions();
  const wide = fontScale >= ONE_COLUMN_FROM;
  return (
    <View style={styles.root}>
      <Text variant="title3" accessibilityRole="header">
        {HOMES.photosTitle}
      </Text>
      <View style={styles.grid} testID="story-photos">
        {images.map((img, i) => {
          const alt = img.caption ?? HOMES.photo(i + 1, images.length, title);
          const label = img.pair
            ? `${img.pair.role === 'before' ? HOMES.before : HOMES.after}. ${alt}`
            : alt;
          return (
            <View key={img.id} style={wide ? styles.full : styles.half}>
              <Pressable
                accessibilityRole="imagebutton"
                accessibilityLabel={label}
                onPress={() => onOpen(img)}
                style={styles.photo}
              >
                <Image
                  source={{ uri: img.url }}
                  style={styles.fill}
                  accessibilityIgnoresInvertColors
                  accessible={false}
                />
              </Pressable>
              {img.pair || img.caption ? (
                <Text variant="small" tone="secondary">
                  {[
                    img.pair ? (img.pair.role === 'before' ? HOMES.before : HOMES.after) : null,
                    img.caption,
                  ]
                    .filter(Boolean)
                    .join('. ')}
                </Text>
              ) : null}
              {ask === 'none' ? null : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={(ask === 'ask' ? HOMES.askName : HOMES.consultName)(label)}
                  accessibilityState={{ disabled: offline }}
                  disabled={offline}
                  onPress={() => (ask === 'ask' ? onAsk(img, alt) : onConsult())}
                  style={({ pressed }) => [styles.ask, pressed && styles.askPressed]}
                >
                  <Text variant="label" tone={offline ? 'tertiary' : 'link'}>
                    {ask === 'ask' ? HOMES.askPhoto : HOMES.consult}
                  </Text>
                </Pressable>
              )}
              {answers ? <PublishedAnswers imageId={img.id} onReport={onReport} /> : null}
            </View>
          );
        })}
      </View>
      {offline && ask !== 'none' ? (
        <Text variant="caption" tone="secondary">
          {HOMES.offlineAction}
        </Text>
      ) : null}
    </View>
  );
}

/** Published questions and answers of one photo; nothing when there are none or it cannot be read. */
function PublishedAnswers({
  imageId,
  onReport,
}: {
  imageId: string;
  onReport?: (request: BlockReportRequest) => void;
}) {
  const read = usePublicRead(
    `photo-answers:${imageId}`,
    () => communityFollowsApi.published(imageId),
    PublicPhotoAnswers,
  );
  const [all, setAll] = useState(false);
  // PT-10 FR-3: a reported answer leaves this list.
  const retry = read.retry;
  useEffect(() => onSafetyChange(retry), [retry]);
  const rows = read.data?.data ?? [];
  if (rows.length === 0) return null;
  return (
    <View style={styles.answers} testID="published-answers">
      <Text variant="label" accessibilityRole="header">
        {HOMES.answersTitle}
      </Text>
      {(all ? rows : rows.slice(0, 2)).map((r) => (
        <View key={r.id} style={styles.answer}>
          <Text variant="label">{r.question}</Text>
          <Text variant="small">{r.answer}</Text>
          <Text variant="caption" tone="secondary">
            {HOMES.answerFrom(r.professional.display_name)}
          </Text>
          {onReport ? (
            <Button
              label={HOMES.reportAnswer}
              variant="tertiary"
              size="sm"
              fullWidth={false}
              onPress={() =>
                onReport({
                  target: {
                    kind: 'photo_answer',
                    first: r.professional.display_name,
                    quote: r.answer,
                  },
                  report: { target_type: 'photo_answer', target_id: r.id },
                  block: { professional_id: r.professional.id },
                })
              }
            />
          ) : null}
        </View>
      ))}
      {!all && rows.length > 2 ? (
        <Button
          label={HOMES.more}
          variant="tertiary"
          size="sm"
          fullWidth={false}
          onPress={() => setAll(true)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: space[12] },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: space[20],
  },
  half: { width: '48.5%', gap: space[4] },
  full: { width: '100%', gap: space[4] },
  photo: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: radius.img,
    overflow: 'hidden',
    backgroundColor: color.bgSunken,
  },
  fill: { width: '100%', height: '100%' },
  ask: { minHeight: space[48], justifyContent: 'center' },
  askPressed: { opacity: 0.7 },
  answers: { gap: space[12], paddingTop: space[8] },
  answer: {
    gap: space[4],
    paddingTop: space[8],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
  },
});
