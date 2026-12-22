import type { PlanDetail, PlanFinding, PlanScene } from '@tatva/contracts';
import { router } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { askTatva, savePlanChange, type PlanChange } from '@/lib/plan-assistant';
import { usePlanConversation, type ConversationMessage } from '@/lib/plans';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { color, radius, space, typography } from '@/theme';
import { PLAN_APP, PLAN_ASSIST } from './copy';
import { TurnModal } from '@/components/TurnModal';

/**
 * BF-151 section 7 items 4 to 9: "Ask about this plan", a bottom sheet (React Native core `Modal`,
 * no new module) with a message list and a composer. Tatva's rule-based reader answers in the app
 * from the plan in memory, and each answer carries its exact honesty label. For an owner or editor
 * (`editable`), what it cannot answer goes to the plan assistant (`plan-assistant.ts`); a change is
 * shown in words first, and saved as a new version only on "Make this change". The composer stays above the keyboard
 * and inside the safe areas; reduced motion turns the slide off.
 */
export function ConversationSheet({
  visible,
  onClose,
  planId,
  plan,
  findings,
  selectedRoomId,
  editable,
}: {
  visible: boolean;
  onClose: () => void;
  planId: string;
  plan: PlanScene;
  findings: readonly PlanFinding[];
  selectedRoomId: string | null;
  editable?: { detail: PlanDetail; onSaved: (next: PlanDetail) => void };
}) {
  const reduced = useReducedMotion();
  const detail = editable?.detail;
  const assistant = useCallback(
    (words: string, roomId: string | null, asked?: string) =>
      askTatva(detail!, words, roomId, asked),
    [detail],
  );
  const { messages, ask, update } = usePlanConversation(
    planId,
    plan,
    findings,
    selectedRoomId,
    detail ? assistant : undefined,
  );
  const [saving, setSaving] = useState<number | null>(null);
  const waiting = messages.some((m) => m.waiting);
  const save = async (m: ConversationMessage, change: PlanChange, undo: boolean) => {
    if (!editable || saving) return;
    setSaving(m.id);
    update(m.id, { problem: undefined });
    const res = await savePlanChange(
      planId,
      undo ? m.outcome!.version : change.version,
      undo ? change.before : change.after,
    );
    setSaving(null);
    if (!res.ok) return update(m.id, { problem: res.text });
    editable.onSaved(res.detail);
    update(m.id, {
      outcome: { kind: undo ? 'undone' : 'made', version: res.detail.current_version },
    });
  };
  const [draft, setDraft] = useState('');
  const scroll = useRef<ScrollView>(null);
  const send = (text: string) => {
    if (!text.trim() || waiting) return;
    ask(text);
    setDraft('');
  };
  return (
    <TurnModal
      visible={visible}
      transparent
      animationType={reduced ? 'none' : 'slide'}
      onRequestClose={onClose}
    >
      <View style={styles.scrim}>
        <KeyboardAvoidingView
          style={styles.flex}
          // Android draws edge to edge, so the window no longer shrinks for the keyboard by itself.
          behavior="padding"
        >
          <SafeAreaView style={styles.sheet} edges={['bottom', 'left', 'right']}>
            <View style={styles.head}>
              <Text variant="title3" accessibilityRole="header">
                {PLAN_APP.askTitle}
              </Text>
              <Button
                label={PLAN_APP.close}
                variant="tertiary"
                size="md"
                fullWidth={false}
                onPress={onClose}
              />
            </View>
            <ScrollView
              ref={scroll}
              style={styles.flex}
              contentContainerStyle={styles.messages}
              onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: !reduced })}
              keyboardShouldPersistTaps="handled"
              testID="conversation-messages"
            >
              {messages.length === 0 ? (
                <Text variant="bodyLg" tone="secondary">
                  {editable ? PLAN_ASSIST.lead : PLAN_APP.askLead}
                </Text>
              ) : null}
              {messages.map((m) => (
                <View
                  key={m.id}
                  style={[styles.bubble, m.from === 'you' ? styles.you : styles.tatva]}
                >
                  <Text
                    variant="bodyLg"
                    tone={m.waiting ? 'secondary' : 'primary'}
                    accessibilityLabel={`${m.from === 'you' ? PLAN_APP.you : PLAN_APP.tatva}: ${m.waiting ? PLAN_ASSIST.reading : m.text}`}
                    accessibilityLiveRegion={m.from === 'tatva' ? 'polite' : 'none'}
                  >
                    {m.waiting ? PLAN_ASSIST.reading : m.text}
                  </Text>
                  {(m.answer ?? m.reply)?.examples.map((ex) => (
                    <Button
                      key={ex}
                      label={ex}
                      variant="secondary"
                      size="md"
                      onPress={() => send(ex)}
                    />
                  ))}
                  {m.reply?.change ? (
                    <ChangeCard
                      change={m.reply.change}
                      message={m}
                      saving={saving === m.id}
                      onMake={() => void save(m, m.reply!.change!, false)}
                      onUndo={() => void save(m, m.reply!.change!, true)}
                      onDrop={() =>
                        update(m.id, {
                          outcome: { kind: 'dropped', version: m.reply!.change!.version },
                        })
                      }
                      current={detail?.current_version ?? 0}
                    />
                  ) : null}
                  {m.reply?.consent ? (
                    <Button
                      label={PLAN_ASSIST.consent}
                      variant="secondary"
                      size="md"
                      onPress={() => {
                        onClose();
                        router.push('/account/privacy');
                      }}
                    />
                  ) : null}
                  {m.answer || m.reply?.label ? (
                    <Text variant="small" tone="tertiary">
                      {m.answer?.label ?? m.reply?.label}
                    </Text>
                  ) : null}
                </View>
              ))}
            </ScrollView>
            <View style={styles.composer}>
              <TextInput
                value={draft}
                onChangeText={setDraft}
                placeholder={PLAN_APP.composer}
                placeholderTextColor={color.textTertiary}
                accessibilityLabel={PLAN_APP.composer}
                style={styles.input}
                maxLength={600}
                returnKeyType="send"
                onSubmitEditing={() => send(draft)}
                testID="conversation-input"
              />
              <Button
                label={PLAN_APP.send}
                size="md"
                fullWidth={false}
                disabled={!draft.trim() || waiting}
                onPress={() => send(draft)}
              />
            </View>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </View>
    </TurnModal>
  );
}

