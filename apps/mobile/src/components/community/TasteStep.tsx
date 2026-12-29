import {
  TASTE_MAX_PICKS,
  TASTE_MIN_PICKS,
  TasteBudgetBand,
  type PutTaste,
  type TasteRoom,
  type TasteView,
} from '@tatva/contracts';
import { cityMatches, cityNamed } from '@tatva/core';
import { Icon } from '@tatva/icons/native';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Button } from '@/components/Button';
import { useToast } from '@/components/Overlays';
import { PROGRESS, ProgressSteps } from '@/components/ProgressSteps';
import { PushedScreen } from '@/components/PushedScreen';
import { SearchField } from '@/components/SearchField';
import { ErrorState, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { holdTaste, pickState, tasteApi } from '@/lib/taste';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { color, radius, size, space } from '@/theme';
import { TASTE, TASTE_BUDGET, TASTE_ROOM, styleLabel } from './taste-copy';

/** How many cities show before the member types. */
const CITY_LIST = 8;

/**
 * Text sizes above which a tile takes the whole row. In half a row "Contemporary" broke in the
 * middle of the word at 1.3 (RMX3782, 27 Dec 2026); the room names are shorter and hold longer.
 */
const WIDE_STYLE_FROM = 1.1;
const WIDE_ROOM_FROM = 1.5;
/** Tiles are drawn 46 high and chips 44: with this each answers a touch at least 48 high. */
const TOUCH_SLOP = 2;

/**
 * PT-01 SCR-04: the taste step. Page 1 picks 3 to 8 rooms and styles (a professional also picks
 * trades); page 2 asks the city and a budget feel, both optional. Finish writes once; offline,
 * the picks are kept for the session and sent when the connection is back ("Saved when you are
 * online"). Skip stores no picks (FR-1). `mode="edit"` is Your taste's "Change my picks": no Skip,
 * prefilled. `mode="onboarding"` (UX-05) is page 1 alone with Finish: the intent step already asked
 * city and budget, and Skip stays even when the choices cannot load. Semantic colours only; a style tile shows that style's own swatch colours as its
 * picture (data, not theme), so no unlicensed image is used.
 * TODO(UX-03): skeleton and error states move to the shared states kit.
 */
export function TasteStep({
  mode = 'first-run',
  onDone,
  answers,
}: {
  mode?: 'first-run' | 'edit' | 'onboarding';
  /** UX-05: the city and budget the intent step already has, sent on with the picks. */
  answers?: () => Promise<{ city: string; budget_band: TasteBudgetBand | null } | null>;
  onDone: () => void;
}) {
  const toast = useToast();
  const offline = useOffline();
  const [view, setView] = useState<TasteView | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [page, setPageState] = useState<1 | 2>(1);
  // Each page turn brings the new page in from its top: page 2 opened scrolled half way down,
  // its heading cut off, after picking styles low on page 1 (RMX3782 walk, 21 Dec 2026).
  const [turns, setTurns] = useState(0);
  const setPage = (next: 1 | 2) => {
    setPageState(next);
    setTurns((t) => t + 1);
  };
  const [rooms, setRooms] = useState<TasteRoom[]>([]);
  const [styles, setStyles] = useState<string[]>([]);
  const [trades, setTrades] = useState<string[]>([]);
  const [city, setCity] = useState<string | null>(null);
  const [cityQuery, setCityQuery] = useState('');
  const [budget, setBudget] = useState<TasteBudgetBand | null>(null);
  const [role, setRole] = useState<'homeowner' | 'professional'>('homeowner');
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void tasteApi.get().then(
      (v) => {
        if (!live) return;
        setView(v);
        // Picks made before a failed load are kept (section 6, error with retry).
        setRooms((cur) => (cur.length > 0 ? cur : v.taste.rooms));
        setStyles((cur) => (cur.length > 0 ? cur : v.taste.styles));
        setTrades((cur) => (cur.length > 0 ? cur : v.taste.trades));
        setCity((cur) => cur ?? v.taste.city_slug);
        setBudget((cur) => cur ?? v.taste.budget_band);
        if (v.taste.role) setRole(v.taste.role);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  const picks = pickState(rooms, styles);
  const toggle = <T extends string>(list: T[], set: (v: T[]) => void, id: T, counted: boolean) => {
    if (list.includes(id)) set(list.filter((x) => x !== id));
    else if (!counted || !picks.full) set([...list, id]);
  };

  const cities = useMemo(() => {
    const all = view?.options.cities ?? [];
    // FR-2: Hindi names and older names find a city too; the list shows its own name.
    return cityQuery.trim()
      ? all.filter((c) => cityMatches(c, cityQuery))
      : all.slice(0, CITY_LIST);
  }, [view, cityQuery]);

  const send = (body: PutTaste, done: string) => {
    if (offline) {
      holdTaste(body);
      toast(TASTE.savedOffline);
      onDone();
      return;
    }
    setSaving(true);
    setSaveFailed(false);
    void tasteApi
      .put(body)
      .then(
        () => {
          toast(done);
          onDone();
        },
        () => setSaveFailed(true),
      )
      .finally(() => setSaving(false));
  };

  const hosted = mode === 'onboarding';
  const finish = async () => {
    const asked = hosted ? await answers?.() : null;
    const match = cityNamed(view?.options.cities ?? [], asked?.city ?? '');
    send(
      {
        rooms,
        styles,
        role,
        // Hosted: nothing was asked, so nothing is sent (an absent field is kept, null clears).
        ...(hosted ? {} : { city_slug: city }),
        ...(match && hosted ? { city_slug: match.slug } : {}),
        ...(role === 'professional' ? { trades } : hosted ? {} : { budget_band: budget }),
        ...(asked?.budget_band ? { budget_band: asked.budget_band } : {}),
        onboarding: 'done',
      },
      TASTE.saved,
    );
  };
  const skip = () => {
    if (!hosted || offline) return send({ onboarding: 'skipped' }, TASTE.saved);
    // Onboarding never stops on a skip that could not be noted.
    setSaving(true);
    void tasteApi
      .put({ onboarding: 'skipped' })
      .catch(() => undefined)
      .finally(onDone);
  };

  let body;
  if (failed && !view) {
    body = (
      <ErrorState
        title={TASTE.loadFailedTitle}
        message={TASTE.loadFailedMessage}
        onRetry={() => {
          setFailed(false);
          setAttempt((n) => n + 1);
        }}
      />
    );
  } else if (!view) {
    body = (
      <View accessibilityLabel={TASTE.loading} style={sheet.grid} testID="taste-loading">
        {Array.from({ length: 6 }, (_, i) => (
          <View key={i} style={[sheet.tile, sheet.bone]} />
        ))}
      </View>
    );
  } else if (page === 1) {
    body = (
      <View style={sheet.body}>
        <Group title={TASTE.rooms}>
          {view.options.rooms.map((r) => (
            <Tile
              key={r}
              label={TASTE_ROOM[r]}
              selected={rooms.includes(r)}
              disabled={picks.full && !rooms.includes(r)}
              onPress={() => toggle(rooms, setRooms, r, true)}
            />
          ))}
        </Group>
        {/* No published styles yet (staff publish the list): no empty heading. */}
        {view.options.styles.length > 0 ? (
          <Group title={TASTE.styles}>
            {view.options.styles.map((s) => (
              <Tile
                key={s.slug}
                label={styleLabel(s.slug, s.name)}
                swatch={s.swatch}
                selected={styles.includes(s.slug)}
                disabled={picks.full && !styles.includes(s.slug)}
                onPress={() => toggle(styles, setStyles, s.slug, true)}
              />
            ))}
          </Group>
        ) : null}
        {hosted ? null : (
          <Button
            label={role === 'professional' ? TASTE.roleHomeowner : TASTE.roleProfessional}
            variant="tertiary"
            onPress={() => setRole(role === 'professional' ? 'homeowner' : 'professional')}
          />
        )}
      </View>
    );
  } else {
    body = (
      <View style={sheet.body}>
        <Text variant="title2" accessibilityRole="header">
          {TASTE.cityTitle}
        </Text>
        <SearchField value={cityQuery} onChangeText={setCityQuery} label={TASTE.cityLabel} />
        <View style={sheet.chips}>
          {cities.length === 0 ? (
            <Text variant="small" tone="secondary">
              {TASTE.cityNone}
            </Text>
          ) : (
            cities.map((c) => (
              <Chip
                key={c.slug}
                label={c.name}
                selected={city === c.slug}
                onPress={() => setCity(city === c.slug ? null : c.slug)}
              />
            ))
          )}
        </View>
        {role === 'professional' ? (
          <>
            <Text variant="title2" accessibilityRole="header">
              {TASTE.trades}
            </Text>
            <View style={sheet.chips}>
              {view.options.trades.map((t) => (
                <Chip
                  key={t.slug}
                  label={t.name}
                  selected={trades.includes(t.slug)}
                  onPress={() => toggle(trades, setTrades, t.slug, false)}
                />
              ))}
            </View>
          </>
        ) : (
          <>
            <Text variant="title2" accessibilityRole="header">
              {TASTE.budgetTitle}
            </Text>
            <View style={sheet.chips}>
              {TasteBudgetBand.options.map((b) => (
                <Chip
                  key={b}
                  label={TASTE_BUDGET[b]}
                  selected={budget === b}
                  onPress={() => setBudget(budget === b ? null : b)}
                />
              ))}
            </View>
          </>
        )}
      </View>
    );
  }

  const footer =
    view || (hosted && failed) ? (
      <View style={sheet.footer}>
        {!view ? null : page === 1 ? (
          <>
            <Text
              variant="small"
              tone="secondary"
              accessibilityLiveRegion="polite"
              testID="taste-count"
            >
              {picks.full ? TASTE.full(TASTE_MAX_PICKS) : TASTE.count(picks.n, TASTE_MIN_PICKS)}
            </Text>
            {hosted ? (
              <Button
                label={TASTE.finish}
                loading={saving}
                disabled={!picks.enough || saving}
                onPress={() => void finish()}
              />
            ) : (
              <Button label={TASTE.continue} disabled={!picks.enough} onPress={() => setPage(2)} />
            )}
          </>
        ) : (
          <>
            <Button
              label={TASTE.finish}
              loading={saving}
              disabled={saving}
              onPress={() => void finish()}
            />
            <Button label={TASTE.back} variant="tertiary" onPress={() => setPage(1)} />
          </>
        )}
        {mode !== 'edit' && page === 1 ? (
          <Button label={TASTE.skip} variant="tertiary" disabled={saving} onPress={skip} />
        ) : null}
        {saveFailed ? (
          <Text variant="small" tone="danger" accessibilityLiveRegion="polite">
            {TASTE.saveFailed}
          </Text>
        ) : null}
      </View>
    ) : undefined;

  return (
    <PushedScreen title={TASTE.yourTaste} footer={footer} topOn={turns}>
      <View style={sheet.page}>
        {hosted ? (
          <ProgressSteps step={5} total={5} />
        ) : (
          <View style={sheet.dots} accessibilityLabel={PROGRESS.step(page, 2)}>
            <View style={[sheet.dot, sheet.dotOn]} />
            <View style={[sheet.dot, page === 2 ? sheet.dotOn : null]} />
          </View>
        )}
        <Text variant="title1" accessibilityRole="header">
          {TASTE.stepTitle}
        </Text>
        <Text variant="body" tone="secondary">
          {TASTE.privacy}
        </Text>
        {body}
      </View>
    </PushedScreen>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={sheet.group}>
      <Text variant="title2" accessibilityRole="header">
        {title}
      </Text>
      <View style={sheet.grid}>{children}</View>
    </View>
  );
}

/** A toggle tile, two to a row (one at large text), 48 dp or taller, with a tick when chosen. */
function Tile({
  label,
  selected,
  disabled,
  swatch,
  onPress,
}: {
  label: string;
  selected: boolean;
  disabled: boolean;
  swatch?: readonly string[];
  onPress: () => void;
}) {
  const reduced = useReducedMotion();
  const hasSwatch = !!swatch && swatch.length > 0;
  const wide = useWindowDimensions().fontScale > (hasSwatch ? WIDE_STYLE_FROM : WIDE_ROOM_FROM);
  const tick = <Icon name="check" size={size.iconMd} color={color.selectedText} />;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={TOUCH_SLOP}
      testID={`taste-tile-${label}`}
      style={({ pressed }) => [
        sheet.tile,
        wide ? sheet.tileWide : null,
        selected ? sheet.tileOn : null,
        disabled ? sheet.tileOff : null,
        pressed && !reduced ? sheet.tilePressed : null,
      ]}
    >
      {hasSwatch ? (
        <View style={sheet.swatch} importantForAccessibility="no-hide-descendants">
          {swatch.map((c, i) => (
            <View key={`${c}-${i}`} style={[sheet.swatchPart, { backgroundColor: c }]} />
          ))}
          {/* On the strip, not beside the name: there it left too little room and split
              "Contemporary" in the middle of the word. */}
          {selected ? (
            <View style={sheet.swatchTick} testID={`taste-tick-${label}`}>
              {tick}
            </View>
          ) : null}
        </View>
      ) : null}
      <View style={sheet.tileRow} testID={`taste-name-${label}`}>
        <Text variant="label" style={[sheet.tileLabel, selected ? sheet.chipTextOn : null]}>
          {label}
        </Text>
        {selected && !hasSwatch ? tick : null}
      </View>
    </Pressable>
  );
}

function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      hitSlop={TOUCH_SLOP}
      style={[sheet.chip, selected ? sheet.chipOn : null]}
    >
      <Text variant="label" style={selected ? sheet.chipTextOn : null}>
        {label}
      </Text>
    </Pressable>
  );
}

