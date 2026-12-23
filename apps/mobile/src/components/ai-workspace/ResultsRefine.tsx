/*
 * AI-08 (TATVA-MVP-EXPERIENCE, `mvx_ai_results`): under the picture on the phone, "Another look"
 * (two more takes on the picture shown, through the existing variations route).
 *
 * Founder walk, 20 Dec 2026: the page once had its own "Refine with Tatva AI" box beside the chat
 * box in the sheet. Two boxes that looked the same sent by two paths, and the sheet's one spent a
 * design with no plan shown. There is now one box, the chat composer in the sheet: every message is
 * sent with `hold_spend`, and a change that would make a picture comes back as a proposal card with
 * Make it and Not now (`ChatPanel`). "Refine" in the action row opens that box.
 *
 * "Another look" spends a design too, so it asks first, with the real designs left, and a double
 * tap is one press.
 */

import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { radius, size, space } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import { PROPOSAL_COPY } from './proposal';
import { WsButton, WsText } from './ws-kit';

export const RESULTS_COPY = {
  anotherLook: 'Another look',
  // The cost shows on the confirm card only (blueprint 09), with the real number left.
  anotherLookHint: 'Two more takes on this picture, added to the strip.',
  anotherLookFailed: 'Another look did not start. Try again.',
} as const;

export function ResultsRefine({
  anotherLook,
}: {
  /** AI-08: two more takes on the picture shown (only with a version and variations on). */
  anotherLook: {
    onPress: () => void;
    busy: boolean;
    disabled: boolean;
    /** Why the last press made no picture, in words; null while there is nothing to say. */
    failed: string | null;
    /** The cost line with the designs left ("This uses 1 design. 19 of 20 designs left."). */
    cost: string;
  };
}) {
  const [asking, setAsking] = useState(false);
  const make = () => {
    setAsking(false);
    anotherLook.onPress();
  };
  return (
    <View style={s.wrap} testID="ws-results-refine">
      {asking && !anotherLook.busy ? (
        <View style={s.ask} testID="ws-another-look-confirm" accessibilityLiveRegion="polite">
          <WsText variant="label">{PROPOSAL_COPY.anotherLookTitle}</WsText>
          <WsText variant="body">{PROPOSAL_COPY.anotherLookBody}</WsText>
          <WsText variant="small" tone="secondary" testID="ws-another-look-cost">
            {anotherLook.cost}
          </WsText>
          <WsButton
            label={PROPOSAL_COPY.anotherLookMake}
            testID="ws-another-look-make"
            disabled={anotherLook.disabled}
            onPress={make}
          />
          <WsButton
            label={PROPOSAL_COPY.notNow}
            variant="tertiary"
            testID="ws-another-look-cancel"
            onPress={() => setAsking(false)}
          />
        </View>
      ) : (
        <WsButton
          label={RESULTS_COPY.anotherLook}
          hint={RESULTS_COPY.anotherLookHint}
          variant="secondary"
          small
          busy={anotherLook.busy}
          disabled={anotherLook.disabled}
          testID="ws-another-look"
          onPress={() => setAsking(true)}
        />
      )}
      {anotherLook.failed ? (
        <View accessibilityRole="alert" accessibilityLiveRegion="polite">
          <WsText variant="small" tone="danger" testID="ws-another-look-failed">
            {anotherLook.failed}
          </WsText>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: space[4], paddingTop: space[8] },
  // The confirm card: semantic surface, border and radius only (blueprint 09).
  ask: {
    gap: space[8],
    padding: space[16],
    borderRadius: radius.card,
    borderWidth: size.hairline,
    borderColor: c.borderSubtle,
    backgroundColor: c.surfaceCard,
  },
});
