import { RequirementList, RequirementRow } from '@tatva/contracts';
import type { IconName } from '@tatva/icons';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { z } from 'zod';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/design';
import { localised } from '@/lib/i18n';
import { useReloadOnReturn } from '@/lib/reload-on-return';
import { BRIEF, fieldOfRow, type BriefField } from '@/lib/project-brief';
import { requirementSentence, requirementStatusWord } from '@/lib/requirement-words';
import { space, type Tone } from '@/theme';
import { Button } from '../Button';
import { Card, StatusPill, Tag } from '../Display';
import { BriefEditSheet } from '../projects/BriefEditSheet';
import { Banner, Skeleton, useOffline } from '../States';
import { Text } from '../Text';

const enc = encodeURIComponent;
const NoContent = z.undefined();

/** MVP-T18: the project's requirement list (W1.10), the same endpoints the web project page reads. */
export const requirementsApi = {
  list: (id: string) =>
    api.request(`/home-projects/${enc(id)}/requirements`, {
      schema: RequirementList,
      screenId: 'EC-J-06',
    }),
  confirm: (id: string, key: string, version: number) =>
    api.request(`/home-projects/${enc(id)}/requirements/confirmations`, {
      method: 'POST',
      body: { key, version },
      schema: RequirementRow,
      screenId: 'EC-J-06',
    }),
  withdraw: (id: string, key: string) =>
    api.request(`/home-projects/${enc(id)}/requirements/confirmations/${enc(key)}`, {
      method: 'DELETE',
      schema: NoContent,
      screenId: 'EC-J-06',
    }),
};

/** The web's words (`REQUIREMENTS_COPY`), so both read the same. */
export const REQUIREMENTS_APP = localised({
  en: {
    title: 'What the plan delivers',
    empty: 'Nothing here yet. Add what you need and Tatva checks the plan for it.',
    emptyOther: 'Nothing here yet. The owner adds what they need.',
    withdraw: 'Take back',
    assumed: 'Filled in by Tatva',
    failed: 'This could not be saved. Try again.',
    loadFailed: 'The requirement list could not load.',
    tryAgain: 'Try again',
  } as const,
  hi: {
    title: 'नक्शा क्या-क्या देता है',
    empty: 'अभी यहाँ कुछ नहीं है। अपनी ज़रूरत जोड़ें, Tatva उसे नक्शे से मिलाकर देखेगा।',
    emptyOther: 'अभी यहाँ कुछ नहीं है। मालिक अपनी ज़रूरतें जोड़ते हैं।',
    withdraw: 'वापस लें',
    assumed: 'Tatva ने भरा',
    failed: 'यह सहेजा नहीं जा सका। फिर कोशिश करें।',
    loadFailed: 'ज़रूरतों की सूची नहीं खुल सकी।',
    tryAgain: 'फिर कोशिश करें',
  },
});

/** One row in words: the status first, never colour alone. */
export function requirementLine(r: RequirementRow): string {
  const parts = [
    `${requirementStatusWord(r.status)}: ${requirementSentence(r.label)}.`,
    `${requirementSentence(r.reason)}.`,
  ];
  if (r.assumed) parts.push(`${REQUIREMENTS_APP.assumed}.`);
  if (r.options.length) parts.push(r.options.join(' '));
  return parts.join(' ');
}

const STATUS_PILL = {
  met: { tone: 'success', icon: 'check' },
  open: { tone: 'neutral', icon: 'status-pending' },
  conflict: { tone: 'danger', icon: 'status-attention' },
} as const satisfies Record<RequirementRow['status'], { tone: Tone; icon: IconName }>;

/** Why a row reads as it does: the evidence, or what is missing. */
export function requirementWhy(r: RequirementRow, hasPlan: boolean): string {
  if (r.evidence?.kind === 'check') return BRIEF.checkedOn(r.evidence.version);
  if (r.evidence?.kind === 'person_confirmed')
    return BRIEF.confirmedOn(r.evidence.by, r.evidence.version);
  if (r.confirmable) return BRIEF.personWhy;
  return hasPlan ? BRIEF.openWhy : BRIEF.noPlan;
}

