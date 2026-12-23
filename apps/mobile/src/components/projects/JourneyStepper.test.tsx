import { fireEvent, screen, within } from '@testing-library/react-native';
import {
  JOURNEY_STAGE_KEYS,
  PANEL_SECTION_KEYS,
  type BrainPanel,
  type JourneyStage,
  type PanelFact,
} from '@tatva/contracts';
import { Text } from 'react-native';
import { refHref } from '@/lib/quotes';
import { wrap } from '../project-record/testing';
import { BrainPanelView } from './BrainPanelView';
import { JourneyStepper } from './JourneyStepper';

/** INT-07 on the phone. Every name and figure is a TEST FIXTURE. */
const ID = '00000000-0000-4000-8000-0000000000a1';
const stages: JourneyStage[] = JOURNEY_STAGE_KEYS.map((key, i) => ({
  key,
  state: i === 0 ? 'done' : i === 1 ? 'current' : i === 2 ? 'skipped' : 'todo',
  counts: i === 0 ? ['5 saved ideas'] : [],
  link: i === 0 ? { kind: 'ideas', id: null } : null,
}));

describe('journey stepper (INT-07 FR-3)', () => {
  const draw = (canSkip: boolean) => {
    const onOpen = jest.fn();
    const onMark = jest.fn();
    wrap(
      <JourneyStepper
        stages={stages}
        canSkip={canSkip}
        busy={false}
        next={<Text>One action</Text>}
        onOpen={onOpen}
        onMark={onMark}
      />,
    );
    return { onOpen, onMark };
  };

  it('says each step, its place and its state in words', () => {
    const { onOpen, onMark } = draw(true);
    expect(screen.getByLabelText('Step 2 of 7, Brief, current')).toBeTruthy();
    expect(screen.getByLabelText('Step 3 of 7, Concept, not needed')).toBeTruthy();
    expect(screen.getByText('One action')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Step 1 of 7, Ideas, done, 5 saved ideas'));
    expect(onOpen).toHaveBeenCalledWith({ kind: 'ideas', id: null });
    fireEvent.press(screen.getByLabelText('Mark Brief as not needed'));
    fireEvent.press(screen.getByLabelText('Mark Concept as needed'));
    expect(
      (onMark.mock.calls as [JourneyStage, boolean][]).map(([s, needed]) => [s.key, needed]),
    ).toEqual([
      ['brief', false],
      ['concept', true],
    ]);
  });

  it('gives a viewer nothing to change', () => {
    draw(false);
    expect(screen.queryByTestId('stage-mark-brief')).toBeNull();
    expect(screen.queryByTestId('stage-mark-concept')).toBeNull();
  });
});

const fact = (n: number, over: Partial<PanelFact> = {}): PanelFact => ({
  key: `f${n}`,
  text: `Fact ${n}`,
  detail: null,
  evidence: 'project_provided',
  source: { label: 'From your brief', ref: { kind: 'brief', id: null } },
  ...over,
});
const panel: BrainPanel = {
  project_id: ID,
  project_name: 'Our flat',
  generated_at: '2026-12-23T04:35:00.000Z',
  audience: 'member',
  conflicts: [
    {
      key: 'budget:j:1',
      title: 'A quote is above your budget',
      a: fact(90, { text: 'Your budget: up to 5 lakh' }),
      b: fact(91, { text: 'The quote: Rs 7,00,000' }),
      job_id: ID,
    },
  ],
  can_resolve: true,
  sections: PANEL_SECTION_KEYS.map((key) => ({
    key,
    items:
      key === 'facts'
        ? [1, 2, 3, 4, 5, 6].map((n) => fact(n))
        : key === 'selections'
          ? [
              fact(20, {
                evidence: 'generated',
                source: { label: 'From your concepts', ref: null },
              }),
            ]
          : [],
  })),
  remembered: { count: 2 },
};

describe('Brain panel (INT-07 FR-4, FR-5)', () => {
  const draw = (over: Partial<BrainPanel> = {}, offline = false) => {
    const fns = { onOpen: jest.fn(), onResolve: jest.fn(), onAsk: jest.fn() };
    wrap(
      <BrainPanelView
        panel={{ ...panel, ...over }}
        busy={false}
        offline={offline}
        error={null}
        {...fns}
      />,
    );
    return fns;
  };

  it('shows a source and evidence on every fact, five at first', () => {
    const { onOpen } = draw();
    const facts = within(screen.getByTestId('panel-facts'));
    expect(facts.getAllByText('Project provided')).toHaveLength(5);
    fireEvent.press(facts.getByLabelText('Show all 6: Facts'));
    expect(facts.getAllByText('Project provided')).toHaveLength(6);
    fireEvent.press(facts.getByLabelText('From your brief. Open the record for: Fact 1'));
    expect(onOpen).toHaveBeenCalledWith({ kind: 'brief', id: null });
    // A record the reader cannot open is plain words.
    const selected = within(screen.getByTestId('panel-selections'));
    expect(selected.getByText('From your concepts')).toBeTruthy();
    expect(selected.queryByRole('button')).toBeNull();
    expect(selected.getByText('Generated')).toBeTruthy();
    expect(screen.getByText('Tatva remembers 2 things you approved')).toBeTruthy();
  });

  it('leaves a conflict to the person', () => {
    const { onResolve, onAsk } = draw();
    expect(screen.getByText('Needs your decision')).toBeTruthy();
    fireEvent.press(screen.getByText('Keep the quote'));
    expect(onResolve).toHaveBeenCalledWith('budget:j:1', 'b');
    fireEvent.press(screen.getByText('Ask my professional'));
    expect(onAsk).toHaveBeenCalledWith(ID);
  });

  it('cannot decide offline, and says why', () => {
    const { onResolve } = draw({}, true);
    fireEvent.press(screen.getByTestId('keep-b'));
    expect(onResolve).not.toHaveBeenCalled();
    expect(screen.getByText("You're offline. Connect to decide this.")).toBeTruthy();
  });
});

it('opens each record on its own screen', () => {
  expect(refHref({ kind: 'quote', id: ID }, 'p')).toBe(`/record/${ID}`);
  expect(refHref({ kind: 'plan', id: ID }, 'p')).toBe(`/plans/${ID}`);
  expect(refHref({ kind: 'ideas', id: null }, 'p')).toBe('/home-projects/p?view=files');
  expect(refHref({ kind: 'brief', id: null }, 'p')).toBeNull();
});
