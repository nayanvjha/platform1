/*
 * AI-08 (TATVA-MVP-EXPERIENCE, `mvx_ai_results`): the Refine line right under the picture on the
 * phone, so "warmer, less clutter" is one line away instead of inside the Chat tab. It is the same
 * chat (the same draft, consent, limits and turn route): this is only a second place to type.
 */

import { StyleSheet, View } from 'react-native';
import { space } from '@/theme';
import { ChatComposer, type ChatState, type ChatTarget } from './ChatPanel';
import { WsText } from './ws-kit';

export const RESULTS_COPY = {
  refineTitle: 'Refine with Tatva AI',
  refinePlaceholder: 'Make it warmer, less clutter',
  refineNote:
    'Tatva AI keeps your room and changes what you ask. If it makes a new picture, that uses 1 design.',
} as const;

export function ResultsRefine({ chat, target }: { chat: ChatState; target: ChatTarget }) {
  return (
    <View style={s.wrap} testID="ws-results-refine">
      <WsText variant="label">{RESULTS_COPY.refineTitle}</WsText>
      <ChatComposer chat={chat} target={target} placeholder={RESULTS_COPY.refinePlaceholder} />
      <WsText variant="caption" tone="secondary">
        {RESULTS_COPY.refineNote}
      </WsText>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: space[4], paddingTop: space[8] },
});
