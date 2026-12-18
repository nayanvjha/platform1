import {
  DRAWING_ISSUE_PURPOSE_LABELS,
  DrawingIssuePurpose,
  type DrawingIssue,
} from '@tatva/contracts';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Radio } from '@/components/Choice';
import { BottomSheet } from '@/components/Overlays';
import { Banner } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { ApiError, NetworkError } from '@/lib/api';
import { PLAN_GATE_COPY, planGateRefusalOf } from '@tatva/contracts';
import { issueBody, planDrawingsApi, type IssuePaper } from '@/lib/plan-drawings';
import { space } from '@/theme';
import { PLAN_EDIT } from './copy';

const PAPERS: readonly IssuePaper[] = ['A3', 'A4'];
const NOTE_MAX = 200;

/** The words for a refused or failed issue: the server's own reason where it gives one. */
export function issueProblem(e: unknown): string {
  if (e instanceof NetworkError) return PLAN_EDIT.offlineTryAgain;
  // PS-05: the approval gate refused a construction issue; say what to fix, in the findings' words.
  const gate = e instanceof ApiError ? planGateRefusalOf(e.details) : null;
  if (gate)
    return [
      `${PLAN_GATE_COPY.title}. ${PLAN_GATE_COPY.intro(gate.version)}`,
      ...gate.blockers.slice(0, 5).map((b) => b.message),
      ...(gate.more > 0 ? [PLAN_GATE_COPY.more(gate.more)] : []),
      PLAN_GATE_COPY.next,
    ].join('\n');
  if (e instanceof ApiError && e.code === 'ISSUE_PURPOSE_NOT_ALLOWED')
    return PLAN_EDIT.issueConstruction;
  if (e instanceof ApiError && e.code === 'PROJECT_ARCHIVED') return PLAN_EDIT.issueArchived;
  return PLAN_EDIT.issueFailed;
}

/**
 * Design parity P2.13 (067): issue a drawing set from the phone, the web's `DrawingIssues` form
 * (purpose, paper, the same four schedules) plus its optional note. One
 * `POST /plans/:id/issues`, sent only when the person chooses Issue drawings; the server issues
 * the last saved version as the next revision and refuses anyone but the owner. "For construction"
 * stays the server's call (it needs a professional review), said in words when refused.
 */
export function IssueSheet({
  planId,
  version,
  onClose,
  onIssued,
}: {
  planId: string;
  version: number;
  onClose: () => void;
  onIssued: (issue: DrawingIssue) => void;
}) {
  const [purpose, setPurpose] = useState<DrawingIssuePurpose>('client_approval');
  const [paper, setPaper] = useState<IssuePaper>('A3');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const send = async () => {
    setBusy(true);
    setProblem(null);
    try {
      onIssued(await planDrawingsApi.issue(planId, issueBody(purpose, paper, note)));
    } catch (e) {
      setProblem(issueProblem(e));
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      visible
      onClose={busy ? () => undefined : onClose}
      dismissible={!busy}
      title={PLAN_EDIT.issueTitle}
      footer={
        <View style={styles.footer}>
          <Button
            label={PLAN_EDIT.issueAction}
            loading={busy}
            loadingLabel={PLAN_EDIT.issuing}
            onPress={() => void send()}
            testID="issue-send"
          />
          <Text variant="caption" tone="tertiary">
            {PLAN_EDIT.issueSavedOnAction}
          </Text>
        </View>
      }
    >
      <View style={styles.body} testID="issue-sheet">
        <Text variant="small" tone="secondary">
          {PLAN_EDIT.issueHint(version)}
        </Text>
        <Text variant="label" accessibilityRole="header">
          {PLAN_EDIT.purposeLabel}
        </Text>
        <View accessibilityRole="radiogroup">
          {DrawingIssuePurpose.options.map((p) => (
            <Radio
              key={p}
              label={DRAWING_ISSUE_PURPOSE_LABELS[p]}
              selected={purpose === p}
              onSelect={() => setPurpose(p)}
            />
          ))}
        </View>
        <Text variant="label" accessibilityRole="header">
          {PLAN_EDIT.paperLabel}
        </Text>
        <View accessibilityRole="radiogroup">
          {PAPERS.map((p) => (
            <Radio key={p} label={p} selected={paper === p} onSelect={() => setPaper(p)} />
          ))}
        </View>
        <TextField
          label={PLAN_EDIT.issueNoteLabel}
          optional
          value={note}
          onChangeText={setNote}
          maxLength={NOTE_MAX}
          testID="issue-note"
        />
        {problem ? <Banner tone="danger" title={problem} /> : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[12] },
  footer: { gap: space[8] },
});
