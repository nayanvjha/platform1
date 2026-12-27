import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT_WORDS } from '@tatva/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { JOB_OVERSIGHT_HREF, navFor } from '@/components/admin/nav';
import {
  JOB_LIST_COPY,
  PROJECT_LIST_COPY,
  ProjectListView,
} from '@/app/console/(app)/projects/ProjectListView';
import { ESTIMATE_COPY } from '@/lib/job-estimate';
import { JobBreadcrumb } from './JobDecisions';

const labelOf = (on: boolean) =>
  navFor('ops', { projectWords: on })
    .flatMap((g) => g.items)
    .find((i) => i.href === JOB_OVERSIGHT_HREF)?.label;

const row = {
  id: '00000000-0000-4000-8000-000000000001',
  title: 'Kitchen',
  status: 'active' as const,
  area: null,
  created_at: '2026-11-06T05:00:00.000Z',
  updated_at: '2026-11-06T05:00:00.000Z',
};

const list = (jobWords: boolean, rows: (typeof row)[] = []) =>
  renderToStaticMarkup(
    <ProjectListView
      rows={rows}
      areas={[]}
      filters={{}}
      reason={null}
      hasMore={false}
      loading={false}
      loadingMore={false}
      moreFailed={false}
      onFilters={() => undefined}
      onMore={() => undefined}
      jobWords={jobWords}
    />,
  );

describe('UX-07 part C: web and console words', () => {
  it('FR-5: the console job list is called Jobs only while mvx_project_words is on', () => {
    expect(labelOf(false)).toBe('Projects');
    expect(labelOf(true)).toBe('Jobs');
    // The staff route and the other items keep their words.
    const items = navFor('ops', { projectWords: true }).flatMap((g) => g.items);
    expect(items.find((i) => i.href === '/projects/home-links')?.label).toBe(
      'Jobs without a project',
    );
  });

  it('FR-5: the list title and empty line follow the switch', () => {
    const off = list(false);
    expect(off).toContain(`>${PROJECT_LIST_COPY.title}</h1>`);
    expect(off).toContain(PROJECT_LIST_COPY.empty);
    const on = list(true);
    expect(on).toContain(`>${JOB_LIST_COPY.title}</h1>`);
    expect(on).toContain(JOB_LIST_COPY.empty);
    expect(on).not.toContain(PROJECT_LIST_COPY.empty);
    const words = (on: boolean) => list(on, [row]).replace(/<[^>]+>/g, ' ');
    expect(words(true)).toContain('Jobs (1)');
    expect(words(true)).not.toMatch(/project/i);
    expect(words(false)).toContain('Projects (1)');
  });

  it('FR-6: a Job names where it sits in a breadcrumb landmark', () => {
    const html = renderToStaticMarkup(
      <JobBreadcrumb projectHref="/projects/p1" professionalName="Asha Interiors" />,
    );
    expect(html).toMatch(/^<nav aria-label="Breadcrumb">/);
    expect(html).toContain(`href="/projects">${PROJECT_WORDS.project.en.plural}</a>`);
    expect(html).toContain(`href="/projects/p1">${PROJECT_WORDS.project.en.singular}</a>`);
    expect(html).toContain('aria-current="page">Job with Asha Interiors</li>');
    const named = renderToStaticMarkup(
      <JobBreadcrumb
        projectHref="/projects/p1"
        projectName="Rao residence"
        professionalName="Asha Interiors"
      />,
    );
    expect(named).toContain('href="/projects/p1">Rao residence</a>');
  });

  it('the help texts carry the founder-confirmed meanings (22 Dec 2026)', () => {
    expect(PROJECT_WORDS.project.en.help).toMatch(/architecture or interior project/);
    expect(PROJECT_WORDS.job.en.help).toMatch(/assigned to a professional/);
    expect(PROJECT_WORDS.room_design.en.help).toMatch(/Tatva AI redesign/);
    expect(PROJECT_WORDS.portfolio_work.en.help).toMatch(/completed work/);
  });
});

describe('UX-07: the refused acceptance line', () => {
  it('says jobs only while the words are on', () => {
    expect(ESTIMATE_COPY.notVerified('Ankit')).toContain("isn't taking new projects right now");
    expect(ESTIMATE_COPY.notVerified('Ankit', true)).toContain("isn't taking new jobs right now");
  });
});

/** Every screen a Job is shown or worked on in, on the member web. */
const JOB_SCREENS = [
  ...[
    'JobDecisions',
    'JobEstimate',
    'JobHub',
    'ProQuotes',
    'PublicQuote',
    'QuoteBuilder',
    'QuoteCompare',
    'QuoteSetup',
    'QuoteView',
  ].map((n) => `components/member/${n}.tsx`),
  'app/site/(member)/projects/[id]/jobs/[jobId]/page.tsx',
  'app/site/(member)/pro/quotes/page.tsx',
  'app/site/(member)/pro/quotes/[jobId]/page.tsx',
];

/** The word sets those screens read. */
const JOB_WORDS = [
  'lib/job-decisions.ts',
  '../../../packages/contracts/src/quote-words.ts',
  '../../../packages/contracts/src/quote-draft.ts',
];

/** The words written in a screen's source: text, labels and template parts (not import paths). */
function written(file: string): string[] {
  const path = join(__dirname, '../..', file);
  const source = ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const out: string[] = [];
  const walk = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateLiteralToken(node)) {
      const text = node.text.replace(/\s+/g, ' ').trim();
      if (/[A-Za-z] [A-Za-z]|^[A-Z]/.test(text)) out.push(text);
    }
    ts.forEachChild(node, walk);
  };
  walk(source);
  return out;
}

it('UX-07 AC-1: no web job screen calls a Job a project', () => {
  const all = [...JOB_SCREENS, ...JOB_WORDS].flatMap(written);
  expect(all.length).toBeGreaterThanOrEqual(40);
  // Read and judged one by one (24 Dec 2026): each names the home Project the job sits in, or a
  // kind of work on the rate card. None is another name for the Job. A new one fails here.
  const allowed = new Set([
    'A second quote for this project is needed before you can compare.',
    'Add a project type',
    'Back to the project',
    'Choose a project',
    'Choose two or three quotes for this project.',
    'Create the project',
    "Everyone on the project will see this job and its professional's name.",
    'Everyone on this project can read it. Leave out phone numbers.',
    'Loading your projects',
    'Nothing here yet. Add your brief, and what this project knows shows here.',
    'Project Brain',
    'Project name',
    'Project type',
    'Put the job on this project',
    'Putting the job on the project',
    'Start a project for this job',
    'The Project Brain could not be loaded. Try again.',
    'The job cannot be moved to another project later.',
    'The job could not be put on the project. Try again.',
    'The project could not be created. Try again.',
    'The visit note and family stay on the project, so the job needs one.',
    'This shares nothing from the project with your professional. What you shared in the chat stays shared.',
    'To do. Choose a project first',
    'Where this project is',
    'Which project is this job on?',
    'You have no projects yet.',
  ]);
  expect(all.filter((s) => /\bprojects?\b/i.test(s) && !allowed.has(s))).toEqual([]);
});
