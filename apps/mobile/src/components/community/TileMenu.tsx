import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { BottomSheet } from '@/components/Overlays';
import { space } from '@/theme';
import { MENU } from '@/components/safety/copy';
import { MEMBER } from './copy';
import { FEED_WHY } from './taste-copy';

/**
 * The tile overflow menu (Track C Part 6a, D-TC-93): opened by a long press on a tile or the screen
 * reader's "More options" action. "Not for me", and with PT-02 (`mvx_feed_personalise`) "Why am I
 * seeing this" and "See fewer like this", and "Report" (PT-03 FR-7); each shows only when its handler
 * is given, so the Studio feed's menu is unchanged. It is never drawn for a guest.
 */
export function TileMenu({
  visible,
  onClose,
  onNotForMe,
  onWhy,
  onSeeFewer,
  onReport,
  disabled = false,
}: {
  visible: boolean;
  onClose: () => void;
  onNotForMe?: () => void;
  onWhy?: () => void;
  onSeeFewer?: () => void;
  onReport?: () => void;
  disabled?: boolean;
}) {
  const item = (
    label: string,
    icon: 'hide' | 'report' | undefined,
    run: () => void,
    off: boolean,
  ) => (
    <Button
      key={label}
      label={label}
      variant="secondary"
      icon={icon}
      disabled={off}
      onPress={() => {
        onClose();
        run();
      }}
    />
  );
  return (
    <BottomSheet visible={visible} onClose={onClose} title={MEMBER.menuTitle}>
      <View style={menu.body}>
        {onWhy ? item(FEED_WHY.why, undefined, onWhy, false) : null}
        {onSeeFewer ? item(FEED_WHY.seeFewer, undefined, onSeeFewer, disabled) : null}
        {onNotForMe ? item(MEMBER.notForMe, 'hide', onNotForMe, disabled) : null}
        {onReport ? item(MENU.reportPhoto, 'report', onReport, false) : null}
      </View>
    </BottomSheet>
  );
}

const menu = StyleSheet.create({ body: { gap: space[8] } });
