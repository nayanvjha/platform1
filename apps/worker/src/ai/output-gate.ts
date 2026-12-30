import { compareOpenings, type StoredOpenings } from '@tatva/ai';
import {
  AI_RUN_CEILING_PROPOSED_PAISE,
  FeatureSwitchSetting,
  type GateCheck,
  type GateReason,
  type GenerationSpec,
  type PreservationChecks,
  type PreservationGate,
  type PreservationSetting,
} from '@tatva/contracts';
import type { Sql } from 'postgres';
import { tryPreservation } from './preservation-checks';
import { promisesRoom } from './structure-guard';
import { aiSettings, readSetting } from './settings';

/**
 * AI-02 FR-3 to FR-5: whether a new design kept the room of its photo. Code on pixels and on stored
 * places decides; Tatva AI never judges its own picture and nothing here calls a model. The
 * thresholds are the `ai.checks.preservation` placeholders until a baseline sets them.
 */

export type GateMode = PreservationGate['mode'];

/**
 * `block` needs both the stored mode and the switch `mvx_ai_gate_blocking` (founder gate D-AIB-08).
 * Anything else, a read that fails included, only reports.
 */
export async function gateMode(sql: Sql, setting: PreservationSetting): Promise<GateMode> {
  if (setting.mode !== 'block') return 'report';
  const flag = await readSetting(sql, 'features.mvx_ai_gate_blocking', FeatureSwitchSetting).catch(
    () => undefined,
  );
  return flag?.enabled === true ? 'block' : 'report';
}

/**
 * Whether the lines of the whole picture say anything about the room. Emptying or furnishing a room
 * changes most lines while its walls stay, so there only the places of windows and doors can tell.
 */
export const linesTell = (
  spec: Pick<GenerationSpec, 'preservation' | 'base_kind' | 'photo_pass' | 'job'>,
): boolean => promisesRoom(spec) && spec.photo_pass !== 'clear' && spec.job !== 'furnish';

export interface GateOpenings {
  before: StoredOpenings | null;
  after: StoredOpenings | null;
}

const ofKind = (s: StoredOpenings | null, kind: 'window' | 'door') =>
  s && { ...s, openings: s.openings.filter((o) => o.kind === kind) };

/** The verdict from what could be measured; `unreadable` when nothing could. */
export function gateVerdict(
  openings: GateOpenings,
  lines: Pick<PreservationChecks, 'verdict'> | null,
): Pick<PreservationGate, 'verdict' | 'reason' | 'checked'> {
  const checked: GateCheck[] = [];
  let reason: GateReason | null = null;
  const places = compareOpenings(openings.before, openings.after).result;
  if (places !== 'not_checked') checked.push('windows_doors');
  if (places === 'changed')
    reason =
      compareOpenings(ofKind(openings.before, 'window'), ofKind(openings.after, 'window'))
        .result === 'changed'
        ? 'window_moved'
        : 'door_moved';
  const { i01, i02 } = lines?.verdict ?? { i01: 'not_computed', i02: 'not_computed' };
  if (i01 !== 'not_computed' || i02 !== 'not_computed') checked.push('room_lines');
  if (i01 === 'below' || i02 === 'below') reason ??= 'layout_changed';
  return {
    verdict: reason ? 'drifted' : checked.length ? 'kept' : 'unreadable',
    reason,
    checked,
  };
}

export interface GateResult {
  gate: PreservationGate;
  /** What `checks.preservation` stores: the numbers (staff) when there are any, and the gate. */
  block: Partial<PreservationChecks> & { gate: PreservationGate };
}

/** Compares one picture with its photo. Never throws: what cannot be read is `unreadable`. */
export async function runOutputGate(
  deps: Parameters<typeof tryPreservation>[0],
  q: {
    runId: string;
    photo: Buffer | null;
    picture: Uint8Array;
    openings: GateOpenings;
    linesTell: boolean;
    setting: PreservationSetting;
    mode: GateMode;
  },
): Promise<GateResult> {
  const started = Date.now();
  // The numbers are kept for staff even where they say nothing about the room.
  const numbers = q.photo
    ? await tryPreservation(
        deps,
        { base: q.photo, provider: Buffer.from(q.picture), compared_with: 'input' },
        q.runId,
        q.setting,
      )
    : null;
  const gate: PreservationGate = {
    ...gateVerdict(q.openings, q.linesTell ? numbers : null),
    mode: q.mode,
    thresholds_version: q.setting.thresholds_version,
    elapsed_ms: Math.max(0, Date.now() - started),
  };
  return { gate, block: { ...numbers, gate } };
}

/** The most one picture of a run may cost; the planning ceiling when none is stored. */
export const pictureCeiling = (sql: Sql): Promise<number> =>
  aiSettings
    .runCeiling(sql)
    .catch(() => undefined)
    .then((v) => v ?? AI_RUN_CEILING_PROPOSED_PAISE);

/**
 * FR-5: whether one more picture keeps the whole run within its ceiling. `ai.run_ceiling_paise` is
 * set for each picture asked for, so the run's ceiling is that many times over.
 */
export function retryFits(q: {
  briefPaise: number;
  picturePaise: number;
  pictures: number;
  ceilingPaise: number;
}): boolean {
  return q.briefPaise + (q.pictures + 1) * q.picturePaise <= q.ceilingPaise * q.pictures;
}
