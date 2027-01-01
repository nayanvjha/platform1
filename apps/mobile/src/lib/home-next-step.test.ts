import type { HomeNextStep } from '@tatva/contracts';
import { nextStepHref } from './home-next-step';

jest.mock('./api', () => ({
  api: {},
  ApiError: class extends Error {},
  NetworkError: class extends Error {},
}));

const HP = '11111111-1111-4111-8111-111111111111';
const step = (id: HomeNextStep['id'], route: string): HomeNextStep =>
  ({ id, title: 't', line: 'l', action: { label: 'Go', route } }) as HomeNextStep;

describe('where a next step opens', () => {
  it('Find professionals keeps the project, so the search starts in its city (INT-01)', () => {
    expect(
      nextStepHref(step('find_professionals', `/community?segment=professionals&project=${HP}`)),
    ).toBe(`/discover/results?project=${HP}`);
  });

  it('with no project it opens Community, and other steps keep their own address', () => {
    const plain = '/community?segment=professionals';
    expect(nextStepHref(step('find_professionals', plain))).toBe(plain);
    expect(nextStepHref(step('create_concept', `/ai?project=${HP}`))).toBe(`/ai?project=${HP}`);
  });
});
