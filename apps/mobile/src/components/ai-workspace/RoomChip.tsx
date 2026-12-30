/*
 * AI-02 FR-7: whether a design kept the room, in words with an icon and never a score. A small chip
 * under each picture of the strip, and a few lines for the chosen one. Nothing renders when the
 * server says nothing (an older server, or the check is off).
 */

import { AI_GATE_COPY, type ConceptPreservation, type GateVerdict } from '@tatva/contracts';
import { Icon, type IconName } from '@tatva/icons/native';
import { StyleSheet, View } from 'react-native';
import { size, space } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import { WsText } from './ws-kit';

const ICON: Record<GateVerdict, IconName> = {
  kept: 'status-success',
  drifted: 'status-attention',
  unreadable: 'status-info',
};

export function RoomChip({ verdict }: { verdict: GateVerdict }) {
  return (
    <View style={s.chip} testID={`ws-room-${verdict}`}>
      <Icon name={ICON[verdict]} size={size.iconSm} color={c.textSecondary} />
      <View style={s.words}>
        <WsText variant="caption" tone="secondary">
          {AI_GATE_COPY.chip[verdict]}
        </WsText>
      </View>
    </View>
  );
}

/**
 * The chosen design: what was found and what was compared. Only a drifted design that is shown can say
 * the check hid nothing: beside one not checked, another design may have been held.
 */
export function RoomVerdict({ check }: { check: ConceptPreservation | null | undefined }) {
  if (!check) return null;
  const names = check.checked.map((k) => AI_GATE_COPY.checkNames[k]).join(', ');
  return (
    <View style={s.panel} testID="ws-room-verdict">
      <View style={s.chip}>
        <Icon name={ICON[check.verdict]} size={size.iconSm} color={c.textPrimary} />
        <View style={s.words}>
          <WsText variant="small">{AI_GATE_COPY.panel[check.verdict]}</WsText>
        </View>
      </View>
      {names ? (
        <WsText variant="caption" tone="secondary">
          {AI_GATE_COPY.compared(names)}
        </WsText>
      ) : null}
      {check.verdict === 'drifted' ? (
        <WsText variant="caption" tone="secondary">
          {AI_GATE_COPY.reportOnly}
        </WsText>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  words: { flexShrink: 1 },
  panel: { gap: space[2] },
});
