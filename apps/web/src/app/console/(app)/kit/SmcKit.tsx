'use client';

import '@tatva/tokens/css/workspace';
import type { VerifiedPrice } from '@tatva/contracts';
import {
  BudgetBandChip,
  CreateDisc,
  CreateTile,
  CreditLine,
  ExpertAnswerCard,
  LabelChip,
  MatchLabel,
  PriceChip,
  QuestionCard,
  RailItem,
  ReasonChip,
  SmcSkeleton,
  StateBlock,
  SuggestionCard,
  VerifiedMark,
  type ProvenanceKind,
  type SuggestionState,
} from '@tatva/ui-web/smc';
import styles from './kit.module.css';

// Sample values for this local-only gallery. Never rendered in staging or production.
const PRICE: VerifiedPrice = {
  amount_paise: 4_250_000,
  currency: 'INR',
  price_type: 'mrp',
  city: 'bengaluru',
  city_name: 'Bengaluru',
  source_label: 'Sample brand price list',
  as_of: '2026-12-01',
};
const KINDS: ProvenanceKind[] = [
  'real_project',
  'tatva_ai',
  'provider_ai',
  'licensed',
  'catalogue_item',
];
const SUGGESTIONS: SuggestionState[] = ['proposed', 'applied', 'dismissed', 'failed'];
const noop = () => undefined;

function Parts({ theme }: { theme: 'default' | 'workspace' }) {
  const id = `smc-kit-${theme}`;
  return (
    <section
      className={styles.list}
      aria-labelledby={id}
      data-tatva-theme={theme === 'workspace' ? 'workspace' : undefined}
    >
      <h3 id={id} className="t-title-3">
        {theme === 'workspace' ? 'Tatva AI workspace theme' : 'Default theme'}
      </h3>
      <div className={styles.row}>
        {KINDS.map((k) => (
          <LabelChip key={k} kind={k} provider={k === 'provider_ai' ? 'Sample provider' : null} />
        ))}
        <LabelChip kind="sample" staffView />
        <MatchLabel match="exact" />
        <MatchLabel match="similar" />
        <ReasonChip reason="Matches your warm wood board" />
      </div>
      <CreditLine credit="Sample studio one" href="/kit" />
      <div className={styles.row}>
        <PriceChip price={PRICE} onEnquire={noop} />
        <PriceChip price={null} onEnquire={noop} />
        <BudgetBandChip
          band={{
            state: 'shown',
            scope: 'room',
            low_paise: 12_000_000,
            high_paise: 18_000_000,
            as_of: '2026-12-01',
            basis: 'Sample basis line',
          }}
        />
        <BudgetBandChip band={{ state: 'pending', scope: 'board' }} />
        <BudgetBandChip
          band={{ state: 'hidden', scope: 'board', reason: 'Too few priced items' }}
        />
      </div>
      <div className={styles.row}>
        {SUGGESTIONS.map((s) => (
          <SuggestionCard
            key={s}
            title="Swap the ceiling light for a warmer pendant"
            why="Your board leans warm"
            state={s}
            onApply={noop}
            onUndo={noop}
            onDismiss={noop}
            onRetry={noop}
            failure={s === 'failed' ? 'Tatva AI could not finish this.' : undefined}
          />
        ))}
      </div>
      <div className={styles.row}>
        <QuestionCard
          asker="Sample member"
          question="Will a grey sofa work with teak flooring?"
          tags={['Living room', 'Colour']}
          answerCount={3}
          onOpen={noop}
        />
        <ExpertAnswerCard
          professional="Sample architect three"
          practice="Sample practice"
          answer="Yes, if the cushions pick up the warm tone of the wood."
          onOpen={noop}
        />
        <VerifiedMark />
      </div>
      <div className={styles.row}>
        <CreateDisc onPress={noop} />
        <CreateTile
          icon="add"
          label="New board"
          line="Collect pictures and products"
          onPress={noop}
        />
        <nav aria-label={`Sample rail, ${theme}`}>
          <RailItem icon="discover" label="Discover" href="/kit" current />
          <RailItem icon="conversations" label="Messages" href="/kit" badge={2} />
        </nav>
      </div>
      <div className={styles.row}>
        <StateBlock kind="empty" body="Boards you save appear here." />
        <StateBlock kind="offline" body="Your changes are kept on this device." onRetry={noop} />
        <StateBlock
          kind="error"
          body="Try again in a moment."
          onRetry={noop}
          supportRef="SMC-0001"
        />
        <StateBlock kind="not_set_up" body="This part is not switched on yet." />
        <StateBlock kind="not_available" body="This board is no longer shared." />
      </div>
      <SmcSkeleton variant="masonry" count={4} />
      <SmcSkeleton variant="list" count={3} />
      <SmcSkeleton variant="panel" />
    </section>
  );
}

/** SMC-17: the shared Studio, moodboard and community layer, in both themes, for visual QA. */
export function SmcKit() {
  return (
    <section className={styles.list} aria-labelledby="smc-kit-title" data-testid="smc-kit">
      <h2 id="smc-kit-title" className="t-title-2">
        Studio and community parts (SMC-17)
      </h2>
      <Parts theme="default" />
      <Parts theme="workspace" />
    </section>
  );
}
