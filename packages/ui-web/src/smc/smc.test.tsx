import type { VerifiedPrice } from '@tatva/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { BudgetBandChip, PriceChip } from './chips';
import { ExpertAnswerCard, QuestionCard } from './community';
import { bandWords, formatAsOf, formatRupees, verifiedPriceWords } from './format';
import { LabelChip, provenanceKind } from './labels';
import { smcMotion, smcTransition } from './motion';
import { CreateDisc, CreateTile, RailItem } from './shell';
import { SmcSkeleton, StateBlock } from './StateBlock';
import { SuggestionCard } from './SuggestionCard';

const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const text = (el: React.ReactElement) =>
  html(el)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');

/** Both themes resolve through the same variables; the workspace theme sets them on a wrapper. */
const themes = ['default', 'workspace'] as const;
const inTheme = (theme: (typeof themes)[number], el: React.ReactElement) =>
  html(<div data-theme={theme === 'workspace' ? 'workspace' : undefined}>{el}</div>);

const price: VerifiedPrice = {
  amount_paise: 1_240_000,
  currency: 'INR',
  price_type: 'mrp',
  city: 'pune',
  city_name: 'Pune',
  source_label: 'Hometown Living',
  as_of: '2026-12-13',
};

describe('SMC-17 labels (fails on old code: the layer did not exist)', () => {
  it.each(themes)('a made_with_ai item says "Made with Tatva AI" in words (%s theme)', (theme) => {
    const kind = provenanceKind({
      made_with_ai: true,
      ai_provider: null,
      source_kind: 'tatva_owned',
    });
    expect(kind).toBe('tatva_ai');
    expect(inTheme(theme, <LabelChip kind={kind} />)).toContain('Made with Tatva AI');
  });

  it('names a third-party provider and never says bare "AI"', () => {
    const kind = provenanceKind({
      made_with_ai: true,
      ai_provider: 'Gemini',
      source_kind: 'licensed',
    });
    const out = text(<LabelChip kind={kind} provider="Gemini" />);
    expect(out).toContain('Made with Gemini');
    expect(out).not.toMatch(/\bAI\b(?<!Tatva AI)/);
  });

  it('maps the other server kinds to words', () => {
    expect(
      text(
        <LabelChip kind={provenanceKind({ made_with_ai: false, source_kind: 'real_project' })} />,
      ),
    ).toContain('Real project');
    expect(
      text(<LabelChip kind={provenanceKind({ made_with_ai: false, source_kind: 'licensed' })} />),
    ).toContain('Licensed');
    expect(
      text(<LabelChip kind={provenanceKind({ made_with_ai: false, source_kind: 'catalogue' })} />),
    ).toContain('Catalogue item');
  });

  it('never shows "Sample" to a member; staff see it', () => {
    expect(html(<LabelChip kind="sample" />)).toBe('');
    expect(text(<LabelChip kind="sample" staffView />)).toContain('Sample');
  });

  it('an explainable label is a 44-high button with a spoken purpose', () => {
    const out = html(<LabelChip kind="licensed" onExplain={vi.fn()} />);
    expect(out).toMatch(/<button[^>]*aria-label="Licensed. About this label"/);
  });
});

describe('SMC-17 price and band chips', () => {
  it('formats a verified price by code from paise, with source and as-of date', () => {
    expect(formatRupees(1_240_000)).toBe('Rs 12,400');
    expect(formatRupees(12_000_000)).toBe('Rs 1,20,000');
    expect(formatAsOf('2026-12-13')).toBe('13 Dec 2026');
    expect(verifiedPriceWords(price)).toBe('Rs 12,400 (MRP), Hometown Living, as of 13 Dec 2026');
    expect(text(<PriceChip price={price} />)).toContain('as of 13 Dec 2026');
  });

  it('without a verified price it asks the supplier and shows no number', () => {
    const out = text(<PriceChip price={null} onEnquire={vi.fn()} />);
    expect(out).toContain('Ask the supplier for a price');
    expect(out).not.toMatch(/₹|\bRs\b|\d/);
  });

  it('accepts only a VerifiedPrice, never a raw number (type test)', () => {
    // @ts-expect-error a raw amount is not a VerifiedPrice
    const bad = <PriceChip price={12400} />;
    expect(bad).toBeTruthy();
  });

  it('a band never shows a number without "Estimate" and its date', () => {
    const band = {
      state: 'shown',
      scope: 'room',
      low_paise: 12_000_000,
      high_paise: 18_000_000,
      as_of: '2026-12-01',
      basis: 'From traced rates for 6 of 6 items',
    } as const;
    expect(bandWords(band)).toBe('Estimate Rs 1,20,000 to Rs 1,80,000, as of 1 Dec 2026');
    const out = text(<BudgetBandChip band={band} />);
    expect(out).toContain('Estimate');
    expect(out).toContain('From traced rates');
  });

  it('pending and hidden bands say so in words with no number', () => {
    expect(text(<BudgetBandChip band={{ state: 'pending', scope: 'board' }} />)).toContain(
      'Working out the board estimate',
    );
    const hidden = text(
      <BudgetBandChip
        band={{ state: 'hidden', scope: 'room', reason: 'two items have no traced rate' }}
      />,
    );
    expect(hidden).toContain('No room estimate yet');
    expect(hidden).not.toMatch(/₹|\bRs\b/);
  });
});

