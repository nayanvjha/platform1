import {
  EVIDENCE_LABEL,
  PANEL_SECTION_LABEL,
  PANEL_WORDS as W,
  type BrainEvidence,
  type BrainPanel,
  type PanelConflict,
  type PanelFact,
  type PanelSectionKey,
  type ProjectRef,
} from '@tatva/contracts';
import type { IconName } from '@tatva/icons/native';
import { useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { formatTime } from '@/lib/dates';
import { color, size, space } from '@/theme';
import { Button } from '../Button';
import { StatusPill } from '../Display';
import { Text } from '../Text';

/** A mark by shape as well as by word, so evidence never rests on colour. */
const EVIDENCE_ICON: Record<BrainEvidence, IconName> = {
  verified_source: 'status-success',
  project_provided: 'project',
  calculated: 'estimate',
  inferred: 'help',
  generated: 'ai',
};
/** A longer list shows this many until "Show all". */
const SHOWN = 5;

/** One fact with where it comes from and how sure it is. The source opens its record. */
function Fact({
  fact,
  onOpen,
  action = true,
}: {
  fact: PanelFact;
  onOpen: (ref: ProjectRef) => void;
  action?: boolean;
}) {
  const stacked = useWindowDimensions().fontScale >= 1.25;
  const ref = action ? fact.source.ref : null;
  return (
    <View style={styles.fact}>
      <Text variant="body">{fact.text}</Text>
      {fact.detail ? (
        <Text variant="small" tone="secondary">
          {fact.detail}
        </Text>
      ) : null}
      <View style={[styles.chips, stacked && styles.chipsStacked]}>
        {ref ? (
          <Button
            label={fact.source.label}
            accessibilityLabel={W.openSource(fact.source.label, fact.text)}
            variant="tertiary"
            size="md"
            fullWidth={false}
            onPress={() => onOpen(ref)}
            testID={`source-${fact.key}`}
          />
        ) : (
          <Text variant="caption" tone="secondary">
            {fact.source.label}
          </Text>
        )}
        <StatusPill
          tone="neutral"
          icon={EVIDENCE_ICON[fact.evidence]}
          label={EVIDENCE_LABEL[fact.evidence]}
        />
      </View>
    </View>
  );
}

function Section({
  name,
  items,
  onOpen,
}: {
  name: PanelSectionKey;
  items: readonly PanelFact[];
  onOpen: (ref: ProjectRef) => void;
}) {
  const [all, setAll] = useState(false);
  return (
    <View style={styles.section} testID={`panel-${name}`}>
      <Text variant="title3" accessibilityRole="header">
        {PANEL_SECTION_LABEL[name]}
      </Text>
      {items.length === 0 ? (
        <Text variant="small" tone="secondary">
          {W.none}
        </Text>
      ) : null}
      {(all ? items : items.slice(0, SHOWN)).map((f) => (
        <Fact key={f.key} fact={f} onOpen={onOpen} />
      ))}
      {items.length > SHOWN ? (
        <Button
          label={all ? W.showLess : W.showAll(items.length)}
          accessibilityLabel={`${all ? W.showLess : W.showAll(items.length)}: ${PANEL_SECTION_LABEL[name]}`}
          variant="tertiary"
          onPress={() => setAll(!all)}
          testID={`panel-${name}-more`}
        />
      ) : null}
    </View>
  );
}

/** Two facts that disagree. The person decides; Tatva AI never does. */
function Conflict({
  conflict,
  busy,
  offline,
  onResolve,
  onAsk,
  onOpen,
}: {
  conflict: PanelConflict;
  busy: boolean;
  offline: boolean;
  onResolve: (key: string, keep: 'a' | 'b') => void;
  onAsk: (jobId: string) => void;
  onOpen: (ref: ProjectRef) => void;
}) {
  const off = busy || offline;
  return (
    <View style={styles.conflict} testID="panel-conflict">
      <StatusPill tone="warning" icon="status-attention" label={W.conflict} />
      <Text variant="title3" accessibilityRole="header">
        {conflict.title}
      </Text>
      <Fact fact={conflict.a} onOpen={onOpen} action={false} />
      <Fact fact={conflict.b} onOpen={onOpen} />
      {offline ? (
        <Text variant="small" tone="secondary">
          {W.offline}
        </Text>
      ) : null}
      <Button
        label={W.keepA}
        variant="secondary"
        disabled={off}
        onPress={() => onResolve(conflict.key, 'a')}
        testID="keep-a"
      />
      <Button
        label={W.keepB}
        variant="secondary"
        disabled={off}
        onPress={() => onResolve(conflict.key, 'b')}
        testID="keep-b"
      />
      <Button label={W.ask} variant="tertiary" onPress={() => onAsk(conflict.job_id)} />
    </View>
  );
}

/**
 * INT-07 FR-4 to FR-7 (switch `mvx_brain_panel`): what this project knows, each line with its source
 * and evidence. Read only, apart from deciding a conflict. What a reader may not see is not here:
 * the server leaves it out.
 */
export function BrainPanelView({
  panel,
  busy,
  offline,
  error,
  onOpen,
  onResolve,
  onAsk,
  onBrief,
}: {
  panel: BrainPanel;
  busy: boolean;
  offline: boolean;
  error: string | null;
  onOpen: (ref: ProjectRef) => void;
  onResolve: (key: string, keep: 'a' | 'b') => void;
  onAsk: (jobId: string) => void;
  onBrief?: () => void;
}) {
  const empty = panel.sections.every((s) => s.items.length === 0);
  return (
    <View style={styles.panel} testID="brain-panel">
      <Text variant="small" tone="secondary">
        {W.asOf(formatTime(panel.generated_at))}
      </Text>
      {panel.audience === 'professional' ? (
        <Text variant="small" tone="secondary">
          {W.professionalNote}
        </Text>
      ) : null}
      {panel.conflicts.map((c) => (
        <Conflict
          key={c.key}
          conflict={c}
          busy={busy}
          offline={offline}
          onResolve={onResolve}
          onAsk={onAsk}
          onOpen={onOpen}
        />
      ))}
      {error ? (
        <Text variant="small" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      {empty ? (
        <>
          <Text variant="body">{W.empty}</Text>
          {onBrief ? <Button label={W.emptyAction} onPress={onBrief} /> : null}
        </>
      ) : (
        panel.sections.map((s) => (
          <Section key={s.key} name={s.key} items={s.items} onOpen={onOpen} />
        ))
      )}
      {panel.remembered && panel.remembered.count > 0 ? (
        <View style={styles.section}>
          <Button
            label={W.remembers(panel.remembered.count)}
            variant="tertiary"
            onPress={() => onOpen({ kind: 'memory', id: null })}
            testID="panel-remembers"
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: space[16] },
  section: {
    gap: space[8],
    paddingTop: space[16],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
  },
  fact: { gap: space[4], paddingVertical: space[4] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[8] },
  chipsStacked: { flexDirection: 'column', alignItems: 'flex-start' },
  conflict: {
    gap: space[12],
    padding: space[16],
    borderWidth: size.hairline,
    borderColor: color.borderStrong,
    backgroundColor: color.surfaceCard,
  },
});
