import { QUOTE_WORDS, type ProjectEventCardPayload } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { Pressable, StyleSheet, View } from 'react-native';
import { RecordPill, type PillKind } from '@/components/project-record/parts';
import { CARD, CARD_JOB } from '@/components/project-record/copy';
import { QUOTE_CARD } from '@/components/project-record/job-words-copy';
import { Text } from '@/components/Text';
import { featureOn, useFeatures } from '@/lib/features';
import { inr } from '@/lib/project-record';
import { color, radius, size, space } from '@/theme';
import { jobHref } from '@/lib/project-routes';
import { useProjectWords } from '@/lib/project-words';

/** Where a card opens, from the viewer's seat. */
export type ProjectCardTarget =
  | { kind: 'project'; projectId: string }
  | { kind: 'changes'; projectId: string; version: number }
  | { kind: 'editor'; projectId: string }
  | { kind: 'milestone'; projectId: string; milestoneId: string }
  | { kind: 'issue'; projectId: string; issueId: string }
  | { kind: 'handover'; projectId: string };

export interface ProjectCardView {
  title: string;
  line: string | null;
  amount: number | null;
  amountLabel: string | null;
  pill: PillKind | null;
  action: string | null;
  target: ProjectCardTarget;
}

/**
 * One layout per event kind (sheet "Card kinds and copy"), from the viewer's side. `mine` is the viewer's
 * own event; a deletion-made cancel card has no sender and no cancel code ("account closed"). Amounts are
 * "Estimate total", "Agreed amount" or "New total"; a cancelled card has none.
 */