describe('SMC-17 suggestion card', () => {
  it('proposes with Apply and Not now; changes nothing until Apply', () => {
    const onApply = vi.fn();
    const out = text(
      <SuggestionCard
        title="Add a rug"
        state="proposed"
        onApply={onApply}
        onDismiss={vi.fn()}
        why="The room has no soft floor layer"
      />,
    );
    expect(out).toContain('Tatva AI suggestion');
    expect(out).toContain('Apply');
    expect(out).toContain('Not now');
    expect(onApply).not.toHaveBeenCalled();
  });

  it('applied offers Undo; failed says nothing changed; dismissed renders nothing', () => {
    expect(
      text(
        <SuggestionCard
          title="x"
          state="applied"
          onApply={vi.fn()}
          onDismiss={vi.fn()}
          onUndo={vi.fn()}
        />,
      ),
    ).toContain('Undo');
    expect(
      text(
        <SuggestionCard
          title="x"
          state="failed"
          onApply={vi.fn()}
          onDismiss={vi.fn()}
          onRetry={vi.fn()}
        />,
      ),
    ).toContain('Nothing on your board changed');
    expect(
      html(<SuggestionCard title="x" state="dismissed" onApply={vi.fn()} onDismiss={vi.fn()} />),
    ).toBe('');
  });

  it('is named as a Tatva AI suggestion for screen readers', () => {
    expect(
      html(
        <SuggestionCard title="Add a rug" state="proposed" onApply={vi.fn()} onDismiss={vi.fn()} />,
      ),
    ).toContain('aria-label="Tatva AI suggestion: Add a rug"');
  });
});

describe('SMC-17 states and skeletons', () => {
  it.each(['empty', 'offline', 'error', 'not_set_up', 'not_available'] as const)(
    '%s is words first with the right live role',
    (kind) => {
      const out = html(
        <StateBlock kind={kind} body="One line" onRetry={vi.fn()} supportRef="R-1" />,
      );
      expect(out).toContain(kind === 'error' ? 'role="alert"' : 'role="status"');
      expect(out).toContain('One line');
      if (kind === 'offline' || kind === 'error') expect(out).toContain('Try again');
      else expect(out).not.toContain('Try again');
      if (kind === 'error') expect(out).toContain('Support reference: R-1');
    },
  );

  it.each(['masonry', 'list', 'panel'] as const)(
    '%s skeleton is busy, hidden from readers, and still',
    (variant) => {
      const out = html(<SmcSkeleton variant={variant} />);
      expect(out).toContain('aria-busy="true"');
      expect(out).toContain('aria-hidden="true"');
      expect(out).not.toMatch(/shimmer|animation/);
    },
  );
});

describe('SMC-17 community and shell parts', () => {
  it('shows an answer count only when data passes one', () => {
    expect(
      text(<QuestionCard asker="Priya" question="How do I brighten a 10 by 12 bedroom?" />),
    ).not.toMatch(/answer/);
    expect(text(<QuestionCard asker="Priya" question="q" answerCount={3} />)).toContain(
      '3 answers',
    );
  });

  it('an expert answer carries the verified mark in words', () => {
    expect(
      text(<ExpertAnswerCard professional="Studio Verve" answer="Use a lighter palette." />),
    ).toContain('Verified');
  });

  it('Create disc, tile and rail item are labelled controls', () => {
    expect(html(<CreateDisc onPress={vi.fn()} />)).toContain('aria-label="Create"');
    expect(
      text(
        <CreateTile
          icon="add"
          label="New board"
          line="Collect ideas for a room"
          onPress={vi.fn()}
        />,
      ),
    ).toContain('New board');
    expect(
      html(<RailItem icon="messages" label="Messages" href="/messages" badge={2} current />),
    ).toContain('aria-label="Messages, 2 unread"');
  });
});

describe('SMC-17 motion', () => {
  it('maps named motions to tokens and collapses them under reduced motion', () => {
    expect(smcMotion('enter', false).duration).toBe('var(--tv-motion-duration-lift)');
    expect(smcMotion('sheet', true)).toEqual({
      duration: '0ms',
      easing: 'linear',
      transform: false,
    });
    expect(smcTransition('press', ['transform'], true)).toBe('none');
    expect(smcTransition('reveal', ['opacity', 'transform'], false)).toBe(
      'opacity var(--tv-motion-duration-page) var(--tv-motion-easing-enter)',
    );
  });

  it('follows prefers-reduced-motion by default', () => {
    const mm = vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    expect(smcMotion('enter').duration).toBe('0ms');
    mm.mockRestore();
  });
});
