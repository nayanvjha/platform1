/*
 * AI-01 FR-7: "Redesign my room" signed out. Steps 1 to 4 and the summary work with one of the four
 * sample rooms; making the design asks for sign-in, and nothing is sent or stored on the server
 * before that. The choices wait in memory only (never in a route or on the phone's disk) and are
 * offered once after sign-in: the person still presses to use them.
 */

import {
  sampleRoomOf,
  type WorkspaceBudgetBand,
  type WorkspaceRoomType,
  type WorkspaceSettings,
} from '@tatva/contracts';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { featureOn, useFeatures } from '@/lib/features';
import { signInFlow } from '@/lib/sign-in-flow';
import { useLooks, useWorkspaceData } from '@/lib/workspace';
import { Frame, LookStep, st, Summary } from './DesignerParts';
import {
  applyJob,
  assumptions,
  canSkip,
  DESIGNER_COPY as COPY,
  furnishLevelOf,
  MAIN_JOBS,
  nextStep,
  previousStep,
  withBrief,
  type DesignerJob,
  type DesignerStep,
} from './designer-model';
import { JobCards } from './JobCards';
import { SampleRooms } from './PhotoIntake';
import { photoToolsOn } from './photo-tools';
import { PresetNote } from './Looks';
import { applyRoomPreset, presetBand } from './room-presets';
import { RoomTypePicker } from './RoomTypePicker';
import type { WorkspaceSample } from './samples';
import { surfaceRows } from './SurfacesPanel';
import { leave } from './WorkspaceScreens';
import { WsButton, WsChips, WsText } from './ws-kit';

export const DESIGNER_ROUTE = '/ai/designer';

interface GuestDesign {
  sample: WorkspaceSample;
  settings: WorkspaceSettings;
  job: DesignerJob;
  /** AI-03: the budget feel, which is kept with the design rather than in its settings. */
  band: WorkspaceBudgetBand | null;
}

let kept: GuestDesign | null = null;
/** The guest's choices, offered on step 1 after sign-in. */
export const keptGuestDesign = () => kept;
export const dropGuestDesign = () => {
  kept = null;
};

export function GuestDesigner({
  brief,
  look = null,
}: {
  brief: string | null;
  /** AI-03: a look chosen in the looks gallery. */
  look?: string | null;
}) {
  const features = useFeatures();
  const photoTools = photoToolsOn(features);
  const modes = featureOn(features, 'mvx_ai_modes');
  const surfaces = featureOn(features, 'mvx_ai_surfaces');
  const { roomTypes, styleLoad } = useWorkspaceData();
  const looks = useLooks(featureOn(features, 'mvx_ai_looks'));
  const [step, setStep] = useState<DesignerStep>('photo');
  const [sample, setSample] = useState<WorkspaceSample | null>(null);
  const [job, setJob] = useState<DesignerJob>('redesign');
  const [choices, setDraft] = useState<WorkspaceSettings>(() => withBrief({}, brief) ?? {});
  const [band, setBand] = useState<WorkspaceBudgetBand | null>(null);
  // The gallery's look, until the person chooses another (or Surprise me, which is null).
  const lookId = styleLoad.items.find((i) => i.slug === look)?.id;
  const draft: WorkspaceSettings =
    lookId && choices.style_id === undefined ? { ...choices, style_id: lookId } : choices;
  const styleName = useMemo(
    () => styleLoad.items.find((i) => i.id === draft.style_id)?.display_name ?? null,
    [styleLoad.items, draft.style_id],
  );

  const pickRoom = (room: WorkspaceRoomType | undefined) => {
    if (!looks) return setDraft({ ...draft, room_type: room });
    setBand((b) => presetBand(draft.room_type, room, b) ?? b);
    setDraft(applyRoomPreset(draft, room, styleLoad.items));
  };

  const signIn = () => {
    kept = sample ? { sample, settings: applyJob(draft, job, photoTools, modes), job, band } : null;
    signInFlow.startGated(COPY.guestSignIn, DESIGNER_ROUTE);
    router.push('/sign-in');
  };
  const back = () => {
    const prev = previousStep(step);
    if (prev) setStep(prev);
    else leave();
  };

  const footer =
    step === 'go' ? (
      <>
        <WsText variant="small" tone="secondary" testID="designer-guest-note">
          {COPY.guestGoNote}
        </WsText>
        <WsButton label={COPY.guestGo} testID="designer-guest-go" onPress={signIn} />
      </>
    ) : (
      <View style={st.footerRow}>
        {canSkip(step) ? (
          <WsButton
            label={COPY.skip}
            variant="tertiary"
            testID="designer-skip"
            onPress={() => setStep(nextStep(step))}
          />
        ) : null}
        <View style={st.flex}>
          <WsButton
            label={COPY.next}
            disabled={!sample}
            {...(sample ? {} : { hint: COPY.guestPhoto })}
            testID="designer-next"
            onPress={() => setStep(nextStep(step))}
          />
        </View>
      </View>
    );

  return (
    <Frame step={step} onBack={back} footer={footer}>
      {step === 'photo' ? (
        <>
          <WsText variant="body" testID="designer-guest-photo">
            {COPY.guestPhoto}
          </WsText>
          <SampleRooms
            disabled={false}
            onPick={(s) => {
              setSample(s);
              const room = sampleRoomOf(s.file)?.room_type;
              if (room) pickRoom(room);
              setStep('room');
            }}
          />
          <WsButton
            label={COPY.guestSignIn}
            variant="secondary"
            testID="designer-guest-signin"
            onPress={signIn}
          />
        </>
      ) : null}
      {step === 'room' ? (
        <RoomTypePicker
          roomTypes={roomTypes}
          value={draft.room_type}
          onChange={pickRoom}
          disabled={false}
        />
      ) : null}
      {step === 'room' && looks ? <PresetNote room={draft.room_type} /> : null}
      {step === 'job' && modes ? (
        <JobCards
          job={job}
          onJob={setJob}
          more={photoTools}
          suggestion={null}
          furnishing={furnishLevelOf(draft)}
          onFurnishing={(f) => setDraft({ ...draft, furnishing: f })}
          keep={
            photoTools
              ? {
                  on: draft.keep_furniture !== false,
                  set: (keep_furniture) => setDraft({ ...draft, keep_furniture }),
                }
              : undefined
          }
        />
      ) : null}
      {step === 'job' && !modes ? (
        <>
          <WsChips
            testID="designer-job"
            label={COPY.titles.job}
            options={MAIN_JOBS.map((j) => ({ value: j, label: COPY.jobs[j].name }))}
            value={job}
            onChange={(v) => setJob(v)}
          />
          <WsText variant="small" tone="secondary">
            {COPY.jobs[job].body}
          </WsText>
        </>
      ) : null}
      {step === 'look' ? (
        <LookStep
          draft={draft}
          styleLoad={styleLoad}
          tested={looks?.tested}
          surfaces={surfaces}
          options={looks ? { band: { value: band, onChange: setBand } } : undefined}
          onChange={setDraft}
          disabled={false}
        />
      ) : null}
      {step === 'go' ? (
        <Summary
          rows={[
            ...assumptions(applyJob(draft, job, photoTools, modes), {
              styleName,
              job,
              looks: looks ? { band } : undefined,
            }),
            ...(surfaces ? surfaceRows(draft, !looks) : []),
          ]}
        />
      ) : null}
    </Frame>
  );
}
