/*
 * AHS-P06.6 on the phone: the guided photo designs (renovate a room, renew an old home, redesign
 * the outside of a house), behind `ahs_photo_tools` as on the web. The words are the web's
 * (`photo-flows-copy.ts`); the server holds every rule (which flow has two steps, what a second
 * step may start from). Nothing here starts a run on its own: the design step needs a press.
 * - `FlowIntro`: above the settings, what this flow does and how many pictures it makes.
 * - `PassBar`: under the first step's pictures, "Continue from this" or "Skip".
 */

import {
  TWO_PASS_PHOTO_FLOWS,
  WorkspacePhotoFlow,
  type GenerateConceptsRequest,
  type WorkspaceRoomState,
} from '@tatva/contracts';
import { StyleSheet, View } from 'react-native';
import { Checkbox } from '@/components/Choice';
import { space } from '@/theme';

import { WsButton, WsChips, WsText } from './ws-kit';

export const FLOW_WORDS: Record<WorkspacePhotoFlow, { name: string; body: string }> = {
  room_renovation: {
    name: 'Renovate a room',
    body: 'A bare or empty room: Tatva AI empties it first, you pick the picture to keep, then it designs the room.',
  },
  old_home_renewal: {
    name: 'Renew an old home',
    body: 'An old room: Tatva AI can clean it up first, then renews the surfaces and the look.',
  },
  exterior_redesign: {
    name: 'Redesign the outside of a house',
    body: 'A photo of the front of a house: Tatva AI changes the facade and keeps the building as it is.',
  },
};

export const FLOW_COPY = {
  title: 'Guided photo designs',
  body: 'Start from a photo and Tatva AI takes you through the steps.',
  exteriorPrivacy:
    'Take the photo from your side of the street with no people, vehicles or house numbers in it. Your photo stays private.',
  /** The front of a house: the question, ideas and photo tip that say "room" everywhere else. */
  askHouse: 'What would you like to change about the outside?',
  houseIdeas: [
    'Give the front a warm contemporary Indian look',
    'Repaint it in calm, light colours',
    'Add stone and wood texture to the facade',
    'Improve the gate, the balcony and the lighting',
  ],
  housePhotoTip: 'A clear photo in daylight, straight on, with the whole front in it, works best.',
  uploadHouse: 'Upload house photo',
  buildingTitle: 'What is this building now?',
  buildingHelp: 'Tatva AI uses this to finish, refresh or renew the facade.',
  cleanFirst: 'Clean up the room first',
  cleanFirstHelp: 'Tatva AI first clears clutter and loose things, then you choose.',
  emptyFirstHelp: 'Tatva AI first empties the room, then you choose which picture to design.',
  running: 'Step 1 of 2: emptying the room',
  runningOld: 'Step 1 of 2: cleaning up the room',
  done: 'Step 1 of 2 is ready. Pick the picture to design from, then continue, or skip to design from your own photo.',
  continue: 'Step 2: design this one',
  skip: 'Skip',
} as const;

/** The flow a `?flow=` link names, or null for anything else. */
export function flowFromParam(v: string | null | undefined): WorkspacePhotoFlow | null {
  const r = WorkspacePhotoFlow.safeParse(v);
  return r.success ? r.data : null;
}

export const isTwoPass = (flow: WorkspacePhotoFlow | null): boolean =>
  flow !== null && TWO_PASS_PHOTO_FLOWS.includes(flow);

/** Renovating always empties the room first; an old home's clean-up is the person's choice. */
const firstPassOptional = (flow: WorkspacePhotoFlow | null) => flow === 'old_home_renewal';

/** What one press sends: the first step, or the design from a picture of it or from the photo. */
export type FlowStep = { kind: 'first' } | { kind: 'design'; fromVersionId: string | null };

/** What the Generate press means: the first step, unless it is left out or the flow has none. */
export function generateStep(flow: WorkspacePhotoFlow | null, firstPass: boolean): FlowStep {
  return isTwoPass(flow) && (firstPass || !firstPassOptional(flow))
    ? { kind: 'first' }
    : { kind: 'design', fromVersionId: null };
}

/** What the first Generate will do, in one line. */
export function flowNextLine(flow: WorkspacePhotoFlow, firstPass: boolean): string {
  if (generateStep(flow, firstPass).kind !== 'first') return FLOW_WORDS[flow].body;
  return flow === 'old_home_renewal' ? FLOW_COPY.cleanFirstHelp : FLOW_COPY.emptyFirstHelp;
}

