import type { ConversationSummary } from '@tatva/contracts';
import { messagePreview } from '@tatva/core';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { waitingAge } from '@/lib/dates';
import { color, size, space } from '@/theme';
import { Button } from '../Button';
import { Card, Divider, FilterChip, StatusPill } from '../Display';
import { Text } from '../Text';
import { P10_ENQUIRIES, ROW } from './copy';
import { openConversation } from './InboxScreen';

/** P-10 shows at most this many enquiry rows (tatva-messaging-professional, "Verified and active"). */
export const P10_ENQUIRY_ROWS = 2;

export type EnquiryTab = 'all' | 'new' | 'waiting';

/** In `needs_reply` rows, an active enquiry is one whose homeowner wrote last. */
export const isWaitingOnYou = (c: ConversationSummary) => c.status === 'active';

/** When the wait started: the enquiry for a new one, the homeowner's last message otherwise. */
export function waitingSince(c: ConversationSummary): string {
  if (c.status === 'new') return c.enquiry_at;
  return c.last_message?.created_at ?? c.last_message_at ?? c.created_at;
}

export function tabRows(rows: ConversationSummary[], tab: EnquiryTab): ConversationSummary[] {
  if (tab === 'new') return rows.filter((c) => c.status === 'new');
  if (tab === 'waiting') return rows.filter(isWaitingOnYou);
  return rows;
}

/**
 * The P-10 enquiries block (prompt 27, P9.13; design parity P2.11, screens 088 and 089). One read
 * of `GET /conversations?filter=needs_reply` (oldest wait first) feeds three tabs: All, New and
 * Waiting on you, so every tab still reads from the session's last answer when offline (D-P9-71:
 * in memory only, never on disk). Up to two rows, each with its status and a neutral waiting age,
 * open M-02; "All enquiries" opens M-01; "Reply", the only filled button, opens M-01 on New
 * enquiries. No money, lead or score words (the sheet's rule; the reference's "Leads" heading is
 * not used). Offline keeps the rows readable and disables "Reply" with its caption.
 */
export function EnquiryBlock({
  rows,
  more,
  offline,
  now = new Date(),
}: {
  /** Enquiries waiting on the professional, oldest wait first (the API's `needs_reply`). */
  rows: ConversationSummary[];
  /** More pages exist on the server: the count reads "{n}+". */
  more: boolean;
  offline: boolean;
  now?: Date;
}) {
  const [tab, setTab] = useState<EnquiryTab>('all');
  const shown = tabRows(rows, tab);
  // At large text the title and its button, and a name and its status, no longer fit side by side.
  const stacked = useWindowDimensions().fontScale > 1.2;
  const tabs: { key: EnquiryTab; label: string }[] = [
    { key: 'all', label: P10_ENQUIRIES.tabAll },
    { key: 'new', label: P10_ENQUIRIES.tabNew },
    { key: 'waiting', label: P10_ENQUIRIES.tabWaiting },
  ];
  return (
    <Card style={styles.block}>
      <View style={[styles.head, stacked && styles.headStacked]} testID="p10-enquiries-head">
        <View style={styles.titleLine}>
          <Text variant="title3" accessibilityRole="header">
            {P10_ENQUIRIES.title}
          </Text>
          <Text variant="body" tone="tertiary" style={styles.tabular}>
            {P10_ENQUIRIES.count(rows.length, more)}
          </Text>
        </View>
        <Button
          label={P10_ENQUIRIES.all}
          variant="tertiary"
          size="sm"
          fullWidth={false}
          onPress={() =>
            router.navigate({
              pathname: '/messages',
              params: tab === 'new' ? { filter: 'new' } : {},
            })
          }
        />
      </View>
      <Text variant="small" tone="secondary">
        {P10_ENQUIRIES.waiting(rows.length)}
      </Text>
      <View style={styles.chips} accessibilityRole="radiogroup">
        {tabs.map((t) => (
          <FilterChip
            key={t.key}
            label={t.label}
            selected={tab === t.key}
            single
            onPress={() => setTab(t.key)}
          />
        ))}
      </View>
      <View style={styles.rows}>
        {shown.length === 0 ? (
          <View>
            <Divider />
            <Text variant="small" tone="secondary" style={styles.empty}>
              {tab === 'new' ? P10_ENQUIRIES.emptyNew : P10_ENQUIRIES.emptyWaiting}
            </Text>
          </View>
        ) : (
          shown.slice(0, P10_ENQUIRY_ROWS).map((c) => (
            <View key={c.id}>
              <Divider />
              <EnquiryRow conversation={c} now={now} stacked={stacked} />
            </View>
          ))
        )}
      </View>
      {shown.length > 0 ? (
        <Text variant="caption" tone="secondary">
          {P10_ENQUIRIES.order}
        </Text>
      ) : null}
      <Button
        label={P10_ENQUIRIES.reply}
        disabled={offline}
        reason={offline ? P10_ENQUIRIES.offline : undefined}
        onPress={() => router.navigate({ pathname: '/messages', params: { filter: 'new' } })}
      />
    </Card>
  );
}

