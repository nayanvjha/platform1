import { BOQ_DISCLAIMER, RATE_DEFAULT_CITY, RateCardList, type PlanScene } from '@tatva/contracts';
import {
  BOQ_NOT_SCALED_REASON,
  BAND_COPY,
  ESTIMATE_COPY,
  estimateView,
  newestCard,
  todayInIndia,
  viewBands,
  type EstimateLine,
  type RatesInput,
  type TradeGroup,
  type ViewBands,
} from '@tatva/design';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api, ApiError } from '@/lib/api';
import { useLoad } from '@/lib/design';
import { featureOn, useFeatures } from '@/lib/features';
import { space } from '@/theme';
import { Tabs } from '../Display';
import { PLAN_EDIT } from '../plan-edit/copy';
import { MaterialQuantities, RoomQuantities } from '../plan-edit/EstimateViews';
import { Banner } from '../States';
import { HonestyLabel } from '../states/StateKit';
import { Text } from '../Text';

/**
 * The phone's rate read (the web's `readRates`): `GET /rate-cards?city=` answers 404 unless
 * `features.plan_estimates` and `features.plan_estimates_display` are both on (the second waits for
 * the publisher's written permission, D-DS-071); a 404 keeps the "Rupee estimates arrive once rate
 * data is approved" line. Any other failure shows that ranges could not be loaded. The bands are
 * worked out on the phone from the card (`viewBands`), as on the web.
 */
export async function readPhoneRates(now: () => Date = () => new Date()): Promise<RatesInput> {
  try {
    const list = await api.request(`/rate-cards?city=${encodeURIComponent(RATE_DEFAULT_CITY)}`, {
      schema: RateCardList,
    });
    const card = newestCard(list.data);
    return card ? { state: 'ready', card, today: todayInIndia(now()) } : { state: 'off' };
  } catch (e) {
    return e instanceof ApiError && e.status === 404 ? { state: 'off' } : { state: 'error' };
  }
}

function Line({ line, bands }: { line: EstimateLine; bands: ViewBands }) {
  const band = bands.state === 'ready' ? bands.bands[line.id] : undefined;
  const noRate = bands.state === 'ready' && !band && bands.not_covered.has(line.id);
  return (
    <View style={styles.line} accessible>
      <Text variant="body">{`${line.where}${line.level ? `, ${line.level}` : ''}: ${line.item}`}</Text>
      <Text variant="small" tone="secondary">
        {`${line.quantity_text} ${line.unit_label}. ${line.label}`}
      </Text>
      {line.caution ? (
        <Text variant="caption" tone="danger">
          {ESTIMATE_COPY.caution}
        </Text>
      ) : null}
      {band ? (
        <View testID="estimate-band">
          <Text variant="small" accessibilityLabel={`${BAND_COPY.label} ${band.spoken}`}>
            {`${BAND_COPY.label}: ${band.range}. ${band.source}`}
          </Text>
          {band.budget_line ? (
            <Text variant="caption" tone="tertiary">
              {band.budget_line}
            </Text>
          ) : null}
          {band.measure_line ? (
            <Text variant="caption" tone="danger">
              {band.measure_line}
            </Text>
          ) : null}
        </View>
      ) : null}
      {noRate ? (
        <Text variant="caption" tone="tertiary" testID="estimate-no-rate">
          {BAND_COPY.not_covered}
        </Text>
      ) : null}
    </View>
  );
}

function Groups({
  title,
  groups,
  bands,
  empty,
}: {
  title: string;
  groups: TradeGroup[];
  bands: ViewBands;
  empty?: string;
}) {
  return (
    <View style={styles.block}>
      <Text variant="title3" accessibilityRole="header">
        {title}
      </Text>
      {groups.length === 0 && empty ? (
        <Text variant="small" tone="secondary">
          {empty}
        </Text>
      ) : null}
      {groups.map((g) => (
        <View key={g.category} style={styles.group}>
          <Text variant="label">{g.title}</Text>
          {g.lines.map((l) => (
            <Line key={l.id} line={l} bands={bands} />
          ))}
        </View>
      ))}
    </View>
  );
}

/** The three ways the estimate is listed. */
export type EstimateGroup = 'trade' | 'room' | 'material';

