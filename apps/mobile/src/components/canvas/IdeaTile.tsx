import { Icon } from '@tatva/icons/native';
import { useMemo, useState } from 'react';
import { Image, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useFailedPhoto } from '@/lib/failed-photo';
import { usePressBusy } from '@/lib/use-press-busy';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { color, radius, size, space } from '@/theme';
import { IconButton } from '../IconButton';
import { Text } from '../Text';
import { AITag } from './AITag';
import { COPY, fmt } from './copy';
import { clampAspect } from './masonry-layout';
import { decodeThumbhashToDataUri } from './placeholder';

export interface IdeaImage {
  /** The `w400` or `w800` variant for the tile width (MB-2); today any image URI. */
  uri: string;
  /** Stored pixel size: the tile reserves its exact height from these before the image loads. */
  width: number;
  height: number;
  /** Base64 thumbhash (`placeholder_hash`); null shows the sunken ground only. */
  placeholderHash?: string | null;
}

const PRESS_SCALE = 0.98;
/** One 20 dp line of words topped up to 48, more below than above so the title still opens the idea. */
const MAKER_SLOP = { top: 10, bottom: 18, left: 0, right: 0 };
/** The overflow action's spoken name (TC-6a); the menu itself lives with its screen. */
const COPY_MORE = 'More options';

/**
 * IdeaTile (component 69.12, prompt 60.1, resolutions R1, R6, R12): one published portfolio
 * photograph at its own aspect clamped to 3:4 to 4:3, centre-cropped, the caption under the tile
 * in Plex 13 (room, then maker; with a `title`, 032, that title in the room's place), with the one
 * save control at the end of that caption in a 44 target. Nothing is drawn over the photo. The photo
 * stands on sunken ground at its final size, then the thumbhash blur, then the image: no layout
 * shift, no flat colour, no shimmer. A failed image shows "Tap to try again". `aiTag` puts the
 * AITag first in the caption; Tatva AI images never use the feed.
 * Pure presentation: no network, no logging.
 */