export function projectCardView(
  card: ProjectEventCardPayload,
  viewer: 'homeowner' | 'professional',
  mine: boolean,
  counterpartFirst: string,
  /** UX-07: `mvx_project_words` is on, so the engagement is called a job. */
  jobs = false,
  /** INT-05: `quotation_studio` is on, so the document is called a quote. */
  quotes = false,
): ProjectCardView {
  const words = { ...(jobs ? CARD_JOB : CARD), ...(quotes ? QUOTE_CARD : {}) };
  const project: ProjectCardTarget = { kind: 'project', projectId: card.project_id };
  const v = card.version ?? 1;
  const total = card.total_paise ?? null;
  const home = viewer === 'homeowner';
  // The total of a sent quote leaves its fee options out, so the card says so.
  const plusFee = card.fee_options ? [QUOTE_WORDS.plusFee] : [];
  const who = counterpartFirst;
  switch (card.kind) {
    case 'project_proposed':
      return {
        title: mine ? words.proposedMine : words.proposed(who),
        line: [card.title, ...plusFee].join('. '),
        amount: total,
        amountLabel: total === null ? null : words.totalLabel,
        pill: null,
        action: home ? words.review : words.open,
        target: project,
      };
    case 'estimate_sent':
      return {
        title: mine ? words.sentMine : words.sent(who),
        line: [`${words.version(v)}. ${card.title}`, ...plusFee].join('. '),
        amount: total,
        amountLabel: total === null ? null : words.totalLabel,
        pill: null,
        action: home ? words.review : words.open,
        target: project,
      };
    case 'estimate_accepted':
      return {
        title: mine ? words.acceptedMine : words.accepted(who),
        line: card.fee_option_title
          ? `${words.version(v)}. ${card.fee_option_title}`
          : words.version(v),
        amount: total,
        amountLabel: total === null ? null : words.agreedLabel,
        pill: 'accepted',
        action: null,
        target: project,
      };
    case 'change_sent':
      return {
        title: mine ? words.changeMine : words.change(who),
        line: [
          card.reason ? words.versionReason(v, card.reason.slice(0, 60)) : words.version(v),
          ...plusFee,
        ].join('. '),
        amount: total,
        amountLabel: total === null ? null : words.newTotalLabel,
        pill: null,
        action: home ? words.seeChanges : words.open,
        target: home ? { kind: 'changes', projectId: card.project_id, version: v } : project,
      };
    case 'change_accepted':
      return {
        title: mine ? words.changeAcceptedMine : words.changeAccepted(who),
        line: card.fee_option_title
          ? `${words.version(v)}. ${card.fee_option_title}`
          : words.version(v),
        amount: total,
        amountLabel: total === null ? null : words.agreedLabel,
        pill: 'accepted',
        action: null,
        target: project,
      };
    case 'estimate_declined':
      return {
        title: mine ? words.declinedMine : words.declined(who),
        line: words.versionDeclined(v),
        amount: null,
        amountLabel: null,
        pill: 'changesAsked',
        action: home ? words.open : words.edit,
        target: home ? project : { kind: 'editor', projectId: card.project_id },
      };
    case 'project_cancelled': {
      const closed = card.cancel_code === undefined || card.cancel_code === 'account_closed';
      return {
        title: closed ? words.cancelledClosed : words.cancelled,
        line: words.cancelledLine(card.title, closed ? null : (card.reason ?? null)),
        amount: null,
        amountLabel: null,
        pill: 'cancelled',
        action: words.open,
        target: project,
      };
    }
    // Scenario 2 W4.04: milestone cards open the milestone; never an amount on them.
    case 'milestone_submitted':
    case 'milestone_confirmed':
    case 'milestone_date_moved': {
      const name = card.milestone_title ?? card.title;
      const target: ProjectCardTarget = card.milestone_id
        ? { kind: 'milestone', projectId: card.project_id, milestoneId: card.milestone_id }
        : project;
      const title =
        card.kind === 'milestone_submitted'
          ? mine
            ? words.milestoneSubmittedMine
            : words.milestoneSubmitted(who)
          : card.kind === 'milestone_confirmed'
            ? mine
              ? words.milestoneConfirmedMine
              : words.milestoneConfirmed(who)
            : mine
              ? words.milestoneMovedMine
              : words.milestoneMoved(who);
      return {
        title,
        line:
          card.kind === 'milestone_date_moved' && card.reason
            ? `${name}. ${card.reason.slice(0, 60)}`
            : name,
        amount: null,
        amountLabel: null,
        pill: null,
        action:
          card.kind === 'milestone_submitted' && home
            ? words.milestoneConfirmAction
            : words.milestoneOpen,
        target,
      };
    }
    // Scenario 2 W4.01: a snag added and a fix accepted open the snag; other issue kinds use the
    // default card below.
    case 'issue_raised':
    case 'issue_accepted': {
      const target: ProjectCardTarget = card.issue_id
        ? { kind: 'issue', projectId: card.project_id, issueId: card.issue_id }
        : project;
      const name = card.issue_title ?? null;
      const raised = card.kind === 'issue_raised';
      return {
        title: raised
          ? mine
            ? words.issueRaisedMine(name)
            : words.issueRaised(who, name)
          : mine
            ? words.issueAcceptedMine(name)
            : words.issueAccepted(who, name),
        line: card.title,
        amount: null,
        amountLabel: null,
        pill: null,
        action: words.issueOpen,
        target,
      };
    }
    // Scenario 2 W4.02: handover cards open PR-06; a snag added during handover opens the snag.
    case 'handover_requested':
      return {
        title: mine ? words.handoverRequestedMine : words.handoverRequested(who),
        line: card.title,
        amount: null,
        amountLabel: null,
        pill: null,
        action: home ? words.handoverReview : words.handoverOpen,
        target: { kind: 'handover', projectId: card.project_id },
      };
    case 'handover_withdrawn':
      return {
        title: mine ? words.handoverWithdrawnMine : words.handoverWithdrawn(who),
        line: card.title,
        amount: null,
        amountLabel: null,
        pill: null,
        action: words.open,
        target: project,
      };
    case 'handover_returned':
      return {
        title: mine ? words.handoverReturnedMine : words.handoverReturned(who),
        line: card.issue_title ? `${card.title}. ${card.issue_title}` : card.title,
        amount: null,
        amountLabel: null,
        pill: null,
        action: card.issue_id ? words.issueOpen : words.open,
        target: card.issue_id
          ? { kind: 'issue', projectId: card.project_id, issueId: card.issue_id }
          : project,
      };
    case 'handover_line_checked':
      return {
        title: mine ? words.handoverLineCheckedMine : words.handoverLineChecked(who),
        line: card.title,
        amount: null,
        amountLabel: null,
        pill: null,
        action: words.handoverOpen,
        target: { kind: 'handover', projectId: card.project_id },
      };
    case 'project_closed':
      return {
        title: mine ? words.projectClosedMine : words.projectClosed(who),
        line: words.projectClosedLine(card.title),
        amount: null,
        amountLabel: null,
        pill: null,
        action: words.handoverOpen,
        target: { kind: 'handover', projectId: card.project_id },
      };
    default:
      return {
        title: words.updated,
        line: card.title,
        amount: null,
        amountLabel: null,
        pill: null,
        action: words.open,
        target: project,
      };
  }
}

