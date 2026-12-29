import {
  CROP_START,
  narrowVisualHits,
  VISUAL_SEARCH_COPY as COPY,
  visualCountLine,
  type RoomType,
  type VisualChip,
  type VisualChipPick,
  type VisualSearchCrop,
  type VisualSearchHit,
} from '@tatva/contracts';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { AccessibilityInfo, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '@/components/Button';
import { useSaveToBoard } from '@/components/canvas/SaveToBoard';
import { MasonryGrid } from '@/components/canvas/MasonryGrid';
import { FilterChip } from '@/components/Display';
import { IconButton } from '@/components/IconButton';
import { Banner, ErrorState } from '@/components/States';
import { libraryItem } from '@/components/studio/DesignTile';
import { Text } from '@/components/Text';
import { ApiError, NetworkError } from '@/lib/api/client';
import { useAppFlags } from '@/lib/boards';
import { ROOM_LABEL } from '@/lib/portfolio';
import { useScreenOffline } from '@/lib/screen-offline';
import { pickRoomPhoto } from '@/lib/room-photo';
import type { PickedImage } from '@/lib/upload';
import { searchByPhoto } from '@/lib/visual-search';
import { color, size, space } from '@/theme';
import { RectCrop } from './RectCrop';
import { SavePhotoSheet } from './SavePhotoSheet';

/**
 * PT-07 SCR-13 "Find this look": choose a photo, mark an area, see ideas that look similar. The
 * photo stays in this screen's memory while it is open, so a failed search can be tried again and
 * coming back from a result keeps the area. It is saved only by "Save this photo to my board".
 */

const ROOMS: readonly RoomType[] = ['living', 'bedroom', 'kitchen', 'bathroom', 'dining', 'study'];

type Problem = 'not_ready' | 'rate_limited' | 'offline' | 'failed';
type Step =
  | { at: 'source' }
  | { at: 'denied' }
  | { at: 'crop' }
  | { at: 'searching' }
  | { at: 'results'; hits: VisualSearchHit[] }
  | { at: 'problem'; problem: Problem };

export function problemOf(err: unknown): Problem {
  if (err instanceof NetworkError) return 'offline';
  if (err instanceof ApiError) {
    if (err.status === 429) return 'rate_limited';
    if (err.details.reason === 'index_not_ready') return 'not_ready';
  }
  return 'failed';
}

const PROBLEM_WORDS: Record<Problem, string> = {
  not_ready: COPY.not_ready,
  rate_limited: COPY.rate_limited,
  offline: COPY.offline,
  failed: COPY.failed,
};

/** The values present in these results, each once, for one row of chips. */
function values(hits: readonly VisualSearchHit[], of: (h: VisualSearchHit) => VisualChip[]) {
  return [...new Map(hits.flatMap(of).map((c) => [c.slug, c])).values()];
}

export function FindLookScreen() {
  const offline = useScreenOffline();
  const flags = useAppFlags();
  const [step, setStep] = useState<Step>({ at: 'source' });
  const [photo, setPhoto] = useState<PickedImage | null>(null);
  const [rect, setRect] = useState<VisualSearchCrop>(CROP_START);
  const [room, setRoom] = useState<RoomType | null>(null);
  const [pick, setPick] = useState<VisualChipPick>({});
  const [saving, setSaving] = useState(false);
  const saver = useSaveToBoard('/find-look', { toastAction: 'see_board' });
  const seq = useRef(0);

  const choose = async (source: 'camera' | 'library') => {
    const picked = await pickRoomPhoto(source);
    if (picked === 'denied') return setStep({ at: 'denied' });
    if (!picked) return;
    setPhoto(picked);
    setRect(CROP_START);
    setStep({ at: 'crop' });
  };

  const search = async (area: VisualSearchCrop | null) => {
    if (!photo) return;
    const mine = ++seq.current;
    setStep({ at: 'searching' });
    try {
      const { data } = await searchByPhoto(photo, area, room);
      if (mine !== seq.current) return;
      setPick({});
      setStep({ at: 'results', hits: data });
      AccessibilityInfo.announceForAccessibility(visualCountLine(data.length));
    } catch (err) {
      if (mine === seq.current) setStep({ at: 'problem', problem: problemOf(err) });
    }
  };

  const back = () => {
    if (step.at === 'results' || step.at === 'problem' || step.at === 'searching') {
      seq.current += 1;
      return setStep({ at: 'crop' });
    }
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const sources = (
    <>
      <Button
        label={COPY.camera}
        icon="camera"
        disabled={offline}
        onPress={() => void choose('camera')}
      />
      <Button
        label={COPY.gallery}
        icon="image"
        variant="secondary"
        disabled={offline}
        onPress={() => void choose('library')}
      />
    </>
  );

  const chipRow = (kind: 'room' | 'colour' | 'material', chips: readonly VisualChip[]) =>
    chips.length === 0 ? null : (
      <View style={s.chips}>
        {chips.map((c) => (
          <FilterChip
            key={`${kind}:${c.slug}`}
            label={c.name}
            selected={pick[kind] === c.slug}
            onPress={() =>
              setPick((p) => ({ ...p, [kind]: p[kind] === c.slug ? undefined : c.slug }))
            }
          />
        ))}
      </View>
    );

  const results = () => {
    if (step.at !== 'results') return null;
    const { hits } = step;
    const shown = narrowVisualHits(hits, pick);
    const rooms = values(hits, (h) =>
      h.design.room ? [{ slug: h.design.room, name: ROOM_LABEL[h.design.room] }] : [],
    );
    return (
      <MasonryGrid
        listLabel={COPY.heading}
        status="end"
        items={shown.map(({ design: d }) =>
          libraryItem(d, {
            onPress: () => router.push(`/studio/library/${d.id}`),
            onSave: flags.boards
              ? () =>
                  saver.open({
                    libraryDesignId: d.id,
                    roomType: d.room,
                    imageUrl: d.image.thumb ?? d.image.display,
                    title: d.title,
                  })
              : undefined,
          }),
        )}
        header={
          <View style={s.header}>
            <Text variant="title2" accessibilityRole="header">
              {COPY.heading}
            </Text>
            {shown.length === 0 ? <Text variant="body">{COPY.nothing}</Text> : null}
            {chipRow('room', rooms)}
            {chipRow(
              'colour',
              values(hits, (h) => h.colours),
            )}
            {chipRow(
              'material',
              values(hits, (h) => h.materials),
            )}
            {flags.canvas ? (
              <Button
                label={COPY.save_photo}
                variant="tertiary"
                fullWidth={false}
                onPress={() => setSaving(true)}
              />
            ) : null}
          </View>
        }
      />
    );
  };

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.bar}>
        <IconButton icon="back" label="Back" iconSize={size.iconMd} onPress={back} />
        <Text variant="title3" accessibilityRole="header">
          {COPY.title}
        </Text>
      </View>
      {offline ? <Banner tone="neutral" icon="offline" title={COPY.offline} /> : null}
      {step.at === 'results' ? (
        results()
      ) : (
        <ScrollView contentContainerStyle={s.body}>
          {step.at === 'source' ? sources : null}
          {step.at === 'denied' ? (
            <>
              <Text variant="body">{COPY.camera_denied}</Text>
              <Button label={COPY.open_settings} onPress={() => void Linking.openSettings()} />
              <Button
                label={COPY.gallery}
                variant="secondary"
                onPress={() => void choose('library')}
              />
            </>
          ) : null}
          {photo && (step.at === 'crop' || step.at === 'searching') ? (
            <>
              <Text variant="body">{COPY.choose_area}</Text>
              <View style={step.at === 'searching' && s.dimmed}>
                <RectCrop
                  uri={photo.uri}
                  ratio={photo.width && photo.height ? photo.width / photo.height : 1}
                  rect={rect}
                  onChange={setRect}
                />
              </View>
              <View style={s.chips}>
                {ROOMS.map((r) => (
                  <FilterChip
                    key={r}
                    label={ROOM_LABEL[r]}
                    selected={room === r}
                    onPress={() => setRoom(room === r ? null : r)}
                  />
                ))}
              </View>
              <Button
                label={COPY.search}
                loading={step.at === 'searching'}
                loadingLabel={COPY.searching}
                disabled={offline}
                onPress={() => void search(rect)}
              />
              <Button
                label={COPY.whole_photo}
                variant="secondary"
                disabled={offline || step.at === 'searching'}
                onPress={() => void search(null)}
              />
              <Button
                label={COPY.change_photo}
                variant="tertiary"
                onPress={() => setStep({ at: 'source' })}
              />
            </>
          ) : null}
          {step.at === 'problem' ? (
            step.problem === 'not_ready' ? (
              <>
                <Text variant="body">{PROBLEM_WORDS.not_ready}</Text>
                <Button label={COPY.not_ready_action} onPress={() => router.replace('/search')} />
              </>
            ) : (
              <ErrorState
                variant="page"
                title={PROBLEM_WORDS[step.problem]}
                message=""
                onRetry={() => setStep({ at: 'crop' })}
              />
            )
          ) : null}
        </ScrollView>
      )}
      {saving && photo ? <SavePhotoSheet photo={photo} onClose={() => setSaving(false)} /> : null}
      {saver.sheet}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space[8], paddingHorizontal: space[8] },
  body: { padding: space[16], gap: space[12] },
  header: { gap: space[12], paddingHorizontal: space[16], paddingBottom: space[12] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[12] },
  dimmed: { opacity: 0.4 },
});
