import type {
  AddCaptureMeasurement,
  CaptureKind,
  CaptureMeasurement,
  MeasurementState,
} from '@tatva/contracts';
import { stateForSource } from '@tatva/design';

/** Design parity P2.10: the pure rules of site capture (state, order, the list row's size). */

const ORDER: Record<CaptureKind, number> = {
  length: 0,
  width: 1,
  height: 2,
  wall: 3,
  opening: 3,
  other: 3,
};
const RANK: Record<MeasurementState, number> = { estimated: 0, calibrated: 1, site_verified: 2 };

/** The weaker of two states (a size is only as trusted as its least trusted side). */
export function weakerState(a: MeasurementState, b: MeasurementState): MeasurementState {
  return RANK[a] <= RANK[b] ? a : b;
}

/**
 * The state the server stores for a reading (D-TB-03 through `stateForSource`): never what the
 * client says. `assumed` is the person's best guess and is always estimated.
 */
export function captureState(
  method: AddCaptureMeasurement['method'],
  onSite: boolean,
): MeasurementState {
  return stateForSource(method, onSite);
}

/** Length, width and height first, in that order; then the rest oldest first, ties by id. */
export function orderMeasurements<T extends { kind: CaptureKind; measured_at: string; id: string }>(
  rows: readonly T[],
): T[] {
  return [...rows].sort(
    (a, b) =>
      ORDER[a.kind] - ORDER[b.kind] ||
      a.measured_at.localeCompare(b.measured_at) ||
      a.id.localeCompare(b.id),
  );
}

/** The list row's size: length and width with the weaker of their states, or nulls. */
export function roomSize(
  rows: readonly Pick<CaptureMeasurement, 'kind' | 'value_mm' | 'state'>[],
): {
  length_mm: number | null;
  width_mm: number | null;
  size_state: MeasurementState | null;
} {
  const length = rows.find((r) => r.kind === 'length') ?? null;
  const width = rows.find((r) => r.kind === 'width') ?? null;
  return {
    length_mm: length?.value_mm ?? null,
    width_mm: width?.value_mm ?? null,
    size_state: length && width ? weakerState(length.state, width.state) : null,
  };
}