/**
 * EC-C-01 on the phone (EC-019; 016 left the phone budget screen to 019): "What it takes to build
 * your home" for a saved plan, read only. Quantities by trade (building and interior apart) from
 * the plan itself (`estimateView`, the web's engine), facts about the home, the budget choice as an
 * assumption, rooms that could not be measured, and the four kinds of figure. Rupee ranges appear
 * only when a published rate card and the member display are on at the server; then each trade line
 * shows its range with the card's source, city and date, or "No rate yet. Ask for quotes." No
 * total of any kind, and no figure this file writes itself (every rupee string comes from
 * `viewBands`).
 */
export function PlanEstimate({
  plan,
  version,
  rates,
  by = 'trade',
}: {
  plan: PlanScene;
  /** The plan version these quantities are counted from; each room line names it (068). */
  version: number;
  rates?: RatesInput;
  /** The list that opens first: a project's Materials opens on By material (007). */
  by?: EstimateGroup;
}) {
  // PS-02: a plan never scaled gives no size, so no range either.
  const scaleGate = featureOn(useFeatures(), 'mvx_plan_scale_gate');
  const view = useMemo(() => estimateView(plan, null, { scaleGate }), [plan, scaleGate]);
  const [read, setRead] = useState<RatesInput | null>(rates ?? null);
  useEffect(() => {
    if (rates) return;
    let live = true;
    void readPhoneRates().then((r) => {
      if (live) setRead(r);
    });
    return () => {
      live = false;
    };
  }, [rates]);
  const bands = useMemo(() => viewBands(view, read ?? { state: 'off' }), [view, read]);
  // Design parity P4.1 (068): By room and By material beside the EC-019 trade view (the default).
  const [group, setGroup] = useState<EstimateGroup>(by);

  if (view.empty)
    return (
      <Text variant="bodyLg" tone="secondary">
        {ESTIMATE_COPY.empty}
      </Text>
    );
  return (
    <View style={styles.root} testID="plan-estimate">
      <Text variant="title2" accessibilityRole="header">
        {ESTIMATE_COPY.title}
      </Text>
      <HonestyLabel kind="estimate" testID="plan-estimate-label" />
      {bands.state === 'ready' ? (
        <View style={styles.block}>
          <Text variant="small">{bands.under_line}</Text>
          <Text variant="caption" tone="tertiary">
            {bands.source_line}
          </Text>
          {bands.stale_line ? <Banner tone="warning" title={bands.stale_line} /> : null}
          {bands.no_rate_line ? (
            <Text variant="small" tone="secondary">
              {bands.no_rate_line}
            </Text>
          ) : null}
        </View>
      ) : bands.state === 'error' ? (
        <Banner tone="neutral" title={bands.line} />
      ) : (
        <Text variant="small" tone="secondary">
          {ESTIMATE_COPY.rupee_line}
        </Text>
      )}
      <Text variant="small" tone="secondary">
        {view.budget.line}
      </Text>
      <Tabs
        tabs={[
          { key: 'trade' as const, label: PLAN_EDIT.byTrade },
          { key: 'room' as const, label: PLAN_EDIT.byRoom },
          { key: 'material' as const, label: PLAN_EDIT.byMaterial },
        ]}
        value={group}
        onChange={setGroup}
      />
      {group === 'trade' ? (
        <>
          <Groups title={ESTIMATE_COPY.building} groups={view.building} bands={bands} />
          <Groups
            title={ESTIMATE_COPY.interior}
            groups={view.interior}
            bands={bands}
            empty={ESTIMATE_COPY.interior_empty}
          />
        </>
      ) : (
        <View style={styles.block}>
          <Text variant="title3" accessibilityRole="header">
            {PLAN_EDIT.quantities}
          </Text>
          <Text variant="small" tone="secondary">
            {PLAN_EDIT.quantitiesLine}
          </Text>
          {group === 'room' ? (
            <RoomQuantities boq={view.boq} version={version} />
          ) : (
            <MaterialQuantities plan={plan} />
          )}
        </View>
      )}
      {view.about.length ? (
        <View style={styles.block}>
          <Text variant="title3" accessibilityRole="header">
            {ESTIMATE_COPY.about}
          </Text>
          {view.about.map((l) => (
            <Line key={l.id} line={l} bands={{ state: 'off' }} />
          ))}
        </View>
      ) : null}
      {view.unmeasured.length ? (
        <View style={styles.block}>
          <Text variant="label">{ESTIMATE_COPY.unmeasured}</Text>
          {view.unmeasured.map((u) => (
            <Text key={u.room} variant="small" tone="secondary">
              {`${u.room}: ${u.reason}`}
            </Text>
          ))}
        </View>
      ) : null}
      <View style={styles.block}>
        <Text variant="label">{ESTIMATE_COPY.words}</Text>
        {view.labels.map((l) => (
          <Text key={l.kind} variant="small" tone="secondary">
            {`${l.name}: ${
              l.kind === 'indicative' && bands.state === 'ready'
                ? BAND_COPY.label_meaning
                : l.meaning
            } ${l.kind === 'indicative' && bands.state === 'ready' ? BAND_COPY.available_now : l.availability}.`}
          </Text>
        ))}
      </View>
      {view.notes.map((n) => (
        <Text key={n} variant="caption" tone="tertiary">
          {n}
        </Text>
      ))}
      <Text variant="caption" tone="tertiary">
        {BOQ_DISCLAIMER}
      </Text>
    </View>
  );
}

