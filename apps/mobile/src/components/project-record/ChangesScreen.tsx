import { wrongSideTitle, CHANGES as WORDS, ESTIMATE, HEAD, HOME_SCREEN } from './copy';
import { WrongSide } from '@/components/WrongSide';
import {
  quoteChanges,
  QUOTE_WORDS,
  type Estimate,
  type EstimateDiff,
  type EstimateLine,
  type Project,
  type QuoteDocument,
} from '@tatva/contracts';
import { router } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppBar } from '@/components/AppBar';
import { Button } from '@/components/Button';
import { useToast } from '@/components/Overlays';
import { Banner, ErrorState, Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import { useIsOffline } from '@/lib/connection';
import {
  inr,
  projectRecordApi,
  quantityText,
  RECORD_SCREEN,
  recordProblemOf,
  signedInr,
  specText,
  type RecordProblem,
} from '@/lib/project-record';
import { color, size, space } from '@/theme';
import { dateInWords } from './milestone-copy';
import { quoteApi } from '@/lib/quotes';
import { featureOn, useFeatures } from '@/lib/features';
import { useRecordCopy } from './job-words-copy';
import { askForChanges } from './EstimateScreen';
import { counterpartOf, nameInSentence } from './ProjectHomeScreen';
import {
  AcceptSheet,
  dayOf,
  LineRow,
  LinesCard,
  ProjectHead,
  projectPill,
  ReasonQuote,
  RoomHeading,
  TermsBox,
  TotalsBox,
  TotalsRow,
} from './parts';
import { jobHref } from '@/lib/project-routes';

type Load =
  | { kind: 'loading' }
  | { kind: 'problem'; problem: RecordProblem }
  | {
      kind: 'ready';
      project: Project;
      diff: EstimateDiff;
      to: Estimate;
      from: Estimate;
      /** INT-05: both versions as quote documents, while `quotation_studio` is on. */
      quotes: { from: QuoteDocument; to: QuoteDocument } | null;
    };

/** What changed on one line, as facts ("Quantity was 10 running ft"), never judged. */
export function changeCaption(before: EstimateLine, fields: readonly string[]): string | null {
  const parts: string[] = [];
  if (fields.includes('quantity') || fields.includes('unit'))
    parts.push(WORDS.was.quantity(quantityText(before)));
  if (fields.includes('rate_paise')) parts.push(WORDS.was.rate(inr(before.rate_paise)));
  if (fields.includes('label')) parts.push(WORDS.was.label(before.label));
  if (fields.includes('room') && before.room) parts.push(WORDS.was.room(before.room));
  if (fields.includes('kind')) parts.push(WORDS.was.kind);
  if (fields.includes('spec')) parts.push(WORDS.was.spec(specText(before.spec)));
  return parts.length > 0 ? parts.join('. ') : null;
}

const gstLine = (e: Estimate, by: string) =>
  e.gst_mode && e.gst_rate_percent !== null
    ? e.gst_mode === 'exclusive'
      ? ESTIMATE.gstAdded(String(e.gst_rate_percent), by)
      : ESTIMATE.gstIncluded(String(e.gst_rate_percent), by)
    : ESTIMATE.gstNotAdded;

/**
 * PR-03 Changes to accept (sheet "PR-03"): the professional's reason quoted, the totals (agreed and new,
 * the difference computed and signed), then Added, Changed (old struck beside the new, the field named)
 * and Removed, matched on each line's stable key by the server diff; payment terms and GST shown old and
 * new when they changed. Accept changes uses the same sheet and fixed line as the first accept.
 */
export function ChangesScreen({ id, version }: { id: string; version: number }) {
  const copy = useRecordCopy();
  const CHANGES = copy.CHANGES;
  const studio = featureOn(useFeatures(), 'quotation_studio');
  const offline = useIsOffline();
  const toast = useToast();
  const [read, setLoad] = useState<Load>({ kind: 'loading' });
  // Read before the switches arrived: the quote itself is still on its way.
  const load: Load = read.kind === 'ready' && studio && !read.quotes ? { kind: 'loading' } : read;
  const [attempt, setAttempt] = useState(0);
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  // INT-06: a quote with fee options is accepted on its own page, where one can be chosen.
  const [choose, setChoose] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      const [project, diff, to] = await Promise.all([
        projectRecordApi.get(id),
        projectRecordApi.diff(id, version),
        projectRecordApi.estimate(id, version, RECORD_SCREEN.changes),
      ]);
      const from = await projectRecordApi.estimate(id, diff.from_version, RECORD_SCREEN.changes);
      // Fee options, stages and per-line GST are only in the documents. If they cannot be read the
      // page says so: leaving them out would show an amount that is not the one to agree.
      const quotes = studio
        ? await Promise.all([
            quoteApi.document(id, diff.from_version),
            quoteApi.document(id, version),
          ]).then(([before, after]) => ({ from: before, to: after }))
        : null;
      return { project, diff, to, from, quotes };
    })().then(
      (r) => live && setLoad({ kind: 'ready', ...r }),
      (err: unknown) => {
        if (live)
          setLoad((prev) =>
            prev.kind === 'ready' && (!studio || prev.quotes)
              ? prev
              : { kind: 'problem', problem: recordProblemOf(err) },
          );
      },
    );
    return () => {
      live = false;
    };
  }, [id, version, attempt, studio]);
  const reload = useCallback(() => setAttempt((a) => a + 1), []);
  const back = () => (router.canGoBack() ? router.back() : router.replace(jobHref(id)));

  if (load.kind !== 'ready') {
    return (
      <SafeAreaView style={styles.safe}>
        <AppBar variant="back" title={CHANGES.title} onBack={back} />
        <View style={load.kind === 'loading' ? styles.pad : styles.center}>
          {load.kind === 'loading' ? (
            <Skeleton preset="lines" lines={8} />
          ) : load.problem.kind === 'wrong_side' ? (
            <WrongSide
              to={load.problem.to}
              title={wrongSideTitle(load.problem.to)}
              onSwitched={reload}
            />
          ) : load.problem.kind === 'not_found' ? (
            <ErrorState
              variant="not-available"
              title={ESTIMATE.notFoundTitle}
              message={HOME_SCREEN.notFoundBody}
            />
          ) : (
            <ErrorState
              title={copy.HOME_SCREEN.failedTitle}
              message={HOME_SCREEN.failedBody}
              onRetry={reload}
            />
          )}
        </View>
      </SafeAreaView>
    );
  }

  const { project: p, diff, to, from, quotes } = load;
  const name = counterpartOf(p);
  const first = nameInSentence(p);
  const homeowner = p.my_side === 'homeowner';
  const by = homeowner ? first : ESTIMATE.byYou;
  const waiting =
    homeowner &&
    to.status === 'sent' &&
    !p.frozen &&
    (p.needs_me.includes('review_change') || p.needs_me.includes('review_estimate'));
  const lineChanges = diff.added.length + diff.changed.length + diff.removed.length;
  const touched = new Set([
    ...diff.added.map((l) => l.line_key),
    ...diff.changed.map((c) => c.line_key),
  ]);
  const unchanged = to.lines.filter((l) => !touched.has(l.line_key)).length;
  const termsChanged = from.payment_terms.trim() !== to.payment_terms.trim();
  const agreedIsFrom = p.accepted_estimate_version === diff.from_version;
  const quoted = quotes ? quoteChanges(quotes.from, quotes.to, dateInWords) : [];
  // Compared as they read: a quote sets GST line by line, so its own two columns say nothing.
  const gstChanged = !quotes && gstLine(from, by) !== gstLine(to, by);
  /** The fee chosen when that version was accepted: part of what was agreed. */
  const feeOf = (q?: QuoteDocument) =>
    q?.fee_options.find((o) => o.fee_option_id === q.chosen_fee_option_id)?.total.paise ?? 0;
  // Still to be chosen from. Once one is, the total holds it.
  const options = quotes && !quotes.to.chosen_fee_option_id ? quotes.to.fee_options : [];
  const oldTotal =
    (agreedIsFrom ? p.accepted_total_paise : null) ?? diff.old_total_paise + feeOf(quotes?.from);
  const newTotal = diff.new_total_paise + feeOf(quotes?.to);
  const delta = newTotal - oldTotal;

  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      await projectRecordApi.accept(id, to.version, to.total_paise, RECORD_SCREEN.changes);
      setSheet(false);
      toast(CHANGES.acceptedToast);
      router.replace(jobHref(id));
    } catch (err) {
      const problem = recordProblemOf(err);
      if (problem.kind === 'stale' || problem.kind === 'state') {
        setSheet(false);
        setStale(true);
      } else if (problem.kind === 'fee_option') {
        setSheet(false);
        setChoose(true);
      } else setError(problem.kind === 'offline' ? ESTIMATE.offline : ESTIMATE.failed);
    } finally {
      setBusy(false);
    }
  };

  const section = (title: string, body: ReactNode, key: string) => (
    <View key={key} testID={`changes-${key}`}>
      <RoomHeading room={title} />
      {body}
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
      <AppBar variant="back" title={CHANGES.title} onBack={back} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <ProjectHead
          title={p.title}
          seat={p.my_side}
          name={name}
          first={first}
          pill={projectPill(p)}
          meta={HEAD.version(to.version, to.sent_at ? dayOf(to.sent_at) : null)}
        />
        {stale ? (
          <View style={styles.block}>
            <Banner
              tone="warning"
              title={ESTIMATE.staleTitle}
              message={ESTIMATE.staleBodyUnknown(first)}
              action={
                <Button
                  label={ESTIMATE.seeNewest}
                  variant="secondary"
                  size="sm"
                  fullWidth={false}
                  onPress={() => router.replace(jobHref(id))}
                />
              }
            />
          </View>
        ) : null}
        {choose ? (
          <View style={styles.block}>
            <Banner
              tone="warning"
              title={QUOTE_WORDS.refused.fee_option_required}
              action={
                <Button
                  label={QUOTE_WORDS.open}
                  variant="secondary"
                  size="sm"
                  fullWidth={false}
                  onPress={() => router.replace(jobHref(id, ['estimate', to.version]))}
                />
              }
            />
          </View>
        ) : null}
        {to.change_reason ? (
          <ReasonQuote label={CHANGES.reasonFrom(first)} reason={to.change_reason} />
        ) : null}
        <TotalsBox>
          {delta === 0 && lineChanges + quoted.length + options.length === 0 ? (
            <TotalsRow label={CHANGES.totalLabel} value={CHANGES.noChange(inr(newTotal))} total />
          ) : (
            <>
              <TotalsRow
                label={
                  agreedIsFrom
                    ? CHANGES.agreedVersion(diff.from_version)
                    : CHANGES.earlierVersion(diff.from_version)
                }
                value={inr(oldTotal)}
              />
              <TotalsRow label={CHANGES.newVersion(diff.to_version)} value={inr(newTotal)} total />
              {options.length === 0 ? (
                <TotalsRow label={CHANGES.difference} value={signedInr(delta)} />
              ) : (
                <>
                  <Text variant="small" tone="secondary" style={styles.plusFee}>
                    {QUOTE_WORDS.plusFee}
                  </Text>
                  {options.map((o) => (
                    <TotalsRow
                      key={o.fee_option_id}
                      label={QUOTE_WORDS.totalWith(o.title)}
                      value={inr(diff.new_total_paise + o.total.paise)}
                    />
                  ))}
                </>
              )}
            </>
          )}
        </TotalsBox>
        {diff.added.length > 0
          ? section(
              CHANGES.added(diff.added.length),
              <LinesCard>
                {diff.added.map((l, i) => (
                  <LineRow key={l.line_key} line={l} first={i === 0} />
                ))}
              </LinesCard>,
              'added',
            )
          : null}
        {diff.changed.length > 0
          ? section(
              CHANGES.changed(diff.changed.length),
              <LinesCard>
                {diff.changed.map((c, i) => (
                  <LineRow
                    key={c.line_key}
                    line={c.after}
                    first={i === 0}
                    oldAmount={
                      c.before.amount_paise !== c.after.amount_paise
                        ? c.before.amount_paise
                        : undefined
                    }
                    oldCaption={changeCaption(c.before, c.fields)}
                  />
                ))}
              </LinesCard>,
              'changed',
            )
          : null}
        {diff.removed.length > 0
          ? section(
              CHANGES.removed(diff.removed.length),
              <LinesCard>
                {diff.removed.map((l, i) => (
                  <LineRow key={l.line_key} line={l} first={i === 0} struck />
                ))}
              </LinesCard>,
              'removed',
            )
          : null}
        {lineChanges > 0 && unchanged > 0
          ? section(
              CHANGES.unchanged,
              <LinesCard>
                <View style={styles.unchanged}>
                  <Text variant="label">{CHANGES.unchangedLines(unchanged)}</Text>
                </View>
              </LinesCard>,
              'unchanged',
            )
          : null}
        {quoted.map((c) =>
          section(
            c.title,
            <LinesCard>
              <View style={styles.unchanged}>
                {(c.after.length ? c.after : [QUOTE_WORDS.none]).map((words, i) => (
                  <Text key={`${i}-${words}`} variant="body">
                    {words}
                  </Text>
                ))}
                <Text variant="caption" tone="secondary">
                  {`${QUOTE_WORDS.before}: ${c.before.join('; ') || QUOTE_WORDS.none}`}
                </Text>
              </View>
            </LinesCard>,
            c.title,
          ),
        )}
        {termsChanged
          ? section(
              CHANGES.termsChanged,
              <TermsBox terms={to.payment_terms} old={from.payment_terms} />,
              'terms',
            )
          : null}
        {gstChanged
          ? section(
              CHANGES.gstChanged,
              <TermsBox terms={gstLine(to, by)} old={gstLine(from, by)} />,
              'gst',
            )
          : null}
        {homeowner && !waiting && !stale ? (
          <Text variant="small" tone="secondary" style={styles.block}>
            {CHANGES.nothingWaiting}
          </Text>
        ) : null}
      </ScrollView>
      {waiting && !stale && !choose ? (
        <View style={styles.footer} testID="changes-bar">
          {options.length > 0 ? (
            // One option has to be chosen, which the quote's own page does.
            <Button
              label={QUOTE_WORDS.chooseToAccept}
              onPress={() => router.push(jobHref(id, ['estimate', to.version]))}
            />
          ) : (
            <Button
              label={CHANGES.accept}
              disabled={offline}
              reason={offline ? ESTIMATE.offline : undefined}
              onPress={() => {
                setError(null);
                setSheet(true);
              }}
            />
          )}
          {lineChanges + quoted.length > 0 ? (
            <Button
              label={ESTIMATE.askChanges}
              variant="secondary"
              onPress={() => askForChanges(p.conversation_id)}
            />
          ) : null}
        </View>
      ) : null}
      <AcceptSheet
        visible={sheet}
        title={CHANGES.acceptTitle(to.version)}
        body={
          p.accepted_estimate_version
            ? CHANGES.acceptBody(name, inr(to.total_paise), p.accepted_estimate_version)
            : CHANGES.acceptBodyFirst(name, inr(to.total_paise))
        }
        professional={name}
        confirm={CHANGES.accept}
        busy={busy}
        error={error}
        onConfirm={() => void accept()}
        onClose={() => setSheet(false)}
        approval={{
          subject: copy.ESTIMATE.approvalSubject(p.title),
          version: to.version,
          pins: p.design ? [ESTIMATE.approvalDesignPin(p.design.version)] : [],
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  pad: { padding: size.gutter },
  center: { flex: 1, justifyContent: 'center', padding: size.gutter },
  scroll: { paddingHorizontal: size.gutter, paddingTop: space[8], paddingBottom: space[32] },
  block: { marginTop: space[12] },
  unchanged: { paddingVertical: space[12], paddingHorizontal: space[16] },
  plusFee: { paddingHorizontal: space[16] },
  footer: {
    gap: space[8],
    paddingHorizontal: size.gutter,
    paddingTop: space[12],
    paddingBottom: space[16],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
    backgroundColor: color.bgPage,
  },
});
