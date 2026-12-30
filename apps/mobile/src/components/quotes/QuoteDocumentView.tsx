import type { Ref } from 'react';
import {
  formatInr,
  QUOTE_WORDS as Q,
  shoppingList,
  agreedOf,
  agreedPreview,
  stageAmountsFor,
  stagesOpen,
  unstagedPaise,
  type Money,
  type QuoteDocument,
} from '@tatva/contracts';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useLocale } from '@/lib/i18n';
import { color, radius, size, space } from '@/theme';
import { Radio } from '../Choice';
import { StatusPill } from '../Display';
import { dateInWords } from '../project-record/milestone-copy';
import { Text } from '../Text';
import { QW } from './quote-copy';

/** From this text size an amount goes under its label instead of beside it. */
const STACK_FROM = 1.25;

/** `agreedPreview`'s parts sentence, in the language shown; the figures are the server's. */
function partsOf(doc: QuoteDocument, optionId: string | null): string {
  const option = doc.fee_options.find((o) => o.fee_option_id === optionId)!;
  return QW.agreedParts(doc.totals.total.display, option.title, option.total.display);
}

/** `quoteUnstagedLine` in the language shown: what no stage carries yet, or null. */
function unstagedOf(doc: QuoteDocument, optionId: string | null): string | null {
  if (stagesOpen(doc, optionId)) return null;
  const agreed = agreedPreview(doc, optionId);
  const rest = unstagedPaise(
    (agreed?.amount ?? doc.totals.total).paise,
    agreed ? agreed.stages.map((s) => s.amount.paise) : doc.milestones.map((m) => m.amount.paise),
  );
  return rest === 0 ? null : QW.unstaged(formatInr(rest));
}

/** A label and its amount: side by side, or one under the other for large text. */
export function AmountRow({
  label,
  value,
  strong = false,
  spoken,
}: {
  label: string;
  value: string;
  strong?: boolean;
  spoken?: string;
}) {
  const { fontScale } = useWindowDimensions();
  return (
    <View
      style={[styles.amount, fontScale >= STACK_FROM && styles.amountStacked]}
      accessible
      accessibilityLabel={spoken ?? `${label}, ${value}`}
    >
      <Text variant={strong ? 'label' : 'small'} tone={strong ? 'primary' : 'secondary'}>
        {label}
      </Text>
      <Text variant={strong ? 'title3' : 'small'} style={styles.tabular}>
        {value}
      </Text>
    </View>
  );
}

/** The total, whether it can still be accepted, and what Tatva does and does not do with it. */
export function QuoteSummary({ doc, name }: { doc: QuoteDocument; name: string }) {
  const settled = agreedOf(doc);
  return (
    <View style={styles.summary} testID="quote-summary">
      <Text variant="small" tone="secondary">
        {QW.number(doc.quote_number, doc.version)}
      </Text>
      <AmountRow
        label={settled ? QW.agreedTotal : QW.total}
        value={(settled?.amount ?? doc.totals.total).display}
        strong
      />
      {settled ? (
        <Text variant="small" tone="secondary">
          {partsOf(doc, doc.chosen_fee_option_id ?? null)}
        </Text>
      ) : null}
      {doc.expired && doc.status === 'sent' ? (
        <StatusPill tone="warning" icon="status-attention" label={QW.expired} />
      ) : doc.valid_until ? (
        <Text variant="small">{QW.validUntil(dateInWords(doc.valid_until))}</Text>
      ) : null}
      {doc.business ? <Text variant="body">{doc.business.business_name}</Text> : null}
      {doc.business_note ? (
        <Text variant="small" tone="secondary">
          {doc.business_note}
        </Text>
      ) : null}
      {doc.professional_verified === undefined ? null : (
        <Text variant="small" tone="secondary">
          {doc.professional_verified ? QW.verified : QW.notVerified}
        </Text>
      )}
      {doc.expired && doc.status === 'sent' ? (
        <Text variant="small">{QW.expiredAsk(name)}</Text>
      ) : null}
      <Text variant="small" tone="secondary">
        {Q.record}
      </Text>
    </View>
  );
}

function Rooms({ doc }: { doc: QuoteDocument }) {
  return doc.rooms.map((r, i) => {
    const room = r.room ?? QW.noRoom;
    return (
      <View key={`${room}-${i}`} style={styles.section} testID={`quote-room-${i}`}>
        <View
          accessible
          accessibilityRole="header"
          accessibilityLabel={QW.roomTotal(room, r.total.display)}
          style={styles.roomHead}
        >
          <Text variant="title3" style={styles.grow}>
            {room}
          </Text>
          <Text variant="label" style={styles.tabular}>
            {r.total.display}
          </Text>
        </View>
        {r.lines.map((l) => (
          <View key={l.line_id} style={styles.line}>
            <AmountRow label={l.label} value={l.amount.display} />
            {l.description ? (
              <Text variant="caption" tone="secondary">
                {l.description}
              </Text>
            ) : null}
            <Text variant="caption" tone="tertiary">
              {[
                QW.quantity(String(l.quantity), l.unit, l.rate.display),
                l.discount.paise > 0 ? QW.lineDiscount(l.discount.display) : null,
                l.tax_rate_percent === null ? null : `${Q.gst} ${l.tax_rate_percent}%`,
              ]
                .filter(Boolean)
                .join('. ')}
            </Text>
          </View>
        ))}
      </View>
    );
  });
}

