import type {
  AdminAiFeedback,
  AdminEvalComparison,
  AdminEvalComparisonRow,
  AdminEvalImage,
  AdminMatchReviews,
  AdminMatchToReview,
} from '@tatva/contracts';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireStaff = vi.fn();
const adminGet = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/ai/eval/compare',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/admin-session', () => ({ requireStaff, signInAgain: vi.fn() }));
vi.mock('@/lib/admin-api', () => ({ adminGet }));

const { ModelComparison, COMPARE_COPY } =
  await import('@/components/admin/ai/eval/ModelComparison');
const { EvalPictureView, NO_ANSWER, enterSaves, pictureBody } =
  await import('@/components/admin/ai/eval/EvalPictureReview');
const { MatchView, MatchTotals } = await import('@/components/admin/ai/eval/MatchReview');
const { MATCH_COPY, PICTURE_COPY } = await import('@/components/admin/ai/eval/quality-copy');
const { FeedbackFacts } = await import('@/components/admin/ai/MetricsTables');
const { OFFLINE_LINE } = await import('@/lib/admin-client');
const comparePage = (await import('./(app)/ai/eval/compare/page')).default;
const matchesPage = (await import('./(app)/ai/eval/matches/page')).default;
const picturesPage = (await import('./(app)/ai/eval/[runId]/pictures/page')).default;
const { EVAL_COPY } = await import('./(app)/ai/eval/columns');

const html = (ui: ReactElement) =>
  renderToStaticMarkup(ui)
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const candidate = (over: Partial<AdminEvalComparisonRow> = {}): AdminEvalComparisonRow => ({
  provider: 'gemini',
  model_id: 'model-a',
  verdicts: {
    'AI-Q1': 'NO DATA',
    'AI-Q2': 'NO DATA',
    'AI-Q3': 'NO DATA',
    'AI-Q6': 'PASS',
    'AI-Q7': 'PASS',
    'AI-Q8': 'PASS',
  },
  result: 'not_enough_ratings',
  stats: {
    candidate: 'standard-1k',
    median_rating: 4,
    rated_one_by_two: 0,
    openings_moved: 0,
    structure_pass_rate: 0.9,
    style_identified_rate: 0.85,
    reliability_rate: 1,
    silent_failures: 0,
    p50_ms: 20_000,
    p95_ms: 30_000,
    mean_cost_paise: 330,
    outputs: 18,
    min_raters: 2,
    min_style_raters: 2,
    ratings: 36,
    failed: 0,
    openings_checked: 0,
    openings_changed: 0,
  },
  ...over,
});
const base = {
  eval_run_id: id(1),
  created_at: '2026-12-27T06:00:00.000Z',
  set_version: 'room-image/v1',
  real: true,
  pictures: 36,
};
const comparison = (round: AdminEvalComparison['rounds'][number]): AdminEvalComparison => ({
  min_raters: 3,
  report_only: true,
  rounds: [round],
});

describe('Model comparison (AI-11)', () => {
  it('below three raters the chip says Not enough ratings, never PASS or FAIL', () => {
    const out = html(
      <ModelComparison
        data={comparison({
          ...base,
          state: 'revealed',
          pictures_left: 0,
          candidates: [candidate()],
          recommended: null,
        })}
      />,
    );
    const table = out.slice(out.indexOf('<table'), out.indexOf('</table>'));
    expect(table).toContain(COMPARE_COPY.notEnough);
    expect(table).not.toMatch(/PASS|FAIL/);
    expect(table).toContain('2 of 3');
    expect(out).toContain(COMPARE_COPY.waiting);
    expect(out).not.toContain(COMPARE_COPY.none);
    expect(table).toContain('18 of 18');
    expect(out).toContain(COMPARE_COPY.reportOnly);
    expect(out).toContain('Compared by code: 0 of 18');
    expect(out).toContain('Tatva AI concept, not measured');
  });

  it('PASS and FAIL are words with an icon, and the cheapest that passes is named', () => {
    const verdicts = { ...candidate().verdicts, 'AI-Q1': 'PASS', 'AI-Q2': 'PASS' } as const;
    const out = html(
      <ModelComparison
        data={comparison({
          ...base,
          state: 'revealed',
          pictures_left: 0,
          candidates: [
            candidate({ result: 'pass', verdicts: { ...verdicts, 'AI-Q3': 'PASS' } }),
            candidate({
              result: 'fail',
              verdicts: { ...verdicts, 'AI-Q3': 'FAIL' },
              stats: { ...candidate().stats, candidate: 'standard-2k' },
            }),
          ],
          recommended: 'standard-1k',
        })}
      />,
    );
    const table = out.slice(out.indexOf('<table'), out.indexOf('</table>'));
    expect(table).toMatch(/<svg.*?<\/svg>PASS/s);
    expect(table).toMatch(/<svg.*?<\/svg>FAIL/s);
    expect(out).toContain(COMPARE_COPY.recommended('standard-1k'));
    expect(out.match(/<details/g)).toHaveLength(2);
    expect(out).toContain('<progress');
  });

  it('a round with no style question is not measured, never FAIL and never short of raters', () => {
    const verdicts = { ...candidate().verdicts, 'AI-Q1': 'PASS', 'AI-Q2': 'PASS' } as const;
    const stats = { ...candidate().stats, style_identified_rate: null, style_pictures: 0 };
    const out = html(
      <ModelComparison
        data={comparison({
          ...base,
          state: 'revealed',
          pictures_left: 0,
          candidates: [candidate({ result: 'not_measured', verdicts, stats })],
          recommended: null,
        })}
      />,
    );
    expect(out).not.toMatch(/FAIL/);
    expect(out).not.toContain(COMPARE_COPY.notEnough);
    expect(out).toContain('No picture of this round asks for one style');
    expect(out).toContain(COMPARE_COPY.none);
  });

  it('a hidden round names no candidate and says how many pictures are left', () => {
    const out = html(
      <ModelComparison data={comparison({ ...base, state: 'hidden', pictures_left: 32 })} />,
    );
    expect(out).toContain('32 pictures left for you');
    expect(out).toContain(COMPARE_COPY.hidden);
    expect(out).toContain(`href="/ai/eval/${id(1)}/pictures"`);
    expect(out).not.toMatch(/gemini|standard|<table/);
  });

  it('no round: No evaluation run yet', () => {
    const out = html(<ModelComparison data={{ min_raters: 3, report_only: true, rounds: [] }} />);
    expect(out).toContain('No evaluation run yet');
  });
});