/**
 * Design parity P2.9 (008 to 010): one room's lines from the same estimate as `PlanEstimate`
 * (`estimateView`, the web's engine), still grouped by trade, filtered to the lines the BOQ counted
 * for this room (by room id, never by name). Rupee text appears only as `viewBands` ranges with
 * their source, under the same rate-card switches; never a total and never a supplier price.
 */
export function RoomEstimate({
  plan,
  roomId,
  title,
  rates,
  empty,
  unmeasured,
}: {
  plan: PlanScene;
  roomId: string;
  title: string;
  rates?: RatesInput;
  empty: string;
  unmeasured: string;
}) {
  // PS-02: a plan never scaled gives no size, so no range either.
  const scaleGate = featureOn(useFeatures(), 'mvx_plan_scale_gate');
  const view = useMemo(() => estimateView(plan, null, { scaleGate }), [plan, scaleGate]);
  const read = useLoad(() => (rates ? Promise.resolve(rates) : readPhoneRates()), 'phone-rates');
  const bands = useMemo(() => viewBands(view, read.data ?? { state: 'off' }), [view, read.data]);
  const room = view.boq.rooms.find((r) => r.room_id === roomId) ?? null;
  const groups = useMemo(() => {
    const ids = new Set(room?.lines.map((l) => l.id) ?? []);
    return [...view.building, ...view.interior]
      .map((g) => ({ ...g, lines: g.lines.filter((l) => ids.has(l.id)) }))
      .filter((g) => g.lines.length > 0);
  }, [view, room]);
  const count = groups.reduce((n, g) => n + g.lines.length, 0);
  if (room && room.status !== 'measured')
    return (
      <Text variant="small" tone="secondary" testID="room-estimate-unmeasured">
        {room.reason === BOQ_NOT_SCALED_REASON ? room.reason : unmeasured}
      </Text>
    );
  return (
    <View style={styles.root} testID="room-estimate">
      <View style={styles.heading}>
        <Text variant="title3" accessibilityRole="header">
          {title}
        </Text>
        <Text variant="body" tone="secondary" testID="room-estimate-count">
          {String(count)}
        </Text>
      </View>
      <HonestyLabel kind="estimate" testID="room-estimate-label" />
      {count === 0 ? (
        <Text variant="small" tone="secondary">
          {empty}
        </Text>
      ) : (
        groups.map((g) => (
          <View key={g.category} style={styles.group}>
            <Text variant="label">{g.title}</Text>
            {g.lines.map((l) => (
              <Line key={l.id} line={l} bands={bands} />
            ))}
          </View>
        ))
      )}
      {bands.state === 'ready' ? (
        <Text variant="caption" tone="tertiary">
          {bands.source_line}
        </Text>
      ) : bands.state === 'error' ? (
        <Banner tone="neutral" title={bands.line} />
      ) : (
        <Text variant="small" tone="secondary">
          {ESTIMATE_COPY.rupee_line}
        </Text>
      )}
      <Text variant="caption" tone="tertiary">
        {BOQ_DISCLAIMER}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: space[16] },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  block: { gap: space[8] },
  group: { gap: space[8] },
  line: { gap: space[2] },
});
