import type { SpineProject } from '@tatva/contracts';
import { redirectSystemPath } from '@/app/+native-intent';
import { forgetKnownProjects, noteOwnProjects } from './known-projects';

let mockOn = true;
jest.mock('./features', () => ({
  currentFeatures: () => ({}),
  featureOn: () => mockOn,
}));
jest.mock('./offline-cache', () => ({ cacheScope: () => 'u-1' }));

const ID = '461d3441-9910-4ccd-bf28-0c64fccbf935';
const go = (path: string) => redirectSystemPath({ path, initial: false });

describe('a link from outside the app (UX-07 AC-6)', () => {
  beforeEach(() => {
    mockOn = true;
    noteOwnProjects([{ id: ID, invite_id: null } as SpineProject]);
  });
  afterEach(forgetKnownProjects);

  it.each([
    `tatva://projects/${ID}`,
    `https://app.tatvaenvironment.com/projects/${ID}`,
    `/projects/${ID}`,
    `projects/${ID}/`,
  ])('opens a project this phone knows at its own address: %s', (path) => {
    expect(go(path)).toBe(`/home-projects/${ID}`);
  });

  it.each([
    'tatva://projects/00000000-0000-4000-8000-000000000001',
    `tatva://projects/${ID}?image=2`,
    `tatva://projects/${ID}/edit`,
    `tatva://boards/projects/${ID}`,
    `tatva://home-projects/${ID}`,
    `exp+tatva://expo-development-client/?url=http%3A%2F%2Flocalhost`,
    '',
  ])('leaves every other link as it came: %s', (path) => {
    expect(go(path)).toBe(path);
  });

  it('leaves it to the link page while the switch is off, or nothing was read yet', () => {
    mockOn = false;
    expect(go(`tatva://projects/${ID}`)).toBe(`tatva://projects/${ID}`);
    mockOn = true;
    forgetKnownProjects();
    expect(go(`tatva://projects/${ID}`)).toBe(`tatva://projects/${ID}`);
  });
});