function Totals({ doc }: { doc: QuoteDocument }) {
  const t = doc.totals;
  const split = (m: Money | null) => m !== null && m.paise !== 0;
  return (
    <View style={styles.section} testID="quote-totals">
      <AmountRow label={QW.subtotal} value={t.subtotal.display} />
      {t.discount.paise > 0 ? <AmountRow label={QW.discount} value={t.discount.display} /> : null}
      {doc.tax_rows.map((r) => (
        <View key={r.rate_percent} style={styles.line}>
          <AmountRow label={QW.taxRow(r.rate_percent, r.taxable.display)} value={r.tax.display} />
          {split(r.cgst) && r.cgst && r.sgst ? (
            <Text variant="caption" tone="tertiary">
              {Q.cgstSgst(r.cgst.display, r.sgst.display)}
            </Text>
          ) : split(r.igst) && r.igst ? (
            <Text variant="caption" tone="tertiary">
              {Q.igst(r.igst.display)}
            </Text>
          ) : null}
        </View>
      ))}
      {t.round_off.paise !== 0 ? (
        <AmountRow label={QW.roundOff} value={t.round_off.display} />
      ) : null}
      <AmountRow label={QW.total} value={t.total.display} strong />
      {doc.amount_in_words ? (
        <Text variant="caption" tone="secondary">
          {doc.amount_in_words}
        </Text>
      ) : null}
    </View>
  );
}

/** The fee options, one to choose while the quote waits for an answer. */
export function FeeOptions({
  doc,
  chosen,
  onChoose,
  at,
}: {
  doc: QuoteDocument;
  chosen: string | null;
  /** Absent: the options are only read. */
  onChoose?: (id: string) => void;
  /** For bringing the options into sight. */
  at?: Ref<View>;
}) {
  if (doc.fee_options.length === 0) return null;
  const settled = doc.chosen_fee_option_id ?? null;
  return (
    <View
      ref={at}
      collapsable={false}
      style={styles.section}
      accessibilityRole={onChoose ? 'radiogroup' : undefined}
    >
      <Text variant="title3" accessibilityRole="header">
        {QW.options}
      </Text>
      {settled ? null : (
        <Text variant="small" tone="secondary">
          {onChoose ? QW.optionsHelp : QW.optionsAdded}
        </Text>
      )}
      {doc.fee_options.map((o) => (
        <View key={o.fee_option_id} style={styles.option} testID={`fee-${o.fee_option_id}`}>
          {onChoose ? (
            <Radio
              label={`${o.title}, ${o.total.display}`}
              description={QW.optionLine(o.fee.display, o.tax.display)}
              selected={chosen === o.fee_option_id}
              onSelect={() => onChoose(o.fee_option_id)}
            />
          ) : (
            <>
              <AmountRow label={o.title} value={o.total.display} strong />
              <Text variant="caption" tone="secondary">
                {QW.optionLine(o.fee.display, o.tax.display)}
              </Text>
              {settled === o.fee_option_id ? (
                <StatusPill tone="success" icon="status-success" label={QW.chosen} />
              ) : null}
            </>
          )}
          {(
            [
              [QW.scope, o.scope],
              [QW.deliverables, o.deliverables],
              [QW.exclusions, o.exclusions],
            ] as const
          ).map(([title, words]) =>
            words.trim() ? (
              <Text key={title} variant="small" tone="secondary">
                {`${title}: ${words}`}
              </Text>
            ) : null,
          )}
        </View>
      ))}
    </View>
  );
}

/** What accepting with this option agrees, shown in the confirmation before it is given. */
export function AgreedAmounts({ doc, optionId }: { doc: QuoteDocument; optionId: string | null }) {
  const agreed = agreedPreview(doc, optionId);
  const rest = unstagedOf(doc, optionId);
  if (!agreed && !rest) return null;
  return (
    <View style={styles.section} testID="agreed-amounts">
      {agreed ? <Text variant="label">{QW.toAgree(agreed.amount.display)}</Text> : null}
      {agreed ? <Text variant="small">{partsOf(doc, optionId)}</Text> : null}
      {agreed?.stages.map((m, i) => (
        <AmountRow key={`${i}-${m.title}`} label={m.title} value={m.amount.display} />
      ))}
      {rest ? <Text variant="small">{rest}</Text> : null}
      {agreed?.over ? (
        <Text variant="small" accessibilityRole="alert">
          {QW.stagesOverAccept(agreed.option)}
        </Text>
      ) : null}
    </View>
  );
}

