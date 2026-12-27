import { BEDROOM_LOOKS, LOOK_PICTURE_LABEL, type BedroomLookId } from '@tatva/contracts';
import { bedroom } from '@tatva/core';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ImageSourcePropType,
} from 'react-native';
import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { HonestyLabel } from '@/components/states/StateKit';
import type { RoomVersion } from '@/lib/bedroom';
import { color, radius, space } from '@/theme';
import b02c from '../../../assets/room-looks/b02-c.webp';
import b03d from '../../../assets/room-looks/b03-d.webp';
import m01a from '../../../assets/room-looks/m01-a.webp';
import m01c from '../../../assets/room-looks/m01-c.webp';
import m02b from '../../../assets/room-looks/m02-b.webp';
import m02d from '../../../assets/room-looks/m02-d.webp';
import m03a from '../../../assets/room-looks/m03-a.webp';
import m03c from '../../../assets/room-looks/m03-c.webp';
import m04b from '../../../assets/room-looks/m04-b.webp';
import m04d from '../../../assets/room-looks/m04-d.webp';
import m05a from '../../../assets/room-looks/m05-a.webp';
import m05b from '../../../assets/room-looks/m05-b.webp';
import { LOOK } from './copy';

/** The pictures come with the app, so they show without a connection and need no picture service. */
const PICTURES: Record<string, ImageSourcePropType> = {
  'b02-c': b02c, 'b03-d': b03d, 'm01-a': m01a, 'm01-c': m01c, 'm02-b': m02b, 'm02-d': m02d,
  'm03-a': m03a, 'm03-c': m03c, 'm04-b': m04b, 'm04-d': m04d, 'm05-a': m05a, 'm05-b': m05b,
}; // prettier-ignore

/**
 * Looks to choose from, as pictures of other bedrooms. Choosing one only asks for it: the
 * change sheet shows it on the measured room, with its price, before anything happens.
 */
export function Looks({
  version,
  off,
  onChoose,
}: {
  version: RoomVersion;
  off: boolean;
  onChoose: (look: BedroomLookId) => void;
}) {
  return (
    <View style={styles.looks}>
      <Text tone="secondary">{LOOK.lede}</Text>
      {BEDROOM_LOOKS.map((l) => (
        <View key={l.id} style={styles.look}>
          <View>
            <Text variant="title3" accessibilityRole="header">
              {l.name}
            </Text>
            <Text tone="secondary">{l.words}</Text>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.strip}
          >
            {l.pictures.map((p) => (
              <View key={p.file} style={styles.picture}>
                {/* The button below does the same for a screen reader. */}
                <Pressable
                  accessible={false}
                  disabled={off || bedroom.hasLook(version, l)}
                  onPress={() => onChoose(l.id)}
                >
                  <Image
                    source={PICTURES[p.file]}
                    style={styles.image}
                    accessible
                    accessibilityRole="image"
                    accessibilityLabel={p.alt}
                  />
                </Pressable>
                <HonestyLabel kind="ai_concept" line={LOOK_PICTURE_LABEL} />
              </View>
            ))}
          </ScrollView>
          {bedroom.hasLook(version, l) ? (
            <Text variant="label">{LOOK.has}</Text>
          ) : (
            <Button
              label={LOOK.see}
              accessibilityLabel={LOOK.seeLabel(l.name)}
              variant="secondary"
              size="md"
              disabled={off}
              onPress={() => onChoose(l.id)}
              testID={`look-${l.id}`}
            />
          )}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  looks: { gap: space[32] },
  look: { gap: space[12] },
  strip: { gap: space[12] },
  picture: { width: 280, gap: space[4] },
  image: {
    width: '100%',
    height: undefined,
    aspectRatio: 3 / 2,
    borderRadius: radius.tile,
    backgroundColor: color.bgSubtle,
  },
});
