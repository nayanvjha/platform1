import { STATE_COPY } from '@tatva/contracts';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { space } from '@/theme';
import { WsButton, WsText } from '../ai-workspace/ws-kit';
import { Banner } from '../States';
import { Button } from '../Button';
import { Text } from '../Text';
import { LoadingList } from './StateKit';

/**
 * UX-03 sheet kit (phone). The pieces a bottom sheet's body needs, so a sheet does not build its
 * own rows and states (kit-spec: SaveShareSheet, ProductsSheet). It differs from the screen kit in
 * one way that matters: a sheet's heading is the first thing TalkBack and VoiceOver reach (UX-02,
 * the scrim is hidden from them), so nothing here moves focus; a status change is announced
 * politely instead. `workspace` draws the Tatva AI workspace look (the semantic roles since D-UX-01b retired forest, `ws-kit`),
 * so a sheet keeps the colours of the screen it opens from.
 */

export type SheetStatusKind = 'loading' | 'failed' | 'offline' | 'empty';

/** The words a sheet says in each state; a sheet may replace any of them with its own. */
export const SHEET_STATUS_COPY = {
  loading: STATE_COPY.loading.label,
  failed: `${STATE_COPY.error.title}. ${STATE_COPY.error.line}`,
  offline: 'You are offline. Connect to the internet to see this.',
  empty: STATE_COPY.empty.title,
} as const;

/**
 * One state for the whole body of a sheet: loading (placeholder rows), failed (with Retry when
 * the sheet can try again), offline, or empty. Never a full-screen panel and never a focus move.
 */
export function SheetStatus({
  kind,
  line,
  onRetry,
  retrying = false,
  rows = 3,
  testID = 'sheet-status',
}: {
  kind: SheetStatusKind;
  line?: string;
  onRetry?: () => void;
  retrying?: boolean;
  /** Placeholder rows while loading (at most the kit's eight). */
  rows?: number;
  testID?: string;
}) {
  const words = line ?? SHEET_STATUS_COPY[kind];
  if (kind === 'loading')
    return (
      <View testID={testID}>
        <LoadingList rows={rows} label={words} testID={`${testID}-rows`} />
      </View>
    );
  if (kind === 'empty')
    return (
      <View accessibilityLiveRegion="polite" testID={testID}>
        <Text variant="body" tone="secondary">
          {words}
        </Text>
      </View>
    );
  return (
    <View style={styles.status} accessibilityLiveRegion="polite" testID={testID}>
      <Banner tone="neutral" icon={kind === 'offline' ? 'offline' : undefined} title={words} />
      {kind === 'failed' && onRetry ? (
        <Button
          label={STATE_COPY.error.retry}
          loadingLabel={STATE_COPY.error.retrying}
          loading={retrying}
          onPress={onRetry}
          variant="secondary"
          testID={`${testID}-retry`}
        />
      ) : null}
    </View>
  );
}

/**
 * One action in a sheet: the button, then one line saying what happens and what anyone else sees.
 * `done` replaces the button with a plain line ("Kept"). A disabled action always says why
 * (`reason`), never silently (UX-03 section 6). The row is left out by its caller when the action
 * is not offered at all.
 */
export function SheetActionRow({
  label,
  says,
  onPress,
  done,
  disabled = false,
  reason,
  workspace = false,
  testID,
}: {
  label: string;
  says: string;
  onPress: () => void;
  done?: string;
  disabled?: boolean;
  reason?: string;
  workspace?: boolean;
  testID?: string;
}) {
  const off = disabled === true;
  return (
    <View style={styles.row} testID={testID}>
      {done ? (
        workspace ? (
          <WsText variant="label">{done}</WsText>
        ) : (
          <Text variant="label">{done}</Text>
        )
      ) : workspace ? (
        <WsButton
          label={label}
          variant="secondary"
          disabled={off}
          {...(off && reason ? { hint: reason } : {})}
          onPress={onPress}
          {...(testID ? { testID: `${testID}-button` } : {})}
        />
      ) : (
        <Button
          label={label}
          variant="secondary"
          disabled={off}
          {...(off && reason ? { reason } : {})}
          onPress={onPress}
          {...(testID ? { testID: `${testID}-button` } : {})}
        />
      )}
      {workspace && off && reason && !done ? (
        <WsText variant="caption" tone="secondary" testID={testID ? `${testID}-reason` : undefined}>
          {reason}
        </WsText>
      ) : null}
      {workspace ? (
        <WsText variant="caption" tone="secondary">
          {says}
        </WsText>
      ) : (
        <Text variant="caption" tone="secondary">
          {says}
        </Text>
      )}
    </View>
  );
}

/** A titled group inside a sheet ("Kitchen (3)"): the title is a header, read with its count. */
export function SheetGroup({
  title,
  count,
  children,
  testID,
}: {
  title: string;
  count?: number;
  children: ReactNode;
  testID?: string;
}) {
  const heading = count === undefined ? title : `${title} (${count})`;
  return (
    <View style={styles.group} testID={testID}>
      <Text variant="caption" tone="secondary" accessibilityRole="header">
        {heading}
      </Text>
      {children}
    </View>
  );
}

/** The body of a sheet: its sections spaced on the kit's one step. */
export function SheetBody({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <View style={styles.body} testID={testID}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[12] },
  group: { gap: space[4] },
  row: { gap: space[4] },
  status: { gap: space[8] },
});
