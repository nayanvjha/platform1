/*
 * 02-SCREEN-SPECS.md section 4.3 "Concept strip" on the phone: a horizontal list inside the canvas
 * bottom edge, the newest run's concepts first and earlier runs after it. A concept still being made
 * is a sunken placeholder ("Concept 2 is on its way", no percentage); one that could not be made
 * says so. Selecting a concept shows it on the canvas. ARD 06: each made concept shows its name
 * and a "Kept" or "Not kept" tag (concepts are stored as unkept versions; keep marks one kept), and
 * its accessible name says both. Thumbnails use the
 * `thumb` variant, so only the canvas decodes a picture at full size (low-end Android rule).
 */

import type { WorkspaceProject, WorkspaceRun } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { PrivateImage } from '@/components/ai/PrivateImage';
import { radius, size, space } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import { t } from './workspace-copy';
import { askedConcepts, isActiveRun, runsNewestFirst } from './workspace-model';
import { WsText } from './ws-kit';

export interface StripItem {
  key: string;
  run: WorkspaceRun;
  index: number;
  outputId: string | null;
  fileId: string | null;
  kept: boolean;
  state: 'ready' | 'waiting' | 'failed' | 'held';
  label: string;
  /** ARD 13: `checking` while the image check has not approved it. */
  review?: 'checking' | 'held';
}

/** Every concept slot of the runs worth showing, newest run first (the web's `stripGroups`). */
export function stripItems(p: Pick<WorkspaceProject, 'runs'>): StripItem[] {
  return runsNewestFirst(p)
    .filter((r) => r.concepts.length > 0 || isActiveRun(r))
    .flatMap((run) =>
      Array.from({ length: askedConcepts(run) }, (_, i) => {
        const cpt = run.concepts[i];
        const n = i + 1;
        const state: StripItem['state'] =
          cpt?.review === 'held'
            ? 'held'
            : cpt?.file_id
              ? 'ready'
              : isActiveRun(run)
                ? 'waiting'
                : 'failed';
        return {
          key: `${run.run_id}-${i}`,
          run,
          index: i,
          outputId: cpt?.output_id ?? null,
          fileId: cpt?.file_id ?? null,
          kept: cpt?.kept ?? false,
          state,
          ...(cpt?.review ? { review: cpt.review } : {}),
          label: cpt?.concept_label
            ? t('ws.concepts.item_named', { n, name: cpt.concept_label })
            : t('ws.concepts.item', { n }),
        };
      }),
    );
}

/**
 * AI-08 (`mvx_ai_results`): "Look A", "Look B", with the concept's own name when it has one
 * ("Look B, Warm Japandi"). Past Z the looks are numbered ("Look 27").
 */
export function lookLabel(index: number, name?: string | null): string {
  const letter = index < 26 ? String.fromCharCode(65 + index) : String(index + 1);
  return name ? `Look ${letter}, ${name}` : `Look ${letter}`;
}

/**
 * AI-08 (found on the phone, 20 Dec): letters restarted for each run, so "Another look" added a
 * second "Look A" and "Look B". The letters now run across every picture in the strip, oldest run
 * first, so a look keeps its letter when newer ones arrive.
 */
export function lookLetters(items: readonly StripItem[]): Map<string, number> {
  const order = new Map<string, number>();
  const runs = [...new Set(items.map((i) => i.run.run_id))].reverse();
  let n = 0;
  for (const runId of runs)
    for (const item of items
      .filter((i) => i.run.run_id === runId)
      .sort((a, b) => a.index - b.index))
      order.set(item.key, n++);
  return order;
}

