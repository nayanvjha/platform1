import { fireEvent, render, screen } from '@testing-library/react-native';
import { JOB_COPY } from '@tatva/contracts';
import { Switch } from 'react-native';
import { JobCards } from '@/components/ai-workspace/JobCards';
import {
  DESIGNER_COPY,
  applyJob,
  furnishLevelOf,
  jobOf,
  jobSuggestion,
  twoStepJob,
  type DesignerJob,
} from '@/components/ai-workspace/designer-model';

// AI-04 part 1 (TATVA-MVP-EXPERIENCE, `mvx_ai_modes`): the job step as cards, the reading's
// suggestion and the furnished-room warning, Furnish defaults, and "More ways" as existing settings.

const reading = (furniture: number, status = 'done') => ({
  status,
  v3: { furniture: Array.from({ length: furniture }, () => ({})) },
});

describe('AI-04 jobs as existing settings', () => {
  it('Furnish with the modes on adds some plants and styled accessories, never over a choice', () => {
    expect(applyJob({}, 'furnish', true, true)).toEqual({
      preservation: 'strict',
      furnishing: 'moderate',
      plants: 'some',
      accessories: 'styled',
      room_state: 'finished_empty',
      job: 'furnish',
    });
    expect(applyJob({ plants: 'lush', accessories: 'none' }, 'furnish', true, true)).toMatchObject({
      plants: 'lush',
      accessories: 'none',
    });
  });

  it('the three extras map to the existing flows and tool, and back', () => {
    const renovate = applyJob({}, 'renovate', true, true);
    expect(renovate).toMatchObject({ photo_flow: 'room_renovation', room_state: 'bare_shell' });
    const renew = applyJob({}, 'renew', true, true);
    expect(renew).toMatchObject({ photo_flow: 'old_home_renewal', room_state: 'old' });
    const soft = applyJob({}, 'soft', true, true);
    expect(soft).toMatchObject({ photo_tool: 'soft_furnishing', room_state: 'furnished' });
    expect([renovate, renew, soft].map((x) => jobOf(x))).toEqual(['renovate', 'renew', 'soft']);
  });

  it('changing job clears the previous flow and tool; Strict is always kept', () => {
    const back = applyJob(applyJob({}, 'renovate', true, true), 'redesign', true, true);
    expect(back.photo_flow).toBeUndefined();
    expect(back.photo_tool).toBeUndefined();
    expect(back).toMatchObject({ preservation: 'strict', room_state: 'furnished' });
  });

  it('with the photo tools off the extras send no photo tools keys', () => {
    expect(applyJob({}, 'renovate', false, true)).toEqual({ preservation: 'strict' });
    expect(twoStepJob('renovate', false)).toBe(false);
    expect(twoStepJob('renovate', true)).toBe(true);
    expect(twoStepJob('soft', true)).toBe(false);
  });

  it('shows moderate until a furnishing level is chosen', () => {
    expect(furnishLevelOf({})).toBe('moderate');
    expect(furnishLevelOf({ furnishing: 'auto' })).toBe('moderate');
    expect(furnishLevelOf({ furnishing: 'full' })).toBe('full');
  });

  it('suggests Furnish when the reading saw no furniture, Redesign when it saw some', () => {
    expect(jobSuggestion(null)).toBeNull();
    expect(jobSuggestion(reading(0, 'running'))).toBeNull();
    expect(jobSuggestion(reading(0))).toBe('furnish');
    expect(jobSuggestion(reading(3))).toBe('redesign');
  });
});

describe('AI-04 JobCards', () => {
  function Host(props: {
    job: DesignerJob;
    more?: boolean;
    suggestion?: 'furnish' | 'redesign' | null;
    onJob?: (j: DesignerJob) => void;
  }) {
    return (
      <JobCards
        job={props.job}
        onJob={props.onJob ?? (() => undefined)}
        more={props.more ?? false}
        suggestion={props.suggestion ?? null}
        furnishing="moderate"
        onFurnishing={() => undefined}
      />
    );
  }

  it('shows two radio cards, the selected one marked, and no extras without the photo tools', () => {
    render(<Host job="redesign" />);
    expect(screen.getByTestId('designer-job-redesign').props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(screen.getByTestId('designer-job-furnish')).toBeTruthy();
    expect(screen.queryByTestId('designer-more-ways')).toBeNull();
    expect(screen.queryByTestId('designer-job-renovate')).toBeNull();
  });

  it('"Keep my furniture" is Tatva\'s own switch, in its own colours, never the bare one', () => {
    const set = jest.fn();
    render(
      <JobCards
        job="redesign"
        onJob={() => undefined}
        more={false}
        suggestion={null}
        furnishing="moderate"
        onFurnishing={() => undefined}
        keep={{ on: true, set }}
      />,
    );
    expect(screen.UNSAFE_queryAllByType(Switch)).toHaveLength(0);
    const keep = screen.getByRole('switch', { name: JOB_COPY.keepFurniture });
    expect(keep.props.accessibilityState).toMatchObject({ checked: true });
    fireEvent.press(keep);
    expect(set).toHaveBeenCalledWith(false);
  });

  it('"More ways" opens the three extras while the photo tools are on', () => {
    render(<Host job="redesign" more />);
    fireEvent.press(screen.getByTestId('designer-more-ways'));
    expect(screen.getByText(DESIGNER_COPY.jobs.renovate.name)).toBeTruthy();
    expect(screen.getByText(DESIGNER_COPY.jobs.renew.name)).toBeTruthy();
    expect(screen.getByText(DESIGNER_COPY.jobs.soft.name)).toBeTruthy();
  });

  it('asks about an empty room and answers with the chosen job', () => {
    const onJob = jest.fn();
    render(<Host job="redesign" suggestion="furnish" onJob={onJob} />);
    expect(screen.getByText(DESIGNER_COPY.emptyQuestion)).toBeTruthy();
    fireEvent.press(screen.getByTestId('designer-empty-yes'));
    expect(onJob).toHaveBeenCalledWith('furnish');
    expect(screen.queryByText(DESIGNER_COPY.emptyQuestion)).toBeNull();
  });

  it('warns when Furnish is chosen for a furnished room, with one tap to Redesign (FR-6)', () => {
    const onJob = jest.fn();
    render(<Host job="furnish" suggestion="redesign" onJob={onJob} />);
    expect(screen.getByText(DESIGNER_COPY.furnishedWarning)).toBeTruthy();
    expect(screen.getByTestId('designer-furnishing')).toBeTruthy();
    fireEvent.press(screen.getByTestId('designer-switch-redesign'));
    expect(onJob).toHaveBeenCalledWith('redesign');
  });
});

describe('AI-04 keep my furniture and captions', () => {
  it('keeps the furniture unless switched off', () => {
    expect(applyJob({}, 'redesign', true, true).keep_furniture).toBe(true);
    expect(applyJob({ keep_furniture: false }, 'redesign', true, true).keep_furniture).toBe(false);
  });
});