/** A change in words: what moves, what the checks say, and then the person's own choice. */
function ChangeCard({
  change,
  message,
  saving,
  current,
  onMake,
  onUndo,
  onDrop,
}: {
  change: PlanChange;
  message: ConversationMessage;
  saving: boolean;
  /** The plan's newest version: a change can be made or undone only on the one it was made for. */
  current: number;
  onMake: () => void;
  onUndo: () => void;
  onDrop: () => void;
}) {
  const { proposal } = change;
  const { outcome } = message;
  const added = proposal.findings_added;
  const cleared = proposal.findings_removed.length;
  // `tradeoffs` say what moves in the person's own units; `lines` are the engine's, in square metres.
  const lines = [
    ...(proposal.tradeoffs?.length ? proposal.tradeoffs : proposal.lines),
    ...(added.length ? [PLAN_ASSIST.newChecks(added.length)] : []),
    ...added.slice(0, 3).map((f) => f.message),
    ...(cleared ? [PLAN_ASSIST.clearedChecks(cleared)] : []),
  ];
  const stale = current !== (outcome?.kind === 'made' ? outcome.version : change.version);
  return (
    <View style={styles.change} testID={`change-${message.id}`}>
      {lines.map((line) => (
        <Text key={line} variant="small" tone="secondary">
          {line}
        </Text>
      ))}
      {outcome ? (
        <Text variant="label" accessibilityLiveRegion="polite">
          {outcome.kind === 'made'
            ? PLAN_ASSIST.made(outcome.version)
            : outcome.kind === 'undone'
              ? PLAN_ASSIST.undone(outcome.version)
              : PLAN_ASSIST.dropped}
        </Text>
      ) : proposal.apply_blocked ? (
        <Text variant="small" tone="danger">
          {proposal.apply_blocked}
        </Text>
      ) : stale ? (
        <Text variant="small" tone="secondary">
          {PLAN_ASSIST.moved}
        </Text>
      ) : (
        <>
          <Button
            label={PLAN_ASSIST.make}
            size="md"
            loading={saving}
            loadingLabel={PLAN_ASSIST.making}
            onPress={onMake}
            testID={`make-${message.id}`}
          />
          <Button
            label={PLAN_ASSIST.notNow}
            variant="tertiary"
            size="md"
            disabled={saving}
            onPress={onDrop}
          />
        </>
      )}
      {outcome?.kind === 'made' && !stale ? (
        <Button
          label={PLAN_ASSIST.undo}
          variant="secondary"
          size="md"
          loading={saving}
          loadingLabel={PLAN_ASSIST.making}
          onPress={onUndo}
          testID={`undo-${message.id}`}
        />
      ) : null}
      {message.problem ? (
        <Text variant="small" tone="danger" accessibilityLiveRegion="polite">
          {message.problem}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scrim: { flex: 1, backgroundColor: color.scrim, paddingTop: space[40] },
  sheet: {
    flex: 1,
    backgroundColor: color.bgPage,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingHorizontal: space[16],
    paddingTop: space[12],
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  messages: { gap: space[8], paddingVertical: space[12] },
  bubble: { padding: space[12], borderRadius: radius.tile, gap: space[8], maxWidth: '92%' },
  you: { alignSelf: 'flex-end', backgroundColor: color.surfaceSelected },
  tatva: {
    alignSelf: 'flex-start',
    backgroundColor: color.surfaceCard,
    borderWidth: 1,
    borderColor: color.borderSubtle,
  },
  change: { gap: space[8] },
  composer: {
    flexDirection: 'row',
    gap: space[8],
    alignItems: 'center',
    paddingVertical: space[8],
  },
  input: {
    flex: 1,
    minHeight: 44,
    ...typography.bodyLg,
    paddingHorizontal: space[12],
    borderRadius: radius.tile,
    borderWidth: 1,
    borderColor: color.borderStrong,
    color: color.textPrimary,
    backgroundColor: color.surfaceCard,
  },
});
