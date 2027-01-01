import { ProfessionalProfile, type StudioDesign, StudioDesignDetail } from '@tatva/contracts';
import { istMonth, ROOM_LABEL } from '@tatva/core';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { z } from 'zod';
import { Image, Linking, StyleSheet, useWindowDimensions, View } from 'react-native';
import { ideaPeek, peekIdea } from '@/lib/idea-peek';
import { track } from '@/lib/analytics';
import { ApiError, NetworkError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useOnReconnect } from '@/lib/connection';
import { useAppFlags } from '@/lib/boards';
import { discoveryApi, lastOrderingText, usePublicRead } from '@/lib/discovery';
import { siteUrl } from '@/lib/links';
import { dropCache, readCache, writeCache } from '@/lib/offline-cache';
import { makerVerifiedNow, tileUri } from '@/lib/ideas';
import { useProjectWords } from '@/lib/project-words';
import { studioApi, useStudioPart } from '@/lib/studio';
import { color, radius, size, space } from '@/theme';
import { DeclaredAiChip } from '../ai/DeclaredAiChip';
import { Button } from '../Button';
import { clampAspect } from '../canvas/masonry-layout';
import { MasonryGrid, type MasonryItem } from '../canvas/MasonryGrid';
import { PaletteStrip } from '../canvas/PaletteStrip';
import { decodeThumbhashToDataUri } from '../canvas/placeholder';
import { useSaveToBoard } from '../canvas/SaveToBoard';
import { FactsSheet } from '../discovery/FactsSheet';
import { useMessageAction } from '../discovery/MessageAction';
import { OrderingSheet } from '../discovery/OrderingSheet';
import { SampleTag, Tag } from '../Display';
import { Banner, useOffline } from '../States';
import { IDEAS } from '../ideas/copy';
import { MakerCard } from '../ideas/MakerCard';
import { useMakerFacts } from '../ideas/useMakerFacts';
import { AdaptToRoom } from '../design/AdaptToRoom';
import { PushedScreen } from '../PushedScreen';
import { Text } from '../Text';
import { AttributionFooter, footerCredit } from './AttributionFooter';
import { STUDIO } from './copy';
import { useDesignSafety } from './DesignSafety';
import { designItem } from './DesignTile';
import { FactBadges } from './FactBadges';
import { KindTag } from './KindTag';
import { MoreInHeader } from './MoreInHeader';
import { ProjectPhotos } from './ProjectPhotos';
import { ShareSheet } from './ShareSheet';
import { onSafetyChange } from '@/lib/safety';

type Load =
  | { kind: 'loading' }
  | { kind: 'ready'; design: StudioDesignDetail; cached?: boolean }
  | { kind: 'gone' }
  | { kind: 'error'; offline: boolean };

/**
 * ST-02 Design detail (28-DESIGN-STUDIO doc 08): the photo at its own aspect on stone ground with
 * the thumbhash first, the "Sample" tag for seed designs, the title, summary, category, room and
 * styles, the design's colours, the maker card, and "More in {category}". The sticky footer saves
 * the source photo to a board through C-04 (DS-04) and opens the project. An unknown, withdrawn or
 * blocked design reads "no longer available", never why.
 */
