import { render, screen } from '@testing-library/react-native';
import type { WorkspaceSettings } from '@tatva/contracts';
import type * as ReactModule from 'react';
import type * as RN from 'react-native';
import RedesignRoute from '@/app/ai/redesign/[id]';
import RoomPhotoRoute from '@/app/ai/room-photo';
import { DesignerHomeCard } from '@/components/ai-workspace/DesignerHomeCard';
import {
  DESIGNER_COPY,
  DESIGNER_SENTENCE_MAX,
  DESIGNER_STEPS,
  DesignerDraft,
  applyJob,
  assumptions,
  canLeave,
  canSkip,
  designerOn,
  draftAt,
  draftLive,
  jobOf,
  nextStep,
  previousStep,
  stepNumber,
  withSentence,
} from '@/components/ai-workspace/designer-model';
import type * as FeaturesModule from './features';
import { startChoices } from './start-choices';

// AI-01 (TATVA-MVP-EXPERIENCE): "Redesign my room", five steps reachable with only a photo, the
// summary saying what was assumed, the phone draft for "Resume your redesign", and the old doors
// opening the new flow only while its switch is on.

const mockReplace = jest.fn<void, unknown[]>();
const mockPush = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => ({
  router: {
    push: (...a: unknown[]) => mockPush(...a),
    replace: (...a: unknown[]) => mockReplace(...a),
    back: jest.fn(),
    canGoBack: () => true,
  },
  Redirect: ({ href }: { href: string }) => {
    mockReplace(href);
    return null;
  },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (cb: () => void) => {
    const React = jest.requireActual<typeof ReactModule>('react');
    React.useEffect(cb, [cb]);
  },
}));

let mockParams: Record<string, string | undefined> = {};
let mockFlags: Record<string, { state: 'on' | 'off' }> = {};
jest.mock('./features', () => {
  const actual = jest.requireActual<typeof FeaturesModule>('./features');
  return { ...actual, useFeatures: () => mockFlags, useFeaturesLoaded: () => true };
});

// The old screens are not under test here: a marker each, so a redirect is told apart from them.
function mockMarker(text: string) {
  return function Marker() {
    const { Text } = jest.requireActual<typeof RN>('react-native');
    const React = jest.requireActual<typeof ReactModule>('react');
    return React.createElement(Text, null, text);
  };
}
jest.mock('@/components/ai/RoomPhoto', () => ({ RoomPhoto: mockMarker('old-room-photo') }));
jest.mock('@/components/ai/RoomRedesign', () => ({ RoomRedesign: mockMarker('old-redesign') }));
jest.mock('@/components/ai-workspace/WorkspaceHandOff', () => ({
  RedesignHandOff: ({ fallback }: { fallback: unknown }) => fallback,
}));

let mockDraft: unknown = null;
jest.mock('@/components/ai-workspace/DesignerFlow', () => ({
  readDesignerDraft: () => Promise.resolve(mockDraft),
}));

const on = (...ids: string[]) =>
  Object.fromEntries(ids.map((id) => [id, { state: 'on' as const }]));
const ALL_ON = on('ai', 'ai_workspace', 'mvx_ai_designer_entry');
const PROJECT = '00000000-0000-4000-8000-0000000000aa';

beforeEach(() => {
  mockReplace.mockClear();
  mockPush.mockClear();
  mockParams = {};
  mockFlags = {};
  mockDraft = null;
});

describe('AI-01 steps', () => {
  it('has five steps, numbered 1 to 5, in the order photo, room, job, look, go', () => {
    expect(DESIGNER_STEPS).toEqual(['photo', 'room', 'job', 'look', 'go']);
    expect(DESIGNER_STEPS.map(stepNumber)).toEqual([1, 2, 3, 4, 5]);
    expect(DESIGNER_COPY.stepOf(2)).toBe('Step 2 of 5');
  });

  it('reaches Go with only a photo: four Next presses, every later step has a default', () => {
    expect(canLeave('photo', false)).toBe(false);
    expect(canLeave('photo', true)).toBe(true);
    let step = nextStep('photo');
    let presses = 0;
    while (step !== 'go') {
      expect(canLeave(step, true)).toBe(true);
      step = nextStep(step);
      presses += 1;
    }
    expect(presses + 1).toBeLessThanOrEqual(4); // AC-2: at most 4 taps after the photo
  });

  it('offers Skip on room, job and look only; Back from the room step is the photo', () => {
    expect(DESIGNER_STEPS.filter(canSkip)).toEqual(['room', 'job', 'look']);
    expect(previousStep('room')).toBe('photo');
    expect(previousStep('photo')).toBeNull();
  });
});

