import {
  bandWords,
  labelWords,
  verifiedPriceWords,
  type BudgetBandView,
  type ProvenanceKind,
  type VerifiedPrice,
} from '@tatva/contracts';
import { Icon, type IconName } from '@tatva/icons/native';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useHighContrast } from '@/lib/accessibility-store';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { color, motion, radius, size, space } from '@/theme';
import { workspaceColor } from '@/theme/workspace';
import { Button } from '../Button';
import { Text } from '../Text';

/**
 * SMC-17: the shared Studio, moodboard and community layer on the phone. Compositions of the kit
 * on the existing theme roles only (no colour of its own). `theme="workspace"` draws the same parts
 * in the Tatva AI workspace roles (D-ARD-03). Inert until a screen uses it behind its own flag and
 * `smc_design_layer`. The words come from `@tatva/contracts`, shared with the web layer.
 */
export type SmcTheme = 'default' | 'workspace';
/** SMC-29: with higher contrast, hairlines and quiet text use the strong roles of the same theme. */
function usePalette(t: SmcTheme) {
  const p = t === 'workspace' ? workspaceColor : color;
  return useHighContrast()
    ? {
        ...p,
        borderSubtle: p.borderStrong,
        textSecondary: p.textPrimary,
        textTertiary: p.textPrimary,
      }
    : p;
}

/** Named motions in milliseconds; every one is 0 under reduced motion. */
export function useSmcMotion(): Record<'enter' | 'press' | 'sheet' | 'reveal', number> {
  const reduce = useReducedMotion();
  if (reduce) return { enter: 0, press: 0, sheet: 0, reveal: 0 };
  return { enter: motion.page, press: motion.press, sheet: motion.sheet, reveal: motion.page };
}

