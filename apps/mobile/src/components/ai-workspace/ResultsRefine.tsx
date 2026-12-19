/*
 * AI-08 (TATVA-MVP-EXPERIENCE, `mvx_ai_results`): under the picture on the phone, "Another look"
 * (two more takes on the picture shown, through the existing variations route) and the Refine line,
 * so "warmer, less clutter" is one line away instead of inside the Chat tab. The Refine line is the
 * same chat (the same draft, consent, limits and turn route): only a second place to type.
 */

import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { TurnPlanPreview } from '@tatva/contracts';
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
  planTitle: 'Tatva AI aims to',
  planKeep: 'Stays as it is',
  planChange: 'Changes',
  planCost: 'If it makes a new picture, this uses 1 design.',
  planNote: 'Tatva AI makes the final plan when you press Run, so the picture can differ a little.',
  planRun: 'Run',
  planCancel: 'Cancel',
  planChecking: 'Checking the plan',
  planAsk:
    'I could not tell which part you want changed, so Tatva AI will ask you. Nothing changes until you answer.',
} as const;

/** The plan card's lines, from the server's preview (nothing a model wrote). */
export function planLines(plan: TurnPlanPreview): { keep: string; change: string; cost: string } {
  return {
    keep: `${RESULTS_COPY.planKeep}: ${plan.keeps.join(', ')}`,
    change: plan.changes.length
      ? `${RESULTS_COPY.planChange}: ${plan.changes.join(', ')}`
      : RESULTS_COPY.planAsk,
    cost: plan.uses > 0 ? RESULTS_COPY.planCost : '',
  };
}

export function ResultsRefine({
  chat,
  target,
  showChat = true,
  anotherLook,
  previewPlan,
}: {
  chat: ChatState;
  target: ChatTarget;
  /** The Refine line shows only where the project's chat is on. */
  showChat?: boolean;
  /** AI-08: two more takes on the picture shown (only with a version and variations on). */
  anotherLook?: { onPress: () => void; busy: boolean; disabled: boolean; failed: boolean };
  /**
   * AI-08: the plan before Run. Resolves null when the server has no preview (an older server, chat
   * off) or fails: the words are then sent as before, never blocked on a preview.
   */
  previewPlan?: (text: string, versionId: string | null) => Promise<TurnPlanPreview | null>;
}) {
  const [plan, setPlan] = useState<TurnPlanPreview | null>(null);
  const [checking, setChecking] = useState(false);
  const planFor = useRef<string | null>(null);
  // Typing again drops a plan made for other words.
  useEffect(() => {
    if (planFor.current !== null && planFor.current !== chat.text.trim()) {
      planFor.current = null;
      setPlan(null);
    }
  }, [chat.text]);
  const send = async () => {
    const words = chat.text.trim();
    if (!words || checking) return;
    if (!previewPlan) return void chat.submit(words, target);
    setChecking(true);
    const found = await previewPlan(words, target.versionId).catch(() => null);
    setChecking(false);
    // A sentence the list does not read (kind ask) still gets the card, with Tatva AI asking next.
    if (found && (found.kind === 'plan' || found.kind === 'ask')) {
      planFor.current = words;
      setPlan(found);
      return;
    }
    void chat.submit(words, target);
  };
  const run = () => {
    const words = chat.text.trim();
    planFor.current = null;
    setPlan(null);
    void chat.submit(words, target);
  };
  const cancel = () => {
    planFor.current = null;
    setPlan(null);
  };
  const lines = plan ? planLines(plan) : null;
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
          <ChatComposer
            chat={chat}
            target={target}
            placeholder={RESULTS_COPY.refinePlaceholder}
            {...(previewPlan ? { onSend: () => void send() } : {})}
          />
          {checking ? (
            <WsText variant="small" tone="secondary" live testID="ws-plan-checking">
              {RESULTS_COPY.planChecking}
            </WsText>
          ) : null}
          {lines ? (
            <View style={s.plan} testID="ws-plan-card" accessibilityLiveRegion="polite">
              <WsText variant="label">{RESULTS_COPY.planTitle}</WsText>
              <WsText variant="body" testID="ws-plan-change">
                {lines.change}
              </WsText>
              <WsText variant="body" testID="ws-plan-keep">
                {lines.keep}
              </WsText>
              {lines.cost ? (
                <WsText variant="small" testID="ws-plan-cost">
                  {lines.cost}
                </WsText>
              ) : null}
              <WsText variant="caption" tone="secondary">
                {RESULTS_COPY.planNote}
              </WsText>
              <WsButton label={RESULTS_COPY.planRun} testID="ws-plan-run" onPress={run} />
              <WsButton
                label={RESULTS_COPY.planCancel}
                variant="tertiary"
                testID="ws-plan-cancel"
                onPress={cancel}
              />
            </View>
          ) : null}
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
  plan: { gap: space[4], paddingVertical: space[4] },
});
