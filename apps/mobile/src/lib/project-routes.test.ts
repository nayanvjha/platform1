import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  alertPages,
  jobHref,
  portfolioWorkHref,
  projectActivityHref,
  projectHref,
  projectItemHref,
  roomDesignHref,
  startJobHref,
} from './project-routes';

const SRC = join(__dirname, '..');

describe('the pages an alert opens (UX-07)', () => {
  const J = '00000000-0000-4000-8000-0000000000b1';
  it('puts the Job under one of its screens, and tells the Job where it came from', () => {
    expect(alertPages(`/record/${J}/milestones/m1`)).toEqual([
      `/record/${J}?from=alert`,
      `/record/${J}/milestones/m1`,
    ]);
    expect(alertPages(`/record/${J}`)).toEqual([`/record/${J}?from=alert`]);
    expect(alertPages(`/record/${J}?tab=files`)).toEqual([`/record/${J}?tab=files&from=alert`]);
  });
  it('leaves every other page alone', () => {
    for (const p of ['/messages/c1', '/record/new/c1', `/home-projects/${J}`, '/notifications'])
      expect(alertPages(p)).toEqual([p]);
  });
});

/** Server paths that look like links. Each is a request, never a screen. */
const SERVER_PATH =
  /request|\bbase = |\bpath\(|\bpath = |\/assets\/.*\/(link|image)(\?of=source)?`/;

function handBuilt(source: string): string[] {
  const lines = source.split('\n');
  return lines.filter((line, i) => {
    if (/^\s*(\*|\/\/|\/\*)/.test(line)) return false;
    const link =
      /[`'"]\/record\/(\$\{|\[id\]|new\/)/.test(line) ||
      /[`'"]\/home-projects\/(\$\{|\[id\]|activity\/|item\/)/.test(line);
    return link && !SERVER_PATH.test(line) && !/request\($|\.request\($/.test(lines[i - 1] ?? '');
  });
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return sources(p);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
  });
}

describe('project links (UX-07)', () => {
  it('builds each link', () => {
    expect(projectHref('p1')).toBe('/home-projects/p1');
    expect(projectHref('p1', { view: 'files' })).toBe('/home-projects/p1?view=files');
    expect(projectActivityHref('p1', { name: 'My home' })).toBe(
      '/home-projects/activity/p1?name=My%20home',
    );
    expect(projectActivityHref('p1', { name: undefined })).toBe('/home-projects/activity/p1');
    expect(projectItemHref('a1', 'p1')).toBe('/home-projects/item/a1?project=p1');
    expect(jobHref('j1')).toBe('/record/j1');
    expect(jobHref('j1', ['milestones', 'm1'], { act: 'confirm' })).toBe(
      '/record/j1/milestones/m1?act=confirm',
    );
    expect(jobHref('j1', ['estimate', 2])).toBe('/record/j1/estimate/2');
    expect(startJobHref('c1')).toBe('/record/new/c1');
    expect(roomDesignHref('d1')).toBe('/design/d1');
    expect(portfolioWorkHref('w1', { image: 'i1' })).toBe('/portfolio-projects/w1?image=i1');
  });

  it('cannot be steered to another screen by an odd id', () => {
    expect(jobHref('../account')).toBe('/record/..%2Faccount');
    expect(projectHref('a?view=files')).toBe('/home-projects/a%3Fview%3Dfiles');
  });

  it('finds a link built by hand', () => {
    expect(handBuilt('router.push(`/record/${id}` as Href)')).toHaveLength(1);
    expect(handBuilt("pathname: '/home-projects/[id]',")).toHaveLength(1);
    expect(handBuilt('api.request(`/home-projects/${id}/people`, {')).toHaveLength(0);
  });

  it('no screen builds a Project or Job link by hand', () => {
    const found = sources(SRC)
      .filter((p) => !p.endsWith('project-routes.ts') && !p.endsWith('kept-reads.ts'))
      .flatMap((p) =>
        handBuilt(readFileSync(p, 'utf8')).map((l) => `${relative(SRC, p)}: ${l.trim()}`),
      );
    expect(found).toEqual([]);
  });
});