function Stages({ doc, optionId }: { doc: QuoteDocument; optionId: string | null }) {
  if (doc.milestones.length === 0) return null;
  const amounts = stageAmountsFor(doc, optionId);
  const rest = unstagedOf(doc, optionId);
  const option = doc.fee_options.find((o) => o.fee_option_id === optionId);
  return (
    <View style={styles.section} testID="quote-milestones">
      <Text variant="title3" accessibilityRole="header">
        {QW.milestones}
      </Text>
      {option ? (
        <Text variant="small" tone="secondary">
          {QW.milestonesFor(option.title)}
        </Text>
      ) : null}
      {stagesOpen(doc, optionId) ? (
        <Text variant="small" tone="secondary">
          {QW.stagesDepend}
        </Text>
      ) : null}
      {doc.milestones.map((m, i) => (
        <View key={`${i}-${m.title}`} style={styles.line}>
          <AmountRow label={m.title} value={amounts[i]!} />
          {m.planned_date ? (
            <Text variant="caption" tone="tertiary">
              {dateInWords(m.planned_date)}
            </Text>
          ) : null}
        </View>
      ))}
      {rest ? <Text variant="small">{rest}</Text> : null}
      <Text variant="small" tone="secondary">
        {Q.milestonesNote}
      </Text>
    </View>
  );
}

function Words({ title, body }: { title: string; body: string }) {
  if (!body.trim()) return null;
  return (
    <View style={styles.section}>
      <Text variant="title3" accessibilityRole="header">
        {title}
      </Text>
      <Text variant="body">{body}</Text>
    </View>
  );
}

/** SCR-71: the whole document, as the professional sent it. Every figure is the server's. */
export function QuoteDocumentView({
  doc,
  name,
  chosen,
  onChoose,
  optionsAt,
}: {
  doc: QuoteDocument;
  name: string;
  chosen: string | null;
  onChoose?: (id: string) => void;
  optionsAt?: Ref<View>;
}) {
  useLocale();
  const option = doc.chosen_fee_option_id ?? chosen;
  const agreed = agreedPreview(doc, chosen);
  return (
    <View style={styles.doc} testID="quote-document">
      <QuoteSummary doc={doc} name={name} />
      <Rooms doc={doc} />
      <Totals doc={doc} />
      <FeeOptions doc={doc} chosen={chosen} onChoose={onChoose} at={optionsAt} />
      {onChoose && agreed ? (
        <View style={styles.section} accessibilityLiveRegion="polite">
          <Text variant="label">{QW.toAgree(agreed.amount.display)}</Text>
          <Text variant="small" tone="secondary">
            {partsOf(doc, chosen)}
          </Text>
        </View>
      ) : null}
      <Stages doc={doc} optionId={option} />
      <Words title={QW.paymentTerms} body={doc.payment_terms} />
      <Words title={QW.terms} body={doc.terms} />
    </View>
  );
}

/** The quote's items with their quantity, by room. */
export function ShoppingList({ doc }: { doc: QuoteDocument }) {
  useLocale();
  // A line with no room reads the whole home, in the language shown.
  const rows = shoppingList({
    rooms: doc.rooms.map((r) => ({ ...r, room: r.room ?? QW.noRoom })),
  });
  return (
    <View style={styles.doc} testID="quote-shopping">
      <Text variant="small" tone="secondary">
        {rows.length === 0 ? QW.shoppingEmpty : QW.shoppingHelp}
      </Text>
      {rows.map((r) => (
        <View
          key={r.key}
          style={styles.option}
          accessible
          accessibilityLabel={`${r.label}, ${r.quantity}, ${r.room}`}
        >
          <Text variant="label">{r.label}</Text>
          {r.detail ? (
            <Text variant="small" tone="secondary">
              {r.detail}
            </Text>
          ) : null}
          <Text variant="caption" tone="tertiary">
            {`${r.quantity}. ${r.room}`}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  doc: { gap: space[16], paddingTop: space[12] },
  summary: {
    gap: space[8],
    padding: space[16],
    borderRadius: radius.card,
    backgroundColor: color.surfaceCard,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    alignItems: 'stretch',
  },
  section: {
    gap: space[8],
    paddingTop: space[16],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
  },
  roomHead: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: space[12],
  },
  grow: { flexGrow: 1 },
  line: { gap: space[2], paddingVertical: space[4] },
  option: { gap: space[4], paddingVertical: space[8] },
  amount: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: space[12],
    flexWrap: 'wrap',
  },
  amountStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: space[2] },
  tabular: { fontVariant: ['tabular-nums'] },
});
