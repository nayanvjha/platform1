import {
  CommunityLimitsSetting,
  QuestionDeclineReason,
  type ProPhotoQuestion,
} from '@tatva/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Checkbox, Radio } from '@/components/Choice';
import { FilterChip } from '@/components/Display';
import { EmptyState } from '@/components/EmptyState';
import { BottomSheet, useToast } from '@/components/Overlays';
import { PushedScreen } from '@/components/PushedScreen';
import { OverflowButton, OverflowMenu } from '@/components/safety/OverflowMenu';
import { useBlockReport } from '@/components/safety/useBlockReport';
import { Banner, ErrorState, Skeleton, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { useAuth } from '@/lib/auth';
import {
  answersPublic,
  communityFollowsApi,
  communityProblem,
  questionsOn,
} from '@/lib/community-follows';
import { useFeatures } from '@/lib/features';
import { OwnsOfflineNotice } from '@/lib/screen-offline';
import { color, space } from '@/theme';
import { MoreButton } from './HomeStoryCard';
import { HOMES, PRO_DECLINE_LABEL, problemWords } from './homes-copy';
import { AnswerBlock, momentWords, QuestionCard } from './QuestionParts';
import { usePrivateList } from './use-private-list';

const ANSWER_MAX = CommunityLimitsSetting.parse({}).answer_max_chars;
const waitingOnly = (cursor?: string) => communityFollowsApi.forPro('waiting', cursor);
const everything = (cursor?: string) => communityFollowsApi.forPro(null, cursor);

/**
 * PT-09 FR-7: questions about the professional's photos. They answer, or decline with a neutral
 * reason, before the time shown. The asker is a first name only. "Publish this answer" is offered
 * only while the public switch (legal gate) is on; otherwise every answer is private.
 */
export function ProQuestionsScreen() {
  const features = useFeatures();
  const on = questionsOn(features);
  return (
    <PushedScreen title={HOMES.proTitle} backLabel="Back" onBack={() => router.back()}>
      {on ? <Questions canPublish={answersPublic(features)} /> : <Off />}
    </PushedScreen>
  );
}

const Off = () => (
  <ErrorState variant="not-available" title={HOMES.proOff} message={HOMES.proOffBody} />
);

function Questions({ canPublish }: { canPublish: boolean }) {
  const { state } = useAuth();
  const me = state.kind === 'signed_in' ? state.me : null;
  const suspended = me !== null && (me.status === 'suspended' || me.suspension !== null);
  const offline = useOffline();
  const [all, setAll] = useState(false);
  const list = usePrivateList(all ? everything : waitingOnly);
  const safety = useBlockReport('H-34');
  const [answering, setAnswering] = useState<ProPhotoQuestion | null>(null);
  const [declining, setDeclining] = useState<ProPhotoQuestion | null>(null);
  const [menu, setMenu] = useState<ProPhotoQuestion | null>(null);
  const reload = () => void list.reload();

  if (list.gone) return <Off />;

  const person = (q: ProPhotoQuestion) => q.asker_first_name ?? HOMES.thisPerson;
  const act = (q: ProPhotoQuestion, kind: 'report' | 'block') =>
    safety.open({
      target:
        kind === 'report'
          ? { kind: 'photo_question', first: person(q), quote: q.question ?? '' }
          : { kind: 'user', first: person(q) },
      report: { target_type: 'photo_question', target_id: q.id },
      block: { question_id: q.id },
      onDone: reload,
    });

  return (
    <View style={styles.list}>
      {suspended ? <Banner tone="warning" title={HOMES.suspended} /> : null}
      {offline ? (
        <>
          <OwnsOfflineNotice />
          <Banner tone="neutral" icon="offline" title={HOMES.offlineList} />
        </>
      ) : null}
      <View
        style={styles.chips}
        accessibilityRole="radiogroup"
        accessibilityLabel={HOMES.proFilter}
      >
        <FilterChip
          single
          label={HOMES.filterWaiting}
          selected={!all}
          onPress={() => setAll(false)}
        />
        <FilterChip single label={HOMES.filterAll} selected={all} onPress={() => setAll(true)} />
      </View>
      {!list.loaded ? (
        list.failed ? (
          <ErrorState
            title={HOMES.questionsFailed}
            message={HOMES.failedBody}
            onRetry={offline ? undefined : reload}
          />
        ) : (
          <View accessibilityLabel={HOMES.loadingQuestions}>
            <Skeleton preset="row" />
          </View>
        )
      ) : list.pages.items.length === 0 ? (
        <EmptyState
          icon="messages"
          title={all ? HOMES.proEmptyAllTitle : HOMES.proEmptyTitle}
          body={HOMES.proEmptyBody}
        />
      ) : (
        list.pages.items.map((q) => (
          <QuestionCard
            key={q.id}
            photo={q.photo}
            who={HOMES.asked(q.asker_first_name)}
            status={q.status}
          >
            {q.question_held || q.question === null ? (
              <Text variant="small" tone="secondary">
                {HOMES.proQuestionHeld}
              </Text>
            ) : (
              <Text variant="body">{q.question}</Text>
            )}
            {q.status === 'waiting' ? (
              <Text variant="small" tone="secondary">
                {HOMES.answerBy(momentWords(q.expires_at))}
              </Text>
            ) : null}
            {q.status === 'expired' ? (
              <Text variant="small" tone="secondary">
                {HOMES.proExpired}
              </Text>
            ) : null}
            {q.status === 'declined' && q.decline_reason ? (
              <Text variant="small" tone="secondary">
                {HOMES.proDeclined(PRO_DECLINE_LABEL[q.decline_reason])}
              </Text>
            ) : null}
            {q.answer ? (
              <AnswerBlock who={HOMES.yourAnswer}>
                <Text variant="body">{q.answer}</Text>
                <Text variant="caption" tone="secondary">
                  {q.answer_held
                    ? HOMES.proAnswerHeld
                    : q.answer_public
                      ? HOMES.proAnswerPublic
                      : HOMES.proAnswerPrivate}
                </Text>
              </AnswerBlock>
            ) : null}
            <View style={styles.actions}>
              {q.status === 'waiting' && !q.question_held ? (
                <Button
                  label={HOMES.answer}
                  size="md"
                  fullWidth={false}
                  disabled={offline || suspended}
                  onPress={() => setAnswering(q)}
                />
              ) : null}
              {q.status === 'waiting' ? (
                <Button
                  label={HOMES.decline}
                  variant="secondary"
                  size="md"
                  fullWidth={false}
                  disabled={offline || suspended}
                  onPress={() => setDeclining(q)}
                />
              ) : null}
              {offline ? null : <OverflowButton label={HOMES.options} onPress={() => setMenu(q)} />}
            </View>
          </QuestionCard>
        ))
      )}
      <MoreButton pages={list.pages} disabled={offline} />
      <AnswerSheet
        key={`answer-${answering?.id ?? ''}`}
        question={answering}
        canPublish={canPublish}
        onClose={() => setAnswering(null)}
        onDone={reload}
      />
      <DeclineSheet
        key={`decline-${declining?.id ?? ''}`}
        question={declining}
        onClose={() => setDeclining(null)}
        onDone={reload}
      />
      <OverflowMenu
        visible={menu !== null}
        title={HOMES.options}
        onClose={() => setMenu(null)}
        items={
          menu
            ? [
                ...(menu.question
                  ? [
                      {
                        label: HOMES.reportQuestion,
                        icon: 'report' as const,
                        onPress: () => act(menu, 'report'),
                      },
                    ]
                  : []),
                {
                  label: HOMES.blockAsker,
                  icon: 'status-blocked' as const,
                  onPress: () => act(menu, 'block'),
                },
              ]
            : []
        }
      />
      {safety.sheet}
    </View>
  );
}

interface SheetProps {
  question: ProPhotoQuestion | null;
  onClose: () => void;
  onDone: () => void;
}

/** One write at a time, its refusal in words, and the list read again once it is settled. */
function useSettle({ onClose, onDone }: Pick<SheetProps, 'onClose' | 'onDone'>) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (write: () => Promise<unknown>, done: string) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await write();
      toast(done);
      onClose();
      onDone();
    } catch (e) {
      const p = communityProblem(e);
      setProblem(problemWords(p));
      // Answered elsewhere, expired or withdrawn: the list behind the sheet is out of date.
      if (p.kind === 'settled' || p.kind === 'gone') onDone();
    } finally {
      setBusy(false);
    }
  };
  return { busy, problem, setProblem, run };
}