describe('AI-01 defaults and the summary', () => {
  it('says what was assumed when nothing was chosen (FR-3)', () => {
    const rows = assumptions({}, { styleName: null, job: 'redesign' });
    expect(rows).toEqual([
      { label: 'Room', value: 'Tatva AI reads it from the photo' },
      { label: 'Job', value: 'Redesign what is there' },
      { label: 'Style', value: 'Auto, chosen by Tatva AI' },
      { label: 'Keep', value: 'Walls, windows and doors' },
    ]);
  });

  it('names the chosen room, job, style and the person’s words', () => {
    const s: WorkspaceSettings = { room_type: 'living', prompt: 'warm and calm, space for kids' };
    const rows = assumptions(s, { styleName: 'Japandi', job: 'furnish' });
    expect(rows.map((r) => r.value)).toEqual([
      'Living room',
      'Furnish an empty room',
      'Japandi',
      'Walls, windows and doors',
      'warm and calm, space for kids',
    ]);
  });

  it('a job is existing settings only and always keeps Strict', () => {
    const furnish = applyJob({ preservation: 'flexible' }, 'furnish', true);
    expect(furnish).toEqual({
      preservation: 'strict',
      furnishing: 'moderate',
      room_state: 'finished_empty',
    });
    expect(jobOf(furnish)).toBe('furnish');
    const redesign = applyJob(furnish, 'redesign', true);
    expect(redesign.room_state).toBe('furnished');
    expect(jobOf(redesign)).toBe('redesign');
    // The photo tools off: the API drops room_state, so it is never sent.
    expect(applyJob({}, 'furnish', false)).toEqual({
      preservation: 'strict',
      furnishing: 'moderate',
    });
    expect(applyJob({ furnishing: 'full' }, 'furnish', false).furnishing).toBe('full');
  });

  it('keeps the one sentence to 200 characters and drops an empty one', () => {
    expect(withSentence({}, 'x'.repeat(250)).prompt).toHaveLength(DESIGNER_SENTENCE_MAX);
    expect(withSentence({ prompt: 'old' }, '   ')).toEqual({});
  });
});

describe('AI-01 draft (FR-8)', () => {
  it('keeps nothing before the photo, then the design and the step', () => {
    expect(draftAt(null, 'room', 'redesign')).toBeNull();
    expect(draftAt(PROJECT, 'photo', 'redesign')).toBeNull();
    const d = draftAt(PROJECT, 'look', 'furnish');
    expect(DesignerDraft.parse(d)).toEqual({ project_id: PROJECT, step: 'look', job: 'furnish' });
  });

  it('is offered for 24 hours only', () => {
    const now = Date.parse('2026-12-19T12:00:00Z');
    expect(draftLive('2026-12-19T00:00:00Z', now)).toBe(true);
    expect(draftLive('2026-12-18T11:59:00Z', now)).toBe(false);
    expect(draftLive('not a date', now)).toBe(false);
  });
});

describe('AI-01 doors', () => {
  it('the Create sheet Redesign choice opens the guided flow only while it is on', () => {
    const route = (f: Record<string, { state: 'on' | 'off' }>) =>
      startChoices(f as never).find((c) => c.id === 'redesign')?.route;
    expect(route({ ...ALL_ON, ...on('room_upload') })).toBe('/ai/designer');
    expect(route(on('ai', 'ai_workspace', 'room_upload'))).toBe('/ai');
  });

  it('needs Tatva AI, the room designer and this switch all on', () => {
    expect(designerOn(ALL_ON)).toBe(true);
    expect(designerOn(on('ai', 'ai_workspace'))).toBe(false);
    expect(designerOn(on('ai', 'mvx_ai_designer_entry'))).toBe(false);
  });

  it('the old redesign photo door opens the new flow while on, and is unchanged while off (FR-6)', () => {
    mockFlags = ALL_ON;
    mockParams = { intent: 'redesign' };
    render(<RoomPhotoRoute />);
    expect(mockReplace).toHaveBeenCalledWith('/ai/designer');
    mockReplace.mockClear();
    mockFlags = on('ai', 'ai_workspace');
    render(<RoomPhotoRoute />);
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByText('old-room-photo')).toBeTruthy();
  });

  it('the plain room photo door (reading and brief) stays the old screen', () => {
    mockFlags = ALL_ON;
    render(<RoomPhotoRoute />);
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByText('old-room-photo')).toBeTruthy();
  });

  it('a new redesign opens the flow; a finished run deep link still opens that run', () => {
    mockFlags = ALL_ON;
    mockParams = { id: 'new' };
    render(<RedesignRoute />);
    expect(mockReplace).toHaveBeenCalledWith('/ai/designer');
    mockReplace.mockClear();
    mockParams = { id: PROJECT };
    render(<RedesignRoute />);
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByText('old-redesign')).toBeTruthy();
  });

  it('Home shows "Redesign my room", and "Resume your redesign" while a draft is kept', async () => {
    render(<DesignerHomeCard />);
    expect(screen.getByText(DESIGNER_COPY.entryTitle)).toBeTruthy();
    expect(screen.queryByTestId('designer-resume')).toBeNull();
    mockDraft = { project_id: PROJECT, step: 'look', job: 'redesign' };
    render(<DesignerHomeCard />);
    expect(await screen.findByTestId('designer-resume')).toBeTruthy();
    expect(screen.getByText(DESIGNER_COPY.resumeBody(4))).toBeTruthy();
  });

  it('under the photo lead only a kept draft shows', async () => {
    mockDraft = null;
    const view = render(<DesignerHomeCard resumeOnly />);
    expect(screen.queryByTestId('designer-home')).toBeNull();
    view.unmount();
    mockDraft = { project_id: PROJECT, step: 'look', job: 'redesign' };
    render(<DesignerHomeCard resumeOnly />);
    expect(await screen.findByTestId('designer-resume')).toBeTruthy();
    expect(screen.queryByTestId('designer-entry')).toBeNull();
  });
});
