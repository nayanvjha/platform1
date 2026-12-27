/*
 * AI-03 (FR-3, FR-6, FR-7; `mvx_ai_looks`): colour mood, budget feel and Vastu guidance on the Look
 * step of "Redesign my room". Three one-line rows say what is set; each opens a sheet with the same
 * choices as the settings of a design. A budget feel is a word, never an amount, and the wall's
 * direction is asked, never guessed.
 */

import {
  budgetFeelWord,
  LOOK_OPTION_COPY as COPY,
  moodWord,
  vastuWord,
  VASTU_INTERPRETATIONS_NOTE,
  type WorkspaceBudgetBand,
  type WorkspaceSettings,
  type WorkspaceVastu,
} from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { BottomSheet } from '@/components/Overlays';
import { size, space } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import { VastuSection, type VastuFacingControl } from './DesignMemory';
import { LOOKS_COPY } from './room-presets';
import { budgetChoices, MOOD, NO_BAND } from './SettingsPanel';
import { WsButton, WsChips, WsText } from './ws-kit';

type Open = 'mood' | 'budget' | 'vastu';

export interface BandControl {
  value: WorkspaceBudgetBand | null;
  onChange: (band: WorkspaceBudgetBand | null) => void;
  /** With no connection the feel cannot be saved. */
  disabled?: boolean;
}

/**
 * The saved budget feel is read after the steps are drawn. What a room preset (or a guest's choice)
 * asks for waits for that answer, so a feel saved earlier is never written over.
 */
export function useBandWhenRead(band: BandControl | undefined) {
  const want = useRef<((current: WorkspaceBudgetBand | null) => WorkspaceBudgetBand | null) | null>(
    null,
  );
  const settle = () => {
    if (!band || band.disabled || !want.current) return;
    const next = want.current(band.value);
    want.current = null;
    if (next) band.onChange(next);
  };
  useEffect(settle);
  return (pick: (current: WorkspaceBudgetBand | null) => WorkspaceBudgetBand | null) => {
    want.current = pick;
    settle();
  };
}

export function LookOptions({
  draft,
  onChange,
  disabled,
  band,
  vastu = null,
  facing,
}: {
  draft: WorkspaceSettings;
  onChange: (next: WorkspaceSettings) => void;
  disabled: boolean;
  /** Left out while it could not be read (an older server): then the row is not drawn. */
  band?: BandControl | undefined;
  /** `project.vastu`; null until the design exists and its switch is saved. */
  vastu?: WorkspaceVastu | null | undefined;
  /** Left out for a guest: the direction belongs to a design. */
  facing?: VastuFacingControl | undefined;
}) {
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const rows: { key: Open; label: string; value: string }[] = [
    { key: 'mood', label: COPY.mood, value: moodWord(draft) },
    ...(band
      ? [{ key: 'budget' as const, label: COPY.budget, value: budgetFeelWord(band.value) }]
      : []),
    { key: 'vastu', label: COPY.vastu, value: vastuWord(draft) },
  ];
  const vastuOn = draft.vastu === 'on';
  return (
    <View testID="designer-look-options">
      {rows.map((r) => (
        <Pressable
          key={r.key}
          testID={`designer-option-${r.key}`}
          accessibilityRole="button"
          accessibilityLabel={`${r.label}: ${r.value}. ${COPY.change}`}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={() => setOpen(r.key)}
          style={s.row}
        >
          <WsText variant="label">{r.label}</WsText>
          <View style={s.value}>
            <WsText variant="small" tone="secondary">
              {r.value}
            </WsText>
          </View>
          <Icon name="chevron-right" size={size.iconSm} color={c.textSecondary} />
        </Pressable>
      ))}
      <BottomSheet
        visible={open !== null}
        onClose={close}
        title={open === 'budget' ? LOOKS_COPY.budgetTitle : open ? COPY[open] : COPY.mood}
        footer={<WsButton testID="designer-option-done" label={COPY.done} onPress={close} />}
      >
        <View style={s.sheet}>
          {open === 'mood' ? (
            <WsChips
              testID="designer-mood"
              label={COPY.mood}
              options={MOOD}
              value={draft.colour_mood ?? 'auto'}
              onChange={(v) =>
                onChange({ ...draft, colour_mood: v as WorkspaceSettings['colour_mood'] })
              }
              disabled={disabled}
            />
          ) : null}
          {open === 'budget' && band ? (
            <>
              <WsChips
                testID="designer-budget"
                label={LOOKS_COPY.budgetTitle}
                options={budgetChoices()}
                value={band.value ?? NO_BAND}
                onChange={(v) => band.onChange(v === NO_BAND ? null : v)}
                disabled={disabled || !!band.disabled}
              />
              <WsText variant="small" tone="secondary">
                {LOOKS_COPY.budgetHelp}
              </WsText>
            </>
          ) : null}
          {open === 'vastu' ? (
            <>
              <VastuSection
                on={vastuOn}
                onToggle={(on) => onChange({ ...draft, vastu: on ? 'on' : 'off' })}
                vastu={vastu}
                disabled={disabled}
                {...(facing ? { facing } : {})}
              />
              {vastuOn && !facing ? <WsText variant="small">{COPY.vastuLater}</WsText> : null}
              {/* The panel with the direction carries this line itself. */}
              {vastuOn && vastu && facing ? null : (
                <WsText variant="caption" tone="secondary" testID="designer-vastu-note">
                  {VASTU_INTERPRETATIONS_NOTE}
                </WsText>
              )}
            </>
          ) : null}
        </View>
      </BottomSheet>
    </View>
  );
}

const s = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    minHeight: size.touch,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.borderSubtle,
  },
  value: { flex: 1, alignItems: 'flex-end' },
  sheet: { gap: space[12], paddingBottom: space[16] },
});