const Problem = ({ text }: { text: string | null }) =>
  text ? (
    <Text variant="small" accessibilityLiveRegion="polite" style={styles.problem}>
      {text}
    </Text>
  ) : null;

function AnswerSheet({
  question,
  canPublish,
  onClose,
  onDone,
}: SheetProps & { canPublish: boolean }) {
  const offline = useOffline();
  const [text, setText] = useState('');
  const [publish, setPublish] = useState(false);
  const { busy, problem, setProblem, run } = useSettle({ onClose, onDone });
  return (
    <BottomSheet
      visible={question !== null}
      onClose={onClose}
      title={HOMES.answerSheet}
      footer={
        <View style={styles.footer}>
          <Problem text={problem} />
          <Button
            label={HOMES.sendAnswer}
            loading={busy}
            loadingLabel={HOMES.sending}
            disabled={offline || text.trim() === ''}
            reason={offline ? HOMES.offlineSend : undefined}
            onPress={() => {
              if (!question) return;
              // Never a wish to publish that the professional was not offered.
              void run(
                () => communityFollowsApi.answer(question.id, text.trim(), canPublish && publish),
                HOMES.answered,
              );
            }}
          />
        </View>
      }
    >
      <View style={styles.sheet}>
        <Text variant="body">{question?.question ?? ''}</Text>
        <TextField
          label={HOMES.yourAnswer}
          helper={HOMES.questionHelper}
          value={text}
          onChangeText={(v) => {
            setText(v);
            setProblem(null);
          }}
          maxLength={ANSWER_MAX}
          showCounter
          counterStyle="spaced"
          multiline
        />
        {canPublish ? (
          <Checkbox
            label={HOMES.publish}
            description={HOMES.publishHelper}
            checked={publish}
            onChange={setPublish}
          />
        ) : (
          <Text variant="small" tone="secondary">
            {HOMES.privateOnly}
          </Text>
        )}
      </View>
    </BottomSheet>
  );
}