describe('the new pages', () => {
  beforeEach(() => {
    requireStaff.mockResolvedValue({ role: 'ops' });
    adminGet.mockReset();
  });

  it('Support reads nothing and is told why', async () => {
    requireStaff.mockResolvedValue({ role: 'support' });
    const params = Promise.resolve({ runId: id(1) });
    for (const page of [await comparePage(), await matchesPage(), await picturesPage({ params })])
      expect(html(page)).toContain(EVAL_COPY.forbidden);
    expect(adminGet).not.toHaveBeenCalled();
  });

  it('a failed read offers Try again under the tabs', async () => {
    adminGet.mockResolvedValue({ ok: false, status: 500 });
    const out = html(await comparePage());
    expect(out).toContain(COMPARE_COPY.failed);
    expect(out).toContain('Try again');
    expect(out).toMatch(/aria-current="page"[^>]*>Model comparison/);
  });

  it('a link that is not a run id is not found', async () => {
    const out = html(await picturesPage({ params: Promise.resolve({ runId: 'nope' }) }));
    expect(out).toContain('This eval run was not found');
  });
});

describe('rating one picture (AI-11)', () => {
  const image: AdminEvalImage = {
    case_id: 'c-1',
    ref: 'abc',
    url: 'https://signed.example/o.png',
    input_url: 'https://signed.example/i.png',
    kind: 'redesign',
    styles: [
      { slug: 'rustic', name: 'Rustic' },
      { slug: 'japandi', name: 'Japandi' },
      { slug: 'industrial', name: 'Industrial' },
      { slug: 'art-deco', name: 'Art Deco' },
    ],
    left: 32,
    total: 36,
    expires_in_s: 300,
  };
  const save = /<button[^>]*disabled[^>]*>(?:(?!<\/button>).)*Save and next/s;

  it('shows both pictures, five scores, four styles and the three flags', () => {
    const out = html(<EvalPictureView image={image} answer={NO_ANSWER} />);
    expect(out).toContain('32 pictures left for you');
    expect(out).toContain('alt="Room photo"');
    expect(out).toContain('alt="Picture to rate"');
    for (const s of ['1. Unusable', '5. Excellent', 'Japandi', 'Art Deco'])
      expect(out).toContain(s);
    for (const s of ['Window moved', 'Door removed', 'Furniture floating'])
      expect(out).toContain(s);
    expect(out).toMatch(save);
  });

  it('needs a score, and a style only where it is asked', () => {
    expect(pictureBody(image, { ...NO_ANSWER, quality: 4 })).toBeNull();
    expect(pictureBody(image, { ...NO_ANSWER, style: 'japandi' })).toBeNull();
    expect(pictureBody(image, { quality: 4, style: 'japandi', flags: ['window_moved'] })).toEqual({
      ref: 'abc',
      quality: 4,
      style: 'japandi',
      flags: ['window_moved'],
    });
    expect(pictureBody({ ...image, styles: null }, { ...NO_ANSWER, quality: 2 })).toEqual({
      ref: 'abc',
      quality: 2,
      style: null,
      flags: [],
    });
  });

  it('Enter saves from the page and from a choice already made, not from another button', () => {
    expect(enterSaves('BODY', null)).toBe(true);
    // After a click on a style the focus is still on it.
    expect(enterSaves('BUTTON', 'true')).toBe(true);
    expect(enterSaves('BUTTON', 'false')).toBe(false);
    expect(enterSaves('BUTTON', null)).toBe(false);
    expect(enterSaves('A', null)).toBe(false);
  });

  it('offline, saving is blocked and said', () => {
    const answer = { quality: 4, style: 'japandi' as const, flags: [] };
    expect(html(<EvalPictureView image={image} answer={answer} />)).not.toMatch(save);
    const out = html(<EvalPictureView image={image} answer={answer} offline />);
    expect(out).toMatch(save);
    expect(out).toContain(OFFLINE_LINE);
  });
});

