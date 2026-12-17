/*
 * 050, 051: what one concept changes, on the result itself with "Concept 2 of 3" over it. The same
 * stored lines "Design details" lists as proposed changes (`GET .../concepts/:outputId/report`), so
 * the block says what Tatva AI was asked to change and never claims the picture shows it all.
 * While it loads, when it fails or when nothing is listed the block is not shown: Design details,
 * one press away, has the same lines with Try again.
 */

import type { ConceptDesignReport } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { size, space } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import { t } from './workspace-copy';
import { WsSection, WsText } from './ws-kit';

type Lines = ConceptDesignReport['changes'];

/** More than this reads as a document; the rest are in Design details. */
export const CHANGES_SHOWN = 5;

export function DesignChanges({
  outputId,
  n,
  of,
  load,
}: {
  outputId: string;
  /** Which concept of its run is shown, and how many were asked for. */
  n: number;
  of: number;
  load: (
    outputId: string,
    signal: AbortSignal,
  ) => Promise<{ ok: true; data: ConceptDesignReport } | { ok: false }>;
}) {
  // Kept per concept, so going back to one already read shows its own lines at once.
  const [read, setRead] = useState<Readonly<Record<string, Lines>>>({});
  const known = outputId in read;
  useEffect(() => {
    if (known) return;
    const ctl = new AbortController();
    void load(outputId, ctl.signal).then((r) => {
      if (r.ok && !ctl.signal.aborted) setRead((m) => ({ ...m, [outputId]: r.data.changes }));
    });
    return () => ctl.abort();
  }, [known, outputId, load]);

  const lines = read[outputId] ?? [];
  if (lines.length === 0) return null;
  const rest = lines.length - CHANGES_SHOWN;
  return (
    <View testID="ws-changes">
      <WsSection title={t('ws.changes.title')}>
        <WsText variant="caption" tone="secondary" testID="ws-changes-which">
          {t('ws.changes.which', { n, of })}
        </WsText>
        <View style={s.lines}>
          {lines.slice(0, CHANGES_SHOWN).map((line, i) => (
            <View key={`${i}-${line.text}`} style={s.line} testID="ws-change-line">
              <Icon name="edit" size={size.iconSm} color={c.textSecondary} />
              <View style={s.flex}>
                <WsText variant="small">{line.text}</WsText>
              </View>
            </View>
          ))}
        </View>
        <WsText variant="caption" tone="secondary">
          {rest > 0 ? `${t('ws.changes.more', { n: rest })} ` : ''}
          {t('ws.changes.note')}
        </WsText>
      </WsSection>
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  lines: { gap: space[8] },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: space[8] },
});
