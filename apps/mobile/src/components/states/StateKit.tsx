import { trackErrorShown } from '@/lib/error-events';
import { Icon, type IconName } from '@tatva/icons/native';
import { HONESTY_LABELS, offlineLine, type HonestyLabelKind } from '@tatva/contracts';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  findNodeHandle,
  StyleSheet,
  View,
  type DimensionValue,
} from 'react-native';
import { activeLocale } from '@/lib/i18n';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { color, motion, radius, size, space } from '@/theme';
import { Button } from '../Button';
import { Text } from '../Text';
import { Banner } from '../States';
import { LABEL_TEXT, STATE_TEXT } from './state-copy';

/**
 * UX-03 shared states kit (phone). One place for the five states every surface needs: loading,
 * empty, error, offline and denied, plus the honest label. It builds on the existing kit
 * (`EmptyState`, `ErrorState`, `Skeleton`, `Banner`, `OfflineBanner`), which are re-exported here
 * so a screen imports its states from one file. Colours and radii are the existing theme roles;
 * copy comes from `@tatva/contracts` (`labels.ts`).
 */
export { EmptyState } from '../EmptyState';
export { Banner, ErrorState, OfflineBanner, Skeleton } from '../States';
export { OfflineLine } from '../OfflineLine';

/** Most placeholder tiles or rows shown at once (UX-03 FR-6). */
export const MAX_PLACEHOLDERS = 8;

