import {
  JOURNEY_STAGE_LABEL,
  JOURNEY_STATE_WORD,
  type HomeNextStep,
  type JourneyStageKey,
  type JourneyStageState,
} from '@tatva/contracts';
import { orServer, t } from './t';

/** The one next step in the phone's language; the server sends it in English. */
export const stepTitle = (s: Pick<HomeNextStep, 'id' | 'title'>) =>
  orServer(s.title, () => t(`home.step.${s.id}.title`));
export const stepWords = (s: HomeNextStep) => ({
  title: stepTitle(s),
  line: orServer(s.line, () => t(`home.step.${s.id}.line`)),
  go: orServer(s.action.label, () => t(`home.step.${s.id}.go`)),
});

export const stageName = (key: JourneyStageKey) =>
  orServer(JOURNEY_STAGE_LABEL[key], () => t(`journey.steps.${key}`));
export const stateWord = (state: JourneyStageState) =>
  orServer(JOURNEY_STATE_WORD[state], () => t(`journey.steps.state.${state}`));

/** What the server counted ("2 of 6 milestones confirmed"), by how the line ends. */
const COUNT = [
  [/^(\d+) saved ideas?$/, 'idea'],
  [/^(\d+) boards?$/, 'board'],
  [/^(\d+)% complete$/, 'complete'],
  [/^(\d+) concepts?$/, 'concept'],
  [/^(\d+) chosen$/, 'chosen'],
  [/^(\d+) plans?$/, 'plan'],
  [/^(\d+) rooms? with no size yet$/, 'unsized'],
  [/^(\d+) shortlisted$/, 'shortlisted'],
  [/^(\d+) enquir(?:y|ies)$/, 'enquiry'],
  [/^(\d+) jobs?$/, 'job'],
  [/^(\d+) received$/, 'received'],
  [/^(\d+) accepted$/, 'accepted'],
] as const;

/** A count in the phone's language; a line this phone does not know stays as the server sent it. */
export const countWords = (line: string): string =>
  orServer(line, () => {
    const done = /^(\d+) of (\d+) milestones? confirmed$/.exec(line);
    if (done) return t('journey.steps.count.confirmed', { n: done[1]!, of: done[2]! });
    for (const [shape, id] of COUNT) {
      const n = shape.exec(line)?.[1];
      if (n) return t(`journey.steps.count.${id}`, { n });
    }
    return line;
  });

/** The one record line the server words itself; names, amounts and anything typed stay as they are. */
export const factWords = (text: string): string =>
  orServer(text, () => {
    const n = /^Quote version (\d+) accepted$/.exec(text)?.[1];
    return n ? t('journey.quote_accepted', { n }) : text;
  });
