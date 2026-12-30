import {
  formatInr,
  keepConfirmed,
  missingStages,
  overOptions,
  blankDraftLine,
  draftSaver,
  GST_STATE_CHOICES,
  lineTaxFrom,
  lineTaxValue,
  liveFigures,
  QUOTE_BUILDER_WORDS as B,
  QUOTE_WORDS as Q,
  saveRefusal,
  sendProblems,
  storeProblems,
  withMethod,
  type DraftFeeOption,
  type DraftSaveState,
  type PricedDraftLine,
  type QuoteDocument,
  type QuoteDraft,
  type QuoteDraftBody,
  type RateLibrary,
} from '@tatva/contracts';
import { uuidV4 } from '@tatva/core';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, findNodeHandle, Pressable, StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { useIsOffline } from '@/lib/connection';
import { jobHref } from '@/lib/project-routes';
import { projectRecordApi } from '@/lib/project-record';
import {
  quoteDraftStore,
  quoteKeeper,
  quoteReason,
  sameBase,
  type KeptQuote,
} from '@/lib/quote-draft-store';
import { proQuoteApi } from '@/lib/quotes';
import { color, space } from '@/theme';
import { Button } from '../Button';
import { BottomSheet, Dialog, useToast } from '../Overlays';
import { todayIst } from '../project-record/milestone-api';
import { dateInWords } from '../project-record/milestone-copy';
import { DateField } from '../project-record/MilestoneParts';
import { PushedScreen } from '../PushedScreen';
import { Select } from '../Select';
import { ErrorState, Skeleton } from '../states/StateKit';
import { Text } from '../Text';
import { TextField } from '../TextField';
import {
  DiscountFields,
  MethodSelect,
  NumberField,
  RupeesField,
  TaxSelect,
  unitsFor,
  UnitSelect,
} from './fields';
import { AmountRow } from './QuoteDocumentView';

const SAVE_AFTER_MS = 1_000;
const daysOn = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

type Open =
  | { kind: 'ready'; draft: QuoteDraft; kept: KeptQuote | null }
  | { kind: 'changed'; draft: QuoteDraft; kept: KeptQuote };

/**
 * INT-05 FR-3 to FR-5, FR-9 and FR-10 (switch `quotation_studio`): the professional builds, checks
 * and sends one job's quote. What is typed is kept on the phone until Tatva has it, and the page says
 * which of the two is true. Until then the figures come from the engine the server uses, on the phone.
 */
export function QuoteBuilderScreen({ id }: { id: string }) {
  const [open, setOpen] = useState<Open | 'failed' | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    void (async () => {
      const kept = await quoteDraftStore.read(id);
      try {
        const draft = await proQuoteApi.draft(id);
        if (!live) return;
        if (!kept || sameBase(kept, draft)) return setOpen({ kind: 'ready', draft, kept });
        setOpen({ kind: 'changed', draft, kept });
      } catch (e) {
        if (!live) return;
        // Without a connection the kept work opens; a refusal from Tatva is never covered by it.
        const refused = e instanceof ApiError;
        setOpen(kept && !refused ? { kind: 'ready', draft: kept.draft, kept } : 'failed');
      }
    })();
    return () => {
      live = false;
    };
  }, [id, tick]);
  const back = useCallback(
    () => (router.canGoBack() ? router.back() : router.replace('/pro/quotes')),
    [],
  );
  if (open === null)
    return (
      <PushedScreen title={B.title} onBack={back}>
        <Skeleton preset="lines" lines={8} />
      </PushedScreen>
    );
  if (open === 'failed')
    return (
      <PushedScreen title={B.title} onBack={back}>
        <ErrorState
          title={B.title}
          message={Q.loadFailed}
          onRetry={() => {
            setOpen(null);
            setTick((n) => n + 1);
          }}
        />
      </PushedScreen>
    );
  if (open.kind === 'changed')
    return (
      <PushedScreen title={B.title} onBack={back}>
        <View style={styles.section} testID="quote-two-copies">
          <Text variant="title3" accessibilityRole="header">
            This quote changed somewhere else
          </Text>
          <Text variant="body">
            This phone holds changes that Tatva does not have. Choose which copy to go on with. The
            other is not kept.
          </Text>
          <Button
            label="Use the copy on this phone"
            onPress={() => setOpen({ ...open, kind: 'ready' })}
          />
          <Button
            label="Use the copy on Tatva"
            variant="secondary"
            onPress={() => {
              quoteDraftStore.clear(id);
              setOpen({ kind: 'ready', draft: open.draft, kept: null });
            }}
          />
        </View>
      </PushedScreen>
    );
  return <Builder id={id} draft={open.draft} kept={open.kept} onBack={back} />;
}

