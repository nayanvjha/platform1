/*
 * AI-03 (FR-1, FR-2; behind `mvx_ai_looks`): the looks. A row of cards (Auto, then the first six,
 * tested ones first), "See all 15" with the rest under "More looks (early)", and a detail sheet
 * with a look's materials, furniture, light and how it sits in homes in India. Every word and
 * colour comes from the bundled style specs, so the gallery opens at once and works with no
 * connection; only choosing a look needs the library's id from the server. The palette colours are
 * the one place raw colours show: they are the data.
 */

import type { StyleSlug, WorkspaceRoomType } from '@tatva/contracts';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { BottomSheet } from '@/components/Overlays';
import type { StyleLoad } from '@/lib/workspace';
import { radius, size, space } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import {
  LOOKS_COPY as COPY,
  allLooks,
  firstLooks,
  presetFor,
  roomPhrase,
  type Look,
} from './room-presets';
import { t } from './workspace-copy';
import { WsButton, WsText } from './ws-kit';

const CARD_WIDTH = space[80] * 3;

function Strip({ colours, tall = false }: { colours: readonly string[]; tall?: boolean }) {
  // The card's or sheet's own words name the palette.
  return (
    <View
      style={[s.strip, tall && s.stripTall]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {colours.map((hex, i) => (
        <View key={`${i}-${hex}`} style={[s.band, { backgroundColor: hex }]} />
      ))}
    </View>
  );
}

/** One look's card. It opens the look; it never chooses it by itself. */
export function LookCard({
  look,
  on = false,
  wide = false,
  disabled = false,
  onPress,
}: {
  look: Look;
  on?: boolean;
  /** Fills its column (the list of all looks). */
  wide?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={`ws-style-${look.slug}`}
      accessibilityRole="button"
      accessibilityLabel={look.label}
      accessibilityState={{ selected: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[s.card, wide ? s.cardWide : s.cardRow, on && s.cardOn]}
    >
      <Strip colours={look.strip} />
      <View style={s.nameRow}>
        <View style={s.flex}>
          <WsText variant="label">{look.name}</WsText>
        </View>
        <WsText
          variant="caption"
          tone="secondary"
          testID={`ws-style-${look.early ? 'early' : 'tested'}-${look.slug}`}
        >
          {look.early ? COPY.early : COPY.tested}
        </WsText>
      </View>
      <WsText variant="small" tone="secondary">
        {look.summary}
      </WsText>
      <WsText variant="caption" tone="secondary">
        {COPY.bestFor(look.bestFor)}
      </WsText>
      <WsText variant="caption" tone="secondary">
        {COPY.notWith(look.notWith)}
      </WsText>
    </Pressable>
  );
}

function Lines({ title, items }: { title: string; items: readonly string[] }) {
  return (
    <View style={s.lines}>
      <WsText variant="label" header>
        {title}
      </WsText>
      {items.map((x) => (
        <WsText key={x} variant="small">
          {x}
        </WsText>
      ))}
    </View>
  );
}

function LookDetail({ look }: { look: Look }) {
  return (
    <View style={s.detail} testID="ws-look-detail">
      <Strip colours={look.strip} tall />
      <WsText variant="body">{look.summary}</WsText>
      <WsText variant="small" tone="secondary">
        {look.early ? `${COPY.early}. ${COPY.earlyHint}` : COPY.tested}
      </WsText>
      <View style={s.lines}>
        <WsText variant="label" header>
          {COPY.materials}
        </WsText>
        <View style={s.chips}>
          {look.materials.map((m) => (
            <View key={m} style={s.chip}>
              <WsText variant="small">{m}</WsText>
            </View>
          ))}
        </View>
      </View>
      <Lines title={COPY.furniture} items={look.furniture} />
      <Lines title={COPY.lighting} items={look.lighting} />
      <Lines title={COPY.india} items={look.india} />
      <WsText variant="small" tone="secondary">
        {COPY.bestFor(look.bestFor)}
      </WsText>
      <WsText variant="small" tone="secondary">
        {COPY.notWith(look.notWith)}
      </WsText>
    </View>
  );
}

/** The tested looks, then the early ones under their own heading. */
export function LookList({
  looks,
  chosen = null,
  onOpen,
}: {
  looks: readonly Look[];
  chosen?: StyleSlug | null;
  onOpen: (slug: StyleSlug) => void;
}) {
  const groups = [
    { title: COPY.testedTitle, items: looks.filter((l) => !l.early) },
    { title: COPY.earlyTitle, items: looks.filter((l) => l.early) },
  ].filter((g) => g.items.length > 0);
  return (
    <View style={s.detail} testID="ws-looks-all">
      {groups.map((g) => (
        <View key={g.title} style={s.lines}>
          <WsText variant="label" header>
            {g.title}
          </WsText>
          {g.items.map((l) => (
            <LookCard
              key={l.slug}
              look={l}
              wide
              on={l.slug === chosen}
              onPress={() => onOpen(l.slug)}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

/** One look's sheet; the host says what its main button does. */
export function LookSheet({
  look,
  action,
  onBack,
  onClose,
}: {
  look: Look | null;
  action: { label: string; disabled?: boolean; onPress: () => void } | null;
  onBack?: (() => void) | undefined;
  onClose: () => void;
}) {
  return (
    <BottomSheet
      visible={look !== null}
      onClose={onClose}
      title={look?.name ?? COPY.title}
      footer={
        <View style={s.lines}>
          {action ? (
            <WsButton
              testID="ws-look-action"
              label={action.label}
              disabled={action.disabled ?? false}
              onPress={action.onPress}
            />
          ) : null}
          {onBack ? (
            <WsButton
              testID="ws-look-back"
              variant="tertiary"
              label={COPY.backToAll}
              onPress={onBack}
            />
          ) : null}
        </View>
      }
    >
      {look ? <LookDetail look={look} /> : null}
    </BottomSheet>
  );
}

/** The looks inside a design's settings: Auto, the row, all looks and a look's sheet. */
export function LooksPicker({
  styleLoad,
  tested,
  value,
  onChange,
  disabled,
  autoLine,
}: {
  styleLoad: StyleLoad;
  tested: readonly StyleSlug[];
  value: string | null;
  onChange: (id: string | null) => void;
  disabled: boolean;
  autoLine: string;
}) {
  const [open, setOpen] = useState<{ slug: StyleSlug | null; fromAll: boolean } | null>(null);
  const looks = useMemo(() => allLooks(tested), [tested]);
  const chosen = styleLoad.items.find((i) => i.id === value)?.slug ?? null;
  const row = useMemo(() => firstLooks(looks, chosen), [looks, chosen]);
  const look = open?.slug ? (looks.find((l) => l.slug === open.slug) ?? null) : null;
  const id = look ? (styleLoad.items.find((i) => i.slug === look.slug)?.id ?? null) : null;
  const autoLabel = styleLoad.auto?.label ?? t('ws.settings.auto');
  return (
    <View style={s.lines}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityLabel={COPY.title}
        contentContainerStyle={s.row}
        testID="ws-style"
      >
        <Pressable
          testID="ws-style-auto"
          accessibilityRole="button"
          accessibilityLabel={autoLabel}
          accessibilityState={{ selected: value === null, disabled }}
          disabled={disabled}
          onPress={() => onChange(null)}
          style={[s.card, s.cardAuto, value === null && s.cardOn]}
        >
          <WsText variant="label">{autoLabel}</WsText>
          {styleLoad.auto?.description ? (
            <WsText variant="small" tone="secondary">
              {styleLoad.auto.description}
            </WsText>
          ) : null}
        </Pressable>
        {row.map((l) => (
          <LookCard
            key={l.slug}
            look={l}
            on={l.slug === chosen}
            onPress={() => setOpen({ slug: l.slug, fromAll: false })}
          />
        ))}
      </ScrollView>
      <WsButton
        testID="ws-looks-see-all"
        variant="tertiary"
        label={COPY.seeAll(looks.length)}
        onPress={() => setOpen({ slug: null, fromAll: true })}
      />
      {styleLoad.state === 'failed' ? (
        <View style={s.lines} testID="ws-style-failed">
          <WsText variant="small" tone="secondary" live>
            {COPY.offline}
          </WsText>
          {styleLoad.retry ? (
            <WsButton
              testID="ws-style-retry"
              label={COPY.retry}
              variant="secondary"
              small
              onPress={styleLoad.retry}
            />
          ) : null}
        </View>
      ) : null}
      {value === null ? (
        <WsText variant="small" tone="secondary" testID="ws-style-auto-line">
          {autoLine}
        </WsText>
      ) : null}
      <BottomSheet
        visible={open !== null && look === null}
        onClose={() => setOpen(null)}
        title={COPY.title}
      >
        <LookList
          looks={looks}
          chosen={chosen}
          onOpen={(slug) => setOpen({ slug, fromAll: true })}
        />
      </BottomSheet>
      <LookSheet
        look={look}
        onClose={() => setOpen(null)}
        onBack={open?.fromAll ? () => setOpen({ slug: null, fromAll: true }) : undefined}
        action={{
          label: look && look.slug === chosen ? COPY.using : COPY.use,
          disabled: disabled || !id || look?.slug === chosen,
          onPress: () => {
            if (id) onChange(id);
            setOpen(null);
          },
        }}
      />
    </View>
  );
}

/**
 * AI-03 (FR-4, FR-5): after a room with a preset is chosen, say so plainly, with the way to every
 * setting it filled, and for a pooja room say the sacred items stay as they are.
 */
export function PresetNote({
  room,
  onSettings,
}: {
  room: WorkspaceRoomType | undefined;
  onSettings?: () => void;
}) {
  const preset = presetFor(room);
  if (!preset) return null;
  return (
    <View style={s.lines} accessibilityLiveRegion="polite" testID="ws-preset-note">
      <WsText variant="small" tone="secondary">
        {COPY.presetChosen(roomPhrase(preset.room_type))}
      </WsText>
      {preset.protected.length > 0 ? (
        <WsText variant="small" tone="secondary" testID="ws-preset-protected">
          {COPY.poojaProtected}
        </WsText>
      ) : null}
      {onSettings ? (
        <WsButton
          testID="ws-preset-settings"
          label={COPY.allSettings}
          variant="tertiary"
          small
          onPress={onSettings}
        />
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  row: { gap: space[12], paddingVertical: space[4] },
  flex: { flex: 1 },
  card: {
    gap: space[8],
    padding: space[12],
    borderRadius: radius.tile,
    borderWidth: size.hairline,
    borderColor: c.borderSubtle,
    backgroundColor: c.surfaceCard,
  },
  cardRow: { width: CARD_WIDTH },
  cardAuto: { width: CARD_WIDTH - space[80], minHeight: size.target },
  cardWide: { alignSelf: 'stretch' },
  cardOn: { borderWidth: size.indicator, borderColor: c.borderSelected },
  nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[8] },
  strip: {
    flexDirection: 'row',
    height: space[24],
    borderRadius: radius.xs,
    overflow: 'hidden',
    borderWidth: size.hairline,
    borderColor: c.borderSubtle,
  },
  stripTall: { height: space[56] },
  band: { flex: 1 },
  detail: { gap: space[16], paddingBottom: space[16] },
  lines: { gap: space[8] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  chip: {
    paddingHorizontal: space[12],
    paddingVertical: space[4],
    borderRadius: radius.ctl,
    borderWidth: size.hairline,
    borderColor: c.borderSubtle,
  },
});