describe('suggested product review (AI-09)', () => {
  const match: AdminMatchToReview = {
    output_id: id(5),
    product: {
      id: id(6),
      name: 'TEST Japandi bed',
      maker: 'TEST Maker',
      styles: ['Japandi'],
      materials: [],
    },
    item: 'Beds',
    concept: { style: 'Japandi', materials: ['Teak'] },
    reasons: ['style'],
    picture_file_id: null,
    shown_at: '2026-12-27T06:00:00.000Z',
  };

  it('shows why it matched, and says plainly when the picture is not open to this person', () => {
    const out = html(<MatchView match={match} left={3} />);
    for (const s of ['TEST Japandi bed', 'Same style', 'Teak', '3 products left for you'])
      expect(out).toContain(s);
    expect(out).toContain(MATCH_COPY.noPicture);
    expect(out).not.toContain('<img');
    expect(out).not.toContain(MATCH_COPY.showPicture);
  });

  it('a picture stays closed until it is asked for', () => {
    const open = { ...match, picture_file_id: id(7) };
    const out = html(<MatchView match={open} left={3} />);
    expect(out).toContain(MATCH_COPY.showPicture);
    expect(out).not.toContain('<img');
    expect(html(<MatchView match={open} left={3} picture="https://signed.example/c" />)).toContain(
      'alt="Tatva AI concept, not measured"',
    );
  });

  it('a rate always comes with its count', () => {
    const data: AdminMatchReviews = {
      next: null,
      left: 0,
      totals: { shown: 10, reviewed: 4, raters: 1, ratings: 4, similar: 3, similar_rate: 0.75 },
      by_reason: [{ reason: 'material', ratings: 0, similar: 0 }],
    };
    const out = html(<MatchTotals data={data} />);
    expect(out).toContain('75.0% similar (3 of 4 answers)');
    expect(out).toContain(`Same material: ${MATCH_COPY.noAnswers}`);
  });
});

describe('thumbs up over 7 days (AI-11 FR-7)', () => {
  const f: AdminAiFeedback = {
    computed_at: '2026-12-27T06:00:00.000Z',
    days: 7,
    up: 6,
    down: 4,
    up_rate: 0.6,
    target_rate: 0.6,
    reasons: [{ reason: 'wrong_style', count: 2 }],
  };
  it('shows the rate with its count, the target and the reasons', () => {
    const out = html(<FeedbackFacts f={f} />);
    for (const s of ['last 7 days', '60.0% (6 of 10 ratings)', 'At least 60%: met'])
      expect(out).toContain(s);
    expect(out).toContain('Not the style I asked for');
    expect(html(<FeedbackFacts f={{ ...f, up: 5, down: 5, up_rate: 0.5 }} />)).toContain('not met');
  });
  it('no answers: no rate and no verdict', () => {
    const out = html(<FeedbackFacts f={{ ...f, up: 0, down: 0, up_rate: null, reasons: [] }} />);
    expect(out).toContain('No ratings yet');
    expect(out).not.toMatch(/: met|not met/);
  });
});

it('no page of the eval reads a value from a client file: on the server it would be empty', () => {
  const src = join(__dirname, '../..');
  const dir = join(__dirname, '(app)/ai/eval');
  const pages = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) =>
    f.endsWith('.tsx'),
  );
  expect(pages.length).toBeGreaterThan(6);
  for (const page of pages) {
    const text = readFileSync(join(dir, page), 'utf8');
    for (const [, names, path] of text.matchAll(/import \{([^}]*)\} from '@\/([^']+)'/g)) {
      const values = names!.split(',').filter((n) => /^[A-Z][A-Z0-9_]+$/.test(n.trim()));
      const file = ['.tsx', '.ts'].map((x) => join(src, path! + x)).find((f) => existsSync(f));
      if (!values.length || !file) continue;
      expect(
        readFileSync(file, 'utf8').startsWith("'use client'"),
        `${page}: ${values.join()}`,
      ).toBe(false);
    }
  }
});

it('the words follow the copy rules', () => {
  const all = [COMPARE_COPY, PICTURE_COPY, MATCH_COPY].map((c) => JSON.stringify(c)).join();
  expect(all).not.toMatch(/[\u2013\u2014]/);
  expect(all).not.toMatch(/(?<!Tatva )\bAI\b/);
});