const saveWords = (e: unknown): string | null => {
  // Tatva answered and said no. Anything else is the connection, or Tatva itself: it is tried again.
  return e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 429
    ? saveRefusal(e.code, e.details)
    : null;
};

function Builder({
  id,
  draft,
  kept,
  onBack,
}: {
  id: string;
  draft: QuoteDraft;
  kept: KeptQuote | null;
  onBack: () => void;
}) {
  const offline = useIsOffline();
  const toast = useToast();
  const [body, setBody] = useState<QuoteDraftBody>(() =>
    kept ? { ...kept.body, milestones: keepConfirmed(kept.body.milestones, draft) } : draft.body,
  );
  const [fees, setFees] = useState<DraftFeeOption[]>(kept?.fees ?? draft.fee_options);
  const [doc, setDoc] = useState<QuoteDocument | null>(draft.document);
  const [state, setState] = useState<DraftSaveState>(kept ? 'unsaved' : 'clean');
  const [onPhone, setOnPhone] = useState(true);
  const [reason, setReason] = useState('');
  useEffect(() => {
    void quoteReason.read(id, draft.version).then((was) => setReason((now) => now || was));
  }, [id, draft.version]);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  /** Raised by a press whose answer is at the top of the page. */
  const [top, setTop] = useState(0);
  // A screen reader follows to the list too, not only the eye.
  const issuesHead = useRef<View>(null);
  useEffect(() => {
    const node = top > 0 && issuesHead.current ? findNodeHandle(issuesHead.current) : null;
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  }, [top]);
  const [error, setError] = useState<string | null>(null);
  const [rates, setRates] = useState<RateLibrary | null>(null);
  /** The part open in the sheet: `line:<key>`, `fee:<n>`, `stage:<n>`, `details` or `add`. */
  const [part, setPart] = useState<string | null>(null);
  const [room, setRoom] = useState('');

  const [keeper] = useState(() => quoteKeeper(id, draft));
  useEffect(() => keeper.enter(), [keeper]);
  const saver = useMemo(
    () =>
      draftSaver({
        save: async (b, f) => {
          const stored = await proQuoteApi.saveDraft(id, b, f);
          void proQuoteApi.draft(id).then(
            (now) => keeper.reread(now),
            () => undefined,
          );
          return stored;
        },
        onState: (s, d, e) => {
          setState(s);
          if (d) setDoc(d);
          if (s === 'saved') {
            keeper.saved();
          }
          setError(s === 'failed' ? saveWords(e) : null);
        },
        later: (fn) => {
          const t = setTimeout(fn, SAVE_AFTER_MS);
          return () => clearTimeout(t);
        },
      }),
    [id, keeper],
  );
  const waiting = useRef(kept);
  useEffect(() => {
    // What was kept on the phone goes to Tatva as soon as the builder opens.
    if (waiting.current) {
      const { body: b, fees: f } = waiting.current;
      // Kept against the copy it now goes over, so a choice already made is not asked again.
      keeper.keep(b, f);
      saver.change(b, f);
    }
    waiting.current = null;
    return () => saver.stop();
  }, [keeper, saver]);
  useEffect(() => {
    if (!offline) void saver.flush();
  }, [offline, saver]);
  useEffect(() => {
    let live = true;
    proQuoteApi.rates().then(
      (r) => live && setRates(r),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);

  // Back from the business details: the send stops asking for them, and GST follows the GSTIN.
  const [ready, setReady] = useState(draft.business_ready);
  const [registered, setRegistered] = useState(draft.gst_registered);
  useFocusEffect(
    useCallback(() => {
      if (ready && registered) return;
      proQuoteApi.draft(id).then(
        (d) => {
          setReady(d.business_ready);
          setRegistered(d.gst_registered);
        },
        () => undefined,
      );
    }, [id, ready, registered]),
  );

  const change = (next: Partial<QuoteDraftBody>, nextFees = fees) => {
    const b = { ...body, ...next };
    setBody(b);
    setFees(nextFees);
    setOnPhone(keeper.keep(b, nextFees));
    saver.change(b, nextFees);
  };
  const setLine = (key: string, next: PricedDraftLine | null) =>
    change({
      lines: next
        ? body.lines.map((l) => (l.line_key === key ? next : l))
        : body.lines.filter((l) => l.line_key !== key),
    });
  const setFee = (n: number, next: DraftFeeOption | null) =>
    change({}, next ? fees.map((f, i) => (i === n ? next : f)) : fees.filter((_, i) => i !== n));
  // Both people confirmed these, so they stay in the quote as they are.
  const fixed = (m: QuoteDraftBody['milestones'][number] | undefined) =>
    !!m?.milestone_key && draft.confirmed_stages?.includes(m.milestone_key) === true;
  const setStage = (n: number, next: QuoteDraftBody['milestones'][number] | null) =>
    change({
      milestones: next
        ? body.milestones.map((m, i) => (i === n ? next : m))
        : body.milestones.filter((_, i) => i !== n),
    });
  const addLine = (l: Partial<PricedDraftLine>, inRoom: string) => {
    const line = { ...blankDraftLine(uuidV4(), inRoom.trim() || null), ...l };
    change({ lines: [...body.lines, line] });
    setPart(`line:${line.line_key}`);
  };

  const today = todayIst();
  const unsaved = state === 'unsaved' || state === 'saving' || state === 'failed';
  const problemsWith = (d: QuoteDocument | null) =>
    sendProblems({ ...draft, business_ready: ready }, body, fees, d, reason, today);
  const problems = problemsWith(doc);
  // What keeps the draft from being stored. The connection has no part in it.
  const missing = unsaved ? storeProblems(body, fees)[0] : undefined;
  const rooms = [...new Set(body.lines.map((l) => l.room))];
  // Worked out here while a change is on its way, by the engine Tatva stores it with; then Tatva's.
  // A new version opens with items and nothing stored yet, so its figures are worked out here too.
  const working = unsaved || (!doc && body.lines.length > 0);
  const live = useMemo(
    () => (working ? liveFigures(registered, body, fees, doc) : null),
    [working, registered, body, fees, doc],
  );
  const amounts = working
    ? live?.amounts
    : new Map(
        (doc?.rooms ?? []).flatMap((r) =>
          r.lines.map((l) => [l.line_id, l.amount.display] as const),
        ),
      );
  const taxRows = working ? live?.tax_rows : doc?.tax_rows;
  const total = working ? live?.total : doc?.totals.total;
  const close = () => setPart(null);
  // With no GSTIN a rate changes nothing. One already chosen stays in reach, to be taken off.
  const asksGst = (rate: number | null) => registered || !ready || (rate ?? 0) > 0;

  /** Checks, finishes the save the client's figures come from, then asks before anything is sent. */
  const ask = async () => {
    if (busy) return;
    setChecked(true);
    setError(null);
    if (problems.length > 0) return setTop((n) => n + 1);
    // A revision nobody has changed yet is not on Tatva: it is stored first, so its figures exist.
    if (!saver.document() && !doc) saver.change(body, fees);
    setBusy(true);
    const stored = await saver.flush();
    setBusy(false);
    if (stored && problemsWith(saver.document() ?? doc).length === 0) setConfirming(true);
    else setTop((n) => n + 1);
  };
  const send = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (!(await saver.flush())) return setTop((n) => n + 1);
      const sent = await projectRecordApi.send(id, draft.needs_reason ? reason.trim() : undefined);
      quoteDraftStore.clear(id);
      quoteReason.clear(id, draft.version);
      toast(B.sent(null));
      router.replace(jobHref(id, ['estimate', sent.version]));
    } catch (e) {
      const why = e instanceof ApiError ? e.details.reason : undefined;
      const gone = e instanceof ApiError ? missingStages(e.details) : [];
      setError(
        gone.length > 0
          ? B.stageMissing(gone)
          : why === 'business_details' || why === 'business_details_changed'
            ? 'Your business details changed. Open them, save, and try again.'
            : why === 'stages_over_option'
              ? Q.stagesOverSend(e instanceof ApiError ? overOptions(e.details) : [])
              : why === 'professional_not_verified'
                ? 'Tatva is still checking your profile. You can send once it is verified.'
                : e instanceof ApiError && e.code === 'BLOCKED_TEXT'
                  ? 'Remove phone numbers and links from what you wrote.'
                  : e instanceof ApiError && e.code === 'RATE_LIMITED'
                    ? 'You have sent many quotes this hour. Try again later.'
                    : 'The quote was not sent. Try again.',
      );
      setTop((n) => n + 1);
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };
  const goTo = (at: string) => {
    if (at === 'business') router.push('/pro/quotes/details');
    else setPart(at === 'lines' ? 'add' : at);
  };

  const line = part?.startsWith('line:')
    ? body.lines.find((l) => l.line_key === part.slice(5))
    : undefined;
  const feeAt = part?.startsWith('fee:') ? Number(part.slice(4)) : -1;
  const stageAt = part?.startsWith('stage:') ? Number(part.slice(6)) : -1;
  const fee = fees[feeAt];
  const stage = body.milestones[stageAt];
  // The page's total is behind the sheet: this one follows each edit while it is being made.
  const done = (
    <>
      {total && (part === 'details' || line) ? (
        <View testID="sheet-total">
          <AmountRow label={Q.total} value={total.display} strong />
        </View>
      ) : null}
      <Button label="Done" onPress={close} />
    </>
  );
  const sheetTitle =
    part === 'add'
      ? B.addLine
      : part === 'details'
        ? 'GST, discount and dates'
        : line
          ? 'Item'
          : fee
            ? Q.options
            : stage
              ? 'Milestone'
              : null;

  /** A refused save: the line under the bar says why and stays in view, so the page does not repeat it. */
  const refused = state === 'failed' ? error : null;
  return (
    <PushedScreen
      title={B.title}
      subtitle={`${draft.client_name}, ${draft.job_title}`}
      onBack={onBack}
      topOn={top}
      banner={
        <View style={styles.state} accessibilityLiveRegion="polite" testID="save-state">
          <Text variant="small" tone={refused && !missing ? 'danger' : 'secondary'}>
            {missing
              ? B.notSavedMissing(missing.text)
              : refused
                ? B.notSavedMissing(refused)
                : state === 'saving' && !offline
                  ? B.saving
                  : unsaved
                    ? onPhone
                      ? `${B.notSaved}. ${B.notSavedHelp}`
                      : `${B.notSaved}. This phone could not keep a copy, so do not close this page.`
                    : state === 'saved'
                      ? B.saved
                      : Q.number(null, draft.version)}
          </Text>
        </View>
      }
      footer={
        <Button
          label={B.send}
          loading={busy}
          disabled={offline}
          reason={offline ? 'You are offline. Your changes are kept.' : undefined}
          onPress={() => void ask()}
        />
      }
    >
      {ready ? null : (
        <View style={styles.section}>
          <Text variant="body">{B.detailsNeeded}</Text>
          <Button
            label={B.details}
            variant="secondary"
            onPress={() => router.push('/pro/quotes/details')}
          />
        </View>
      )}
      {checked && problems.length > 0 ? (
        <View style={styles.section} accessibilityLiveRegion="polite" testID="quote-issues">
          <View
            ref={issuesHead}
            accessible
            accessibilityRole="header"
            accessibilityLabel={B.sendCheck}
          >
            <Text variant="title3">{B.sendCheck}</Text>
          </View>
          {problems.map((p) => (
            <View key={`${p.at}-${p.text}`} style={styles.issue}>
              <Text variant="body">{p.text}</Text>
              {p.at === 'reason' ? null : (
                <Button
                  label={B.goTo}
                  accessibilityLabel={`${B.goTo}: ${p.text}`}
                  variant="tertiary"
                  fullWidth={false}
                  onPress={() => goTo(p.at)}
                />
              )}
            </View>
          ))}
        </View>
      ) : null}
      {error && !(refused && !missing) ? (
        <Text variant="body" tone="danger" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      {draft.needs_reason ? (
        <View style={styles.section}>
          <TextField
            label={B.reason}
            value={reason}
            maxLength={280}
            onChangeText={(t) => {
              setReason(t);
              quoteReason.write(id, draft.version, t);
            }}
            error={checked && !reason.trim() ? B.reasonNeeded : null}
          />
        </View>
      ) : null}

      <View style={styles.section}>
        <Text variant="title3" accessibilityRole="header">
          {B.rooms}
        </Text>
        {rooms.map((r) => (
          <View key={r ?? ''} style={styles.group}>
            <Text variant="label" accessibilityRole="header">
              {r ?? Q.noRoom}
            </Text>
            {body.lines
              .filter((l) => l.room === r)
              .map((l) => (
                <Row
                  key={l.line_key}
                  title={l.label.trim() || 'Item with no name'}
                  value={amounts?.get(l.line_key!) ?? ''}
                  onPress={() => setPart(`line:${l.line_key}`)}
                />
              ))}
          </View>
        ))}
        <Button label={B.addLine} variant="secondary" onPress={() => setPart('add')} />
      </View>

      <View style={styles.section}>
        <Text variant="title3" accessibilityRole="header">
          {Q.options}
        </Text>
        {fees.map((f, i) => (
          <Row
            key={i}
            title={f.title.trim() || `Option ${i + 1}`}
            value={(working ? live?.fees[i] : doc?.fee_options[i]?.total)?.display ?? ''}
            onPress={() => setPart(`fee:${i}`)}
          />
        ))}
        {fees.length < 3 ? (
          <Button
            label={B.addFee}
            variant="secondary"
            onPress={() => {
              change({}, [
                ...fees,
                {
                  title: '',
                  basis: { method: 'fixed', amount_paise: 0 },
                  tax: { treatment: 'taxable', rate_percent: null },
                  scope: '',
                  deliverables: '',
                  exclusions: '',
                },
              ]);
              setPart(`fee:${fees.length}`);
            }}
          />
        ) : (
          <Text variant="small" tone="secondary">
            {B.feeMax}
          </Text>
        )}
      </View>

      <View style={styles.section}>
        <Text variant="title3" accessibilityRole="header">
          {Q.milestones}
        </Text>
        <Text variant="small" tone="secondary">
          {Q.milestonesNote}
        </Text>
        {body.milestones.map((m, i) => (
          <Row
            key={m.milestone_key ?? i}
            title={m.title.trim() || `Milestone ${i + 1}`}
            value={[
              m.amount.basis === 'percent' ? `${m.amount.percent}%` : '',
              m.planned_date ? dateInWords(m.planned_date) : '',
              fixed(m) ? B.stageConfirmedShort : '',
            ]
              .filter(Boolean)
              .join(', ')}
            onPress={() => setPart(`stage:${i}`)}
          />
        ))}
        <Button
          label={B.addStage}
          variant="secondary"
          onPress={() => {
            change({
              milestones: [
                ...body.milestones,
                // The date is the professional's to choose: it is never filled in for them.
                { title: '', planned_date: '', amount: { basis: 'percent', percent: 0 } },
              ],
            });
            setPart(`stage:${body.milestones.length}`);
          }}
        />
      </View>

      <View style={styles.section}>
        <Row
          title="GST, discount and dates"
          value={body.valid_until ? Q.validUntil(dateInWords(body.valid_until)) : ''}
          onPress={() => setPart('details')}
        />
        {total ? (
          <>
            {taxRows?.map((r) => (
              <AmountRow
                key={r.rate_percent}
                label={Q.taxRow(r.rate_percent, r.taxable.display)}
                value={r.tax.display}
              />
            ))}
            <AmountRow label={Q.total} value={total.display} strong />
            {fees.length > 0 ? (
              <Text variant="small" tone="secondary">
                {Q.plusFee}
              </Text>
            ) : null}
          </>
        ) : (
          <Text variant="small" tone="secondary">
            The total shows once your changes are saved.
          </Text>
        )}
        <Text variant="small" tone="secondary">
          {Q.record}
        </Text>
      </View>

      <Dialog
        visible={confirming}
        title={B.sendTitle(draft.client_name)}
        body={B.sendBody(
          draft.client_name,
          draft.version,
          doc?.totals.total.display ?? '',
          (doc?.fee_options ?? []).map((f) => `${f.title} ${f.total.display}`),
        )}
        confirmLabel={B.send}
        cancelLabel={B.keepEditing}
        submittingLabel="Sending"
        submitting={busy}
        onConfirm={() => void send()}
        onCancel={() => setConfirming(false)}
      />

      {/* One sheet for every part: two could not change places on iOS while one is closing. */}
      <BottomSheet
        visible={sheetTitle !== null}
        onClose={close}
        title={sheetTitle ?? ''}
        footer={part === 'add' ? undefined : done}
      >
        {part === 'add' ? (
          <View style={styles.sheet}>
            <TextField
              label="Room"
              optional
              helper="Leave empty for the whole home."
              value={room}
              maxLength={60}
              onChangeText={setRoom}
            />
            <Button label={B.addLine} onPress={() => addLine({}, room)} />
            {(rates?.project_types ?? [])
              .filter((t) => !t.archived)
              .flatMap((t) => t.rooms.filter((r) => !r.archived))
              .map((r) => {
                const items = r.items.filter((i) => !i.archived);
                return items.length === 0 ? null : (
                  <View key={r.id} style={styles.group}>
                    <Text variant="label" accessibilityRole="header">
                      {r.name}
                    </Text>
                    {items.map((i) => (
                      <Row
                        key={i.id}
                        title={i.name}
                        value={i.rate.display}
                        onPress={() =>
                          addLine(
                            {
                              label: i.name,
                              description: i.description || null,
                              unit: i.unit,
                              rate_paise: i.rate_paise,
                              pricing_method: i.pricing_method,
                              quantity: i.pricing_method === 'unit' ? 1 : null,
                              tax_treatment: i.tax_treatment,
                              tax_rate_percent: i.tax_rate_percent,
                            },
                            room || r.name,
                          )
                        }
                      />
                    ))}
                  </View>
                );
              })}
          </View>
        ) : null}
        {line ? (
          <View style={styles.sheet} key={line.line_key}>
            <TextField
              label="Item"
              value={line.label}
              maxLength={120}
              onChangeText={(label) => setLine(line.line_key!, { ...line, label })}
              testID="line-name"
            />
            <MethodSelect
              value={line.pricing_method}
              onChange={(m) => setLine(line.line_key!, withMethod(line, m))}
            />
            {line.pricing_method === 'unit' ? (
              <NumberField
                label="Quantity"
                value={line.quantity}
                max={1_000_000}
                onChange={(quantity) => setLine(line.line_key!, { ...line, quantity })}
              />
            ) : null}
            {line.pricing_method === 'area'
              ? (['length', 'width'] as const).map((k) => (
                  <NumberField
                    key={k}
                    label={k === 'length' ? 'Length' : 'Width'}
                    value={line[k]}
                    max={100_000}
                    onChange={(n) => setLine(line.line_key!, { ...line, [k]: n })}
                  />
                ))
              : null}
            {unitsFor(line.pricing_method).length > 1 ? (
              <UnitSelect
                method={line.pricing_method}
                value={line.unit}
                onChange={(unit) => setLine(line.line_key!, { ...line, unit })}
              />
            ) : null}
            <RupeesField
              label={line.pricing_method === 'lump_sum' ? 'Amount in rupees' : 'Rate in rupees'}
              paise={line.rate_paise}
              onChange={(rate_paise) => setLine(line.line_key!, { ...line, rate_paise })}
              testID="line-rate"
            />
            {asksGst(line.tax_rate_percent) ? (
              <TaxSelect
                value={lineTaxValue(line)}
                onChange={(v) => setLine(line.line_key!, { ...line, ...lineTaxFrom(v) })}
              />
            ) : null}
            <DiscountFields
              label={Q.discount}
              value={line.discount}
              onChange={(discount) => setLine(line.line_key!, { ...line, discount })}
            />
            <Button
              label={B.removeLine(line.label.trim() || 'this item')}
              variant="tertiary"
              onPress={() => {
                close();
                setLine(line.line_key!, null);
              }}
            />
          </View>
        ) : null}
        {fee ? (
          <View style={styles.sheet} key={feeAt}>
            <TextField
              label="Name"
              value={fee.title}
              maxLength={80}
              onChangeText={(title) => setFee(feeAt, { ...fee, title })}
            />
            <FeeFields value={fee.basis} onChange={(basis) => setFee(feeAt, { ...fee, basis })} />
            {asksGst(fee.tax.rate_percent) ? (
              <TaxSelect
                value={lineTaxValue({
                  tax_treatment: fee.tax.treatment,
                  tax_rate_percent: fee.tax.rate_percent,
                })}
                onChange={(v) => {
                  const t = lineTaxFrom(v);
                  setFee(feeAt, {
                    ...fee,
                    tax: { treatment: t.tax_treatment, rate_percent: t.tax_rate_percent },
                  });
                }}
              />
            ) : null}
            {(
              [
                ['scope', Q.scope],
                ['deliverables', Q.deliverables],
                ['exclusions', Q.exclusions],
              ] as const
            ).map(([k, label]) => (
              <TextField
                key={k}
                label={label}
                optional
                multiline
                maxLength={2000}
                value={fee[k]}
                onChangeText={(t) => setFee(feeAt, { ...fee, [k]: t })}
              />
            ))}
            <Button
              label={B.removeLine(fee.title.trim() || `option ${feeAt + 1}`)}
              variant="tertiary"
              onPress={() => {
                close();
                setFee(feeAt, null);
              }}
            />
          </View>
        ) : null}
        {stage && fixed(stage) ? (
          <View style={styles.sheet} testID="stage-confirmed">
            <Text variant="label">{stage.title}</Text>
            {stage.amount.basis === 'fixed' ? (
              <Text variant="body">{formatInr(stage.amount.amount_paise)}</Text>
            ) : null}
            <Text variant="small" tone="secondary">
              {B.stageConfirmed}
            </Text>
          </View>
        ) : stage ? (
          <View style={styles.sheet} key={stageAt}>
            <TextField
              label="Name"
              value={stage.title}
              maxLength={120}
              onChangeText={(title) => setStage(stageAt, { ...stage, title })}
            />
            {stage.amount.basis === 'percent' ? (
              <NumberField
                label={B.stageShare}
                value={stage.amount.percent}
                max={100}
                onChange={(percent) =>
                  setStage(stageAt, { ...stage, amount: { basis: 'percent', percent } })
                }
              />
            ) : (
              <RupeesField
                label="Amount in rupees"
                paise={stage.amount.amount_paise}
                onChange={(amount_paise) =>
                  setStage(stageAt, { ...stage, amount: { basis: 'fixed', amount_paise } })
                }
              />
            )}
            <DateField
              label="Planned date"
              initial={stage.planned_date || null}
              onChange={(iso) => setStage(stageAt, { ...stage, planned_date: iso ?? '' })}
              testID="stage-date"
            />
            <Button
              label={B.removeLine(stage.title.trim() || `milestone ${stageAt + 1}`)}
              variant="tertiary"
              onPress={() => {
                close();
                setStage(stageAt, null);
              }}
            />
          </View>
        ) : null}
        {part === 'details' ? (
          <View style={styles.sheet}>
            {registered || !ready ? (
              <Select
                label="Prices"
                value={body.gst_mode ?? 'none'}
                options={[
                  { value: 'exclusive', label: 'Before GST' },
                  { value: 'inclusive', label: 'Including GST' },
                  { value: 'none', label: 'No GST on this quote' },
                ]}
                onChange={(v) =>
                  change({ gst_mode: v === 'exclusive' || v === 'inclusive' ? v : null })
                }
              />
            ) : (
              <Text variant="body">{B.noGstin}</Text>
            )}
            <Select
              label={B.place}
              value={body.place_of_supply_state_code}
              options={[...GST_STATE_CHOICES]}
              onChange={(place_of_supply_state_code) => change({ place_of_supply_state_code })}
            />
            <DiscountFields
              label="Discount on the whole quote"
              value={body.document_discount}
              onChange={(document_discount) => change({ document_discount })}
            />
            <Validity
              value={body.valid_until}
              today={today}
              onChange={(valid_until) => change({ valid_until })}
            />
            <TextField
              label={Q.paymentTerms}
              optional
              multiline
              maxLength={2000}
              value={body.payment_terms}
              onChangeText={(payment_terms) => change({ payment_terms })}
            />
          </View>
        ) : null}
      </BottomSheet>
    </PushedScreen>
  );
}

/** A date outside the allowed days is said to be wrong and not taken: Tatva would refuse the draft. */
function Validity({
  value,
  today,
  onChange,
}: {
  value: string | null;
  today: string;
  onChange: (iso: string) => void;
}) {
  const [wrong, setWrong] = useState(false);
  return (
    <DateField
      label={B.validity}
      initial={value}
      error={wrong ? 'Choose a date from today to 90 days from now.' : null}
      onChange={(iso) => {
        const fits = iso !== null && iso >= today && iso <= daysOn(today, 90);
        setWrong(!fits);
        if (fits) onChange(iso);
      }}
      testID="valid-until"
    />
  );
}

function FeeFields({
  value: b,
  onChange,
}: {
  value: DraftFeeOption['basis'];
  onChange: (basis: DraftFeeOption['basis']) => void;
}) {
  return (
    <>
      <Select
        label="How the fee is worked out"
        value={b.method}
        options={[
          { value: 'fixed', label: 'Fixed amount' },
          { value: 'per_sq_ft', label: 'Per sq ft' },
          { value: 'percentage', label: 'Percent of a cost' },
        ]}
        onChange={(m) =>
          onChange(
            m === 'per_sq_ft'
              ? { method: 'per_sq_ft', area_sq_ft: 0, rate_paise: 0 }
              : m === 'percentage'
                ? { method: 'percentage', percent: 0, cost_base_paise: 0 }
                : { method: 'fixed', amount_paise: 0 },
          )
        }
      />
      {b.method === 'fixed' ? (
        <RupeesField
          key="fixed"
          label="Fee in rupees"
          paise={b.amount_paise}
          onChange={(amount_paise) => onChange({ ...b, amount_paise })}
        />
      ) : b.method === 'per_sq_ft' ? (
        <>
          <NumberField
            key="area"
            label="Area in sq ft"
            value={b.area_sq_ft}
            max={1_000_000}
            onChange={(area_sq_ft) => onChange({ ...b, area_sq_ft })}
          />
          <RupeesField
            key="rate"
            label="Rate per sq ft"
            paise={b.rate_paise}
            onChange={(rate_paise) => onChange({ ...b, rate_paise })}
          />
        </>
      ) : (
        <>
          <NumberField
            key="percent"
            label="Percent"
            value={b.percent}
            max={100}
            onChange={(percent) => onChange({ ...b, percent })}
          />
          <RupeesField
            key="base"
            label="Of a cost of (rupees)"
            paise={b.cost_base_paise}
            onChange={(cost_base_paise) => onChange({ ...b, cost_base_paise })}
          />
        </>
      )}
    </>
  );
}

function Row({ title, value, onPress }: { title: string; value: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={value ? `${title}, ${value}` : title}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Text variant="body">{title}</Text>
      {value ? (
        <Text variant="small" tone="secondary">
          {value}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  state: { paddingHorizontal: space[16], paddingVertical: space[8] },
  section: { gap: space[12], marginBottom: space[24] },
  group: { gap: space[4] },
  issue: { gap: space[4] },
  sheet: { gap: space[16] },
  row: {
    minHeight: space[48],
    justifyContent: 'center',
    paddingVertical: space[8],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.borderSubtle,
  },
  pressed: { backgroundColor: color.bgSubtle },
});
