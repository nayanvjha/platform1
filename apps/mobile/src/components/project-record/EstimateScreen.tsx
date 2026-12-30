import { wrongSideTitle, ESTIMATE, HEAD, HOME_SCREEN } from './copy';
import { WrongSide } from '@/components/WrongSide';
import {
  QUOTE_WORDS,
  type Estimate,
  type EstimateStaleness,
  type Project,
  type QuoteDocument,
} from '@tatva/contracts';
import { router, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppBar } from '@/components/AppBar';
import { ApiError } from '@/lib/api';
import { useSignedInName } from '@/lib/auth';
import { Button } from '@/components/Button';
import { Tabs } from '@/components/Display';
import { requestComposerText } from '@/components/messaging/Composer';
import { Dialog, useToast } from '@/components/Overlays';
import { OverflowMenu } from '@/components/safety/OverflowMenu';
import { Banner, ErrorState, Skeleton } from '@/components/States';
import {
  AgreedAmounts,
  QuoteDocumentView,
  ShoppingList,
} from '@/components/quotes/QuoteDocumentView';
import { QuoteShareActions } from '@/components/quotes/QuoteShareActions';
import { QW } from '@/components/quotes/quote-copy';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { useIsOffline } from '@/lib/connection';
import { featureOn, useFeatures } from '@/lib/features';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import {
  projectRecordApi,
  recordDay,
  RECORD_SCREEN,
  recordProblemOf,
  type RecordProblem,
} from '@/lib/project-record';
import { jobStartHead } from '@/lib/job-start-head';
import { quoteApi } from '@/lib/quotes';
import { useLocale } from '@/lib/i18n';
import { catalogued, t } from '@/lib/t';
import { color, size, space } from '@/theme';
import { readJobStartAhead } from '../quotes/job-start-ahead';
import { useRecordCopy } from './job-words-copy';
import { MilestoneTerms } from './MilestoneParts';
import { counterpartOf, nameInSentence } from './ProjectHomeScreen';
import {
  AcceptSheet,
  dayOf,
  ApprovalRecord,
  EstimateStamp,
  FixedLine,
  ProjectHead,
  versionPill,
  RoomGroups,
  TermsBox,
  totalsOf,
  TotalsBand,
  TotalsBox,
  TotalsRow,
} from './parts';
import { jobHref, quotesHref } from '@/lib/project-routes';
import { useJobProject } from '@/lib/project-words';

type Load =
  | { kind: 'loading' }
  | { kind: 'problem'; problem: RecordProblem }
  | { kind: 'ready'; project: Project; estimate: Estimate };

/** The newest version that replaced the one on screen, when a refresh or a refusal finds it. */
type Stale = { newest: number | null; agreed?: boolean } | null;

/** The quote page's own words that `QW` does not hold; `QUOTE_WORDS` has the same English. */
const WORDS = catalogued({
  tabShopping: 'quote.screen.tab_shopping',
  tabsLabel: 'quote.screen.tabs_label',
  chooseOption: 'quote.screen.choose_option',
  refused: {
    expired: 'quote.screen.refused_expired',
    already_accepted: 'quote.screen.refused_accepted',
    fee_option_required: 'quote.screen.refused_option',
    cancelled: 'quote.screen.refused_cancelled',
  },
  reasonBlocked: 'quote.screen.reason_blocked',
  compareOpen: 'quote.screen.compare_open',
  accept: 'quote.screen.accept_this',
  acceptTitle: 'quote.screen.accept_title',
  acceptOption: (title: string, total: string) => t('quote.screen.accept_option', { title, total }),
  declineReason: 'quote.screen.decline_reason',
  declineReasonHelp: 'quote.screen.decline_reason_help',
  revise: 'quote.screen.revise_this',
  loading: 'quote.screen.loading',
  seeOptions: 'quote.screen.see_options',
});

/** "Ask for changes" (PR-02, PR-03): the chat composer with the prefix filled in; declines nothing. */
export function askForChanges(conversationId: string) {
  requestComposerText(conversationId, ESTIMATE.askPrefill);
  router.push(`/messages/${conversationId}` as Href);
}