export function IdeaTile({
  image,
  room,
  title,
  professional,
  width,
  onPress,
  onSave,
  saved = false,
  saving = false,
  aiTag = false,
  sample = false,
  tag,
  name,
  onMore,
  source,
  place,
  onProfessional,
}: {
  image: IdeaImage;
  /** "Bedroom": the room label. */
  room: string;
  /** 032: the project's title, shown in the room's place and said before it. */
  title?: string;
  /** The maker's short name, "Kavya R.". */
  professional: string;
  /** Tile width in points, from the grid. */
  width: number;
  onPress: () => void;
  /** Absent while boards are off (MB-4): the tile then shows no save control. */
  onSave?: () => void;
  saved?: boolean;
  saving?: boolean;
  aiTag?: boolean;
  /** A staging sample professional's work (D-FO): a "Sample" tag on the photo. */
  sample?: boolean;
  /**
   * A library design's kind tag ("Licensed", "Product photo", "Tatva editorial", D-TC-48), in the
   * same corner as "Sample"; "Sample" wins when both apply.
   */
  tag?: string;
  /**
   * The tile's spoken name when it is not "{room}, by {maker}": a Studio design reads
   * "{title}, by {maker}" with ", sample" for a seed design (28/08 section 3, TC2.5).
   */
  name?: string;
  /**
   * TC-6a (D-TC-93): the tile's overflow menu ("Not for me"), opened by a long press or the
   * screen reader's "More options" action. No visible control is added to the tile.
   */
  onMore?: () => void;
  /**
   * PT-03 (`mvx_idea_source_labels`): where the picture came from ("Real project", "Made with
   * Tatva AI"), from the server's `source.label`; drawn above the caption (05c) and said
   * first. Absent while the switch is off: the tile is as before.
   */
  source?: string;
  /** PT-03: the project's area, after the maker in the caption ("Kavya R., Sector 56"). */
  place?: string | null;
  /** PT-03 (FR-3): a tap on the maker's name opens their profile; elsewhere opens the idea. */
  onProfessional?: () => void;
}) {
  const reduce = useReducedMotion();
  const { fontScale } = useWindowDimensions();
  const beside = !!onSave;
  // An idea already saved opens the panel to change its board: nothing is being saved then.
  const [pressBusy, pressSave] = usePressBusy(onSave, !saved);
  const origin = !!(aiTag || sample || source || tag);
  // At large text the title and maker go below the save button, over the tile's whole width.
  const large = fontScale >= 1.2;
  const under = beside && origin && large;
  const [failed, setFailed] = useFailedPhoto<boolean>(false);
  const [attempt, setAttempt] = useState(0);
  const aspect = clampAspect(image.width, image.height);
  const height = width / aspect;
  const retry = () => {
    setFailed(false);
    setAttempt((n) => n + 1);
  };
  const blur = useMemo(
    () => decodeThumbhashToDataUri(image.placeholderHash),
    [image.placeholderHash],
  );

  return (
    <View style={{ width }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          (source ? `${source}. ` : '') +
          // A library design (tagged, never saveable, D-TC-49) is read by its name alone.
          (name && tag && !onSave
            ? name
            : name
              ? fmt.namedLabel(name, saved)
              : fmt.ideaLabel(
                  title ? `${title}, ${room}` : room,
                  place ? `${professional}, ${place}` : professional,
                  saved,
                ))
        }
        accessibilityHint={failed ? COPY['C01.imageFailed'] : undefined}
        onPress={failed ? retry : onPress}
        onLongPress={onMore}
        accessibilityActions={onMore ? [{ name: 'more', label: COPY_MORE }] : undefined}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'more') onMore?.();
        }}
        style={({ pressed }) => [pressed && !reduce && styles.pressed]}
      >
        <View style={[styles.photo, { width, height }]} testID="idea-photo">
          {blur ? <Image source={{ uri: blur }} style={styles.fill} resizeMode="cover" /> : null}
          {failed ? (
            <View style={styles.failed}>
              <Icon name="image-missing" size={size.iconMd} color={color.textTertiary} />
              <Text variant="caption" tone="tertiary">
                {COPY['C01.imageFailed']}
              </Text>
            </View>
          ) : (
            <Image
              key={attempt}
              source={{ uri: image.uri }}
              // Android fades a loaded picture in over 300 ms; not under reduced motion.
              fadeDuration={reduce ? 0 : undefined}
              style={styles.fill}
              resizeMode="cover"
              accessibilityIgnoresInvertColors
              onError={() => setFailed(true)}
            />
          )}
        </View>
        <View style={[styles.caption, beside && !under && styles.beside]} testID="idea-caption">
          {origin ? (
            <View style={[styles.origin, under && styles.beside]} testID="idea-origin">
              {aiTag ? <AITag /> : null}
              {/* Prototype 8 (05c): no words over the photograph; where it came from sits here. */}
              {sample || source ? (
                // "Sample" leads so it is never the part cut; two lines hold both labels at normal text.
                <View pointerEvents="none" testID="idea-source-corner">
                  <Text variant="caption" tone="tertiary" numberOfLines={under ? 3 : 2}>
                    {[sample ? 'Sample' : null, source].filter(Boolean).join(' · ')}
                  </Text>
                </View>
              ) : tag ? (
                // Two lines, so "Made with Tatva AI" is whole at large text.
                <View style={styles.sample} pointerEvents="none">
                  <Text variant="caption" tone="tertiary" numberOfLines={2}>
                    {tag}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
          <Text
            variant={title ? 'label' : 'caption'}
            numberOfLines={title ? (under ? 3 : 2) : large ? 2 : 1}
          >
            {title || room}
          </Text>
          {onProfessional ? (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={professional}
              onPress={onProfessional}
              hitSlop={MAKER_SLOP}
              testID="idea-tile-maker"
            >
              <Text variant="caption" tone="secondary" numberOfLines={large ? 2 : 1}>
                {place ? `${professional}, ${place}` : professional}
              </Text>
            </Pressable>
          ) : (
            <Text variant="caption" tone="secondary" numberOfLines={large ? 2 : 1}>
              {place ? `${professional}, ${place}` : professional}
            </Text>
          )}
        </View>
      </Pressable>
      {onSave ? (
        // Beside the caption, under the photo's edge; a sibling of the tile, so it is its own button.
        <View style={[styles.save, { top: height }]} pointerEvents="box-none" testID="idea-save">
          <IconButton
            icon={saved ? 'saved' : 'save'}
            iconSize={size.iconMd}
            touch={space[48]}
            label={fmt.saveLabel(room, saved)}
            selected={saved}
            loading={saving || pressBusy}
            onPress={pressSave}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { transform: [{ scale: PRESS_SCALE }] },
  photo: {
    overflow: 'hidden',
    borderRadius: radius.img,
    backgroundColor: color.bgSunken,
  },
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  sample: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[4] },
  failed: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[4],
    backgroundColor: color.bgSunken,
  },
  // The end padding keeps two captions apart across a thin gutter.
  caption: { paddingTop: space[8], paddingRight: space[8], gap: space[2] },
  origin: { gap: space[2] },
  beside: { paddingRight: space[48], minHeight: space[48] },
  save: { position: 'absolute', right: 0 },
});
