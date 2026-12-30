/*
 * 02-SCREEN-SPECS.md section 4.3 "Concept strip" on the phone: a horizontal list inside the canvas
 * bottom edge, the newest run's concepts first and earlier runs after it. A concept still being made
 * is a sunken placeholder ("Concept 2 is on its way", no percentage); one that could not be made
 * says so. Selecting a concept shows it on the canvas. ARD 06: concepts are stored as unkept
 * versions and keep marks one kept: a kept one shows a tick, and the accessible name of each says
 * "Kept" or "Not kept" (UX w3: no tag under every picture). Thumbnails use the
 * `thumb` variant, so only the canvas decodes a picture at full size (low-end Android rule).
 */

import {
  AI_GATE_COPY,
  type GateVerdict,
  type WorkspaceProject,
  type WorkspaceRun,
} from '@tatva/contracts';
import { ScrollView, StyleSheet } from 'react-native';
import { size, space } from '@/theme';
import { StripTile } from './StripTile';
import { t } from './workspace-copy';
import { askedConcepts, isActiveRun, runsNewestFirst } from './workspace-model';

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
  /** AI-02 FR-7: whether the design kept the room; absent when nobody looked. */
  room?: GateVerdict;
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
          ...(state === 'ready' && cpt?.checks?.preservation
            ? { room: cpt.checks.preservation.verdict }
            : {}),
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
  const items = all.map((item) => {
    const named = item.run.concepts[item.index]?.concept_label ?? null;
    if (!letters) return { ...item, title: item.label, sub: null };
    const at = letters.get(item.key) ?? item.index;
    return { ...item, label: lookLabel(at, named), title: lookLabel(at), sub: named };
  });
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
          item.room ? AI_GATE_COPY.spoken[item.room] : null,
        ]
          .filter(Boolean)
          .join(', ');
        return (
          <StripTile
            key={item.key}
            testID={`ws-concept-${item.key}`}
            name={name}
            title={item.title}
            sub={
              item.state === 'held'
                ? t('ws.review.held')
                : item.state === 'waiting'
                  ? t('ws.concepts.waiting', { n: item.index + 1 })
                  : item.state === 'failed'
                    ? t('ws.concepts.failed', { n: item.index + 1 })
                    : item.sub
            }
            fileId={item.state === 'held' ? null : item.fileId}
            selected={on}
            disabled={item.state !== 'ready'}
            checked={item.kept}
            room={item.room}
            onPress={item.state === 'ready' ? () => onSelect(item) : undefined}
          />
        );
      })}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  row: { gap: space[8], paddingHorizontal: size.gutter, paddingVertical: space[8] },
});