export function ConceptStrip({
  project,
  selectedOutputId,
  onSelect,
  looks = false,
}: {
  project: Pick<WorkspaceProject, 'runs'>;
  selectedOutputId: string | null;
  onSelect: (item: StripItem) => void;
  /** AI-08: name the pictures Look A, B, C (switch `mvx_ai_results`). */
  looks?: boolean;
}) {
  const all = stripItems(project);
  const letters = looks ? lookLetters(all) : null;
  const items = all.map((item) =>
    letters
      ? {
          ...item,
          label: lookLabel(
            letters.get(item.key) ?? item.index,
            item.run.concepts[item.index]?.concept_label,
          ),
        }
      : item,
  );
  if (items.length === 0) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={t('ws.concepts.title')}
      contentContainerStyle={s.row}
      testID="ws-concepts"
    >
      {items.map((item) => {
        const on = item.state === 'ready' && item.outputId === selectedOutputId;
        const name = [
          item.label,
          item.state === 'waiting'
            ? t('ws.concepts.waiting', { n: item.index + 1 })
            : item.state === 'failed'
              ? t('ws.concepts.failed', { n: item.index + 1 })
              : item.state === 'held'
                ? t('ws.review.held')
                : null,
          item.state === 'ready'
            ? item.kept
              ? t('ws.canvas.kept')
              : t('ws.canvas.not_kept')
            : null,
          on ? t('ws.concepts.selected') : null,
        ]
          .filter(Boolean)
          .join(', ');
        return (
          <Pressable
            key={item.key}
            testID={`ws-concept-${item.key}`}
            accessibilityRole="button"
            accessibilityLabel={name}
            accessibilityState={{ selected: on, disabled: item.state !== 'ready' }}
            onPress={item.state === 'ready' ? () => onSelect(item) : undefined}
            style={[s.item, on && s.itemOn]}
          >
            {item.fileId && item.state !== 'held' ? (
              <PrivateImage
                fileId={item.fileId}
                variant="thumb"
                style={s.thumb}
                label={item.label}
              />
            ) : (
              <View style={[s.thumb, s.wait]}>
                <WsText variant="caption" tone="secondary" numberOfLines={3}>
                  {item.state === 'held'
                    ? t('ws.review.held')
                    : item.state === 'waiting'
                      ? t('ws.concepts.waiting', { n: item.index + 1 })
                      : t('ws.concepts.failed', { n: item.index + 1 })}
                </WsText>
              </View>
            )}
            {item.kept ? (
              <View style={s.kept}>
                <Icon name="check" size={size.iconSm} color={c.textOnInverse} />
              </View>
            ) : null}
            {item.state === 'ready' ? (
              <View style={s.caption}>
                <WsText variant="caption" numberOfLines={1}>
                  {item.label}
                </WsText>
                <View style={[s.tag, item.kept && s.tagKept]}>
                  <WsText variant="caption" tone={item.kept ? 'onInverse' : 'secondary'}>
                    {item.kept ? t('ws.canvas.kept') : t('ws.canvas.not_kept')}
                  </WsText>
                </View>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  row: { gap: space[8], paddingHorizontal: size.gutter, paddingVertical: space[8] },
  item: { borderRadius: radius.tile, borderWidth: 2, borderColor: c.bgSubtle },
  itemOn: { borderColor: c.borderSelected },
  thumb: {
    // Square thumbnails (blueprint 09); the selected one carries the border.selected ring.
    width: space[64] + space[32],
    height: space[64] + space[32],
    borderRadius: radius.tile,
    backgroundColor: c.bgSunken,
  },
  caption: { width: space[64] + space[32], gap: space[2], padding: space[4] },
  tag: {
    alignSelf: 'flex-start',
    paddingHorizontal: space[4],
    borderRadius: radius.xs,
    backgroundColor: c.bgSunken,
  },
  tagKept: { backgroundColor: c.surfaceInverse },
  wait: { alignItems: 'center', justifyContent: 'center', padding: space[2] },
  kept: {
    position: 'absolute',
    top: space[2],
    right: space[2],
    borderRadius: radius.ctl,
    backgroundColor: c.surfaceInverse,
    padding: space[2],
  },
});
