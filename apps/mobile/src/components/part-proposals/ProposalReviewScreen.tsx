import type { PartCheckReport, PartFinding } from '@tatva/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { PushedScreen } from '@/components/PushedScreen';
import { Banner, Skeleton, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import {
  QUESTION_FALLBACK,
  usePartProposalAccess,
  usePartProposalReview,
  whenText,
  type ReviewLoad,
} from '@/lib/part-proposals';
import { stepText } from '@/lib/plan-edit';
import { color, radius, size, space } from '@/theme';
import { PART_PROPOSAL as T } from './copy';

const ORDER = { error: 0, warning: 1, info: 2 } as const;
const WORD = { error: T.problem, warning: T.check, info: T.note } as const;

/** Findings as a word each (never colour alone), errors first, at most eight. */
export function findingRows(findings: readonly PartFinding[] | undefined) {
  return [...(findings ?? [])]
    .sort((a, b) => ORDER[a.severity] - ORDER[b.severity])
    .slice(0, 8)
    .map((f) => ({ id: f.id, word: WORD[f.severity], text: f.message }));
}

export function checkLine(report: PartCheckReport | undefined): string {
  if (!report || report.status === 'incomplete') return T.checkIncomplete;
  return report.status === 'pass' ? T.checkPass : T.checkFail;
}

function Done({ text, plan, children }: { text: string; plan?: string; children?: string }) {
  return (
    <PushedScreen
      title={T.title}
      footer={
        <View style={styles.footer}>
          {plan ? (
            <Button
              label={T.openPlan}
              onPress={() => router.replace(`/plans/${plan}`)}
              testID="proposal-open-plan"
            />
          ) : null}
          <Button
            label={T.done}
            variant={plan ? 'secondary' : 'primary'}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/ai'))}
            testID="proposal-done"
          />
        </View>
      }
    >
      <Banner tone="success" title={text} message={children} />
    </PushedScreen>
  );
}

function stateScreen(load: ReviewLoad, retry: () => void) {
  if (load.kind === 'loading')
    return (
      <PushedScreen title={T.title}>
        <View testID="proposal-loading" accessibilityLabel={T.loading}>
          <Skeleton lines={4} />
        </View>
      </PushedScreen>
    );
  if (load.kind === 'gone')
    return (
      <PushedScreen title={T.title}>
        <Banner tone="neutral" title={T.gone} />
      </PushedScreen>
    );
  if (load.kind === 'failed')
    return (
      <PushedScreen title={T.title}>
        <Banner
          tone="neutral"
          title={load.error === 'too_new' ? T.tooNew : T.errors[load.error]}
          action={
            load.error === 'too_new' ? undefined : (
              <Button
                label={T.retry}
                variant="tertiary"
                size="sm"
                fullWidth={false}
                onPress={retry}
                testID="proposal-retry"
              />
            )
          }
        />
      </PushedScreen>
    );
  if (load.kind === 'stale')
    return (
      <PushedScreen title={T.title}>
        <Banner
          tone="neutral"
          title={T.errors[load.error]}
          action={
            load.error === 'conflict' ? (
              <Button
                label={T.reviewAgain}
                variant="tertiary"
                size="sm"
                fullWidth={false}
                onPress={retry}
                testID="proposal-review-again"
              />
            ) : undefined
          }
        />
      </PushedScreen>
    );
  return null;
}

/**
 * AHS-P08.4 (D-AHS-13, C20): the review of one Tatva AI part proposal on the phone, from "Waiting
 * for you". The size before and after and the change lines are code (`showPartProposal`), run on a
 * copy of the plan; nothing is saved until "Accept change". Accept posts the stored proposal's
 * approve (the server saves one new version), Reject turns it down, "Ask for a different change"
 * asks Tatva AI again about the same piece. A viewer sees the proposal but no button; the server
 * refuses a viewer anyway. Offline, every button waits and says so; nothing changes.
 */
export function ProposalReviewScreen({
  planId,
  proposalId,
}: {
  planId: string;
  proposalId: string;
}) {
  const access = usePartProposalAccess();
  const offline = useOffline();
  const review = usePartProposalReview(planId, proposalId);
  const { load, act } = review;
  const [asking, setAsking] = useState(false);
  const [words, setWords] = useState('');

  if (!access.read) return null;
  const other = stateScreen(load, review.again);
  if (other) return other;
  if (load.kind !== 'ready') return null;

  if (act.kind === 'accepted')
    return (
      <Done text={T.accepted(act.version, load.plan.current_version)} plan={load.plan.id}>
        {T.acceptedNote}
      </Done>
    );
  if (act.kind === 'rejected')
    return (
      <PushedScreen
        title={T.title}
        footer={
          <Button
            label={T.done}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/ai'))}
            testID="proposal-done"
          />
        }
      >
        <Banner tone="neutral" title={T.rejected} />
      </PushedScreen>
    );

  const { shown, sizes, others, units } = load;
  const p = shown.result.proposal;
  const checks = shown.result.checks;
  const rows = findingRows(checks?.findings);
  const busy = act.kind === 'busy' ? act.what : null;
  const canDecide = access.decide && !load.viewOnly;
  const size3 = (s: NonNullable<typeof sizes.before>) =>
    T.sizeLine(
      stepText(s.width_mm, units),
      stepText(s.depth_mm, units),
      stepText(s.height_mm, units),
    );

  const footer = !canDecide ? undefined : asking ? (
    <View style={styles.footer}>
      <Button
        label={T.askSend}
        loading={busy === 'ask'}
        loadingLabel={T.asking}
        disabled={words.trim().length === 0 || offline}
        reason={offline ? T.offlineReason : undefined}
        onPress={() => void review.askDifferent(words)}
        testID="proposal-ask-send"
      />
      <Button
        label={T.askCancel}
        variant="tertiary"
        disabled={busy === 'ask'}
        onPress={() => {
          setAsking(false);
          review.clear();
        }}
        testID="proposal-ask-cancel"
      />
    </View>
  ) : (
    <View style={styles.footer}>
      <Button
        label={T.accept}
        loading={busy === 'accept'}
        loadingLabel={T.accepting}
        disabled={busy !== null || offline || act.kind === 'error'}
        reason={offline ? T.offlineReason : undefined}
        onPress={() => void review.accept()}
        testID="proposal-accept"
      />
      <View style={styles.pair}>
        <View style={styles.half}>
          <Button
            label={T.reject}
            variant="secondary"
            loading={busy === 'reject'}
            loadingLabel={T.rejecting}
            disabled={busy !== null || offline || act.kind === 'error'}
            onPress={() => void review.reject()}
            testID="proposal-reject"
          />
        </View>
        <View style={styles.half}>
          <Button
            label={T.askDifferent}
            variant="tertiary"
            disabled={busy !== null || offline || act.kind === 'error'}
            onPress={() => {
              review.clear();
              setAsking(true);
            }}
            testID="proposal-ask-different"
          />
        </View>
      </View>
    </View>
  );

  return (
    <PushedScreen title={T.title} footer={footer} footerEdge>
      <View style={styles.block}>
        <Text variant="caption" tone="secondary">
          {T.proposedBy}
        </Text>
        <Text variant="title3" accessibilityRole="header" testID="proposal-piece">
          {load.pieceLabel}
        </Text>
        <Text variant="body" tone="secondary" testID="proposal-summary">
          {shown.result.summary}
        </Text>
      </View>

      <Banner tone="neutral" title={T.nothingYet} />

      {sizes.before && sizes.after ? (
        <View style={styles.pairTop} testID="proposal-before-after">
          <View
            style={styles.tile}
            accessible
            accessibilityLabel={`${T.before}, ${size3(sizes.before)}`}
          >
            <Text variant="label">{T.before}</Text>
            <Text variant="caption" tone="secondary">
              {T.beforeLine(load.plan.current_version)}
            </Text>
            <Text variant="small" testID="proposal-before-size">
              {size3(sizes.before)}
            </Text>
          </View>
          <View
            style={styles.tile}
            accessible
            accessibilityLabel={`${T.after}, ${size3(sizes.after)}`}
          >
            <Text variant="label">{T.after}</Text>
            <Text variant="caption" tone="secondary">
              {T.afterLine}
            </Text>
            <Text variant="small" testID="proposal-after-size">
              {size3(sizes.after)}
            </Text>
          </View>
        </View>
      ) : null}

      <View style={styles.block}>
        <Text variant="label">{T.changes}</Text>
        {shown.lines.length ? (
          shown.lines.map((l, i) => (
            <Text key={`${i}-${l}`} variant="body" testID={`proposal-line-${i}`}>
              {l}
            </Text>
          ))
        ) : (
          <Text variant="body" tone="secondary" testID="proposal-no-change">
            {T.noChange}
          </Text>
        )}
      </View>

      <View style={styles.block} testID="proposal-else">
        <Text variant="label">{T.elseMoves}</Text>
        <Text variant="body" tone="secondary">
          {others.length ? T.elseSome(others.join(', ')) : T.elseNothing}
        </Text>
      </View>

      <View style={styles.block} testID="proposal-checks">
        <Text variant="label">{T.checks}</Text>
        <Text variant="body" tone="secondary">
          {checkLine(checks)}
        </Text>
        {rows.map((r) => (
          <Text key={r.id} variant="small" testID={`proposal-finding-${r.id}`}>
            {`${r.word}. ${r.text}`}
          </Text>
        ))}
        {shown.result.repairs ? (
          <Text variant="caption" tone="secondary">
            {T.repairs(shown.result.repairs)}
          </Text>
        ) : null}
      </View>

      <Text variant="caption" tone="tertiary">
        {`${T.previewOnWeb} ${T.expiresAt(whenText(p.expires_at))}`}
      </Text>

      {load.viewOnly ? <Banner tone="neutral" title={T.viewOnly} /> : null}
      {!load.viewOnly && !access.decide ? <Banner tone="neutral" title={T.decideOff} /> : null}

      {asking && canDecide ? (
        <View style={styles.block}>
          <TextField
            label={T.askLabel}
            placeholder={T.askPlaceholder}
            value={words}
            onChangeText={setWords}
            maxLength={600}
            multiline
            testID="proposal-ask-field"
          />
        </View>
      ) : null}

      {act.kind === 'question' ? (
        <Banner tone="neutral" title={T.question} message={act.text || QUESTION_FALLBACK} />
      ) : null}
      {act.kind === 'route' ? <Banner tone="neutral" title={T.route} /> : null}
      {act.kind === 'error' ? (
        <Banner
          tone="neutral"
          title={T.errors[act.error]}
          action={
            act.error === 'conflict' || act.error === 'expired' ? (
              <Button
                label={T.reviewAgain}
                variant="tertiary"
                size="sm"
                fullWidth={false}
                onPress={review.again}
                testID="proposal-review-again"
              />
            ) : (
              <Button
                label={T.retry}
                variant="tertiary"
                size="sm"
                fullWidth={false}
                onPress={review.clear}
                testID="proposal-retry"
              />
            )
          }
        />
      ) : null}
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  block: { gap: space[4] },
  footer: { gap: space[8] },
  pair: { flexDirection: 'row', gap: space[8] },
  half: { flex: 1 },
  pairTop: { flexDirection: 'row', gap: space[8] },
  tile: {
    flex: 1,
    gap: space[4],
    padding: space[12],
    borderRadius: radius.xs,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    backgroundColor: color.surfaceRaised,
  },
});
