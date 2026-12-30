/*
 * UX w3 (spec 09 section 2): the one tile of the two strips under a design, the looks and the
 * versions. A small picture with its words underneath: nothing is written over a picture. The
 * selected tile has the `border.selected` ring and a heavier name, and it is `selected` for a screen
 * reader; the caller's name carries the other states, so nothing is told by colour alone.
 */

import type { GateVerdict } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { Pressable, StyleSheet, View } from 'react-native';
import { PrivateImage } from '@/components/ai/PrivateImage';
import { radius, size, space } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import { RoomChip } from './RoomChip';
import { WsText } from './ws-kit';

export function StripTile({
  fileId,
  name,
  title,
  sub,
  selected,
  disabled = false,
  dimmed = false,
  checked = false,
  room,
  onPress,
  testID,
  selectedTestID,
}: {
  /** Null while there is no picture to show (being made, held or not made). */
  fileId: string | null;
  /** The whole state in words, for a screen reader. */
  name: string;
  /** Under the picture, one line. */
  title: string;
  /** Under the title: the concept's name, "In use", or why there is no picture. */
  sub?: string | null;
  selected: boolean;
  disabled?: boolean;
  /** An out of date picture (the caller also says it in words). */
  dimmed?: boolean;
  /** A small tick for a kept design. */
  checked?: boolean;
  /** AI-02: whether the design kept the room (the caller also says it in `name`). */
  room?: GateVerdict | undefined;
  onPress?: () => void;
  testID?: string;
  selectedTestID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ selected, disabled }}
      onPress={onPress}
      style={s.item}
    >
      <View style={[s.ring, selected && s.ringOn]}>
        {fileId ? (
          <PrivateImage
            fileId={fileId}
            variant="thumb"
            style={[s.thumb, dimmed && s.dimmed]}
            label={name}
            spokenByParent
          />
        ) : (
          <View style={s.thumb} />
        )}
      </View>
      <View style={s.titleRow} testID={selected ? selectedTestID : undefined}>
        {checked ? <Icon name="check" size={size.iconSm} color={c.textPrimary} /> : null}
        <View style={s.title}>
          <WsText
            variant={selected ? 'label' : 'caption'}
            tone={selected ? 'primary' : 'secondary'}
            numberOfLines={1}
          >
            {title}
          </WsText>
        </View>
      </View>
      {sub ? (
        <WsText variant="caption" tone="secondary" numberOfLines={fileId ? 1 : undefined}>
          {sub}
        </WsText>
      ) : null}
      {room ? <RoomChip verdict={room} /> : null}
    </Pressable>
  );
}

const THUMB = space[64] + space[8];
/** The ring stands clear of the picture, so it never covers its edge. */
const RING = space[2];

const s = StyleSheet.create({
  // Grows with a longer name or larger text, up to half as wide again.
  item: { minWidth: THUMB + RING * 4, maxWidth: THUMB + space[40], gap: space[2] },
  ring: {
    alignSelf: 'flex-start',
    padding: RING,
    borderWidth: RING,
    borderColor: 'transparent',
    borderRadius: radius.tile,
  },
  ringOn: { borderColor: c.borderSelected },
  thumb: {
    width: THUMB,
    height: THUMB,
    borderRadius: radius.xs,
    backgroundColor: c.bgSunken,
  },
  dimmed: { opacity: 0.5 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  title: { flexShrink: 1 },
});