/** One enquiry: name, "{trade}, {area}", the last line, then its status and how long it waits. */
function EnquiryRow({
  conversation: c,
  now,
  stacked,
}: {
  conversation: ConversationSummary;
  now: Date;
  stacked: boolean;
}) {
  const cp = c.counterpart;
  const name =
    cp.is_former_member || (cp.kind === 'homeowner' && !cp.name)
      ? ROW.formerMember
      : cp.kind === 'homeowner'
        ? (cp.name ?? ROW.formerMember)
        : cp.display_name;
  const context = [c.category?.name, c.locality?.name].filter(Boolean).join(', ') || null;
  const last = c.last_message;
  const preview = !last
    ? null
    : last.kind === 'project_share'
      ? last.sender_is_me
        ? null
        : P10_ENQUIRIES.sharedProject
      : messagePreview({
          kind: last.kind,
          snippet: last.snippet,
          senderIsMe: last.sender_is_me,
          title: last.kind === 'board' ? last.snippet : null,
        });
  const isNew = c.status === 'new';
  const pill = isNew ? P10_ENQUIRIES.pillNew : P10_ENQUIRIES.pillWaiting;
  const age = P10_ENQUIRIES.age(waitingAge(waitingSince(c), now));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[name, context, pill, age].filter(Boolean).join(', ')}
      onPress={() => openConversation(c, 'P-10')}
      style={({ pressed }) => [styles.row, stacked && styles.rowStacked, pressed && styles.pressed]}
    >
      <View style={stacked ? styles.bodyStacked : styles.body}>
        <Text variant={c.unread_count > 0 ? 'label' : 'body'} numberOfLines={2}>
          {name}
        </Text>
        {context ? (
          <Text variant="small" tone="secondary" numberOfLines={1}>
            {context}
          </Text>
        ) : null}
        {preview ? (
          <Text variant="caption" tone="secondary" numberOfLines={1}>
            {preview}
          </Text>
        ) : null}
      </View>
      <View style={[styles.side, stacked && styles.sideStacked]}>
        <StatusPill
          label={pill}
          tone={isNew ? 'info' : 'warning'}
          icon={isNew ? 'status-info' : 'schedule'}
        />
        <Text variant="caption" tone="secondary" style={styles.tabular}>
          {age}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  block: { gap: space[12], padding: space[16] },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headStacked: { flexDirection: 'column', alignItems: 'flex-start' },
  titleLine: { flexDirection: 'row', alignItems: 'baseline', gap: space[8], flexShrink: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  rows: {
    marginHorizontal: -space[16],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  row: {
    flexDirection: 'row',
    gap: space[12],
    paddingVertical: space[12],
    paddingHorizontal: space[16],
    minHeight: size.target + space[24],
    alignItems: 'flex-start',
  },
  rowStacked: { flexDirection: 'column', alignItems: 'stretch' },
  pressed: { backgroundColor: color.bgSubtle },
  body: { flex: 1, gap: space[4] },
  bodyStacked: { gap: space[4] },
  side: { alignItems: 'flex-end', gap: space[4] },
  sideStacked: { alignItems: 'flex-start' },
  empty: { paddingVertical: space[12], paddingHorizontal: space[16] },
  tabular: { fontVariant: ['tabular-nums'] },
});
