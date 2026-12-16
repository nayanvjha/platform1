import type {
  BoardBrief,
  BoardPlanStartBody,
  BoardPlanStartResult,
  RoomType,
} from '@tatva/contracts';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { canvasDocsApi } from '@/lib/canvas/api';
import { space } from '@/theme';
import { Button } from '../Button';
import { Radio } from '../Choice';
import { FieldMessage } from '../FieldMessage';
import { Select } from '../Select';
import { Skeleton } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { CanvasSheet } from './CanvasSheet';
import { CANVAS_WORDS } from './phone-boards-copy';

/** The rooms the web offers (`BoardBriefPanel`). */
const ROOMS = [
  'living',
  'bedroom',
  'master_bedroom',
  'kids_bedroom',
  'kitchen',
  'dining',
  'study',
] as const satisfies readonly RoomType[];

export interface PlanSizes {
  mode: BoardPlanStartBody['mode'];
  room: RoomType;
  a: string;
  b: string;
}

/** The same request the web sends: a size is named only when both were typed, never a default. */
export function planBody(briefRunId: string, s: PlanSizes): BoardPlanStartBody {
  const mm = (v: string) => Math.round(Number(v)) || 0;
  const [a, b] = [mm(s.a), mm(s.b)];
  return {
    brief_run_id: briefRunId,
    mode: s.mode,
    ...(a > 0 && b > 0
      ? {
          measurements:
            s.mode === 'one_room'
              ? { room: { type: s.room, length_mm: a, width_mm: b } }
              : { plot_width_mm: a, plot_depth_mm: b },
        }
      : {}),
  };
}

const briefWords = (b: BoardBrief) =>
  b.fields
    .filter((f) => f.kept)
    .slice(0, 2)
    .map((f) => f.text)
    .join(', ') || CANVAS_WORDS.plan.approvedBrief;

/**
 * SMC-06 (S-15 on the phone): a plan from this canvas's approved brief, in the same home project.
 * Missing sizes come back as the server's questions and are never guessed.
 */
export function PlanThisSheet({
  docId,
  projectId,
  onClose,
}: {
  docId: string;
  projectId: string | null;
  onClose: () => void;
}) {
  const [briefs, setBriefs] = useState<BoardBrief[] | 'failed' | null>(null);
  const [tick, setTick] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [sizes, setSizes] = useState<PlanSizes>({
    mode: 'whole_home',
    room: 'living',
    a: '',
    b: '',
  });
  const [result, setResult] = useState<BoardPlanStartResult | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  useEffect(() => {
    let live = true;
    void canvasDocsApi
      .briefs(docId)
      .then((r) => live && setBriefs(r.items.filter((b) => b.state === 'approved')))
      .catch(() => live && setBriefs('failed'));
    return () => {
      live = false;
    };
  }, [docId, tick]);

  const list = Array.isArray(briefs) ? briefs : [];
  const brief = list.find((b) => b.run_id === picked) ?? list[0];
  const one = sizes.mode === 'one_room';
  const w = CANVAS_WORDS.plan;
  const start = async () => {
    if (!brief) return;
    setState('busy');
    try {
      const r = await canvasDocsApi.toPlan(docId, planBody(brief.run_id, sizes));
      setResult(r);
      setState('idle');
      if (r.status === 'ready')
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          () => undefined,
        );
    } catch {
      setState('failed');
    }
  };
  const field = (key: 'a' | 'b', label: string) => (
    <TextField
      label={w.mm(label)}
      value={sizes[key]}
      keyboardType="number-pad"
      onChangeText={(v) => setSizes((s) => ({ ...s, [key]: v.replace(/[^0-9]/g, '') }))}
    />
  );

  return (
    <CanvasSheet visible onClose={onClose} title={CANVAS_WORDS.planThis}>
      <View style={styles.body}>
        {!projectId ? (
          <Text tone="secondary">{w.noProject}</Text>
        ) : briefs === null ? (
          <Skeleton block={160} />
        ) : briefs === 'failed' ? (
          <>
            <Text>{w.unread}</Text>
            <Button
              variant="secondary"
              label={CANVAS_WORDS.tryAgain}
              onPress={() => {
                setBriefs(null);
                setTick((n) => n + 1);
              }}
            />
          </>
        ) : !brief ? (
          <>
            <Text variant="label">{w.approveFirst}</Text>
            <Text tone="secondary">{w.approveBody}</Text>
          </>
        ) : result?.status === 'ready' ? (
          <>
            <Text accessibilityLiveRegion="polite">{w.ready}</Text>
            {result.assumed.length ? (
              <Text tone="secondary">{w.assumed(result.assumed.join(', '))}</Text>
            ) : null}
            {result.left_out.map((l) => (
              <Text key={l.words} tone="secondary">
                {l.words}: {l.reason}
              </Text>
            ))}
            <Button
              label={w.open}
              onPress={() => {
                onClose();
                router.push({ pathname: '/plans/[id]', params: { id: result.plan_id } });
              }}
            />
          </>
        ) : (
          <>
            <Text tone="secondary">{w.intro}</Text>
            {list.length > 1 ? (
              <View accessibilityRole="radiogroup" accessibilityLabel={w.whichBrief}>
                {list.map((b) => (
                  <Radio
                    key={b.run_id}
                    label={briefWords(b)}
                    selected={b.run_id === brief.run_id}
                    onSelect={() => setPicked(b.run_id)}
                  />
                ))}
              </View>
            ) : null}
            <View accessibilityRole="radiogroup" accessibilityLabel={w.what}>
              {(
                [
                  ['whole_home', w.whole],
                  ['one_room', w.one],
                ] as const
              ).map(([mode, label]) => (
                <Radio
                  key={mode}
                  label={label}
                  selected={sizes.mode === mode}
                  onSelect={() => {
                    // A plot size is never read as a room size.
                    setSizes((s) => ({ ...s, mode, a: '', b: '' }));
                    setResult(null);
                  }}
                />
              ))}
            </View>
            {one ? (
              <Select
                label={w.whichRoom}
                value={sizes.room}
                options={ROOMS.map((value) => ({ value, label: w.rooms[value] }))}
                onChange={(v) => setSizes((s) => ({ ...s, room: v as RoomType }))}
              />
            ) : null}
            {field('a', one ? w.length : w.plotWidth)}
            {field('b', one ? w.width : w.plotDepth)}
            {result?.status === 'needs_measurements' ? (
              <View accessibilityLiveRegion="polite" style={styles.needs}>
                <Text variant="label">{w.needs}</Text>
                {result.missing.map((m) => (
                  <Text key={m.field}>{m.reason}</Text>
                ))}
              </View>
            ) : null}
            {state === 'failed' ? <FieldMessage message={w.failed} /> : null}
            <Button label={w.start} loading={state === 'busy'} onPress={() => void start()} />
          </>
        )}
      </View>
    </CanvasSheet>
  );
}

const styles = StyleSheet.create({ body: { gap: space[16] }, needs: { gap: space[4] } });
