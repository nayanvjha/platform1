/*
 * AI-08 (TATVA-MVP-EXPERIENCE, `mvx_ai_results`): under the picture on the phone, "Another look"
 * (two more takes on the picture shown, through the existing variations route) and the Refine line,
 * so "warmer, less clutter" is one line away instead of inside the Chat tab. The Refine line is the
 * same chat (the same draft, consent, limits and turn route): only a second place to type.
 */

import { StyleSheet, View } from 'react-native';
import { space } from '@/theme';
import { ChatComposer, type ChatState, type ChatTarget } from './ChatPanel';
import { WsButton, WsText } from './ws-kit';

export const RESULTS_COPY = {
  refineTitle: 'Refine with Tatva AI',
  refinePlaceholder: 'Make it warmer, less clutter',
  refineNote:
    'Tatva AI keeps your room and changes what you ask. If it makes a new picture, that uses 1 design.',
  anotherLook: 'Another look',
  anotherLookHint: 'Two more takes on this picture, added to the strip. This uses 1 design.',
  anotherLookFailed: 'Another look did not start. Try again.',
} as const;

export function ResultsRefine({
  chat,
  target,
  showChat = true,
  anotherLook,
}: {
  chat: ChatState;
  target: ChatTarget;
  /** The Refine line shows only where the project's chat is on. */
  showChat?: boolean;
  /** AI-08: two more takes on the picture shown (only with a version and variations on). */
  anotherLook?: { onPress: () => void; busy: boolean; disabled: boolean; failed: boolean };
}) {
  return (
    <View style={s.wrap} testID="ws-results-refine">
      {anotherLook ? (
        <WsButton
          label={RESULTS_COPY.anotherLook}
          hint={RESULTS_COPY.anotherLookHint}
          variant="secondary"
          busy={anotherLook.busy}
          disabled={anotherLook.disabled}
          testID="ws-another-look"
          onPress={anotherLook.onPress}
        />
      ) : null}
      {anotherLook?.failed ? (
        <WsText variant="small" tone="danger" testID="ws-another-look-failed">
          {RESULTS_COPY.anotherLookFailed}
        </WsText>
      ) : null}
      {showChat ? (
        <>
          <WsText variant="label">{RESULTS_COPY.refineTitle}</WsText>
          <ChatComposer chat={chat} target={target} placeholder={RESULTS_COPY.refinePlaceholder} />
          <WsText variant="caption" tone="secondary" testID="ws-results-refine-note">
            {RESULTS_COPY.refineNote}
          </WsText>
        </>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: space[4], paddingTop: space[8] },
});
