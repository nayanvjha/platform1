import {
  COUNTER_NOTICE_MAX,
  CounterNoticeSent,
  MemberRightsCaseList,
  type MemberRightsCase,
} from '@tatva/contracts';
import {
  counterNoticeProblemText,
  counterNoticeSettled,
  DECISIONS,
  RIGHTS_CASES,
} from '@tatva/core';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Checkbox } from '@/components/Choice';
import { EmptyState } from '@/components/EmptyState';
import { BottomSheet, useToast } from '@/components/Overlays';
import { ErrorState, Skeleton, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { api, ApiError } from '@/lib/api';
import { formatDay } from '@/lib/dates';
import { color, size, space } from '@/theme';

const rightsApi = {
  list: () => api.request('/me/rights-cases', { schema: MemberRightsCaseList }),
  answer: (id: string, text: string) =>
    api.request(`/me/removals/${encodeURIComponent(id)}/counter-notice`, {
      method: 'POST',
      body: { text, statement: true },
      schema: CounterNoticeSent,
    }),
};

/**
 * PT-10 (FR-6, `mvx_rights_notice`): open complaints about who owns something of the member's, and the
 * one answer each takes. Never who complained. `alone` when the page has no list of decisions under it:
 * an empty list then says so, and otherwise takes no room. The words await legal review
 * (`RIGHTS_CASES`, CQ-05, CQ-07).
 */
export function RightsCases({
  alone,
  onOpen,
}: {
  alone: boolean;
  /** How many are open, each time the list is read. */
  onOpen?: (count: number) => void;
}) {
  const [items, setItems] = useState<MemberRightsCase[] | null>(null);
  const [state, setState] = useState<'ok' | 'failed' | 'off'>('ok');
  const [attempt, setAttempt] = useState(0);
  const [answering, setAnswering] = useState<MemberRightsCase | null>(null);

  useEffect(() => {
    let live = true;
    rightsApi.list().then(
      (r) => {
        if (!live) return;
        setItems(r.data);
        onOpen?.(r.data.length);
        setState('ok');
      },
      (err: unknown) => {
        // Switched off since this page opened: the part is simply not there.
        if (live) setState(err instanceof ApiError && err.status === 404 ? 'off' : 'failed');
      },
    );
    return () => {
      live = false;
    };
  }, [attempt, onOpen]);
  const reload = () => setAttempt((a) => a + 1);

  const none = alone ? (
    <EmptyState icon="status-success" title={RIGHTS_CASES.empty} body={RIGHTS_CASES.emptyBody} />
  ) : null;
  if (state === 'off') return none;
  if (items === null)
    return state === 'failed' ? (
      <ErrorState title={RIGHTS_CASES.failed} message={DECISIONS.failedBody} onRetry={reload} />
    ) : (
      <View testID="rights-cases-loading">
        <Skeleton lines={3} />
      </View>
    );
  if (items.length === 0) return none;

  return (
    <View style={styles.section} testID="rights-cases">
      <Text variant="title2" accessibilityRole="header">
        {RIGHTS_CASES.heading}
      </Text>
      <Text variant="body" tone="secondary">
        {RIGHTS_CASES.intro}
      </Text>
      <View style={styles.list}>
        {items.map((c) => {
          const what = DECISIONS.what(c.content, c.title);
          return (
            <View key={c.id} style={styles.item} testID={`rights-case-${c.id}`}>
              <Text variant="title3" accessibilityRole="header">
                {what}
              </Text>
              {c.held ? <Text variant="body">{RIGHTS_CASES.held}</Text> : null}
              <Text variant="small" tone="secondary">
                {c.answered_at
                  ? RIGHTS_CASES.answered(formatDay(c.answered_at))
                  : RIGHTS_CASES.received(formatDay(c.received_at))}
              </Text>
              {c.answered_at ? null : (
                <Button
                  label={RIGHTS_CASES.answer}
                  accessibilityLabel={`${RIGHTS_CASES.answer}: ${what}`}
                  variant="secondary"
                  size="sm"
                  fullWidth={false}
                  onPress={() => setAnswering(c)}
                  testID={`rights-answer-${c.id}`}
                />
              )}
            </View>
          );
        })}
      </View>
      <AnswerSheet item={answering} onClose={() => setAnswering(null)} onSettled={reload} />
    </View>
  );
}

function AnswerSheet({
  item,
  onClose,
  onSettled,
}: {
  /** The case being answered; null while the sheet is shut. */
  item: MemberRightsCase | null;
  onClose: () => void;
  /** Sent, or no longer possible: the list is read again. */
  onSettled: () => void;
}) {
  const offline = useOffline();
  const toast = useToast();
  const [text, setText] = useState('');
  const [stated, setStated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  if (item && item.id !== shown) {
    // Another case needs its own words and its own statement.
    setShown(item.id);
    setText('');
    setStated(false);
    setProblem(null);
  }

  const send = async () => {
    if (!item || busy || !stated || !text.trim()) return;
    setBusy(true);
    setProblem(null);
    try {
      await rightsApi.answer(item.id, text.trim());
      toast(RIGHTS_CASES.sent);
      onSettled();
      onClose();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : null;
      setProblem(counterNoticeProblemText(code));
      if (counterNoticeSettled(code)) onSettled();
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      visible={item !== null}
      onClose={onClose}
      title={RIGHTS_CASES.sheetTitle}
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
            disabled={offline || text.trim() === '' || !stated}
            reason={
              offline
                ? DECISIONS.offline
                : text.trim() === ''
                  ? RIGHTS_CASES.needWords
                  : stated
                    ? undefined
                    : RIGHTS_CASES.needStatement
            }
            onPress={() => void send()}
            testID="rights-send"
          />
        </View>
      }
    >
      {item ? (
        <View style={styles.body}>
          <Text variant="label">{DECISIONS.what(item.content, item.title)}</Text>
          <Text variant="small" tone="secondary">
            {RIGHTS_CASES.note}
          </Text>
          <TextField
            label={RIGHTS_CASES.text}
            value={text}
            onChangeText={setText}
            maxLength={COUNTER_NOTICE_MAX}
            showCounter
            counterStyle="of"
            multiline
          />
          <Checkbox label={RIGHTS_CASES.statement} checked={stated} onChange={setStated} />
        </View>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  section: { gap: space[12], paddingBottom: space[24] },
  list: { borderTopWidth: size.hairline, borderTopColor: color.borderSubtle },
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
