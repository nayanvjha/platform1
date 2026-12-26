import type { TasteRoom, TasteView } from '@tatva/contracts';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon } from '@tatva/icons/native';
import { Button } from '@/components/Button';
import { Dialog, useToast } from '@/components/Overlays';
import { PushedScreen } from '@/components/PushedScreen';
import { ErrorState, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { pickState, tasteApi } from '@/lib/taste';
import { color, radius, size, space } from '@/theme';
import { TASTE, TASTE_BUDGET, TASTE_ROOM, styleLabel } from './taste-copy';

/**
 * PT-01 FR-4 "Your taste": every stored pick by group, each removable; the city and budget feel;
 * the styles and rooms the member sees fewer of in Ideas (PT-02 FR-5), each undoable; "Change my
 * picks" reopens the step prefilled; "Reset my taste" deletes everything after a confirmation.
 * Removing a pick below 3 is refused by the server, so the screen says "Keep at least 3 picks, or
 * reset your taste" instead of sending it. Offline turns every change off.
 *
 * UX U1 (Atelier Refined, matching Interests): the bar holds the page's one title, group names are
 * serif, and the pinned foot has one filled button with "Reset my taste" as quiet text; its
 * confirmation carries the warning. Offline the reason is written above the buttons.
 */
export function YourTasteScreen() {
  const toast = useToast();
  const offline = useOffline();
  const [view, setView] = useState<TasteView | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  // Reload on every return to this screen (after "Change my picks" saves), not only on mount.
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current) setAttempt((n) => n + 1);
      focused.current = true;
    }, []),
  );

  useEffect(() => {
    let live = true;
    void tasteApi.get().then(
      (v) => {
        if (live) setView(v);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  const again = () => {
    setFailed(false);
    setAttempt((n) => n + 1);
  };

  const run = (op: () => Promise<TasteView>, done?: string) => {
    setBusy(true);
    void op()
      .then(
        (v) => {
          setView(v);
          if (done) toast(done);
        },
        () => toast(TASTE.saveFailed),
      )
      .finally(() => setBusy(false));
  };

  if (failed && !view) {
    return (
      <PushedScreen title={TASTE.yourTaste}>
        <ErrorState
          title={TASTE.loadFailedTitle}
          message={TASTE.loadFailedMessage}
          onRetry={again}
        />
      </PushedScreen>
    );
  }

  const t = view?.taste;
  const tradeName = (slug: string) =>
    view?.options.trades.find((o) => o.slug === slug)?.name ?? slug;
  const removePick = (room: TasteRoom | null, style: string | null) => {
    if (!t) return;
    const rooms = room ? t.rooms.filter((r) => r !== room) : t.rooms;
    const styles = style ? t.styles.filter((s) => s !== style) : t.styles;
    const left = pickState(rooms, styles).n;
    if (left > 0 && left < 3) {
      toast(TASTE.keepThree);
      return;
    }
    run(() => tasteApi.put({ rooms, styles }));
  };

  return (
    <PushedScreen
      title={TASTE.yourTaste}
      footer={
        t ? (
          <View style={sheet.footer}>
            {offline ? (
              <Text variant="small" tone="secondary" accessibilityLiveRegion="polite">
                {TASTE.offline}
              </Text>
            ) : null}
            <Button
              label={TASTE.change}
              disabled={offline || busy}
              onPress={() => router.push('/account/taste-step?mode=edit')}
            />
            <Button
              label={TASTE.reset}
              variant="tertiary"
              disabled={offline || busy}
              onPress={() => setConfirm(true)}
            />
          </View>
        ) : undefined
      }
    >
      <View style={sheet.page}>
        <Text variant="body" tone="secondary">
          {TASTE.privacy}
        </Text>
        {!t ? (
          <View accessibilityLabel={TASTE.loading} style={sheet.bones} testID="taste-loading">
            {BONES.map((width) => (
              <View key={width} style={[sheet.bone, { width }]} />
            ))}
          </View>
        ) : (
          <>
            <Section title={TASTE.rooms}>
              {t.rooms.map((r) => (
                <Removable
                  key={r}
                  label={TASTE_ROOM[r]}
                  a11y={TASTE.remove(TASTE_ROOM[r])}
                  disabled={offline || busy}
                  onPress={() => removePick(r, null)}
                />
              ))}
            </Section>
            <Section title={TASTE.styles}>
              {t.styles.map((s) => (
                <Removable
                  key={s}
                  label={styleLabel(s)}
                  a11y={TASTE.remove(styleLabel(s))}
                  disabled={offline || busy}
                  onPress={() => removePick(null, s)}
                />
              ))}
            </Section>
            {t.role === 'professional' ? (
              <Section title={TASTE.trades}>
                {t.trades.map((tr) => (
                  <Removable
                    key={tr}
                    label={tradeName(tr)}
                    a11y={TASTE.remove(tradeName(tr))}
                    disabled={offline || busy}
                    onPress={() =>
                      run(() => tasteApi.put({ trades: t.trades.filter((x) => x !== tr) }))
                    }
                  />
                ))}
              </Section>
            ) : null}
            <Section title={TASTE.cityGroup}>
              {t.city_name ? (
                <Removable
                  label={t.city_name}
                  a11y={TASTE.remove(t.city_name)}
                  disabled={offline || busy}
                  onPress={() => run(() => tasteApi.put({ city_slug: null }))}
                />
              ) : null}
            </Section>
            {t.role !== 'professional' ? (
              <Section title={TASTE.budgetGroup}>
                {t.budget_band ? (
                  <Removable
                    label={TASTE_BUDGET[t.budget_band]}
                    a11y={TASTE.remove(TASTE_BUDGET[t.budget_band])}
                    disabled={offline || busy}
                    onPress={() => run(() => tasteApi.put({ budget_band: null }))}
                  />
                ) : null}
              </Section>
            ) : null}
            {t.see_fewer.styles.length + t.see_fewer.rooms.length > 0 ? (
              <Section title={TASTE.seeFewerGroup}>
                {t.see_fewer.styles.map((s) => (
                  <Removable
                    key={`s-${s}`}
                    label={styleLabel(s)}
                    a11y={TASTE.stopSeeingFewer(styleLabel(s))}
                    disabled={offline || busy}
                    onPress={() => run(() => tasteApi.put({ undo_see_fewer: { styles: [s] } }))}
                  />
                ))}
                {t.see_fewer.rooms.map((r) => (
                  <Removable
                    key={`r-${r}`}
                    label={TASTE_ROOM[r as TasteRoom] ?? r}
                    a11y={TASTE.stopSeeingFewer(TASTE_ROOM[r as TasteRoom] ?? r)}
                    disabled={offline || busy}
                    onPress={() =>
                      run(() => tasteApi.put({ undo_see_fewer: { rooms: [r as TasteRoom] } }))
                    }
                  />
                ))}
              </Section>
            ) : null}
          </>
        )}
      </View>
      <Dialog
        visible={confirm}
        title={TASTE.resetTitle}
        body={TASTE.resetBody}
        confirmLabel={TASTE.resetConfirm}
        destructive
        submitting={busy}
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          run(() => tasteApi.reset(), TASTE.resetDone);
        }}
      />
    </PushedScreen>
  );
}

/** The chips' own shape while the picks load. */
const BONES = [size.target * 3, size.target * 2, size.target * 2.5] as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  const items = Array.isArray(children) ? children.filter(Boolean) : children ? [children] : [];
  return (
    <View style={sheet.group}>
      <Text variant="title2" accessibilityRole="header">
        {title}
      </Text>
      {items.length === 0 ? (
        <Text variant="small" tone="secondary">
          {TASTE.none}
        </Text>
      ) : (
        <View style={sheet.chips}>{children}</View>
      )}
    </View>
  );
}

/** A removable pick: a 48 dp chip whose spoken name says what tapping does. */
function Removable({
  label,
  a11y,
  disabled,
  onPress,
}: {
  label: string;
  a11y: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[sheet.chip, disabled ? sheet.chipOff : null]}
    >
      <Text variant="label" style={sheet.chipLabel}>
        {label}
      </Text>
      <Icon name="close" size={size.iconSm} color={color.textSecondary} />
    </Pressable>
  );
}

const sheet = StyleSheet.create({
  page: { gap: space[32] },
  group: { gap: space[12] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  chip: {
    maxWidth: '100%',
    minHeight: size.target,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[8],
    paddingHorizontal: space[16],
    borderRadius: radius.ctl,
    borderWidth: size.hairline,
    borderColor: color.borderDefault,
    backgroundColor: color.surfaceCard,
  },
  // At large text a long name wraps inside its chip and never pushes the cross off the screen.
  chipLabel: { flexShrink: 1 },
  chipOff: { opacity: 0.5 },
  footer: { gap: space[8] },
  bones: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  bone: { height: size.target, borderRadius: radius.ctl, backgroundColor: color.bgSunken },
});
