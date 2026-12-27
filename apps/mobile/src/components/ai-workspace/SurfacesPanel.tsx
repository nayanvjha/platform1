/*
 * AI-06 part 1 (TATVA-MVP-EXPERIENCE, `mvx_ai_surfaces`): "Walls, floor and light" inside the Look
 * step of "Redesign my room". The choices are the existing generation settings (`materials.walls`,
 * `materials.floor`, `colour_mood`, `lighting.time_of_day`, `lighting.fixtures`) with the studio's
 * own chip lists and words, so they feed the existing generate; nothing here runs or charges.
 * Surface-by-surface edits on a finished picture (masks, the colour check) are a later part.
 */

import type { WorkspaceSettings } from '@tatva/contracts';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { space } from '@/theme';
import { FLOOR, LIGHTS, MOOD, TIME, WALLS } from './SettingsPanel';
import { WsButton, WsChips, WsTag, WsText, type ChipOption } from './ws-kit';

export const SURFACES_COPY = {
  open: 'Walls, floor and light',
  close: 'Hide walls, floor and light',
  walls: 'Walls',
  floor: 'Floor',
  palette: 'Colour palette',
  time: 'Time of day',
  lamps: 'Lamp warmth',
  light: 'Light',
  early: 'Early',
  note: 'Paint, floors and light look different in a real room than in a picture.',
} as const;

const AUTO = 'auto';
type Surface = 'walls' | 'floor' | 'palette' | 'time' | 'lamps';

/** One surface choice as settings; Auto removes it (walls and floor are null for Auto). */
export function setSurface(s: WorkspaceSettings, kind: Surface, v: string): WorkspaceSettings {
  switch (kind) {
    case 'walls':
    case 'floor': {
      const key = kind;
      const materials = { ...s.materials, [key]: v === AUTO ? null : v };
      return { ...s, materials };
    }
    case 'palette':
      return { ...s, colour_mood: v } as WorkspaceSettings;
    case 'time':
      return { ...s, lighting: { ...s.lighting, time_of_day: v } } as WorkspaceSettings;
    case 'lamps':
      return { ...s, lighting: { ...s.lighting, fixtures: v } } as WorkspaceSettings;
  }
}

const label = (list: readonly ChipOption<string>[], v: string | null | undefined) =>
  v && v !== AUTO ? (list.find((o) => o.value === v)?.label ?? null) : null;

/** The summary rows for what was chosen here (nothing for Auto), in the panel's order. */
export function surfaceRows(
  s: WorkspaceSettings,
  /** False while the Look step has its own colour mood row (AI-03): said and asked once. */
  palette = true,
): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  const add = (l: string, v: string | null) => {
    if (v) rows.push({ label: l, value: v });
  };
  add(SURFACES_COPY.walls, label(WALLS, s.materials?.walls));
  add(SURFACES_COPY.floor, label(FLOOR, s.materials?.floor));
  if (palette) add(SURFACES_COPY.palette, label(MOOD, s.colour_mood));
  const light = [label(TIME, s.lighting?.time_of_day), label(LIGHTS, s.lighting?.fixtures)]
    .filter((x): x is string => !!x)
    .join(', ');
  add(SURFACES_COPY.light, light || null);
  return rows;
}

export function SurfacesPanel({
  draft,
  onChange,
  disabled,
  palette = true,
}: {
  draft: WorkspaceSettings;
  onChange: (next: WorkspaceSettings) => void;
  disabled: boolean;
  palette?: boolean;
}) {
  const [open, setOpen] = useState(surfaceRows(draft, palette).length > 0);
  const set = (kind: Surface) => (v: string) => onChange(setSurface(draft, kind, v));
  return (
    <View style={s.wrap} testID="designer-surfaces">
      <WsButton
        label={open ? SURFACES_COPY.close : SURFACES_COPY.open}
        variant="tertiary"
        expanded={open}
        testID="designer-surfaces-toggle"
        onPress={() => setOpen((x) => !x)}
      />
      {open ? (
        <>
          <WsChips
            testID="designer-walls"
            label={SURFACES_COPY.walls}
            options={WALLS}
            value={draft.materials?.walls ?? AUTO}
            onChange={set('walls')}
            disabled={disabled}
          />
          <WsChips
            testID="designer-floor"
            label={SURFACES_COPY.floor}
            options={FLOOR}
            value={draft.materials?.floor ?? AUTO}
            onChange={set('floor')}
            disabled={disabled}
          />
          {palette ? (
            <WsChips
              testID="designer-palette"
              label={SURFACES_COPY.palette}
              options={MOOD}
              value={draft.colour_mood ?? AUTO}
              onChange={set('palette')}
              disabled={disabled}
            />
          ) : null}
          <View style={s.row}>
            <WsText variant="label">{SURFACES_COPY.light}</WsText>
            <WsTag label={SURFACES_COPY.early} />
          </View>
          <WsChips
            testID="designer-time"
            label={SURFACES_COPY.time}
            options={TIME}
            value={draft.lighting?.time_of_day ?? AUTO}
            onChange={set('time')}
            disabled={disabled}
          />
          <WsChips
            testID="designer-lamps"
            label={SURFACES_COPY.lamps}
            options={LIGHTS}
            value={draft.lighting?.fixtures ?? AUTO}
            onChange={set('lamps')}
            disabled={disabled}
          />
          <WsText variant="caption" tone="secondary">
            {SURFACES_COPY.note}
          </WsText>
        </>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: space[8], paddingTop: space[8] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
});
