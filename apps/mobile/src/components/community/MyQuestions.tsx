import { QUESTION_DECLINE_LABELS, type MyPhotoQuestion } from '@tatva/contracts';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { useBlockReport } from '@/components/safety/useBlockReport';
import { Banner, ErrorState, Skeleton, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { useAuth } from '@/lib/auth';
import { communityFollowsApi } from '@/lib/community-follows';
import { consultationOn } from '@/lib/consultation';
import { useFeatures } from '@/lib/features';
import { OwnsOfflineNotice } from '@/lib/screen-offline';
import { space } from '@/theme';
import { openConsultation } from './AskSheet';
import { SignInFirst } from './FollowingList';
import { MoreButton, storyHref } from './HomeStoryCard';
import { HOMES } from './homes-copy';
import { AnswerBlock, momentWords, QuestionCard } from './QuestionParts';
import { usePrivateList } from './use-private-list';

const load = (cursor?: string) => communityFollowsApi.mine(cursor);

/**
 * PT-09 FR-6, FR-7 My questions: what this member asked and where each stands. Only they and the
 * professional can read it. A declined or expired question offers a consultation when the server
 * says the professional still takes requests.
 */
export function MyQuestions() {
  const { state } = useAuth();
  if (state.kind !== 'signed_in')
    return (
      <SignInFirst
        title={HOMES.signInQuestionsTitle}
        body={HOMES.signInQuestionsBody}
        context={HOMES.signInAsk}
        returnTo="/community?segment=questions"
      />
    );
  return <Mine />;
}

function Mine() {
  const offline = useOffline();
  const consult = consultationOn(useFeatures());
  const list = usePrivateList(load);
  const safety = useBlockReport('H-34');
  if (!list.loaded)
    return list.failed ? (
      <ErrorState
        title={HOMES.questionsFailed}
        message={HOMES.failedBody}
        onRetry={offline ? undefined : () => void list.reload()}
      />
    ) : (
      <View accessibilityLabel={HOMES.loadingQuestions}>
        <Skeleton preset="row" />
      </View>
    );
  if (list.pages.items.length === 0)
    return (
      <EmptyState
        icon="messages"
        title={HOMES.questionsEmptyTitle}
        body={HOMES.questionsEmptyBody}
        action={
          <Button
            label={HOMES.seeHomes}
            variant="secondary"
            onPress={() => router.setParams({ segment: 'homes' })}
          />
        }
      />
    );
  const report = (q: MyPhotoQuestion) =>
    safety.open({
      target: { kind: 'photo_answer', first: q.professional.display_name, quote: q.answer ?? '' },
      report: { target_type: 'photo_answer', target_id: q.id },
      block: { professional_id: q.professional.id },
      onDone: () => void list.reload(),
    });
  return (
    <View style={styles.list} testID="my-questions">
      {offline ? (
        <>
          <OwnsOfflineNotice />
          <Banner tone="neutral" icon="offline" title={HOMES.offlineList} />
        </>
      ) : null}
      {list.pages.items.map((q) => (
        <QuestionCard
          key={q.id}
          photo={q.photo}
          who={HOMES.to(q.professional.display_name)}
          status={q.status}
        >
          <Text variant="body">{q.question}</Text>
          {q.question_held ? (
            <Text variant="small" tone="secondary">
              {HOMES.questionHeld}
            </Text>
          ) : null}
          {q.status === 'waiting' ? (
            <Text variant="small" tone="secondary">
              {HOMES.waitingUntil(momentWords(q.expires_at))}
            </Text>
          ) : null}
          {q.status === 'expired' ? (
            <Text variant="small" tone="secondary">
              {HOMES.expired}
            </Text>
          ) : null}
          {q.status === 'declined' ? (
            <Text variant="small" tone="secondary">
              {q.decline_reason
                ? HOMES.declinedBecause(QUESTION_DECLINE_LABELS[q.decline_reason])
                : HOMES.declinedPlain}
            </Text>
          ) : null}
          {q.answer_held ? (
            <Text variant="small" tone="secondary">
              {HOMES.answerHeld}
            </Text>
          ) : q.answer ? (
            <AnswerBlock who={HOMES.answerFrom(q.professional.display_name)}>
              <Text variant="body">{q.answer}</Text>
              {q.answer_public ? (
                <Text variant="caption" tone="secondary">
                  {HOMES.answerPublic}
                </Text>
              ) : null}
            </AnswerBlock>
          ) : null}
          <View style={styles.actions}>
            {q.offer_consultation && consult ? (
              <Button
                label={HOMES.consult}
                size="md"
                fullWidth={false}
                onPress={() => openConsultation(q.professional.slug)}
              />
            ) : null}
            {q.photo.image ? (
              <Button
                label={HOMES.openHome}
                variant="secondary"
                size="md"
                fullWidth={false}
                onPress={() =>
                  router.push(
                    storyHref({ project_id: q.photo.project_id, professional: q.professional }),
                  )
                }
              />
            ) : null}
            {q.answer && !q.answer_held ? (
              <Button
                label={HOMES.reportAnswer}
                variant="tertiary"
                size="md"
                fullWidth={false}
                disabled={offline}
                onPress={() => report(q)}
              />
            ) : null}
          </View>
        </QuestionCard>
      ))}
      <MoreButton pages={list.pages} disabled={offline} />
      {safety.sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: space[20] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});