function DeclineSheet({ question, onClose, onDone }: SheetProps) {
  const offline = useOffline();
  const [reason, setReason] = useState<QuestionDeclineReason | null>(null);
  const { busy, problem, setProblem, run } = useSettle({ onClose, onDone });
  return (
    <BottomSheet
      visible={question !== null}
      onClose={onClose}
      title={HOMES.declineSheet}
      footer={
        <View style={styles.footer}>
          <Problem text={problem} />
          <Button
            label={HOMES.decline}
            loading={busy}
            loadingLabel={HOMES.sending}
            disabled={offline}
            reason={offline ? HOMES.offlineSend : undefined}
            onPress={() => {
              if (!question) return;
              if (!reason) return setProblem(HOMES.chooseReason);
              void run(() => communityFollowsApi.decline(question.id, reason), HOMES.declineDone);
            }}
          />
        </View>
      }
    >
      <View style={styles.sheet}>
        <Text variant="small" tone="secondary">
          {HOMES.declineLead}
        </Text>
        <View accessibilityRole="radiogroup" accessibilityLabel={HOMES.declineSheet}>
          {QuestionDeclineReason.options.map((r) => (
            <Radio
              key={r}
              label={PRO_DECLINE_LABEL[r]}
              selected={reason === r}
              onSelect={() => {
                setReason(r);
                setProblem(null);
              }}
            />
          ))}
        </View>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  list: { gap: space[20] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[8] },
  footer: { gap: space[8] },
  sheet: { gap: space[16] },
  problem: { color: color.dangerText },
});
