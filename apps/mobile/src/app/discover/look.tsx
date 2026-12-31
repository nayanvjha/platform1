import { ProjectChip } from '@/components/projects/ProjectChip';
import {
  DIRECTORY_BUDGET_LABEL,
  LOOK_WIDENED_LINE,
  type LookQuery,
  type LookResult,
  type LookResults,
  type TrustBadge,
} from '@tatva/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PrivateImage } from '@/components/ai/PrivateImage';
import { AppBar } from '@/components/AppBar';
import { Button } from '@/components/Button';
import { firstName } from '@/components/discovery/copy';
import { LookRequest } from '@/components/discovery/LookRequest';
import { useMessageAction } from '@/components/discovery/MessageAction';
import { ProfessionalCard } from '@/components/discovery/ProfessionalCard';
import { CardSkeletons, openProfile } from '@/components/discovery/ResultParts';
import { FilterChip, RemovableChip } from '@/components/Display';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { ApiError } from '@/lib/api';
import { consultationOn } from '@/lib/consultation';
import { enquiryConceptsOn } from '@/lib/enquiry-share';
import { useFeatures } from '@/lib/features';
import { forLook } from '@/lib/for-look';
import { tileUri } from '@/lib/ideas';
import { useListedTrades, useProjectFit } from '@/lib/project-city';
import { useCardBadges } from '@/lib/trust-badges';
import { OwnsOfflineNotice } from '@/lib/screen-offline';
import { studioApi } from '@/lib/studio';
import { color, radius, size, space } from '@/theme';

const SCREEN = 'SCR-50';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uuid = (v: string | undefined) => (v && UUID.test(v) ? v : undefined);

const COPY = {
  title: 'Professionals for this look',
  loading: 'Finding professionals',
  count: (n: number) => `${n} ${n === 1 ? 'professional' : 'professionals'}`,
  style: 'Nobody listed here shows these styles yet.',
  widened: (cities: readonly string[]) => `${LOOK_WIDENED_LINE} Added: ${cities.join(', ')}.`,
  budget: 'Nobody listed here has said they take this budget.',
  emptyTitle: 'No one fits this look yet',
  emptyBody: 'No listed professional matches this trade and place.',
  shown: (n: number, total: number) => `Showing ${n} of ${total} professionals`,
  browse: 'Browse all professionals',
  anyCity: 'Any city',
  more: 'Show more professionals',
  offline: 'You are offline. Connect to find professionals.',
  failed: 'Could not load professionals.',
  gone: 'This is no longer available.',
  view: 'View profile',
  concept: 'Your Tatva AI concept',
  conceptNoStyle:
    'This concept has no style recorded, so these are matched by trade, city and budget.',
  designNoStyle:
    'This picture has no style recorded, so these are matched by trade, city and budget.',
};

/**
 * INT-03: a board or a photo turned into styles the member can remove, and the professionals who
 * match, each with the recorded reasons. Nothing is sent until the member sends a message.
 */
