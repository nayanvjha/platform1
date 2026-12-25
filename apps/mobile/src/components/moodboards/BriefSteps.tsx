import { STYLE_SPECS, type CanvasStartBrief, type RoomType } from '@tatva/contracts';
import { scene } from '@tatva/core';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ROOM_LABEL } from '@/lib/portfolio';
import { radius, space } from '@/theme';
import { Button } from '../Button';
import { FilterChip } from '../Display';
import { Text } from '../Text';
import { MOODBOARD_BRIEF as B } from './copy';

/** The ten rooms shown first; the rest behind "More rooms" (MB-02 FR-1). */
const FIRST_ROOMS: RoomType[] = [
  'living',
  'master_bedroom',
  'kids_bedroom',
  'kitchen',
  'dining',
  'pooja',
  'balcony',
  'study',
  'bathroom',
  'foyer',
];
const MORE_ROOMS: RoomType[] = ['bedroom', 'utility', 'other'];

/** The swatch colours a brief would start with: the look's, at most six. */
export function lookColours(style: CanvasStartBrief['style']): string[] {
  return (STYLE_SPECS.find((s) => s.slug === style)?.swatch ?? []).slice(0, 6);
}

/**
 * MB-02 "Starting brief": three optional steps, Room, Look and Colour story, each with Skip. The
 * answer goes to the server, which writes the label and swatches. Chip groups are radio groups.
 */
export function BriefSteps({
  busy,
  forTemplate = false,
  onDone,
}: {
  busy: boolean;
  /** The answers narrow the template list instead of starting a page, so no page shape is asked. */
  forTemplate?: boolean;
  onDone: (brief: CanvasStartBrief) => void;
}) {
  const [step, setStep] = useState(1);
  const [room, setRoom] = useState<RoomType | undefined>(undefined);
  const [style, setStyle] = useState<CanvasStartBrief['style']>(undefined);
  const [size, setSize] = useState<CanvasStartBrief['page_size']>(undefined);
  const [more, setMore] = useState(false);
  const colours = lookColours(style);
  const finish = (useColours: boolean) =>
    onDone({
      ...(room ? { room } : {}),
      ...(style ? { style } : {}),
      // Without the look's colours the server would still add them for a look; say none.
      ...(style && !useColours ? { palette: [] } : {}),
      ...(size && !forTemplate ? { page_size: size } : {}),
    });

  return (
    <View style={styles.body} testID="moodboard-brief">
      <View style={styles.head}>
        <Text variant="eyebrow" tone="secondary" style={styles.flex}>
          {B.step(step)}
        </Text>
        {/* AC-2: a first page in two taps. What was answered so far is kept. */}
        {step < 3 ? (
          <Button
            label={forTemplate ? B.seeTemplates : B.startNow}
            variant="tertiary"
            loading={busy}
            loadingLabel={B.start}
            onPress={() => finish(true)}
            testID="brief-now"
          />
        ) : null}
      </View>
      {step === 1 ? (
        <>
          <Text variant="title3" accessibilityRole="header">
            {B.roomTitle}
          </Text>
          <View
            style={styles.chips}
            accessibilityRole="radiogroup"
            accessibilityLabel={B.roomTitle}
          >
            {[...FIRST_ROOMS, ...(more ? MORE_ROOMS : [])].map((r) => (
              <FilterChip
                key={r}
                single
                label={ROOM_LABEL[r]}
                selected={room === r}
                onPress={() => setRoom(room === r ? undefined : r)}
                testID={`brief-room-${r}`}
              />
            ))}
            {more ? null : (
              <FilterChip label={B.moreRooms} selected={false} onPress={() => setMore(true)} />
            )}
          </View>
        </>
      ) : step === 2 ? (
        <>
          <Text variant="title3" accessibilityRole="header">
            {B.lookTitle}
          </Text>
          <View
            style={styles.chips}
            accessibilityRole="radiogroup"
            accessibilityLabel={B.lookTitle}
          >
            {STYLE_SPECS.map((s) => (
              <FilterChip
                key={s.slug}
                single
                label={s.display_name}
                selected={style === s.slug}
                onPress={() => setStyle(style === s.slug ? undefined : s.slug)}
                testID={`brief-style-${s.slug}`}
              />
            ))}
            <FilterChip
              single
              label={B.notSure}
              selected={style === undefined}
              onPress={() => setStyle(undefined)}
            />
          </View>
        </>
      ) : (
        <>
          <Text variant="title3" accessibilityRole="header">
            {B.colourTitle}
          </Text>
          {colours.length ? (
            <>
              <View style={styles.swatches} accessibilityLabel={B.colourTitle}>
                {colours.map((hex) => (
                  // The look's own colours, drawn as they are; not theme colours.
                  <View key={hex} style={[styles.swatch, { backgroundColor: hex }]} />
                ))}
              </View>
              <Text variant="small" tone="secondary">
                {B.colourNote}
              </Text>
            </>
          ) : (
            <Text variant="small" tone="secondary">
              {B.noLook}
            </Text>
          )}
          {forTemplate ? null : (
            <>
              <Text variant="label">{B.pageTitle}</Text>
              <View
                style={styles.chips}
                accessibilityRole="radiogroup"
                accessibilityLabel={B.pageTitle}
              >
                <FilterChip
                  single
                  label={B.openPage}
                  selected={size === undefined}
                  onPress={() => setSize(undefined)}
                />
                {scene.PAGE_SIZES.map((s) => (
                  <FilterChip
                    key={s}
                    single
                    label={scene.PAGE_SIZE_LABEL[s]}
                    selected={size === s}
                    onPress={() => setSize(s)}
                    testID={`brief-page-${s}`}
                  />
                ))}
              </View>
            </>
          )}
        </>
      )}
      <View style={styles.actions}>
        <Button
          label={B.skip}
          variant="tertiary"
          disabled={busy}
          onPress={() => {
            if (step === 1) setRoom(undefined);
            if (step === 2) setStyle(undefined);
            if (step === 3) return finish(false);
            setStep(step + 1);
          }}
        />
        <View style={styles.flex}>
          {step < 3 ? (
            <Button label={B.next} onPress={() => setStep(step + 1)} testID="brief-next" />
          ) : (
            <Button
              label={forTemplate ? B.seeTemplates : colours.length ? B.useColours : B.start}
              loading={busy}
              loadingLabel={B.start}
              onPress={() => finish(true)}
              testID="brief-start"
            />
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[12] },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  swatches: { flexDirection: 'row', gap: space[8] },
  swatch: { flex: 1, aspectRatio: 1, borderRadius: radius.xs },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  flex: { flex: 1 },
});