/** Only a two-step flow ever carries a step or a base version (the server refuses any other). */
export function flowRequest(
  body: GenerateConceptsRequest,
  flow: WorkspacePhotoFlow | null,
  step: FlowStep,
): GenerateConceptsRequest {
  if (!isTwoPass(flow)) return body;
  if (step.kind === 'first') return { ...body, photo_pass: 'clear' };
  return step.fromVersionId ? { ...body, base_version_id: step.fromVersionId } : body;
}

/** "This makes N pictures": each step makes `concepts` pictures. */
export function pictureCountLine(concepts: number, steps: 1 | 2): string {
  const n = concepts * steps;
  const words = n === 1 ? 'This makes 1 picture.' : `This makes ${n} pictures.`;
  return steps === 2 ? `${words} ${concepts} in each of 2 steps.` : words;
}

export interface FlowControl {
  flow: WorkspacePhotoFlow;
  /** The pictures one step makes. */
  concepts: number;
  firstPass: boolean;
  /** Null before the design exists (the choice is made on the design itself). */
  onFirstPass: ((on: boolean) => void) | null;
}

export function FlowIntro({
  control,
  disabled,
  named = true,
}: {
  control: FlowControl;
  disabled: boolean;
  /** False where the screen already says the name and what it does (a new design's first screen). */
  named?: boolean;
}) {
  const { flow, concepts, firstPass, onFirstPass } = control;
  const two = generateStep(flow, firstPass).kind === 'first';
  return (
    <View style={s.wrap} testID="ws-flow-intro">
      {named ? (
        <>
          <WsText variant="title3" header>
            {FLOW_WORDS[flow].name}
          </WsText>
          <WsText variant="small" tone="secondary">
            {FLOW_WORDS[flow].body}
          </WsText>
          {flow === 'exterior_redesign' ? (
            <WsText variant="small" tone="secondary">
              {FLOW_COPY.exteriorPrivacy}
            </WsText>
          ) : null}
        </>
      ) : null}
      {firstPassOptional(flow) && onFirstPass ? (
        <Checkbox
          label={FLOW_COPY.cleanFirst}
          checked={firstPass}
          onChange={onFirstPass}
          disabled={disabled}
        />
      ) : null}
      {two ? (
        <WsText variant="small" tone="secondary">
          {flow === 'old_home_renewal' ? FLOW_COPY.cleanFirstHelp : FLOW_COPY.emptyFirstHelp}
        </WsText>
      ) : null}
      <WsText variant="small" tone="secondary" testID="ws-flow-count">
        {pictureCountLine(concepts, two ? 2 : 1)}
      </WsText>
    </View>
  );
}

const BUILDING_STATES: { value: WorkspaceRoomState | 'unset'; label: string }[] = [
  { value: 'unset', label: 'Not sure' },
  { value: 'bare_shell', label: 'Bare structure' },
  { value: 'finished_empty', label: 'Finished, plain' },
  { value: 'old', label: 'Old, needs renewal' },
];

/** "What is this building now?" for the front of a house ("Furnished" is a room word). */
export function BuildingStatePicker({
  value,
  onChange,
  disabled,
}: {
  value: WorkspaceRoomState | undefined;
  onChange: (v: WorkspaceRoomState | undefined) => void;
  disabled: boolean;
}) {
  return (
    <>
      <WsChips
        testID="ws-building-state"
        label={FLOW_COPY.buildingTitle}
        options={BUILDING_STATES}
        value={BUILDING_STATES.some((b) => b.value === value) ? value! : 'unset'}
        onChange={(v) => onChange(v === 'unset' ? undefined : v)}
        disabled={disabled}
      />
      <WsText variant="small" tone="secondary">
        {FLOW_COPY.buildingHelp}
      </WsText>
    </>
  );
}

/** Under a first step's pictures. Continue needs a picked picture; Skip designs the room photo. */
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
  versionId: string | null;
  disabled: boolean;
  onContinue: (versionId: string) => void;
  onSkip: () => void;
}) {
  if (running)
    return (
      <WsText variant="small" tone="secondary" testID="ws-pass-running">
        {flow === 'old_home_renewal' ? FLOW_COPY.runningOld : FLOW_COPY.running}
      </WsText>
    );
  return (
    <View style={s.wrap} testID="ws-pass-bar">
      <WsText variant="small">{FLOW_COPY.done}</WsText>
      <View style={s.row}>
        <WsButton
          label={FLOW_COPY.continue}
          small
          disabled={disabled || !versionId}
          testID="ws-pass-continue"
          onPress={() => {
            if (versionId) onContinue(versionId);
          }}
        />
        <WsButton
          label={FLOW_COPY.skip}
          variant="secondary"
          small
          disabled={disabled}
          testID="ws-pass-skip"
          onPress={onSkip}
        />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: space[8], paddingVertical: space[8] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});
