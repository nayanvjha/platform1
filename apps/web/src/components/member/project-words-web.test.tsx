import { PROJECT_WORDS } from '@tatva/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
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