/** Label chip in words. "Sample" is staff-only and renders nothing for members. */
export function LabelChip({
  kind,
  provider,
  staffView = false,
  onExplain,
  theme = 'default',
}: {
  kind: ProvenanceKind;
  provider?: string | null;
  staffView?: boolean;
  onExplain?: () => void;
  theme?: SmcTheme;
}) {
  const p = usePalette(theme);
  if (kind === 'sample' && !staffView) return null;
  const words = labelWords(kind, provider);
  const ai = kind === 'tatva_ai' || kind === 'provider_ai';
  const body = (
    <View
      style={[
        styles.label,
        { backgroundColor: p.surfaceCard, borderColor: ai ? p.borderStrong : p.borderSubtle },
      ]}
    >
      {ai ? <Icon name="ai" size={size.iconSm} color={p.textSecondary} /> : null}
      <Text variant="caption" style={{ color: p.textPrimary }} numberOfLines={1}>
        {words}
      </Text>
    </View>
  );
  if (!onExplain)
    return (
      <View accessible accessibilityLabel={words}>
        {body}
      </View>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${words}. About this label`}
      onPress={onExplain}
      hitSlop={space[8]}
      style={styles.target}
    >
      {body}
    </Pressable>
  );
}

/** Verified price only (never a raw number); otherwise the enquiry, in words. */
export function PriceChip({
  price,
  onEnquire,
  theme = 'default',
}: {
  price: VerifiedPrice | null;
  onEnquire?: () => void;
  theme?: SmcTheme;
}) {
  const p = usePalette(theme);
  if (!price) {
    if (!onEnquire)
      return (
        <Text variant="small" style={{ color: p.textSecondary }}>
          Ask the supplier for a price
        </Text>
      );
    return (
      <Pressable
        hitSlop={space[2]}
        accessibilityRole="button"
        onPress={onEnquire}
        style={styles.target}
      >
        <Text variant="small" style={{ color: p.textLink, textDecorationLine: 'underline' }}>
          Ask the supplier for a price
        </Text>
      </Pressable>
    );
  }
  return (
    <View style={[styles.chip, { backgroundColor: p.bgSubtle }]}>
      <Text variant="small" style={{ color: p.textPrimary }}>
        {verifiedPriceWords(price)}
      </Text>
    </View>
  );
}

/** Estimate band: a number never appears without "Estimate" and its date. */
export function BudgetBandChip({
  band,
  theme = 'default',
}: {
  band: BudgetBandView;
  theme?: SmcTheme;
}) {
  const p = usePalette(theme);
  const scope = band.scope;
  const words =
    band.state === 'shown'
      ? bandWords(band)
      : band.state === 'pending'
        ? `Working out the ${scope} estimate`
        : `No ${scope} estimate yet: ${band.reason}`;
  return (
    <View
      style={[styles.chip, { backgroundColor: p.bgSubtle }]}
      accessible
      accessibilityLabel={band.state === 'shown' ? `${words}. ${band.basis}` : words}
      accessibilityLiveRegion={band.state === 'pending' ? 'polite' : 'none'}
    >
      <Text
        variant="small"
        style={{ color: band.state === 'shown' ? p.textPrimary : p.textSecondary }}
      >
        {words}
      </Text>
    </View>
  );
}

export type SuggestionState = 'proposed' | 'applied' | 'dismissed' | 'failed';

/** Tatva AI suggestion: nothing changes until Apply; applied offers Undo; failure changes nothing. */
export function SuggestionCard({
  title,
  why,
  state,
  onApply,
  onUndo,
  onDismiss,
  onRetry,
  theme = 'default',
  children,
}: {
  title: string;
  why?: string;
  state: SuggestionState;
  onApply: () => void;
  onUndo?: () => void;
  onDismiss: () => void;
  onRetry?: () => void;
  theme?: SmcTheme;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const p = usePalette(theme);
  if (state === 'dismissed') return null;
  return (
    <View
      accessibilityLabel={`Tatva AI suggestion: ${title}`}
      style={[styles.card, { backgroundColor: p.surfaceCard, borderColor: p.borderSubtle }]}
    >
      <View style={styles.row}>
        <Icon name="ai" size={size.iconSm} color={p.textSecondary} />
        <Text variant="eyebrow" style={{ color: p.textSecondary }}>
          Tatva AI suggestion
        </Text>
      </View>
      <Text variant="label" style={{ color: p.textPrimary }}>
        {title}
      </Text>
      {children}
      {why ? (
        <>
          <Pressable
            hitSlop={space[2]}
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            onPress={() => setOpen((v) => !v)}
            style={styles.target}
          >
            <Text variant="small" style={{ color: p.textLink }}>
              Why
            </Text>
          </Pressable>
          {open ? (
            <Text variant="small" style={{ color: p.textSecondary }}>
              {why}
            </Text>
          ) : null}
        </>
      ) : null}
      <View style={styles.row} accessibilityLiveRegion="polite">
        {state === 'proposed' ? (
          <>
            <Button label="Apply" onPress={onApply} />
            <Button label="Not now" variant="tertiary" onPress={onDismiss} />
          </>
        ) : null}
        {state === 'applied' ? (
          <>
            <Text variant="small" style={{ color: p.successText }}>
              Applied
            </Text>
            {onUndo ? <Button label="Undo" variant="secondary" onPress={onUndo} /> : null}
          </>
        ) : null}
        {state === 'failed' ? (
          <>
            <Text variant="small" accessibilityRole="alert" style={{ color: p.dangerText }}>
              This suggestion could not be applied. Nothing on your board changed.
            </Text>
            {onRetry ? <Button label="Try again" variant="secondary" onPress={onRetry} /> : null}
          </>
        ) : null}
      </View>
    </View>
  );
}

export type StateKind = 'empty' | 'offline' | 'error' | 'not_set_up' | 'not_available';
const STATE_ICON: Record<StateKind, IconName> = {
  empty: 'search-empty',
  offline: 'offline',
  error: 'status-danger',
  not_set_up: 'settings',
  not_available: 'locked',
};
const STATE_TITLE: Record<StateKind, string> = {
  empty: 'Nothing here yet',
  offline: "You're offline",
  error: 'This part did not load',
  not_set_up: 'Not set up yet',
  not_available: 'Not available',
};

/** S-25 state inside the region that failed; words first, retry is a real button. */
export function StateBlock({
  kind,
  title,
  body,
  onRetry,
  supportRef,
  theme = 'default',
}: {
  kind: StateKind;
  title?: string;
  body: string;
  onRetry?: () => void;
  supportRef?: string;
  theme?: SmcTheme;
}) {
  const p = usePalette(theme);
  return (
    <View
      style={styles.state}
      accessibilityRole={kind === 'error' ? 'alert' : 'summary'}
      accessibilityLiveRegion="polite"
    >
      <View style={[styles.stateIcon, { backgroundColor: p.bgSunken }]}>
        <Icon
          name={STATE_ICON[kind]}
          size={size.iconMd}
          color={kind === 'error' ? p.dangerText : p.textSecondary}
        />
      </View>
      <Text variant="title3" style={{ color: p.textPrimary, textAlign: 'center' }}>
        {title ?? STATE_TITLE[kind]}
      </Text>
      <Text variant="body" style={{ color: p.textSecondary, textAlign: 'center' }}>
        {body}
      </Text>
      {kind === 'error' && supportRef ? (
        <Text variant="caption" style={{ color: p.textSecondary }}>
          Support reference: {supportRef}
        </Text>
      ) : null}
      {(kind === 'offline' || kind === 'error') && onRetry ? (
        <Button label="Try again" variant="secondary" onPress={onRetry} />
      ) : null}
    </View>
  );
}

/** Still skeletons at real shapes; hidden from screen readers, the region says "Loading". */
export function SmcSkeleton({
  variant,
  count = 6,
  theme = 'default',
}: {
  variant: 'masonry' | 'list' | 'panel';
  count?: number;
  theme?: SmcTheme;
}) {
  const p = usePalette(theme);
  const bone = { backgroundColor: p.bgSunken };
  return (
    <View accessible accessibilityLabel="Loading" accessibilityState={{ busy: true }}>
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {variant === 'masonry' ? (
          <View style={styles.masonry}>
            {Array.from({ length: count }, (_, i) => (
              <View
                key={i}
                style={[styles.tile, bone, { aspectRatio: [4 / 5, 1, 3 / 4][i % 3] }]}
              />
            ))}
          </View>
        ) : null}
        {variant === 'list'
          ? Array.from({ length: count }, (_, i) => <View key={i} style={[styles.rowBone, bone]} />)
          : null}
        {variant === 'panel' ? (
          <>
            <View style={[styles.panelImage, bone]} />
            <View style={[styles.rowBone, bone]} />
            <View style={[styles.rowBone, bone]} />
          </>
        ) : null}
      </View>
    </View>
  );
}

/** Design question card (S-19). A count shows only when data passes one. */
export function QuestionCard({
  asker,
  question,
  media,
  tags = [],
  answerCount,
  onOpen,
  action,
  theme = 'default',
}: {
  asker: string;
  question: string;
  media?: ReactNode;
  tags?: readonly string[];
  answerCount?: number;
  onOpen?: () => void;
  action?: ReactNode;
  theme?: SmcTheme;
}) {
  const p = usePalette(theme);
  return (
    <View
      style={[styles.card, { backgroundColor: p.surfaceCard, borderColor: p.borderSubtle }]}
      accessibilityLabel={`Design question from ${asker}: ${question}`}
    >
      <Text variant="small" style={{ color: p.textSecondary }}>
        {asker}
      </Text>
      <Pressable accessibilityRole="button" disabled={!onOpen} onPress={onOpen}>
        <Text variant="title3" style={{ color: p.textPrimary }}>
          {question}
        </Text>
      </Pressable>
      {media}
      {tags.length ? (
        <View style={styles.wrapRow}>
          {tags.map((t) => (
            <View key={t} style={[styles.tag, { backgroundColor: p.bgSubtle }]}>
              <Text variant="caption" style={{ color: p.textSecondary }}>
                {t}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      <View style={styles.spread}>
        {typeof answerCount === 'number' ? (
          <Text variant="small" style={{ color: p.textSecondary }}>
            {answerCount === 1 ? '1 answer' : `${answerCount} answers`}
          </Text>
        ) : (
          <View />
        )}
        {action}
      </View>
    </View>
  );
}

/** Verified professional's answer; Tatva AI answers never use this card. */
export function ExpertAnswerCard({
  professional,
  practice,
  answer,
  media,
  onOpen,
  theme = 'default',
}: {
  professional: string;
  practice?: string;
  answer: string;
  media?: ReactNode;
  onOpen?: () => void;
  theme?: SmcTheme;
}) {
  const p = usePalette(theme);
  return (
    <View
      style={[styles.card, { backgroundColor: p.surfaceCard, borderColor: p.borderSubtle }]}
      accessibilityLabel={`Answer from ${professional}, verified professional`}
    >
      <View style={styles.row}>
        <Text variant="label" style={{ color: p.textPrimary }}>
          {professional}
        </Text>
        <View style={[styles.tag, styles.row, { backgroundColor: p.verifiedBg }]}>
          <Icon name="verified" size={size.iconSm} color={p.verifiedIcon} />
          <Text variant="caption" style={{ color: p.verifiedText }}>
            Verified
          </Text>
        </View>
      </View>
      {practice ? (
        <Text variant="small" style={{ color: p.textSecondary }}>
          {practice}
        </Text>
      ) : null}
      <Text variant="body" style={{ color: p.textPrimary }}>
        {answer}
      </Text>
      {media}
      {onOpen ? (
        <Pressable
          hitSlop={space[2]}
          accessibilityRole="button"
          onPress={onOpen}
          style={styles.target}
        >
          <Text variant="small" style={{ color: p.textLink }}>
            View full answer
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * One item of the Create sheet (doc 19 section 3a.5; SMC-16 owns the sheet). Atelier Refined: a
 * hairline row with a bare icon, no box and no tinted circle.
 */
export function CreateTile({
  icon,
  label,
  line,
  onPress,
  theme = 'default',
}: {
  icon: IconName;
  label: string;
  line: string;
  onPress: () => void;
  theme?: SmcTheme;
}) {
  const p = usePalette(theme);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}. ${line}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.createTile,
        { borderColor: p.borderSubtle },
        pressed && { backgroundColor: p.bgSubtle },
      ]}
    >
      <Icon name={icon} size={size.iconLg} color={p.textPrimary} />
      <View style={styles.flex}>
        <Text variant="label" style={{ color: p.textPrimary }}>
          {label}
        </Text>
        <Text variant="small" style={{ color: p.textSecondary }}>
          {line}
        </Text>
      </View>
    </Pressable>
  );
}

/** The centre Create disc: bronze action role, control radius, 44 minimum. */
export function CreateDisc({
  onPress,
  theme = 'default',
}: {
  onPress: () => void;
  theme?: SmcTheme;
}) {
  const p = usePalette(theme);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Create"
      onPress={onPress}
      style={({ pressed }) => [
        styles.disc,
        { backgroundColor: pressed ? p.actionPrimaryPressed : p.actionPrimary },
      ]}
    >
      <Icon name="add" size={size.iconMd} color={p.textOnAction} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  target: { minHeight: size.target, justifyContent: 'center' },
  label: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[4],
    alignSelf: 'flex-start',
    paddingHorizontal: space[8],
    paddingVertical: space[2],
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.ctl,
  },
  chip: {
    alignSelf: 'flex-start',
    paddingHorizontal: space[8],
    paddingVertical: space[4],
    borderRadius: radius.ctl,
  },
  card: {
    gap: space[8],
    padding: space[16],
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.ctl,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[8], flexWrap: 'wrap' },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[4] },
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tag: { paddingHorizontal: space[8], paddingVertical: space[2], borderRadius: radius.ctl },
  state: {
    alignItems: 'center',
    gap: space[8],
    paddingVertical: space[32],
    paddingHorizontal: space[16],
  },
  stateIcon: {
    width: space[64],
    height: space[64],
    borderRadius: radius.round,
    alignItems: 'center',
    justifyContent: 'center',
  },
  masonry: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  tile: { width: '48%', borderRadius: radius.ctl },
  rowBone: { height: space[12], marginBottom: space[8], borderRadius: radius.none },
  panelImage: { aspectRatio: 4 / 3, marginBottom: space[8], borderRadius: radius.none },
  createTile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[16],
    minHeight: size.target,
    paddingVertical: space[16],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  flex: { flex: 1 },
  disc: {
    width: size.target,
    height: size.target,
    borderRadius: radius.round,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
