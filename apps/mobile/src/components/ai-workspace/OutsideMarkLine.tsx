import type { WorkspaceEdit } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { StyleSheet, View } from 'react-native';
import { size, space } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import { t } from './workspace-copy';
import { WsText } from './ws-kit';

/**
 * AHS-P08.5 (AHS-P06.7 on the phone): the preservation line of a finished marked edit, from the
 * API's `outside_mark` (the worded I-02 check; the raw `checks.preservation` values are staff only
 * and never reach the phone). Present only while `ahs_photo_tools` is on and the check ran. Icon
 * plus words, never colour alone, in the web's words.
 */
export function OutsideMarkLine({ mark }: { mark: WorkspaceEdit['outside_mark'] }) {
  if (!mark) return null;
  const kept = mark === 'unchanged';
  return (
    <View style={s.row} testID={`ws-outside-mark-${mark}`}>
      <Icon
        name={kept ? 'status-success' : 'status-attention'}
        size={size.iconSm}
        color={c.textSecondary}
      />
      <View style={s.text}>
        <WsText variant="small" tone="secondary">
          {t(kept ? 'ws.edit.outside_unchanged' : 'ws.edit.outside_repainted')}
        </WsText>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space[8] },
  text: { flex: 1 },
});