const sheet = StyleSheet.create({
  page: { gap: space[16], padding: space[16] },
  body: { gap: space[24] },
  group: { gap: space[8] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  tile: {
    flexBasis: '48%',
    flexGrow: 1,
    minHeight: size.target,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.borderSubtle,
    backgroundColor: color.surfaceCard,
    overflow: 'hidden',
  },
  tileWide: { flexBasis: '100%' },
  tileOn: { borderColor: color.borderSelected, backgroundColor: color.selectedBg },
  tileOff: { opacity: 0.5 },
  tilePressed: { opacity: 0.8 },
  bone: { height: size.target * 2, backgroundColor: color.bgSunken, borderWidth: 0 },
  swatch: { flexDirection: 'row', height: space[32] },
  swatchPart: { flex: 1 },
  swatchTick: {
    position: 'absolute',
    right: space[4],
    top: space[4],
    borderRadius: radius.round,
    backgroundColor: color.selectedBg,
  },
  tileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[8],
    paddingHorizontal: space[12],
    paddingVertical: space[12],
  },
  tileLabel: { flexShrink: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  chip: {
    minHeight: size.target,
    justifyContent: 'center',
    paddingHorizontal: space[16],
    borderRadius: radius.ctl,
    borderWidth: 1,
    borderColor: color.borderControl,
    backgroundColor: color.surfaceCard,
  },
  chipOn: { borderColor: color.borderSelected, backgroundColor: color.selectedBg },
  chipTextOn: { color: color.selectedText },
  footer: { gap: space[8] },
  dots: { flexDirection: 'row', gap: space[8] },
  dot: {
    width: space[8],
    height: space[8],
    borderRadius: radius.round,
    backgroundColor: color.borderDefault,
  },
  dotOn: { backgroundColor: color.actionPrimary },
});
