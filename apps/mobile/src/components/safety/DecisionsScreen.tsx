import {
  APPEAL_REASON_MAX,
  AppealRequested,
  MemberRemovalList,
  type MemberRemoval,
} from '@tatva/contracts';
import { appealProblemText, DECISIONS } from '@tatva/core';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { BottomSheet, useToast } from '@/components/Overlays';
import { PushedScreen } from '@/components/PushedScreen';
import { ErrorState, Skeleton, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { api, ApiError } from '@/lib/api';
import { formatDay } from '@/lib/dates';
import { color, size, space } from '@/theme';
import { RightsCases } from './RightsCases';

const decisionsApi = {
  list: () => api.request('/me/removals', { schema: MemberRemovalList }),
  appeal: (id: string, reason: string) =>
    api.request(`/me/removals/${encodeURIComponent(id)}/appeal`, {
      method: 'POST',
      body: { reason },
      schema: AppealRequested,
    }),
};

/**
 * PT-10 part 3 (FR-7): what our team hid or removed of the member's own, why in one plain sentence,
 * and the one second look each decision allows. Never who reported it. A refusal keeps the words.
 */
/** `quiet`: complaints are open above, so an empty list says nothing instead of "No decisions". */
function DecisionList({ quiet }: { quiet: boolean }) {
  const [items, setItems] = useState<MemberRemoval[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [asking, setAsking] = useState<MemberRemoval | null>(null);

  useEffect(() => {
    let live = true;
    decisionsApi.list().then(
      (r) => {
        if (!live) return;
        setItems(r.data);
        setFailed(false);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [attempt]);
  const reload = () => setAttempt((a) => a + 1);

  return (
    <>
      {items === null && failed ? (
        <ErrorState title={DECISIONS.failed} message={DECISIONS.failedBody} onRetry={reload} />
      ) : items === null ? (
        <View testID="decisions-loading">
          <Skeleton lines={3} />
          <Skeleton lines={3} />
        </View>
      ) : items.length === 0 ? (
        quiet ? null : (
          <EmptyState icon="status-success" title={DECISIONS.empty} body={DECISIONS.emptyBody} />
        )
      ) : (
        <>
          <Text variant="body" tone="secondary">
            {DECISIONS.intro}
          </Text>
          <View style={styles.list}>
            {items.map((d) => (
              <View key={d.id} style={styles.item} testID={`decision-${d.id}`}>
                <Text variant="title3" accessibilityRole="header">
                  {DECISIONS.what(d.content, d.title)}
                </Text>
                <Text variant="body">{d.reason}</Text>
                <Text variant="small" tone="secondary">
                  {DECISIONS.decided(formatDay(d.decided_at))}
                </Text>
                {d.appeal ? (
                  <Text variant="small" tone="secondary">
                    {DECISIONS.state[d.appeal.state]}
                  </Text>
                ) : d.can_appeal ? (
                  <Button
                    label={DECISIONS.ask}
                    accessibilityLabel={`${DECISIONS.ask}: ${DECISIONS.what(d.content, d.title)}`}
                    variant="secondary"
                    size="sm"
                    fullWidth={false}
                    onPress={() => setAsking(d)}
                    testID={`decision-ask-${d.id}`}
                  />
                ) : null}
              </View>
            ))}
          </View>
        </>
      )}
      <AppealSheet decision={asking} onClose={() => setAsking(null)} onSettled={reload} />
    </>
  );
}

/**
 * "Decisions about your content" (PT-10): complaints waiting for the member's answer
 * (`mvx_rights_notice`) above what our team decided (`mvx_moderation_appeals`). Each part has its own
 * switch and its own read, so one never hides the other.
 */
export function DecisionsScreen({
  decisions = true,
  rights = false,
}: {
  decisions?: boolean;
  rights?: boolean;
}) {
  const [open, setOpen] = useState(0);
  return (
    <PushedScreen title={DECISIONS.title}>
      {rights ? <RightsCases alone={!decisions} onOpen={setOpen} /> : null}
      {decisions ? <DecisionList quiet={rights && open > 0} /> : null}
    </PushedScreen>
  );
}

function AppealSheet({
  decision,
  onClose,
  onSettled,
}: {
  /** The decision asked about; null while the sheet is shut. */
  decision: MemberRemoval | null;
  onClose: () => void;
  /** Sent, or no longer possible: the list is read again. */
  onSettled: () => void;
}) {
  const offline = useOffline();
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  if (decision && decision.id !== shown) {
    // Another decision needs its own words.
    setShown(decision.id);
    setText('');
    setProblem(null);
  }

  const send = async () => {
    if (!decision || busy || !text.trim()) return;
    setBusy(true);
    setProblem(null);
    try {
      await decisionsApi.appeal(decision.id, text.trim());
      toast(DECISIONS.sent);
      onSettled();
      onClose();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : null;
      setProblem(appealProblemText(code));
      if (code === 'APPEAL_EXISTS' || code === 'APPEAL_NOT_POSSIBLE') onSettled();
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      visible={decision !== null}
      onClose={onClose}
      title={DECISIONS.askTitle}
      footer={
        <View style={styles.footer}>
          {problem ? (
            <Text variant="small" accessibilityLiveRegion="polite" style={styles.problem}>
              {problem}
            </Text>
          ) : null}
          <Button
            label={DECISIONS.send}
            loading={busy}
            loadingLabel={DECISIONS.sending}
            disabled={offline || text.trim() === ''}
            reason={offline ? DECISIONS.offline : undefined}
            onPress={() => void send()}
            testID="appeal-send"
          />
        </View>
      }
    >
      {decision ? (
        <View style={styles.body}>
          <Text variant="label">{DECISIONS.what(decision.content, decision.title)}</Text>
          <Text variant="small" tone="secondary">
            {DECISIONS.askNote}
          </Text>
          <TextField
            label={DECISIONS.reason}
            helper={DECISIONS.reasonHelper}
            value={text}
            onChangeText={setText}
            maxLength={APPEAL_REASON_MAX}
            showCounter
            counterStyle="of"
            multiline
          />
        </View>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  list: { borderTopWidth: size.hairline, borderTopColor: color.borderSubtle },
  // Ruled on the page ground, like the rest of Account.
  item: {
    gap: space[8],
    alignItems: 'flex-start',
    paddingVertical: space[16],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  body: { gap: space[12] },
  footer: { gap: space[8] },
  problem: { color: color.dangerText },
});
