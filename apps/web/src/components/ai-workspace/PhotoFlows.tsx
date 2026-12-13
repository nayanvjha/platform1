'use client';

/*
 * AHS-P06.6: the guided photo flows on the web, behind `ahs_photo_tools` (the API drops the flow
 * and refuses it unless compiler c15 is the active prompt row).
 * - `FlowIntro`: under the photo, the flow's name, what the photo should be (formats and size from
 *   `ai.intake`), for the front of a house what to leave out, the first-pass choice for an old home
 *   and "This makes N pictures" before Generate.
 * - `BuildingStatePicker`: "What is this building now?" for the front of a house.
 * - `PassBar`: under a first-pass picture, "Continue from this" or "Skip". The design pass starts
 *   only from this press: nothing starts it on its own.
 */

import {
  TWO_PASS_PHOTO_FLOWS,
  WorkspacePhotoFlow,
  type GenerateConceptsRequest,
  type WorkspaceRoomState,
} from '@tatva/contracts';
import { Button } from '@/components/ui/Button';
import { RadioGroup, type Choice } from './RadioGroup';
import {
  BUILDING_STATE_WORDS,
  FLOW_BODIES,
  FLOW_NAMES,
  PHOTO_FLOWS_COPY as C,
  pictureCountLine,
} from './photo-flows-copy';
import styles from './workspace.module.css';

/** The flow a `?flow=` link names, or null for anything else. */
export function flowFromParam(v: string | null | undefined): WorkspacePhotoFlow | null {
  const r = WorkspacePhotoFlow.safeParse(v);
  return r.success ? r.data : null;
}

export const isTwoPass = (flow: WorkspacePhotoFlow | null | undefined): boolean =>
  !!flow && TWO_PASS_PHOTO_FLOWS.includes(flow);

/** Room renovation always empties the room first; an old home's clean-up is the member's choice. */
export const firstPassOptional = (flow: WorkspacePhotoFlow | null | undefined): boolean =>
  flow === 'old_home_renewal';

/**
 * What one Generate, Continue or Skip press sends, on top of the plain request. `first`: the first
 * pass. `continue`: the design pass from the chosen first-pass picture. `skip` and `one`: the design
 * pass from the room photo. Only a two-pass flow ever carries a pass or a base version.
 */
export type FlowStep =
  { kind: 'first' } | { kind: 'continue'; versionId: string } | { kind: 'skip' } | { kind: 'one' };

export function flowRequest(
  body: GenerateConceptsRequest,
  flow: WorkspacePhotoFlow | null | undefined,
  step: FlowStep,
): GenerateConceptsRequest {
  if (!isTwoPass(flow)) return body;
  if (step.kind === 'first') return { ...body, photo_pass: 'clear' };
  if (step.kind === 'continue') return { ...body, base_version_id: step.versionId };
  return body;
}

/** The Generate press of a flow: the first pass, unless it is left out or there is none. */
export function generateStep(
  flow: WorkspacePhotoFlow | null | undefined,
  firstPass: boolean,
): FlowStep {
  if (!isTwoPass(flow)) return { kind: 'one' };
  if (firstPassOptional(flow) && !firstPass) return { kind: 'one' };
  return { kind: 'first' };
}

export function buildingStateChoices(): Choice<WorkspaceRoomState | null>[] {
  return [
    { value: null, label: 'Not sure' },
    ...(Object.entries(BUILDING_STATE_WORDS) as [WorkspaceRoomState, string][]).map(
      ([value, label]) => ({ value, label }),
    ),
  ];
}

export function BuildingStatePicker({
  value,
  onChange,
  disabled,
  describedBy,
}: {
  value: WorkspaceRoomState | null;
  onChange: (v: WorkspaceRoomState | null) => void;
  disabled: boolean;
  describedBy?: string;
}) {
  return (
    <RadioGroup
      label={C.building_state_title}
      kind="compact"
      choices={buildingStateChoices()}
      // "Furnished" is a room word; a stored one reads as not said here.
      value={value && value in BUILDING_STATE_WORDS ? value : null}
      onChange={onChange}
      disabled={disabled}
      describedBy={describedBy}
    />
  );
}

export interface FlowControl {
  flow: WorkspacePhotoFlow;
  /** The pictures one pass makes. */
  concepts: number;
  /** Old home renewal only: the clean-up pass first (on unless the member turns it off). */
  firstPass: boolean;
  /** Null before the design exists (the choice is made on the design itself). */
  onFirstPass: ((on: boolean) => void) | null;
}

export function FlowIntro({ control, disabled }: { control: FlowControl; disabled: boolean }) {
  const { flow, concepts, firstPass, onFirstPass } = control;
  const passes: 1 | 2 = generateStep(flow, firstPass).kind === 'first' ? 2 : 1;
  return (
    <div data-photo-flow={flow}>
      <p className="t-body-strong">{FLOW_NAMES[flow]}</p>
      <p className={styles.help}>{FLOW_BODIES[flow]}</p>
      <p className={styles.help} data-flow-intake="">
        {C.intake}
      </p>
      {flow === 'exterior_redesign' ? (
        <p className={styles.help} data-flow-privacy="">
          {C.exterior_privacy}
        </p>
      ) : null}
      {firstPassOptional(flow) && onFirstPass ? (
        <label className={styles.help}>
          <input
            type="checkbox"
            checked={firstPass}
            disabled={disabled}
            onChange={(e) => onFirstPass(e.target.checked)}
          />{' '}
          {C.first_pass_old}
        </label>
      ) : null}
      {isTwoPass(flow) && passes === 2 ? (
        <p className={styles.help}>
          {flow === 'old_home_renewal' ? C.first_pass_old_help : C.first_pass_empty_help}
        </p>
      ) : null}
      <p className={styles.help} data-flow-count="">
        {pictureCountLine(concepts, passes)}
      </p>
    </div>
  );
}

/**
 * Under a first-pass picture. Continue needs a picked first-pass picture (its version); Skip starts
 * the design pass from the room photo. Both are presses: nothing here runs by itself.
 */
export function PassBar({
  flow,
  running,
  versionId,
  disabled,
  onContinue,
  onSkip,
}: {
  flow: WorkspacePhotoFlow;
  running: boolean;
  /** The version of the first-pass picture on the canvas, or null when none is picked. */
  versionId: string | null;
  disabled: boolean;
  onContinue: (versionId: string) => void;
  onSkip: () => void;
}) {
  if (running)
    return (
      <p className={styles.help} role="status" data-pass-bar="running">
        {flow === 'old_home_renewal' ? C.pass_one_running_old : C.pass_one_running}
      </p>
    );
  return (
    <div className={styles.resultBar} role="group" aria-label={FLOW_NAMES[flow]} data-pass-bar="">
      <p className={styles.help}>{C.pass_one_done}</p>
      <Button
        size="sm"
        disabled={disabled || !versionId}
        onClick={() => versionId && onContinue(versionId)}
        data-pass-action="continue"
      >
        {C.continue}
      </Button>
      <button
        type="button"
        className={styles.iconButton}
        disabled={disabled}
        onClick={onSkip}
        data-pass-action="skip"
      >
        {C.skip}
      </button>
    </div>
  );
}