export function StudioDesignScreen({ id }: { id: string }) {
  const flags = useAppFlags();
  const { width } = useWindowDimensions();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const seq = useRef(0);
  const saver = useSaveToBoard(`/studio/${id}`, { toastAction: 'see_board' });
  const { state: auth } = useAuth();
  const me = auth.kind === 'signed_in' ? auth.me : null;
  const [sheet, setSheet] = useState<'facts' | 'ordering' | null>(null);
  const offline = useOffline();

  /** Bumped by "Try again"; the loading state is set in that event, not in the effect. */
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    setLoad({ kind: 'loading' });
    setAttempt((n) => n + 1);
  };

  /** Counts reconnects, so the parts beside the detail read again too. */
  const [reconnects, setReconnects] = useState(0);
  // The saved copy stays on screen while the page reads again; an offline error does the same.
  useOnReconnect(
    (load.kind === 'ready' && load.cached === true) || (load.kind === 'error' && load.offline),
    () => {
      setAttempt((n) => n + 1);
      setReconnects((n) => n + 1);
    },
  );

  // PT-10 FR-3: a design reported from one of the rails here leaves them.
  useEffect(
    () =>
      onSafetyChange(() => {
        setAttempt((n) => n + 1);
        setReconnects((n) => n + 1);
      }),
    [],
  );

  useEffect(() => {
    const mine = ++seq.current;
    studioApi.detail(id).then(
      (design) => {
        writeCache(`studio-design:${id}`, design);
        if (mine === seq.current) setLoad({ kind: 'ready', design });
      },
      async (err: unknown) => {
        const gone =
          err instanceof ApiError &&
          (err.code === 'STUDIO_DESIGN_NOT_FOUND' || err.code === 'NOT_FOUND');
        // PT-03 FR-7 (phone walk, 21 Dec 2026): with no connection, a design opened in the last
        // day is still readable, as an idea is. One that is gone loses its copy at once.
        if (gone) dropCache(`studio-design:${id}`);
        const noConnection = err instanceof NetworkError;
        const copy = noConnection
          ? await readCache(`studio-design:${id}`, StudioDesignDetail)
          : null;
        if (mine !== seq.current) return;
        if (gone) setLoad({ kind: 'gone' });
        else if (copy) setLoad({ kind: 'ready', design: copy.value, cached: true });
        else setLoad({ kind: 'error', offline: noConnection });
      },
    );
  }, [id, attempt]);

  // TC-5b (D-TC-78, D-TC-82, D-TC-86): read beside the detail, never waited on; each part is left
  // out (and logged) if its read fails.
  const attr = useStudioPart(`attribution:${id}:${reconnects}`, 'attribution', () =>
    studioApi.attribution(id),
  );
  const community = useStudioPart(`community:${id}:${reconnects}`, 'community', () =>
    studioApi.community(id),
  );
  const sameMaker = useStudioPart(`same-maker:${id}:${reconnects}`, 'same_maker', () =>
    studioApi.sameMaker(id),
  );
  /** Once the save sheet has opened, the saver knows (it reads saved-in itself), so it wins. */
  const [saveOpened, setSaveOpened] = useState(false);
  // The saved state is kept with the offline copy (per account, a day), so a design on a board does
  // not read "Save" without a connection.
  const [savedCopy, setSavedCopy] = useState(false);
  const copyShown = load.kind === 'ready' && load.cached === true;
  useEffect(() => {
    if (!copyShown) return;
    let active = true;
    void readCache(`studio-design-saved:${id}`, z.boolean()).then((c) => {
      if (active) setSavedCopy(c?.value === true);
    });
    return () => {
      active = false;
    };
  }, [copyShown, id]);

  const design = load.kind === 'ready' ? load.design : null;
  const pro = design?.idea.professional ?? null;
  const first = pro?.display_name.split(' ')[0] ?? '';
  // D-TC-15: the maker's checks for the facts sheet, as C-02 reads them.
  const profile = usePublicRead(
    pro ? `profile:${pro.slug}` : null,
    () => discoveryApi.profile(pro!.slug, 'ST-02'),
    ProfessionalProfile,
  );
  const prof = profile.data;
  const makerFacts = useMakerFacts(pro?.slug ?? null, prof);
  // MVP-T2-4: the verified line only while the maker is verified now (C-02's rule).
  const verifiedNow = makerVerifiedNow(pro?.verified, profile.status, profile.fromCache);
  // D-TC-16: "Message {first}" opens M-03 with this design as the origin.
  const message = useMessageAction(first, `/studio/${id}`, {
    slug: pro?.slug ?? null,
    viewer: prof ? prof.viewer : undefined,
    designId: id,
  });
  const projectWords = useProjectWords();
  const saveOpen = saver.open;
  const saved = saver.saved;
  const imageId = load.kind === 'ready' ? load.design.idea.id : null;
  const liveSaved =
    imageId === null
      ? undefined
      : saveOpened || saved.has(imageId)
        ? saved.has(imageId)
        : community?.saved;
  useEffect(() => {
    if (liveSaved !== undefined) writeCache(`studio-design-saved:${id}`, liveSaved);
  }, [id, liveSaved]);
  const tiles = useCallback(
    (list: readonly StudioDesign[]): MasonryItem[] =>
      list.map((r: StudioDesign) =>
        designItem(r, {
          onPress: () => {
            track('studio_design_opened', { design_id: r.id, from: 'related' }, 'ST-02');
            peekIdea(r.id, tileUri(r.idea.image), r.idea.image);
            router.push(`/studio/${r.id}`);
          },
          onSave: flags.boards
            ? () =>
                saveOpen({
                  portfolioImageId: r.idea.id,
                  roomType: r.idea.room_type,
                  imageUrl: tileUri(r.idea.image),
                  title: r.title,
                })
            : undefined,
          saved: saved.has(r.idea.id),
        }),
      ),
    [flags.boards, saveOpen, saved],
  );
  const related = useMemo(() => tiles(design?.related ?? []), [tiles, design]);
  const fromMaker = useMemo(() => tiles(sameMaker?.data ?? []), [tiles, sameMaker]);
  // TC-15 (D-EV-01): Report this design and Block or report the professional. After a block the
  // design is no longer shown to this member, so the detail reads again and says so.
  const aiConcept = attr?.content_kind === 'ai_concept';
  const ownDesign =
    !!design &&
    (prof?.viewer?.is_self === true || me?.professional?.id === design.idea.professional.id);
  const safety = useDesignSafety(
    design
      ? {
          kind: 'idea',
          designId: design.id,
          title: design.title,
          thumbUri: tileUri(design.idea.image),
          imageId: design.idea.id,
          professionalId: design.idea.professional.id,
          first,
          ai: aiConcept,
          own: ownDesign,
        }
      : null,
    retry,
  );

  // The picture tapped in the feed fills its place while the design is read (PT-03 AC-4).
  const peek = ideaPeek(id);
  // The same shape the photo will have, so nothing moves when it arrives.
  const placeWidth = width - size.gutter * 2;
  const placeAspect = clampAspect(peek?.width ?? 4, peek?.height ?? 3);
  if (load.kind === 'loading') {
    return (
      <PushedScreen title={STUDIO.ideaTitle}>
        <View
          style={[styles.photo, { width: placeWidth, height: placeWidth / placeAspect }]}
          testID="studio-design-loading"
          accessible
          accessibilityLabel="Loading"
          accessibilityState={{ busy: true }}
        >
          {peek ? (
            <Image
              source={{ uri: peek.uri }}
              style={styles.fill}
              resizeMode="cover"
              testID="studio-design-peek"
            />
          ) : null}
        </View>
      </PushedScreen>
    );
  }
  if (load.kind === 'gone' || load.kind === 'error') {
    const gone = load.kind === 'gone';
    return (
      <PushedScreen title={STUDIO.ideaTitle} center>
        <View style={styles.state}>
          <Text variant="title2" style={styles.centre}>
            {gone ? STUDIO.gone : load.offline ? STUDIO.offline : STUDIO.loadError}
          </Text>
          {gone ? (
            <Text variant="body" tone="secondary" style={styles.centre}>
              {STUDIO.goneBody}
            </Text>
          ) : null}
          <Button
            label={gone ? STUDIO.backToStudio : STUDIO.tryAgain}
            variant="secondary"
            onPress={gone ? () => router.replace('/studio') : retry}
          />
        </View>
      </PushedScreen>
    );
  }

  const d = load.design;
  const img = d.idea.image;
  const photoWidth = width - size.gutter * 2;
  const aspect = clampAspect(img.width ?? 4, img.height ?? 3);
  const blur = decodeThumbhashToDataUri(img.placeholder_hash);
  const meta = [
    d.category.name,
    d.idea.room_type ? ROOM_LABEL[d.idea.room_type] : null,
    ...d.idea.styles.map((st) => st.name),
  ].filter((v): v is string => Boolean(v));
  const isSaved = liveSaved ?? (copyShown && savedCopy);
  const seed = d.is_seed || d.idea.is_sample;
  // An AI concept is never credited to a person (D-TC-79): no maker card, no message, its own line.
  const ai = attr?.content_kind === 'ai_concept';
  const photoTag = ai ? 'ai_concept' : seed || attr?.tag === 'sample' ? 'sample' : null;
  const source = d.idea.source;
  const lineTag = attr?.tag && attr.tag !== 'sample' && attr.tag !== 'ai_concept' ? attr.tag : null;
  // The maker never messages themself; anyone else (a guest signs in first) may.
  const own = prof?.viewer?.is_self === true || me?.professional?.id === d.idea.professional.id;

  return (
    <PushedScreen
      title={STUDIO.ideaTitle}
      footer={
        <View style={styles.footer}>
          {flags.boards ? (
            <View style={styles.flex}>
              <Button
                label={isSaved ? STUDIO.saved : STUDIO.save}
                onPress={() => {
                  setSaveOpened(true);
                  saveOpen({
                    portfolioImageId: d.idea.id,
                    roomType: d.idea.room_type,
                    imageUrl: tileUri(d.idea.image),
                    title: d.title,
                  });
                }}
              />
            </View>
          ) : null}
          <View style={styles.wide}>
            <Button
              label={projectWords ? STUDIO.portfolioWork : STUDIO.seeProject}
              accessibilityLabel={projectWords ? STUDIO.seePortfolioWork : undefined}
              variant="secondary"
              onPress={() =>
                router.push(`/professionals/${d.idea.professional.slug}/work/${d.idea.project_id}`)
              }
            />
          </View>
          {/* Icon only: three labelled buttons wrapped "See the pr / oject" (RMX3782, 19 Dec). */}
          <ShareSheet
            kind="idea"
            id={d.id}
            title={d.title}
            webPath={`/ideas/${d.idea.id}`}
            compact
          />
        </View>
      }
    >
      <View style={styles.body}>
        <View
          style={[styles.photo, { width: photoWidth, height: photoWidth / aspect }]}
          testID="studio-design-photo"
        >
          {blur ? <Image source={{ uri: blur }} style={styles.fill} resizeMode="cover" /> : null}
          {peek ? (
            <Image source={{ uri: peek.uri }} style={styles.fill} resizeMode="cover" />
          ) : null}
          <Image
            source={{ uri: tileUri(img, { tablet: true }) }}
            style={styles.fill}
            resizeMode="cover"
            accessibilityLabel={img.alt}
            accessibilityIgnoresInvertColors
          />
        </View>
        <ProjectPhotos
          projectId={d.idea.project_id}
          photoId={d.idea.id}
          projectTitle={d.idea.project_title}
        />
        <View style={styles.texts}>
          {load.cached ? <Banner tone="info" title={IDEAS.savedCopy} /> : null}
          {/* PT-03: the same source label as the Ideas tile and the idea page (one server rule),
              with "Sample" beside it, under the photo (21 Dec 2026: no words over photographs). */}
          {source || photoTag || lineTag ? (
            <View style={styles.kindLine} testID="kind-line">
              {source ? (
                <View testID="studio-source">
                  <Tag label={source.label} />
                </View>
              ) : null}
              {photoTag === 'ai_concept' ? <KindTag tag="ai_concept" /> : null}
              {photoTag === 'sample' ? <SampleTag /> : null}
              {lineTag && !source ? <KindTag tag={lineTag} /> : null}
            </View>
          ) : null}
          {attr ? <FactBadges badges={attr.badges} /> : null}
          <View style={styles.titleRow}>
            <Text variant="title1" accessibilityRole="header" style={styles.flex}>
              {d.title}
            </Text>
            {safety.button}
          </View>
          {ai ? (
            <Text variant="body" tone="secondary">
              {STUDIO.aiLine}
            </Text>
          ) : source ? null : (
            // The source label already says it while PT-03 is on, so not twice (as IdeaScreen).
            <DeclaredAiChip value={d.declared_ai} />
          )}
          {d.summary ? <Text variant="bodyLg">{d.summary}</Text> : null}
          <Text variant="small" tone="secondary">
            {meta.join(' · ')}
          </Text>
          {d.is_seed ? (
            <Text variant="small" tone="tertiary">
              {STUDIO.seedNote}
            </Text>
          ) : null}
        </View>
        {d.colours.length > 0 ? (
          <View style={styles.section}>
            <PaletteStrip
              title={STUDIO.colours}
              flush
              colours={d.colours.map((c) => ({
                hex: c.hex,
                weight: c.weight,
                name: c.name ?? undefined,
              }))}
            />
          </View>
        ) : null}
        {ai ? null : (
          <MakerCard
            name={d.idea.professional.display_name}
            business={prof?.business_name ?? null}
            trade={prof?.primary_category.name ?? d.category.name}
            sample={d.idea.is_sample}
            checks={prof?.verification.checks ?? null}
            verifiedAt={prof?.verification.verified_at ?? null}
            verified={verifiedNow}
            facts={makerFacts}
            onFacts={
              prof && verifiedNow
                ? () => {
                    track(
                      'verification_facts_opened',
                      { professional_id: d.idea.professional.id },
                      'ST-02',
                    );
                    setSheet('facts');
                  }
                : undefined
            }
            onProfile={() => router.push(`/professionals/${d.idea.professional.slug}`)}
          />
        )}
        {attr ? (
          <AttributionFooter
            credit={footerCredit(attr.credit, (slug) => router.push(`/professionals/${slug}`))}
            rightsLine={attr.rights_line}
          />
        ) : null}
        {own || ai ? null : (
          <Button label={STUDIO.message(first)} variant="secondary" onPress={message.onMessage} />
        )}
        {ai ? null : <AdaptToRoom ideaId={d.idea.id} own={own} />}
        {related.length > 0 ? (
          <View style={styles.related}>
            <MoreInHeader name={d.category.name} slug={d.category.slug} />
            <View style={styles.bleed}>
              <MasonryGrid
                items={related}
                status="end"
                nested
                width={width}
                listLabel={STUDIO.moreIn(d.category.name)}
              />
            </View>
          </View>
        ) : null}
        {!ai && fromMaker.length > 0 ? (
          <View style={styles.related} testID="studio-same-maker">
            <Text variant="title2" accessibilityRole="header">
              {STUDIO.fromMaker(first)}
            </Text>
            <View style={styles.bleed}>
              <MasonryGrid
                items={fromMaker}
                status="end"
                nested
                width={width}
                listLabel={STUDIO.fromMaker(first)}
              />
            </View>
          </View>
        ) : null}
      </View>
      {saver.sheet}
      {safety.sheets}
      {prof ? (
        <>
          <FactsSheet
            visible={sheet === 'facts'}
            onClose={() => setSheet(null)}
            firstName={first}
            checks={prof.verification.checks}
            verifiedAt={prof.verification.verified_at}
            verifiedMonth={istMonth(prof.verification.verified_at)}
            onOrdering={() => setSheet('ordering')}
            onHowItWorks={() => void Linking.openURL(siteUrl('/trust')).catch(() => undefined)}
            offline={offline}
          />
          <OrderingSheet
            visible={sheet === 'ordering'}
            onClose={() => setSheet(null)}
            text={lastOrderingText()}
          />
        </>
      ) : null}
      {message.dialogs}
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  /** The grid brings its own page gutter. */
  bleed: { marginHorizontal: -size.gutter },
  flex: { flex: 1 },
  // "See the project" on one line beside Save and the Share icon (RMX3782, 19 Dec).
  wide: { flex: 1.6 },
  body: { gap: space[20], paddingBottom: space[24] },
  photo: {
    alignSelf: 'center',
    backgroundColor: color.bgSunken,
    borderRadius: radius.img,
    overflow: 'hidden',
  },
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  texts: { gap: space[8] },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space[8] },
  kindLine: { flexDirection: 'row', flexWrap: 'wrap', gap: space[4] },
  section: { gap: space[8] },
  related: { gap: space[12] },
  footer: { flexDirection: 'row', gap: space[12] },
  state: { gap: space[16], alignItems: 'center' },
  centre: { textAlign: 'center' },
});
