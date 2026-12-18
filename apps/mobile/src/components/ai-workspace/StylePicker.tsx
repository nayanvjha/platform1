/*
 * ARD 07 (prompt 07 E.14, G): the style picker on the phone. A horizontal list of style cards from
 * `GET /workspace/styles` (`WorkspaceStyleList`), Auto first with its description; each card shows
 * 3 to 5 swatch dots (one accessible name from `swatch_label`, "Ivory, teak brown, brass"), the
 * display name and two material words. Selected: the workspace gold line (`borderSelected`, gold
 * deep) as a thicker border plus a check mark; gold is never text on the light card. Loading shows
 * six skeleton cards; a failed load says so with Retry (Auto still works). The swatch colours are
 * the only colours not from tokens: they are the data being shown.
 */

import type { StyleSlug, WorkspaceStyleItem } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { StyleLoad } from '@/lib/workspace';
import { radius, size, space } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import { t } from './workspace-copy';
import { LOOKS_COPY, orderLooks } from './room-presets';
import { slugWords } from './workspace-model';
import { WsButton, WsText } from './ws-kit';

export const STYLE_SKELETONS = 6;
const CARD_WIDTH = space[80] + space[56];

/** Two material words for a card: `light-oak` reads "light oak". */
export const materialWords = (item: Pick<WorkspaceStyleItem, 'materials'>) =>
  item.materials.slice(0, 2).map(slugWords).join(', ');

function Swatch({ colours, label }: { colours: readonly string[]; label: string }) {
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={k.swatch}
      testID="ws-style-swatch"
    >
      {colours.slice(0, 5).map((hex, i) => (
        <View key={`${i}-${hex}`} style={[k.dot, { backgroundColor: hex }]} />
      ))}
    </View>
  );
}

function Card({
  on,
  disabled,
  label,
  onPress,
  testID,
  children,
}: {
  on: boolean;
  disabled: boolean;
  label: string;
  onPress: () => void;
  testID: string;
  children: React.ReactNode;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: on, disabled }}
      onPress={disabled ? undefined : onPress}
      style={[k.card, on && k.cardOn, disabled && k.cardOff]}
    >
      {on ? (
        <View style={k.check}>
          <Icon name="check" size={size.iconSm} color={c.selectedText} />
        </View>
      ) : null}
      {children}
    </Pressable>
  );
}

export function StylePicker({
  styleLoad,
  value,
  onChange,
  disabled,
  readingDone,
  tested,
}: {
  styleLoad: StyleLoad;
  /**
   * AI-03 (`mvx_ai_looks` on): the styles that passed the quality check. Given, the tested looks
   * come first and the rest carry "Early"; omitted, the order and cards are exactly as before.
   */
  tested?: readonly StyleSlug[];
  /** `settings.style_id`: the chosen item's id, or null for Auto. */
  value: string | null;
  onChange: (id: string | null) => void;
  disabled: boolean;
  /** The room reading is done, so Auto can use what it saw. */
  readingDone: boolean;
}) {
  if (styleLoad.state === 'loading') {
    return (
      <View
        accessible
        accessibilityLabel={t('ws.style.loading')}
        accessibilityState={{ busy: true }}
        testID="ws-style-loading"
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={k.row}
          scrollEnabled={false}
        >
          {Array.from({ length: STYLE_SKELETONS }, (_, i) => (
            <View key={i} style={[k.card, k.skeleton]} testID="ws-style-skeleton">
              <View style={[k.bar, k.barShort]} />
              <View style={k.bar} />
              <View style={[k.bar, k.barShort]} />
            </View>
          ))}
        </ScrollView>
      </View>
    );
  }

  const autoLabel = styleLoad.auto?.label ?? t('ws.settings.auto');
  const autoOn = value === null;
  return (
    <View style={k.wrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="radiogroup"
        accessibilityLabel={t('ws.style.title')}
        contentContainerStyle={k.row}
        testID="ws-style"
      >
        <Card
          testID="ws-style-auto"
          on={autoOn}
          disabled={disabled}
          label={autoLabel}
          onPress={() => onChange(null)}
        >
          <WsText variant="label" tone={autoOn ? 'onInverse' : 'primary'}>
            {autoLabel}
          </WsText>
          {styleLoad.auto?.description ? (
            <WsText variant="caption" tone={autoOn ? 'onInverse' : 'secondary'} numberOfLines={4}>
              {styleLoad.auto.description}
            </WsText>
          ) : null}
        </Card>
        {(tested
          ? orderLooks(styleLoad.items, tested)
          : styleLoad.items.map((item) => ({ item, early: false }))
        ).map(({ item, early }) => {
          const words = materialWords(item);
          const on = value === item.id;
          return (
            <Card
              key={item.id}
              testID={`ws-style-${item.slug}`}
              on={on}
              disabled={disabled}
              label={early ? `${item.display_name}, ${LOOKS_COPY.early}` : item.display_name}
              onPress={() => onChange(item.id)}
            >
              <Swatch colours={item.swatch} label={item.swatch_label} />
              <WsText variant="label" tone={on ? 'onInverse' : 'primary'} numberOfLines={2}>
                {item.display_name}
              </WsText>
              {words ? (
                <WsText variant="caption" tone={on ? 'onInverse' : 'secondary'} numberOfLines={1}>
                  {words}
                </WsText>
              ) : null}
              {early ? (
                <WsText
                  variant="caption"
                  tone={on ? 'onInverse' : 'secondary'}
                  testID={`ws-style-early-${item.slug}`}
                >
                  {LOOKS_COPY.early}
                </WsText>
              ) : null}
            </Card>
          );
        })}
      </ScrollView>
      {styleLoad.state === 'failed' ? (
        <View style={k.failed} testID="ws-style-failed">
          <WsText variant="small" tone="secondary" live>
            {t('ws.style.failed')}
          </WsText>
          {styleLoad.retry ? (
            <WsButton
              testID="ws-style-retry"
              label={t('ws.style.retry')}
              variant="secondary"
              small
              onPress={styleLoad.retry}
            />
          ) : null}
        </View>
      ) : null}
      {autoOn ? (
        <WsText variant="small" tone="secondary" testID="ws-style-auto-line">
          {readingDone ? t('ws.style.auto_reading') : t('ws.style.auto_no_reading')}
        </WsText>
      ) : null}
    </View>
  );
}

const k = StyleSheet.create({
  wrap: { gap: space[8] },
  row: { gap: space[8], paddingVertical: space[2] },
  card: {
    width: CARD_WIDTH,
    minHeight: size.target + space[56],
    gap: space[4],
    padding: space[12],
    borderRadius: radius.tile,
    borderWidth: size.hairline,
    borderColor: c.borderSubtle,
    backgroundColor: c.surfaceCard,
  },
  cardOn: {
    borderWidth: size.indicator,
    borderColor: c.borderSelected,
    backgroundColor: c.selectedBg,
  },
  cardOff: { opacity: 0.6 },
  check: { position: 'absolute', top: space[8], right: space[8] },
  swatch: { flexDirection: 'row', gap: space[4], marginBottom: space[4] },
  dot: {
    width: space[16],
    height: space[16],
    borderRadius: radius.ctl,
    borderWidth: size.hairline,
    borderColor: c.borderSubtle,
  },
  skeleton: { backgroundColor: c.bgSunken, borderColor: c.bgSunken },
  bar: { height: space[12], borderRadius: radius.xs, backgroundColor: c.bgSubtle },
  barShort: { width: '60%' },
  failed: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space[8] },
});