/** 029: one thing asked for: the words, its status, the reason, where it came from, what to do. */
function RequirementCard({
  row: r,
  hasPlan,
  busy,
  offline,
  onConfirm,
  onWithdraw,
  onEdit,
}: {
  row: RequirementRow;
  hasPlan: boolean;
  busy: boolean;
  /** 031: what writes waits for a connection; the words and "Why?" still read. */
  offline: boolean;
  onConfirm?: () => void;
  onWithdraw?: () => void;
  onEdit?: () => void;
}) {
  const [why, setWhy] = useState(false);
  const pill = STATUS_PILL[r.status];
  const words = (
    <>
      <View style={styles.head}>
        <Text variant="label" style={styles.flex}>
          {requirementSentence(r.label)}
        </Text>
        <StatusPill tone={pill.tone} icon={pill.icon} label={requirementStatusWord(r.status)} />
      </View>
      <Text variant="small" tone="secondary">
        {requirementSentence(r.reason)}
      </Text>
    </>
  );
  return (
    <Card testID={`requirement-${r.key}`} style={styles.card}>
      {onEdit ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={requirementLine(r)}
          accessibilityHint={BRIEF.change(requirementSentence(r.label))}
          onPress={onEdit}
          style={styles.words}
        >
          {words}
        </Pressable>
      ) : (
        <View accessible accessibilityLabel={requirementLine(r)} style={styles.words}>
          {words}
        </View>
      )}
      <View style={styles.actions}>
        <View style={styles.from}>
          <Tag
            label={
              r.assumed
                ? REQUIREMENTS_APP.assumed
                : r.source === 'board'
                  ? BRIEF.board
                  : r.confirmable
                    ? BRIEF.provided
                    : BRIEF.calculated
            }
          />
        </View>
        <Button
          label={why ? BRIEF.whyLess : r.options.length ? BRIEF.options : BRIEF.why}
          variant="tertiary"
          size="md"
          fullWidth={false}
          onPress={() => setWhy((w) => !w)}
          testID={`requirement-why-${r.key}`}
        />
        {onConfirm ? (
          <Button
            label={BRIEF.done}
            variant="tertiary"
            size="md"
            fullWidth={false}
            disabled={busy || offline}
            reason={offline ? BRIEF.needsConnection : undefined}
            onPress={onConfirm}
          />
        ) : null}
        {onWithdraw ? (
          <Button
            label={REQUIREMENTS_APP.withdraw}
            variant="tertiary"
            size="md"
            fullWidth={false}
            disabled={busy || offline}
            reason={offline ? BRIEF.needsConnection : undefined}
            onPress={onWithdraw}
          />
        ) : null}
      </View>
      {why ? (
        <View accessibilityLiveRegion="polite" style={styles.words}>
          <Text variant="small">{requirementWhy(r, hasPlan)}</Text>
          {r.options.map((o) => (
            <Text key={o} variant="small">
              {o}
            </Text>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

export function RequirementsList({
  projectId,
  canConfirm,
  owner,
  onChanged,
  onSettled,
}: {
  projectId: string;
  /** Called once the first answer is in, a failure too. */
  onSettled?: () => void;
  canConfirm: boolean;
  owner: boolean;
  /** The owner changed an answer: the project as it is now. */
  onChanged?: () => void;
}) {
  const [editing, setEditing] = useState<{ field: BriefField | 'pick'; wish?: string } | null>(
    null,
  );
  const offline = useOffline();
  const list = useLoad(() => requirementsApi.list(projectId), `hp-requirements:${projectId}`);
  useReloadOnReturn(list.reload);
  const settled = !!(list.data || list.error);
  useEffect(() => {
    if (settled) onSettled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the answer is in
  }, [settled]);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const act = async (key: string, run: () => Promise<unknown>) => {
    setBusy(key);
    setMessage(null);
    try {
      await run();
    } catch {
      setMessage(REQUIREMENTS_APP.failed);
    } finally {
      setBusy(null);
      list.reload();
    }
  };

  const data = list.data;
  const version = data?.version ?? null;
  return (
    <View style={styles.block} testID="project-requirements">
      <Text variant="title2" accessibilityRole="header">
        {REQUIREMENTS_APP.title}
      </Text>
      {list.error && !data ? (
        <>
          <Banner tone="neutral" title={REQUIREMENTS_APP.loadFailed} />
          <Button label={REQUIREMENTS_APP.tryAgain} variant="secondary" onPress={list.reload} />
        </>
      ) : null}
      {!data && !list.error ? <Skeleton preset="row" /> : null}
      {message ? (
        <Text variant="small" tone="secondary" accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
      {data && data.rows.length === 0 ? (
        <Text variant="small" tone="secondary">
          {owner ? REQUIREMENTS_APP.empty : REQUIREMENTS_APP.emptyOther}
        </Text>
      ) : null}
      {data?.rows.map((r) => {
        const confirmed = r.evidence?.kind === 'person_confirmed';
        const field = owner && r.source !== 'board' ? fieldOfRow(r.key) : null;
        return (
          <RequirementCard
            key={r.key}
            row={r}
            hasPlan={version !== null}
            busy={busy !== null}
            offline={offline}
            onConfirm={
              canConfirm && r.confirmable && r.status !== 'met' && version
                ? () => void act(r.key, () => requirementsApi.confirm(projectId, r.key, version))
                : undefined
            }
            onWithdraw={
              owner && r.confirmable && confirmed
                ? () => void act(r.key, () => requirementsApi.withdraw(projectId, r.key))
                : undefined
            }
            onEdit={
              field
                ? () => setEditing(field === 'wishes' ? { field, wish: r.label } : { field })
                : undefined
            }
          />
        );
      })}
      {owner && data ? (
        <Button
          label={BRIEF.add}
          variant="secondary"
          icon="add"
          onPress={() => setEditing({ field: 'pick' })}
          testID="brief-add"
        />
      ) : null}
      {owner ? (
        <BriefEditSheet
          projectId={projectId}
          target={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            list.reload();
            onChanged?.();
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: space[12] },
  card: { gap: space[8], padding: space[16] },
  words: { gap: space[4] },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space[8] },
  flex: { flex: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[8] },
  // 029: where it came from sits at the left, what can be done about it at the right.
  from: { marginRight: 'auto' },
});