/** The route a card opens. */
export function projectCardHref(target: ProjectCardTarget): string {
  switch (target.kind) {
    case 'changes':
      return jobHref(target.projectId, ['changes', target.version]);
    case 'editor':
      return jobHref(target.projectId, ['edit']);
    case 'milestone':
      return jobHref(target.projectId, ['milestones', target.milestoneId]);
    case 'issue':
      return jobHref(target.projectId, ['issues', target.issueId]);
    case 'handover':
      return jobHref(target.projectId, ['handover']);
    default:
      return jobHref(target.projectId);
  }
}

/**
 * The `project_event` card in M-02 (PR1.3, sheet "Chat cards"): the kit message card with type Project
 * (clipboard-list, label "Project"). Cards from the other side sit left, the viewer's own right; a card
 * Tatva wrote (no sender) sits left. Tapping opens the project, the changes page for a change, or the
 * editor for the professional after "asked for changes". Never an amount in a cancelled card.
 */
export function ProjectEventCard({
  card,
  viewer,
  mine,
  counterpartFirst,
  time,
  hidden,
  hiddenText,
  onOpen,
  onLongPress,
}: {
  card: ProjectEventCardPayload;
  viewer: 'homeowner' | 'professional';
  mine: boolean;
  counterpartFirst: string;
  time: string;
  hidden?: boolean;
  hiddenText: string;
  onOpen: (href: string) => void;
  onLongPress?: () => void;
}) {
  const jobs = useProjectWords();
  const quotes = featureOn(useFeatures(), 'quotation_studio');
  if (hidden) {
    return (
      <View style={[styles.card, mine && styles.mine]}>
        <Text variant="small" tone="secondary">
          {hiddenText}
        </Text>
      </View>
    );
  }
  const view = projectCardView(card, viewer, mine, counterpartFirst, jobs, quotes);
  const words = jobs ? CARD_JOB : CARD;
  return (
    <Pressable
      testID={`project-card-${card.kind}`}
      accessibilityRole="button"
      accessibilityLabel={`${words.label}. ${view.title}. ${view.action ?? words.open}`}
      onPress={() => onOpen(projectCardHref(view.target))}
      onLongPress={onLongPress}
      style={({ pressed }) => [styles.card, mine && styles.mine, pressed && styles.pressed]}
    >
      <View style={styles.type}>
        <Icon name="checklist" size={size.iconSm} color={color.textSecondary} />
        <Text variant="caption" tone="secondary">
          {words.label}
        </Text>
      </View>
      <Text variant="label">{view.title}</Text>
      {view.line ? (
        <Text variant="small" tone="secondary">
          {view.line}
        </Text>
      ) : null}
      {view.amount !== null && view.amountLabel ? (
        <View style={styles.amount}>
          <Text variant="caption" tone="secondary">
            {view.amountLabel}
          </Text>
          <Text variant="bodyLg" style={styles.tabular} numberOfLines={1}>
            {inr(view.amount)}
          </Text>
        </View>
      ) : null}
      {view.pill ? (
        <View style={styles.pill}>
          <RecordPill kind={view.pill} />
        </View>
      ) : null}
      {view.action ? (
        <Text variant="small" style={styles.link}>
          {view.action}
        </Text>
      ) : null}
      <Text variant="caption" tone="tertiary">
        {time}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: space[8],
    padding: space[16],
    borderRadius: radius.card,
    borderWidth: size.hairline,
    borderColor: color.borderControl,
    backgroundColor: color.surfaceRaised,
    maxWidth: 320,
    alignSelf: 'flex-start',
  },
  mine: { alignSelf: 'flex-end' },
  pressed: { backgroundColor: color.bgSunken },
  type: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  amount: { gap: space[2] },
  tabular: { fontVariant: ['tabular-nums', 'lining-nums'] },
  pill: { alignSelf: 'flex-start' },
  link: { color: color.textLink },
});
