import type { Interests, PutInterests, RoomType, Style } from '@tatva/contracts';
import { ROOM_LABEL } from '@tatva/core';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { FilterChips } from '@/components/canvas/FilterChips';
import { useToast } from '@/components/Overlays';
import { PushedScreen } from '@/components/PushedScreen';
import { ErrorState, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { ideasApi } from '@/lib/ideas';
import { interestsApi, NO_INTERESTS, saveInterests } from '@/lib/member-controls';
import { useTasteOn } from '@/lib/taste';
import { color, radius, size, space } from '@/theme';
import { MEMBER } from './copy';

const ROOMS = Object.keys(ROOM_LABEL) as RoomType[];
/** Chips appear as bones only after 300 ms, so a fast answer never flashes them (state matrix 44). */
export const INTERESTS_SKELETON_MS = 300;

type Axis = keyof PutInterests;

/**
 * ST-05 Interests (Track C Part 6a; D-TC-94 to D-TC-96). Four chip groups: rooms and styles (MB-7's
 * own storage, 3 each) and materials and colours (the active tags, up to `limits.interests`). Save
 * replaces every axis. While Your taste is on (PT-01) rooms and styles are picked there, so this
 * screen shows only materials and colours and saves the stored rooms and styles unchanged; "Clear all" empties the choice for Save. The explainer says interests only
 * narrow the member's own first page. Offline turns Save off; a failed save keeps the choice.
 * `screen_viewed` comes from the route map (`account/interests`, ST-05), not from here.
 */
export function InterestsScreen() {
  const toast = useToast();
  const offline = useOffline();
  const tasteOn = useTasteOn(true);
  const [data, setData] = useState<Interests | null>(null);
  const [styles, setStyles] = useState<Style[]>([]);
  const [failed, setFailed] = useState(false);
  const [bones, setBones] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [choice, setChoice] = useState<PutInterests>(NO_INTERESTS);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => setBones(true), INTERESTS_SKELETON_MS);
    void Promise.all([interestsApi.get(), ideasApi.styles().catch(() => ({ data: [] }))]).then(
      ([got, st]) => {
        if (!live) return;
        setData(got);
        setStyles(st.data);
        setChoice({
          room_types: got.room_types,
          style_ids: got.style_ids,
          material_ids: got.material_ids,
          colour_family_ids: got.colour_family_ids,
        });
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [attempt]);

  const toggle = useCallback(
    (axis: Axis, id: string, max: number) =>
      setChoice((cur) => {
        const list = cur[axis] as string[];
        const next = list.includes(id)
          ? list.filter((x) => x !== id)
          : list.length < max
            ? [...list, id]
            : list;
        return { ...cur, [axis]: next };
      }),
    [],
  );

  const save = () => {
    setSaving(true);
    setSaveFailed(false);
    void saveInterests(choice)
      .then(
        () => toast(MEMBER.saved),
        () => setSaveFailed(true),
      )
      .finally(() => setSaving(false));
  };

  let body;
  if (failed) {
    body = (
      <ErrorState
        title={MEMBER.loadFailedTitle}
        message={MEMBER.loadFailedMessage}
        onRetry={() => {
          setFailed(false);
          setAttempt((n) => n + 1);
        }}
      />
    );
  } else if (!data) {
    body = bones ? (
      <View accessibilityLabel={MEMBER.loading} style={sheet.bones} testID="interests-loading">
        <View style={sheet.bone} />
        <View style={sheet.bone} />
        <View style={sheet.bone} />
      </View>
    ) : null;
  } else {
    const all: {
      axis: Axis;
      title: string;
      max: number;
      chips: { id: string; label: string }[];
      variant: 'room' | 'style';
    }[] = [
      {
        axis: 'room_types',
        title: MEMBER.rooms,
        max: data.limits.rooms,
        chips: ROOMS.map((r) => ({ id: r, label: ROOM_LABEL[r] })),
        variant: 'room',
      },
      {
        axis: 'style_ids',
        title: MEMBER.styles,
        max: data.limits.styles,
        chips: styles.map((s) => ({ id: s.id, label: s.name })),
        variant: 'style',
      },
      {
        axis: 'material_ids',
        title: MEMBER.materials,
        max: data.limits.materials,
        chips: data.options.materials.map((o) => ({ id: o.id, label: o.name })),
        variant: 'style',
      },
      {
        axis: 'colour_family_ids',
        title: MEMBER.colours,
        max: data.limits.colour_families,
        chips: data.options.colour_families.map((o) => ({ id: o.id, label: o.name })),
        variant: 'style',
      },
    ];
    const groups = all.filter(
      (g) => !tasteOn || (g.axis !== 'room_types' && g.axis !== 'style_ids'),
    );
    body = (
      <View style={sheet.body}>
        {tasteOn ? (
          <View style={sheet.group}>
            <Text variant="body">{MEMBER.inYourTaste}</Text>
            <Button
              label={MEMBER.openYourTaste}
              variant="secondary"
              onPress={() => router.push('/account/taste')}
            />
          </View>
        ) : null}
        {groups.map((g) =>
          g.chips.length === 0 ? null : (
            <View key={g.axis} style={sheet.group}>
              <View style={sheet.groupHead}>
                <Text variant="title2" accessibilityRole="header" style={sheet.groupName}>
                  {g.title}
                </Text>
                <Text variant="caption" tone="secondary" accessibilityLiveRegion="polite">
                  {MEMBER.counter((choice[g.axis] as string[]).length, g.max)}
                </Text>
              </View>
              <FilterChips
                variant={g.variant}
                group={g.title}
                wrap
                chips={g.chips}
                selected={choice[g.axis] as string[]}
                maxSelected={g.max}
                onToggle={(id) => toggle(g.axis, id, g.max)}
              />
            </View>
          ),
        )}
        {saveFailed ? (
          <Text variant="small" tone="danger" accessibilityLiveRegion="polite">
            {MEMBER.saveFailed}
          </Text>
        ) : null}
      </View>
    );
  }

  return (
    <PushedScreen
      title={MEMBER.interestsTitle}
      footer={
        data ? (
          <View style={sheet.footer}>
            <Button
              label={MEMBER.save}
              disabled={offline || saving}
              loading={saving}
              onPress={save}
            />
            <Button
              label={MEMBER.clearAll}
              variant="tertiary"
              disabled={saving}
              onPress={() =>
                setChoice((cur) =>
                  // Rooms and styles are not on screen while Your taste is on, so they stay.
                  tasteOn
                    ? { ...NO_INTERESTS, room_types: cur.room_types, style_ids: cur.style_ids }
                    : NO_INTERESTS,
                )
              }
            />
          </View>
        ) : undefined
      }
    >
      <View style={sheet.page}>
        <Text variant="body" tone="secondary">
          {MEMBER.interestsExplainer}
        </Text>
        {body}
      </View>
    </PushedScreen>
  );
}

const sheet = StyleSheet.create({
  page: { gap: space[24] },
  body: { gap: space[32] },
  group: { gap: space[12] },
  groupHead: { flexDirection: 'row', gap: space[12], alignItems: 'center' },
  groupName: { flex: 1 },
  footer: { gap: space[8] },
  bones: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  bone: {
    width: size.target * 2,
    height: size.target,
    borderRadius: radius.ctl,
    backgroundColor: color.bgSunken,
  },
});