export default function LookScreen() {
  const params = useLocalSearchParams<{
    board?: string;
    image?: string;
    /** A Tatva AI concept: a kept version, or a room design (its approved version). */
    concept?: string;
    /** The concept's own picture, by file id. The server still checks who may see it. */
    picture?: string;
    /** Its item on `project`: the link that opens a picture another member of the project made. */
    asset?: string;
    style?: string;
    /** A Studio library design. It carries no style, so it is shown and never sent. */
    design?: string;
    project?: string;
  }>();
  const board = uuid(params.board);
  const image = board ? undefined : uuid(params.image);
  const [conceptGone, setConceptGone] = useState(false);
  const concept = board || image || conceptGone ? undefined : uuid(params.concept);
  const picture = concept ? uuid(params.picture) : undefined;
  const asset = uuid(params.asset);
  const via =
    asset && uuid(params.project)
      ? `/home-projects/${params.project}/assets/${asset}/link`
      : undefined;
  // A concept that is not kept yet names the style it was made with.
  const style = board || image || concept ? undefined : uuid(params.style);
  const design = board || image || concept || style ? undefined : uuid(params.design);
  const [designPicture, setDesignPicture] = useState<{ uri: string; alt: string } | null>(null);
  useEffect(() => {
    if (!design) return;
    let live = true;
    // Only the small picture above the list: without it the professionals still show.
    studioApi.libraryDetail(design).then(
      (d) => live && setDesignPicture({ uri: tileUri(d.image), alt: d.image.alt }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [design]);
  const offline = useOffline();
  /** Null until a chip is removed: the server then reads the look's own styles. */
  const [styleIds, setStyleIds] = useState<string[] | null>(style ? [style] : null);
  /** Undefined until the member picks: the project's city is used. Null is "Any city". */
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const [cities, setCities] = useState<LookResults['cities']>([]);
  const fit = useProjectFit(uuid(params.project), cities);
  const city = picked === undefined ? fit.city : picked;
  const [noBudget, setNoBudget] = useState(false);
  const budget = noBudget ? null : fit.budget;
  const trades = useListedTrades();
  const [trade, setTrade] = useState<string | null>(null);
  const [paged, setPaged] = useState<{
    key: string;
    results: LookResult[];
    next: number | null;
    busy: boolean;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([board, image, concept, styleIds, city, budget, trade, attempt]);
  const [settled, setSettled] = useState<{
    key: string;
    data: LookResults | null;
    gone: boolean;
  } | null>(null);
  const query = (): LookQuery => ({
    ...(board ? { board_id: board } : {}),
    ...(image ? { portfolio_image_id: image } : {}),
    ...(concept ? { concept_id: concept } : {}),
    ...(styleIds ? { style_ids: styleIds } : {}),
    ...(city ? { city } : {}),
    ...(budget ? { budget_band: budget } : {}),
    ...(trade ? { trade } : {}),
  });
  useEffect(() => {
    let live = true;
    forLook(query())
      .then((data) => {
        if (!live) return;
        setCities(data.cities);
        setSettled({ key, data, gone: false });
      })
      .catch((e) => {
        if (!live) return;
        const gone = e instanceof ApiError && e.status === 404;
        // From a project, an approved design that is gone still leaves its city and budget to go on.
        if (gone && concept && uuid(params.project)) setConceptGone(true);
        else setSettled({ key, data: null, gone });
      });
    return () => {
      live = false;
    };
    // `key` holds everything `query` reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const current = settled?.key === key ? settled : null;
  const data = current?.data ?? null;
  const more = paged?.key === key ? paged : null;
  const results = data ? [...data.results, ...(more?.results ?? [])] : [];
  const next = more ? more.next : (data?.next_offset ?? null);
  const loadMore = () => {
    if (next === null || more?.busy) return;
    const before = more?.results ?? [];
    setPaged({ key, results: before, next, busy: true });
    forLook({ ...query(), offset: next })
      .then((page) =>
        setPaged({
          key,
          results: [...before, ...page.results],
          next: page.next_offset,
          busy: false,
        }),
      )
      .catch(() => setPaged({ key, results: before, next, busy: false }));
  };
  /** What the member may send with an enquiry: ids only, and only when they press Send. */
  const look =
    data && !design
      ? new URLSearchParams({
          source: board ? 'board' : image ? 'idea' : 'concept',
          ...(data.look_image ? { image: data.look_image.image_id } : {}),
          styles: data.applied.styles.map((s) => s.id).join(','),
        }).toString()
      : '';
  const badges = useCardBadges(results.map((r) => r.card.id));

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <AppBar variant="back" title={COPY.title} />
      <ScrollView contentContainerStyle={styles.content} testID={SCREEN}>
        {/* An answer from before the project's budget is not shown, so the page does not blink. */}
        {!current || !fit.ready ? (
          <CardSkeletons label={COPY.loading} />
        ) : !data ? (
          <ErrorState
            title={current.gone ? COPY.gone : COPY.failed}
            message={offline ? COPY.offline : ''}
            autoRetry={false}
            onRetry={current.gone ? undefined : () => setAttempt((n) => n + 1)}
            action={offline ? <OwnsOfflineNotice /> : undefined}
          />
        ) : (
          <>
            {/* INT-01 FR-5: the project whose city and budget these matches start from. */}
            {fit.on ? <ProjectChip projectId={fit.projectId} /> : null}
            {data.look_image ? (
              <Image
                source={{ uri: data.look_image.image.url }}
                style={styles.lookImage}
                accessibilityLabel={data.look_image.image.alt}
              />
            ) : picture ? (
              <PrivateImage
                fileId={picture}
                via={via}
                variant="thumb"
                style={styles.lookImage}
                label={COPY.concept}
              />
            ) : designPicture ? (
              <Image
                source={{ uri: designPicture.uri }}
                style={styles.lookImage}
                accessibilityLabel={designPicture.alt}
              />
            ) : null}
            {concept && !styleIds && data.applied.styles.length === 0 ? (
              <Text variant="small" tone="secondary">
                {COPY.conceptNoStyle}
              </Text>
            ) : null}
            {design ? (
              <Text variant="small" tone="secondary">
                {COPY.designNoStyle}
              </Text>
            ) : null}
            {trades.length > 1 ? (
              <View style={styles.chips} accessibilityRole="radiogroup">
                {trades.map((t) => (
                  <FilterChip
                    key={t.slug}
                    label={t.name}
                    selected={data.applied.trade.slug === t.slug}
                    onPress={() => setTrade(t.slug)}
                    single
                  />
                ))}
              </View>
            ) : null}
            {budget ? (
              <View style={styles.chips}>
                <RemovableChip
                  label={DIRECTORY_BUDGET_LABEL[budget]}
                  onRemove={() => setNoBudget(true)}
                />
              </View>
            ) : null}
            {data.cities.length > 0 ? (
              <View style={styles.chips} accessibilityRole="radiogroup">
                <FilterChip
                  label={COPY.anyCity}
                  selected={city === null}
                  onPress={() => setPicked(null)}
                  single
                />
                {data.cities.map((c) => (
                  <FilterChip
                    key={c.slug}
                    label={c.name}
                    selected={city === c.slug}
                    onPress={() => setPicked(c.slug)}
                    single
                  />
                ))}
              </View>
            ) : null}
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
            {data.widened ? (
              <Text variant="small" tone="secondary" accessibilityLiveRegion="polite">
                {COPY.widened(data.widened.cities.map((c) => c.name))}
              </Text>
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
                body={COPY.emptyBody}
                action={
                  <View style={styles.empty}>
                    <LookRequest
                      // Another look, city or budget is another request.
                      key={key}
                      applied={data.applied}
                      returnTo={
                        image
                          ? `/discover/look?image=${image}`
                          : style
                            ? `/discover/look?style=${style}`
                            : design
                              ? `/discover/look?design=${design}`
                              : undefined
                      }
                    />
                    <Button
                      label={COPY.browse}
                      variant="tertiary"
                      onPress={() => router.push('/discover/results')}
                    />
                  </View>
                }
              />
            ) : (
              <>
                <Text variant="label" accessibilityLiveRegion="polite">
                  {data.total > results.length
                    ? COPY.shown(results.length, data.total)
                    : COPY.count(data.total)}
                </Text>
                {results.map((r) => (
                  <LookCard
                    key={r.card.id}
                    result={r}
                    badges={badges[r.card.id]}
                    look={look}
                    concept={concept}
                    project={uuid(params.project)}
                  />
                ))}
                {next !== null ? (
                  <Button
                    label={COPY.more}
                    variant="tertiary"
                    loading={more?.busy ?? false}
                    onPress={loadMore}
                  />
                ) : null}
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

function LookCard({
  result,
  badges,
  look,
  concept,
  project,
}: {
  result: LookResult;
  badges?: TrustBadge[];
  look: string;
  /** AI-12 FR-9: the concept goes along with the consultation request, still for the member to send. */
  concept?: string;
  project?: string;
}) {
  const features = useFeatures();
  const withConcept =
    concept !== undefined && consultationOn(features) && enquiryConceptsOn(features);
  const { card, reasons, photos } = result;
  const first = firstName(card.display_name);
  const contact = useMessageAction(first, `/professionals/${card.slug}`, {
    slug: card.slug,
    lookQuery: look,
  });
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
        <Button
          label={`Message ${first}`}
          fullWidth={false}
          onPress={
            withConcept
              ? () =>
                  router.push({
                    pathname: '/messages/consultation/[slug]',
                    params: { slug: card.slug, concept, ...(project ? { project } : {}) },
                  })
              : contact.onMessage
          }
        />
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
  lookImage: { width: 72, height: 72, borderRadius: radius.img },
  empty: { alignSelf: 'stretch', gap: space[8] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  result: { gap: space[8] },
  photos: { flexDirection: 'row', gap: space[8] },
  photo: { flex: 1, aspectRatio: 1, borderRadius: radius.img, maxWidth: '33%' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});
