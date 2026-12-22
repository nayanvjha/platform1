import type { LookResult, LookResults } from '@tatva/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppBar } from '@/components/AppBar';
import { Button } from '@/components/Button';
import { firstName } from '@/components/discovery/copy';
import { useMessageAction } from '@/components/discovery/MessageAction';
import { ProfessionalCard } from '@/components/discovery/ProfessionalCard';
import { CardSkeletons, openProfile } from '@/components/discovery/ResultParts';
import { RemovableChip } from '@/components/Display';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { ApiError } from '@/lib/api';
import { forLook } from '@/lib/for-look';
import { useCardBadges } from '@/lib/trust-badges';
import { color, radius, size, space } from '@/theme';

const SCREEN = 'SCR-50';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uuid = (v: string | undefined) => (v && UUID.test(v) ? v : undefined);

const COPY = {
  title: 'Professionals for this look',
  loading: 'Finding professionals',
  count: (n: number) => `${n} ${n === 1 ? 'professional' : 'professionals'}`,
  style: 'Nobody listed here shows these styles yet.',
  budget: 'Nobody listed here has said they take this budget.',
  emptyTitle: 'No one fits this look yet',
  emptyBody: 'No listed professional matches this trade and place.',
  noStyle: 'There is no style here to match.',
  shown: (n: number, total: number) => `Showing ${n} of ${total} professionals`,
  browse: 'Browse all professionals',
  offline: 'You are offline. Connect to find professionals.',
  failed: 'Could not load professionals.',
  gone: 'This is no longer available.',
  view: 'View profile',
};

/**
 * INT-03: a board or a photo turned into styles the member can remove, and the professionals who
 * match, each with the recorded reasons. Nothing is sent until the member sends a message.
 */
export default function LookScreen() {
  const params = useLocalSearchParams<{ board?: string; image?: string }>();
  const board = uuid(params.board);
  const image = board ? undefined : uuid(params.image);
  const offline = useOffline();
  /** Null until a chip is removed: the server then reads the look's own styles. */
  const [styleIds, setStyleIds] = useState<string[] | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([board, image, styleIds, attempt]);
  const [settled, setSettled] = useState<{
    key: string;
    data: LookResults | null;
    gone: boolean;
  } | null>(null);
  useEffect(() => {
    let live = true;
    forLook({
      ...(board ? { board_id: board } : {}),
      ...(image ? { portfolio_image_id: image } : {}),
      ...(styleIds ? { style_ids: styleIds } : {}),
    })
      .then((data) => live && setSettled({ key, data, gone: false }))
      .catch(
        (e) =>
          live && setSettled({ key, data: null, gone: e instanceof ApiError && e.status === 404 }),
      );
    return () => {
      live = false;
    };
  }, [key, board, image, styleIds]);
  const current = settled?.key === key ? settled : null;
  const data = current?.data ?? null;
  const badges = useCardBadges(data?.results.map((r) => r.card.id) ?? []);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <AppBar variant="back" title={COPY.title} />
      <ScrollView contentContainerStyle={styles.content} testID={SCREEN}>
        {!current ? (
          <CardSkeletons label={COPY.loading} />
        ) : !data ? (
          <ErrorState
            title={current.gone ? COPY.gone : COPY.failed}
            message={offline ? COPY.offline : ''}
            onRetry={current.gone ? undefined : () => setAttempt((n) => n + 1)}
          />
        ) : (
          <>
            {data.applied.styles.length > 0 ? (
              <View style={styles.chips}>
                {data.applied.styles.map((s) => (
                  <RemovableChip
                    key={s.id}
                    label={s.name}
                    onRemove={() =>
                      setStyleIds(data.applied.styles.filter((x) => x.id !== s.id).map((x) => x.id))
                    }
                  />
                ))}
              </View>
            ) : null}
            {data.unmatched.map((u) => (
              <Text key={u} variant="small" tone="secondary">
                {u === 'style' ? COPY.style : COPY.budget}
              </Text>
            ))}
            {data.results.length === 0 ? (
              <EmptyState
                icon="people"
                title={COPY.emptyTitle}
                body={data.applied.styles.length ? COPY.emptyBody : COPY.noStyle}
                action={
                  <Button
                    label={COPY.browse}
                    variant="secondary"
                    onPress={() => router.push('/discover/results')}
                  />
                }
              />
            ) : (
              <>
                <Text variant="label" accessibilityLiveRegion="polite">
                  {data.total > data.results.length
                    ? COPY.shown(data.results.length, data.total)
                    : COPY.count(data.total)}
                </Text>
                {data.results.map((r) => (
                  <LookCard key={r.card.id} result={r} badges={badges[r.card.id]} />
                ))}
                <Text variant="small" tone="secondary">
                  {data.sorted_by}
                </Text>
              </>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function LookCard({ result, badges }: { result: LookResult; badges?: string }) {
  const { card, reasons, photos } = result;
  const first = firstName(card.display_name);
  const contact = useMessageAction(first, `/professionals/${card.slug}`, { slug: card.slug });
  const shown = { ...card, why: reasons.slice(0, 2) };
  return (
    <View style={styles.result}>
      <ProfessionalCard card={shown} badges={badges} onPress={() => openProfile(card, SCREEN)} />
      {photos.length > 0 ? (
        <View style={styles.photos}>
          {photos.map((p) => (
            <Image
              key={p.file_id}
              source={{ uri: p.url }}
              style={styles.photo}
              accessibilityLabel={p.alt}
            />
          ))}
        </View>
      ) : null}
      <View style={styles.actions}>
        <Button label={`Message ${first}`} fullWidth={false} onPress={contact.onMessage} />
        <Button
          label={COPY.view}
          variant="secondary"
          fullWidth={false}
          accessibilityLabel={`${COPY.view}: ${card.display_name}`}
          onPress={() => openProfile(card, SCREEN)}
        />
      </View>
      {contact.dialogs}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgPage },
  content: { paddingHorizontal: size.gutter, paddingVertical: space[16], gap: space[16] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  result: { gap: space[8] },
  photos: { flexDirection: 'row', gap: space[8] },
  photo: { flex: 1, aspectRatio: 1, borderRadius: radius.img, maxWidth: '33%' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});