/**
 * PR-02 Estimate (sheet "PR-02"): lines grouped by room, each with quantity, unit, rate, amount and its
 * spec; subtotal, GST when set, Estimate total; the professional's payment terms; Accept and Ask for
 * changes in the bottom bar while the version waits on the homeowner. Accept opens one sheet with the
 * fixed line and carries the version and total seen (D-PR1-12); ESTIMATE_STALE turns the page into "A
 * newer estimate arrived" with the bar disabled. Decline sits in the overflow menu with a confirm and is
 * a record entry, not a cancellation. The professional reads the same page with no actions.
 */
export function EstimateScreen({ id, version }: { id: string; version: number }) {
  useLocale();
  const copy = useRecordCopy();
  const offline = useIsOffline();
  const toast = useToast();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [stale, setStale] = useState<Stale>(null);
  const [sheet, setSheet] = useState<null | 'accept' | 'decline'>(null);
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  // INT-05 (`quotation_studio`): the full quote document. Without it, or for a version it cannot
  // draw, the page is the estimate it always was.
  const features = useFeatures();
  const studio = featureOn(features, 'quotation_studio');
  const [doc, setDoc] = useState<QuoteDocument | null>(null);
  const [docFailed, setDocFailed] = useState(false);
  const [option, setOption] = useState<string | null>(null);
  const [tab, setTab] = useState<'quote' | 'shopping'>('quote');
  // The options sit below the items, so the button that waits for one leads to them.
  const [seek, setSeek] = useState(0);
  const page = useRef<ScrollView>(null);
  const inner = useRef<View>(null);
  const optionsAt = useRef<View>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (seek === 0 || !inner.current) return;
    optionsAt.current?.measureLayout(inner.current, (_x, y) =>
      page.current?.scrollTo({ y: Math.max(0, y - space[16]), animated: !reduced }),
    );
  }, [seek, reduced]);
  const [reason, setReason] = useState('');
  const homeId = useJobProject(
    id,
    studio && featureOn(features, 'mvx_quote_compare') && load.kind === 'ready',
  );
  useEffect(() => {
    if (!studio) return;
    let live = true;
    quoteApi.document(id, version).then(
      (d) => {
        if (!live) return;
        setDoc(d);
        setDocFailed(false);
      },
      () => live && setDocFailed(true),
    );
    return () => {
      live = false;
    };
  }, [studio, id, version, attempt]);
  // Scenario 2 W3.07: the plan staleness report (null until read, or when it cannot be read).
  const [planStale, setPlanStale] = useState<EstimateStaleness | null>(null);
  useEffect(() => {
    let live = true;
    projectRecordApi.staleness(id, version).then(
      (r) => {
        if (live) setPlanStale(r);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [id, version, attempt]);

  useEffect(() => {
    let live = true;
    Promise.all([
      projectRecordApi.get(id),
      projectRecordApi.estimate(id, version, RECORD_SCREEN.estimate),
    ]).then(
      ([project, estimate]) => {
        if (!live) return;
        setLoad({ kind: 'ready', project, estimate });
        // A refresh that finds a newer sent version shows the stale frame too.
        const cur = project.current_estimate;
        if (estimate.status === 'withdrawn' && cur && cur.version > version)
          setStale({
            newest: cur.version,
            agreed: project.accepted_estimate_version === cur.version,
          });
      },
      (err: unknown) => {
        if (live)
          setLoad((prev) =>
            prev.kind === 'ready' ? prev : { kind: 'problem', problem: recordProblemOf(err) },
          );
      },
    );
    return () => {
      live = false;
    };
  }, [id, version, attempt]);
  const reload = useCallback(() => setAttempt((a) => a + 1), []);
  // The viewer's own name, read before the early returns so the hook order never changes.
  const myName = useSignedInName();
  const back = () => (router.canGoBack() ? router.back() : router.replace(jobHref(id)));

  if (load.kind !== 'ready') {
    return (
      <SafeAreaView style={styles.safe}>
        <AppBar variant="back" title={copy.ESTIMATE.title} onBack={back} />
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
              title={copy.ESTIMATE.notFoundTitle}
              message={HOME_SCREEN.notFoundBody}
              action={
                <Button
                  label={HOME_SCREEN.goToMessages}
                  variant="secondary"
                  fullWidth={false}
                  onPress={() => router.replace('/messages')}
                />
              }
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

  const { project: p, estimate: e } = load;
  const name = counterpartOf(p);
  const first = nameInSentence(p);
  const homeowner = p.my_side === 'homeowner';
  const waiting =
    homeowner &&
    e.status === 'sent' &&
    !p.frozen &&
    (p.needs_me.includes('review_estimate') || p.needs_me.includes('review_change'));
  // The professional changes a quote by sending a new version, so its page leads to the builder.
  const revisable =
    !homeowner &&
    !p.frozen &&
    (p.status === 'proposed' || p.status === 'active') &&
    e.status !== 'draft' &&
    e.status !== 'superseded';
  const canAct = waiting && !stale && !accepted && !planStale?.stale;
  const quote = studio ? doc : null;
  const expired = quote?.expired === true && e.status === 'sent';
  const options = quote?.fee_options ?? [];
  const chosen = options.find((o) => o.fee_option_id === option) ?? null;
  // The words for a quote that cannot be accepted yet, shown beside the closed button.
  // A quote that could not be read may hold fee options, so it is not accepted unseen.
  const needsOption = !expired && options.length > 0 && !chosen;
  const hold = expired
    ? QW.expiredAsk(first)
    : studio && !quote
      ? docFailed
        ? QW.loadFailed
        : WORDS.loading
      : needsOption
        ? WORDS.chooseOption
        : null;

  const meta =
    e.status === 'accepted' && e.decided_at
      ? homeowner
        ? HEAD.versionAccepted(e.version, dayOf(e.decided_at))
        : HEAD.versionAcceptedPro(e.version, dayOf(e.decided_at))
      : HEAD.version(e.version, e.sent_at ? dayOf(e.sent_at) : null);

  const onStale = (err: RecordProblem) => {
    if (err.kind === 'stale' || (err.kind === 'state' && err.reason === 'nothing_waiting')) {
      setSheet(null);
      setStale({ newest: null });
      // Find the newest version so "See the changes" can open it.
      projectRecordApi.get(id).then(
        (next) => setStale({ newest: next.current_estimate?.version ?? null }),
        () => undefined,
      );
      return true;
    }
    return false;
  };

  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await projectRecordApi.accept(
        id,
        e.version,
        e.total_paise,
        RECORD_SCREEN.estimate,
        chosen?.fee_option_id,
      );
      // INT-06: a first acceptance opens the page that says what happens now.
      const opensStart = featureOn(features, 'mvx_job_start') && !p.accepted_estimate_version;
      if (opensStart) readJobStartAhead(id);
      setSheet(null);
      setAccepted(true);
      toast(copy.ESTIMATE.acceptedToast);
      setLoad({
        kind: 'ready',
        project: next,
        estimate: { ...e, status: 'accepted', decided_at: new Date().toISOString() },
      });
      reload();
      if (opensStart) {
        // With a fee option the agreed amount is a sum only the server states.
        if (quote && !chosen)
          jobStartHead.keep(id, {
            quoteNumber: quote.quote_number,
            version: e.version,
            total: quote.totals.total.display,
          });
        router.push(jobHref(id, ['started']));
      }
    } catch (err) {
      const problem = recordProblemOf(err);
      if (problem.kind === 'state' && problem.reason === 'professional_not_verified')
        setError(copy.ESTIMATE.notVerified(first));
      else if (problem.kind === 'state' && problem.reason === 'already_accepted') {
        setError(WORDS.refused.already_accepted);
        reload();
      } else if (problem.kind === 'state' && problem.reason === 'cancelled')
        setError(WORDS.refused.cancelled);
      else if (problem.kind === 'state' && problem.reason === 'stages_over_option')
        setError(QW.stagesOverAccept(chosen?.title ?? ''));
      else if (problem.kind === 'fee_option') setError(WORDS.refused.fee_option_required);
      else if (
        problem.kind === 'stale' &&
        err instanceof ApiError &&
        err.details.reason === 'expired'
      ) {
        setError(WORDS.refused.expired);
        reload();
      } else if (!onStale(problem))
        setError(problem.kind === 'offline' ? ESTIMATE.offline : ESTIMATE.failed);
    } finally {
      setBusy(false);
    }
  };

  const decline = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await projectRecordApi.decline(
        id,
        e.version,
        e.total_paise,
        quote ? reason.trim() : undefined,
      );
      setSheet(null);
      setLoad({ kind: 'ready', project: next, estimate: { ...e, status: 'declined' } });
      reload();
    } catch (err) {
      const problem = recordProblemOf(err);
      if (problem.kind === 'blocked_text') setError(WORDS.reasonBlocked);
      else if (!onStale(problem))
        setError(problem.kind === 'offline' ? ESTIMATE.offline : ESTIMATE.failed);
    } finally {
      setBusy(false);
    }
  };

  const seeNewest = () => {
    const v = stale?.newest;
    if (!v) return router.replace(jobHref(id));
    return router.replace(
      p.accepted_estimate_version ? jobHref(id, ['changes', v]) : jobHref(id, ['estimate', v]),
    );
  };

  let top: ReactNode = null;
  if (stale?.newest && stale.agreed) {
    const v = stale.newest;
    top = (
      <Banner
        tone="neutral"
        title={ESTIMATE.replacedTitle(v)}
        message={ESTIMATE.replacedBody}
        action={
          <Button
            label={ESTIMATE.replacedAction(v)}
            variant="secondary"
            size="sm"
            fullWidth={false}
            onPress={() => router.replace(jobHref(id, ['estimate', v]))}
          />
        }
      />
    );
  } else if (stale) {
    top = (
      <Banner
        tone="warning"
        title={copy.ESTIMATE.staleTitle}
        message={
          stale.newest ? ESTIMATE.staleBody(first, stale.newest) : ESTIMATE.staleBodyUnknown(first)
        }
        action={
          <Button
            label={ESTIMATE.seeChanges}
            variant="secondary"
            size="sm"
            fullWidth={false}
            onPress={seeNewest}
          />
        }
      />
    );
  } else if (accepted) {
    top = (
      <Banner
        tone="success"
        title={copy.ESTIMATE.acceptedTitle}
        message={ESTIMATE.acceptedBody(first)}
        onDismiss={() => setAccepted(false)}
      />
    );
  } else if (e.status === 'declined') {
    top = (
      <Banner
        tone="neutral"
        title={homeowner ? ESTIMATE.declinedTitle : HOME_SCREEN.needsSendDeclinedTitle(first)}
        message={homeowner ? ESTIMATE.declinedBody(first) : HOME_SCREEN.needsSendDeclinedBody}
      />
    );
  } else if (e.status === 'withdrawn' || e.status === 'superseded') {
    top = (
      <Banner
        tone="neutral"
        title={ESTIMATE.withdrawnTitle}
        action={
          <Button
            label={copy.ESTIMATE.seeNewest}
            variant="secondary"
            size="sm"
            fullWidth={false}
            onPress={() => router.replace(jobHref(id))}
          />
        }
      />
    );
  }

  // 075 D2: the stamp names the person who approved, which is always the homeowner. The homeowner
  // reads their own name rather than "you", because the block is a record of who agreed, not a
  // status line. `name` is the counterpart, so it is only the approver when a professional reads
  // it; a homeowner whose own name has not loaded falls back to the older "you" wording, never to
  // the counterpart's name.
  // 075 D2: prefer the approvals record, which names the person and the role as they were written
  // at the time. The inferred wording below is the fallback for a version decided before the record
  // was served, and for a homeowner whose own name has not loaded it says "you" rather than risk
  // naming the counterpart as the approver.
  const rec = e.approval ?? null;
  const approverName = rec ? rec.approver_name : homeowner ? myName : name;
  const stampBy = rec
    ? ESTIMATE.withRole(rec.approver_name, rec.approver_role)
    : homeowner
      ? myName
        ? ESTIMATE.stampBy(myName)
        : ESTIMATE.stampByYou
      : ESTIMATE.stampBy(name);
  const recordWho = rec
    ? ESTIMATE.withRole(rec.approver_name, rec.approver_role)
    : homeowner
      ? myName
        ? ESTIMATE.recordWho(myName)
        : ESTIMATE.byYou
      : ESTIMATE.recordWho(name);
  const scopeLabel = rec ? ESTIMATE.scopeOf(rec.scope) : ESTIMATE.scopeCommercial;
  const showBar = waiting && !accepted;
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
      <AppBar
        variant="back"
        title={
          <View>
            <Text
              variant="title3"
              accessibilityRole="header"
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
            >
              {copy.ESTIMATE.barTitle(e.version, scopeLabel)}
            </Text>
            <Text variant="caption" tone="secondary" numberOfLines={1}>
              {/* 075 V1: the subtitle is the home project ("Rao residence"), not the job title.
                  The professional's read carries no home project (DEV-04), so it falls back. */}
              {p.home_project_name ?? p.title}
            </Text>
          </View>
        }
        onBack={back}
        actions={
          canAct ? [{ icon: 'more', label: HOME_SCREEN.more, onPress: () => setMenu(true) }] : []
        }
      />
      <ScrollView ref={page} testID="estimate-scroll">
        <View ref={inner} collapsable={false} style={styles.scroll}>
          <ProjectHead
            title={p.title}
            seat={p.my_side}
            name={name}
            first={first}
            pill={accepted ? 'active' : versionPill(p, e.status)}
            meta={meta}
          />
          {top ? <View style={styles.block}>{top}</View> : null}
          {planStale?.stale ? (
            <View style={styles.block} testID="plan-stale">
              <Text variant="label">{copy.ESTIMATE.planChangedTitle}</Text>
              <Text variant="body">
                {homeowner ? ESTIMATE.planChangedBody(first) : ESTIMATE.planChangedPro}
              </Text>
              {[...planStale.changed, ...planStale.removed].map((c) => (
                <Text key={c.boq_line_id} variant="caption" tone="secondary">
                  {ESTIMATE.planLineChange(c.label, c.old_quantity, c.new_quantity, c.unit)}
                </Text>
              ))}
              {planStale.spec_changed.map((c) => (
                <Text key={`spec-${c.boq_line_id}`} variant="caption" tone="secondary">
                  {ESTIMATE.planCodeChange(c.label, c.old_code, c.new_code)}
                </Text>
              ))}
            </View>
          ) : null}
          {quote ? (
            <>
              <Tabs
                tabs={[
                  { key: 'quote', label: t('quote.name') },
                  { key: 'shopping', label: WORDS.tabShopping },
                ]}
                value={tab}
                onChange={setTab}
                label={WORDS.tabsLabel}
                testID="quote-tabs"
              />
              {tab === 'shopping' ? (
                <ShoppingList doc={quote} />
              ) : (
                <QuoteDocumentView
                  doc={quote}
                  name={homeowner ? first : ESTIMATE.byYou}
                  chosen={option}
                  onChoose={canAct && !expired ? setOption : undefined}
                  optionsAt={optionsAt}
                />
              )}
              {quote.status === 'draft' ? null : (
                <View style={styles.block}>
                  <QuoteShareActions
                    jobId={id}
                    version={quote.version}
                    quoteNumber={quote.quote_number}
                    business={quote.business?.business_name ?? ''}
                    validUntil={quote.valid_until}
                    homeowner={homeowner}
                  />
                </View>
              )}
              {revisable ? (
                <View style={styles.block}>
                  <Button
                    label={WORDS.revise}
                    variant="secondary"
                    onPress={() => router.push(jobHref(id, ['edit']))}
                  />
                </View>
              ) : null}
              {homeowner && homeId ? (
                <View style={styles.block}>
                  <Button
                    label={WORDS.compareOpen}
                    variant="secondary"
                    onPress={() => router.push(quotesHref(homeId, id))}
                    testID="quote-compare-open"
                  />
                </View>
              ) : null}
            </>
          ) : (
            <>
              <RoomGroups lines={e.lines} />
              <TotalsBand totals={totalsOf(e)} gst={e} by={homeowner ? first : ESTIMATE.byYou} />
              <TermsBox terms={e.payment_terms} by={homeowner ? name : undefined} />
              <MilestoneTerms milestones={e.milestones} />
            </>
          )}
          {e.status === 'accepted' && e.decided_at ? (
            // 075: the seal sits at the foot of the document it approves, then the record of the
            // approval, then the fixed no-money line. The approver is named for both sides, because
            // this block is read long afterwards as a record, not as a status for the person here.
            <>
              <EstimateStamp
                by={stampBy}
                day={recordDay(e.decided_at)}
                scope={scopeLabel}
                a11y={
                  approverName
                    ? ESTIMATE.stampA11y(approverName, recordDay(e.decided_at), scopeLabel)
                    : undefined
                }
              />
              <ApprovalRecord
                subject={copy.ESTIMATE.recordSubject(e.version, scopeLabel)}
                by={ESTIMATE.recordBy(recordWho, recordDay(e.decided_at))}
                state={ESTIMATE.recordAccepted}
              />
              <FixedLine professional={first} />
            </>
          ) : null}
        </View>
      </ScrollView>
      {showBar ? (
        <View style={styles.footer} testID="accept-bar">
          {offline ? (
            <Text variant="caption" tone="secondary">
              {HOME_SCREEN.offlineAccept}
            </Text>
          ) : null}
          {hold && canAct ? (
            <Text variant="small" tone="secondary" testID="accept-hold">
              {hold}
            </Text>
          ) : null}
          {needsOption && canAct ? (
            <Button
              label={WORDS.seeOptions}
              onPress={() => {
                setTab('quote');
                setSeek((n) => n + 1);
              }}
              testID="see-options"
            />
          ) : (
            <Button
              label={quote ? WORDS.accept : ESTIMATE.accept}
              disabled={!canAct || offline || hold !== null}
              onPress={() => {
                setError(null);
                setSheet('accept');
              }}
            />
          )}
          <Button
            label={ESTIMATE.askChanges}
            variant="secondary"
            disabled={!canAct}
            onPress={() => askForChanges(p.conversation_id)}
          />
        </View>
      ) : null}
      <AcceptSheet
        visible={sheet === 'accept'}
        title={quote ? WORDS.acceptTitle : ESTIMATE.acceptTitle}
        body={quote ? QUOTE_WORDS.acceptBody : ESTIMATE.acceptBody(e.version, name)}
        professional={name}
        confirm={quote ? WORDS.accept : ESTIMATE.accept}
        busy={busy}
        error={error}
        onConfirm={() => void accept()}
        onClose={() => setSheet(null)}
        approval={{
          subject: copy.ESTIMATE.approvalSubject(p.title),
          version: e.version,
          pins: p.design ? [ESTIMATE.approvalDesignPin(p.design.version)] : [],
        }}
      >
        {/* A quote's figures and GST are its document's; the plain band knows one GST rate only. */}
        {quote ? (
          <TotalsBox>
            <TotalsRow label={QW.total} value={quote.totals.total.display} total />
          </TotalsBox>
        ) : (
          <TotalsBand totals={totalsOf(e)} gst={e} by={first} />
        )}
        {chosen ? (
          <Text variant="label" testID="accept-option">
            {WORDS.acceptOption(chosen.title, chosen.total.display)}
          </Text>
        ) : null}
        {quote ? <AgreedAmounts doc={quote} optionId={option} /> : null}
      </AcceptSheet>
      <OverflowMenu
        visible={menu}
        title={HOME_SCREEN.more}
        onClose={() => setMenu(false)}
        items={[
          {
            label: ESTIMATE.declineMenu,
            destructive: true,
            onPress: () => {
              setError(null);
              setSheet('decline');
            },
          },
        ]}
      />
      <Dialog
        visible={sheet === 'decline'}
        title={ESTIMATE.declineTitle(e.version)}
        body={ESTIMATE.declineBody(first)}
        confirmLabel={ESTIMATE.declineConfirm}
        cancelLabel={ESTIMATE.declineKeep}
        submittingLabel={ESTIMATE.declining}
        destructive
        submitting={busy}
        error={error}
        onConfirm={() => void decline()}
        onCancel={() => setSheet(null)}
      >
        {quote ? (
          <TextField
            label={WORDS.declineReason}
            helper={WORDS.declineReasonHelp}
            value={reason}
            onChangeText={setReason}
            maxLength={300}
            multiline
            testID="decline-reason"
          />
        ) : null}
      </Dialog>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  pad: { padding: size.gutter },
  center: { flex: 1, justifyContent: 'center', padding: size.gutter },
  flex: { flex: 1, minWidth: 0 },
  scroll: { paddingHorizontal: size.gutter, paddingTop: space[8], paddingBottom: space[32] },
  block: { marginTop: space[12] },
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
