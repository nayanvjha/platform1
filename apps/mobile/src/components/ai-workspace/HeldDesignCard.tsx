/*
 * AI-02 FR-6: a run whose designs were all held back because they changed the room. It says what
 * changed and that nothing was used, then what to do next. "Why was this not shown?" opens two
 * plain lines about the check. No motion, and the picture itself is never shown.
 */

import { AI_GATE_COPY, heldLine, type WorkspaceRun } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { BottomSheet } from '@/components/Overlays';
import { radius, size, space } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import { WsButton, WsText } from './ws-kit';

export function HeldDesignCard({
  run,
  disabled,
  onTryAgain,
  onChangeStays,
}: {
  run: Pick<WorkspaceRun, 'held_count' | 'held_reason' | 'use_returned'>;
  /** Making a design is not possible now (offline, none left): the bar below says why. */
  disabled: boolean;
  onTryAgain: () => void;
  onChangeStays: () => void;
}) {
  const [why, setWhy] = useState(false);
  return (
    <View style={s.card} testID="ws-held">
      <View style={s.line} accessible accessibilityRole="alert" accessibilityLiveRegion="polite">
        <Icon name="status-attention" size={size.iconMd} color={c.textPrimary} />
        <View style={s.words}>
          <WsText variant="body">{heldLine(run)}</WsText>
        </View>
      </View>
      <WsButton
        label={AI_GATE_COPY.tryAgain}
        disabled={disabled}
        onPress={onTryAgain}
        testID="ws-held-again"
      />
      <WsButton
        label={AI_GATE_COPY.changeStays}
        variant="secondary"
        onPress={onChangeStays}
        testID="ws-held-stays"
      />
      <WsButton
        label={AI_GATE_COPY.why}
        variant="tertiary"
        small
        onPress={() => setWhy(true)}
        testID="ws-held-why"
      />
      <BottomSheet visible={why} onClose={() => setWhy(false)} title={AI_GATE_COPY.why}>
        <View style={s.lines} testID="ws-held-why-lines">
          <WsText variant="body">{AI_GATE_COPY.whyHow}</WsText>
          <WsText variant="body">
            {AI_GATE_COPY.whyWhat[run.held_reason ?? 'layout_changed']}
          </WsText>
        </View>
      </BottomSheet>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    gap: space[8],
    padding: space[12],
    borderRadius: radius.tile,
    backgroundColor: c.surfaceCard,
    borderWidth: size.hairline,
    borderColor: c.borderSubtle,
  },
  line: { flexDirection: 'row', gap: space[8] },
  words: { flex: 1 },
  lines: { gap: space[8] },
});