/** True once `ms` have passed: placeholders appear only after this, so a fast load never flashes. */
export function useAfterDelay(ms: number = motion.skeletonDelay): boolean {
  const [shown, setShown] = useState(ms <= 0);
  useEffect(() => {
    if (ms <= 0) return;
    const t = setTimeout(() => setShown(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return shown;
}

/**
 * Soft shimmer for placeholders: opacity eases between two values over `motion.shimmer`. Under
 * reduced motion the value is fixed, so nothing moves (UX-03 section 6).
 */
function useShimmer(): Animated.Value {
  const reduced = useReducedMotion();
  const [value] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reduced) {
      value.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(value, {
          toValue: 0.55,
          duration: motion.shimmer / 2,
          useNativeDriver: true,
        }),
        Animated.timing(value, { toValue: 1, duration: motion.shimmer / 2, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, value]);
  return value;
}

function Busy({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <View
      accessibilityLabel={label ?? STATE_TEXT.loading.label}
      accessibilityState={{ busy: true }}
      accessibilityLiveRegion="polite"
    >
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {children}
      </View>
    </View>
  );
}

/**
 * LoadingGrid: up to 8 image tiles (default 6, two columns). A tile takes the dominant colour of
 * its stored image when the caller has it (`tileColours`, from the stored average), else the
 * existing sunken ground. Never a spinner for a grid (PT-F35).
 */
export function LoadingGrid({
  count = 6,
  columns = 2,
  tileColours,
  delayMs,
  testID = 'loading-grid',
}: {
  count?: number;
  columns?: number;
  tileColours?: readonly (string | null | undefined)[];
  delayMs?: number;
  testID?: string;
}) {
  const shown = useAfterDelay(delayMs);
  const shimmer = useShimmer();
  const n = Math.max(0, Math.min(count, MAX_PLACEHOLDERS));
  const width: DimensionValue = `${100 / columns}%`;
  return (
    <Busy>
      {shown ? (
        <Animated.View style={[styles.grid, { opacity: shimmer }]} testID={testID}>
          {Array.from({ length: n }, (_, i) => (
            <View key={i} style={[styles.tileCell, { width }]}>
              <View
                style={[styles.tile, tileColours?.[i] ? { backgroundColor: tileColours[i] } : null]}
              />
            </View>
          ))}
        </Animated.View>
      ) : null}
    </Busy>
  );
}

/** LoadingList: up to 8 rows with a leading block and two lines. */
export function LoadingList({
  rows = 5,
  delayMs,
  label,
  testID = 'loading-list',
}: {
  rows?: number;
  delayMs?: number;
  /** What is loading, read once instead of "Loading" (the sheet kit passes its own words). */
  label?: string;
  testID?: string;
}) {
  const shown = useAfterDelay(delayMs);
  const shimmer = useShimmer();
  const n = Math.max(0, Math.min(rows, MAX_PLACEHOLDERS));
  return (
    <Busy label={label}>
      {shown ? (
        <Animated.View style={{ opacity: shimmer }} testID={testID}>
          {Array.from({ length: n }, (_, i) => (
            <View key={i} style={styles.listRow}>
              <View style={[styles.bone, styles.listLead]} />
              <View style={styles.listLines}>
                <View style={[styles.bone, styles.listLine]} />
                <View style={[styles.bone, styles.listLine, styles.listLineShort]} />
              </View>
            </View>
          ))}
        </Animated.View>
      ) : null}
    </Busy>
  );
}

export type PanelAction = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'tertiary';
  icon?: IconName;
  disabled?: boolean;
  /** Why it is disabled, shown beside the button, never silent (UX-03 section 6). */
  reason?: string;
};

function ActionList({ actions }: { actions?: PanelAction[] }) {
  if (!actions?.length) return null;
  return (
    <View style={styles.actions}>
      {actions.slice(0, 3).map((a, i) => (
        <Button
          key={a.label}
          label={a.label}
          icon={a.icon}
          onPress={a.onPress}
          disabled={a.disabled}
          reason={a.reason}
          variant={a.variant ?? (i === 0 ? 'primary' : 'secondary')}
          size="lg"
        />
      ))}
    </View>
  );
}

function PanelIcon({ icon, tone }: { icon: IconName; tone?: 'danger' }) {
  return (
    <View
      style={styles.icon}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Icon
        name={icon}
        size={size.iconLg}
        color={tone === 'danger' ? color.dangerText : color.textSecondary}
      />
    </View>
  );
}

/**
 * EmptyPanel: icon, a one-line title, a line of at most two sentences and up to three actions
 * (PT-F36: an empty board offers starter actions). The title is "Nothing here yet" by default.
 */
export function EmptyPanel({
  icon = 'search-empty',
  title = STATE_TEXT.empty.title,
  line,
  actions,
  testID = 'empty-panel',
}: {
  icon?: IconName;
  title?: string;
  line?: string;
  actions?: PanelAction[];
  testID?: string;
}) {
  return (
    <View style={styles.panel} testID={testID}>
      <PanelIcon icon={icon} />
      <Text variant="title2" accessibilityRole="header" style={styles.centre}>
        {title}
      </Text>
      {line ? (
        <Text variant="body" tone="secondary" style={styles.centre}>
          {line}
        </Text>
      ) : null}
      <ActionList actions={actions} />
    </View>
  );
}

/**
 * ErrorPanel: what failed, whether the member's work is safe, and one action (FR-8). No code is
 * shown to members. `retrying` keeps the last good content visible (`children`) and shows the
 * button loading. `notCharged` adds "Not charged." for a failed Tatva AI run that used no
 * allowance (SH-F20). Focus moves to the title when the panel appears.
 */
export function ErrorPanel({
  title = STATE_TEXT.error.title,
  line = STATE_TEXT.error.line,
  onRetry,
  retrying = false,
  notCharged = false,
  children,
  testID = 'error-panel',
  error,
}: {
  title?: string;
  line?: string;
  onRetry?: () => void;
  retrying?: boolean;
  notCharged?: boolean;
  /** The last good content, kept on screen under the panel while a retry runs. */
  children?: ReactNode;
  testID?: string;
  /** The failure behind the panel, for the one `error_shown` event (codes only). */
  error?: unknown;
}) {
  const titleRef = useRef<View>(null);
  useEffect(() => {
    // One `error_shown` per appearance, as the older error state sends (ANALYTICS-009).
    trackErrorShown('inline', Boolean(onRetry), error);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const node = titleRef.current ? findNodeHandle(titleRef.current) : null;
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  }, []);
  const full = notCharged ? `${line} ${STATE_TEXT.error.notCharged}` : line;
  return (
    <View>
      <View style={styles.panel} accessibilityLiveRegion="polite" testID={testID}>
        <PanelIcon icon="status-attention" tone="danger" />
        <View ref={titleRef} accessible accessibilityRole="header" accessibilityLabel={title}>
          <Text variant="title2" style={styles.centre}>
            {title}
          </Text>
        </View>
        <Text variant="body" tone="secondary" style={styles.centre}>
          {full}
        </Text>
        {onRetry ? (
          <Button
            label={STATE_TEXT.error.retry}
            loadingLabel={STATE_TEXT.error.retrying}
            loading={retrying}
            onPress={onRetry}
            variant="primary"
            size="lg"
          />
        ) : null}
      </View>
      {children}
    </View>
  );
}

/**
 * OfflinePanel: one strip "You are offline. Showing what was saved on this phone." with the clock
 * time of the last sync. It sits above content that stays visible; a screen disables its network
 * actions with a reason beside them (`PanelAction.reason`), never silently.
 */
export function OfflinePanel({
  lastSync,
  testID = 'offline-panel',
}: {
  lastSync?: Date | null;
  testID?: string;
}) {
  return (
    <View testID={testID}>
      <Banner
        global
        tone="neutral"
        icon="offline"
        title={offlineLine(lastSync, 'phone', activeLocale())}
      />
    </View>
  );
}

/**
 * DeniedPanel: who can open it and how to ask. It never says whether the record exists beyond
 * "ask the owner" (section 11). Back is always offered; Request access only where a record exists.
 */
export function DeniedPanel({
  onBack,
  onRequestAccess,
  requested = false,
  testID = 'denied-panel',
}: {
  onBack: () => void;
  onRequestAccess?: () => void;
  requested?: boolean;
  testID?: string;
}) {
  const actions: PanelAction[] = [];
  if (onRequestAccess) {
    actions.push({
      label: STATE_TEXT.denied.request,
      onPress: onRequestAccess,
      disabled: requested,
      reason: requested ? STATE_TEXT.requested : undefined,
    });
  }
  actions.push({
    label: STATE_TEXT.denied.back,
    onPress: onBack,
    variant: onRequestAccess ? 'secondary' : 'primary',
  });
  return (
    <View style={styles.panel} testID={testID}>
      <PanelIcon icon="locked" />
      <Text variant="title2" accessibilityRole="header" style={styles.centre}>
        {STATE_TEXT.denied.title}
      </Text>
      <Text variant="body" tone="secondary" style={styles.centre}>
        {STATE_TEXT.denied.line}
      </Text>
      <ActionList actions={actions} />
    </View>
  );
}

/**
 * OffPanel: this part of Tatva is switched off. Not DeniedPanel, which tells the reader to ask an
 * owner for an invitation and would be untrue here. The words are NotAvailableScreen's.
 */
export function OffPanel({
  onBack,
  testID = 'off-panel',
}: {
  onBack: () => void;
  testID?: string;
}) {
  return (
    <View style={styles.panel} testID={testID}>
      <PanelIcon icon="status-unavailable" />
      <Text variant="title2" accessibilityRole="header" style={styles.centre}>
        {STATE_TEXT.off.title}
      </Text>
      <Text variant="body" tone="secondary" style={styles.centre}>
        {STATE_TEXT.off.line}
      </Text>
      <ActionList
        actions={[{ label: STATE_TEXT.denied.back, onPress: onBack, variant: 'primary' }]}
      />
    </View>
  );
}

/**
 * HonestyLabel: the one label for Tatva AI concepts, estimates, measured, inferred and verified
 * content. Icon plus text, never colour alone, never removable (North Star P4). The words come
 * from the shared catalogue; the hint is read aloud with it.
 *
 * `line` replaces the words only (the dated `aiConceptLabelLine(date)`, or a look's
 * `LOOK_PICTURE_LABEL`). Pass only text built from the shared words in `@tatva/contracts`.
 * `grouped` is for a label inside a parent that is already one stop and says the words itself.
 */
export function HonestyLabel({
  kind,
  line,
  grouped = false,
  testID = 'honesty-label',
}: {
  kind: HonestyLabelKind;
  line?: string;
  grouped?: boolean;
  testID?: string;
}) {
  const l = { ...LABEL_TEXT[kind], icon: HONESTY_LABELS[kind].icon };
  const text = line ?? l.text;
  return (
    <View
      style={styles.label}
      accessible={!grouped}
      accessibilityLabel={grouped ? undefined : `${text.replace(/\.$/, '')}. ${l.hint}`}
      testID={testID}
    >
      <Icon name={l.icon as IconName} size={size.iconMd} color={color.textSecondary} />
      <Text variant="caption" tone="secondary" style={styles.labelText}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: space[12],
    maxWidth: size.readingMax,
    width: '100%',
    alignItems: 'center',
    alignSelf: 'center',
    paddingVertical: space[24],
  },
  centre: { textAlign: 'center' },
  icon: {
    width: size.emptyIconCircle,
    height: size.emptyIconCircle,
    borderRadius: radius.round,
    backgroundColor: color.surfaceRaised,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: { alignSelf: 'stretch', gap: space[8], marginTop: space[8] },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  tileCell: { padding: space[4] },
  tile: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: radius.img,
    backgroundColor: color.bgSunken,
  },
  bone: { backgroundColor: color.bgSunken },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    minHeight: size.row,
    paddingVertical: space[8],
  },
  listLead: { width: size.row - space[8], height: size.row - space[8], borderRadius: radius.round },
  listLines: { flex: 1, gap: space[8] },
  listLine: { height: space[12], borderRadius: radius.xs, width: '100%' },
  listLineShort: { width: '60%' },
  label: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: space[4],
    paddingVertical: space[4],
    paddingHorizontal: space[8],
    borderRadius: radius.xs,
    backgroundColor: color.surfaceRaised,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
  labelText: { flexShrink: 1 },
});
