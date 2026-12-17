import type { VerifiedPrice } from '@tatva/contracts';
import { fireEvent, screen } from '@testing-library/react-native';
import { wrap } from '../canvas/test-utils';
import {
  BudgetBandChip,
  CreateDisc,
  ExpertAnswerCard,
  LabelChip,
  PriceChip,
  QuestionCard,
  SmcSkeleton,
  StateBlock,
  SuggestionCard,
} from './SmcParts';

jest.mock('@/lib/use-reduced-motion', () => ({ useReducedMotion: () => false }));

const price: VerifiedPrice = {
  amount_paise: 1_240_000,
  currency: 'INR',
  price_type: 'mrp',
  city: 'pune',
  city_name: 'Pune',
  source_label: 'Hometown Living',
  as_of: '2026-12-13',
};

describe('SMC-17 phone layer (fails on old code: the layer did not exist)', () => {
  it.each(['default', 'workspace'] as const)(
    'says "Made with Tatva AI" in words (%s theme)',
    (theme) => {
      wrap(<LabelChip kind="tatva_ai" theme={theme} />);
      expect(screen.getByText('Made with Tatva AI')).toBeTruthy();
    },
  );

  it('never shows "Sample" to a member', () => {
    wrap(<LabelChip kind="sample" />);
    expect(screen.queryByText('Sample')).toBeNull();
  });

  it('a verified price carries source and date; none means the enquiry, no number', () => {
    wrap(<PriceChip price={price} />);
    expect(screen.getByText('Rs 12,400 (MRP), Hometown Living, as of 13 Dec 2026')).toBeTruthy();
    const onEnquire = jest.fn();
    wrap(<PriceChip price={null} onEnquire={onEnquire} />);
    fireEvent.press(screen.getByText('Ask the supplier for a price'));
    expect(onEnquire).toHaveBeenCalled();
  });

  it('accepts only VerifiedPrice (type test)', () => {
    // @ts-expect-error a raw amount is not a VerifiedPrice
    expect(<PriceChip price={12400} />).toBeTruthy();
  });

  it('a band says "Estimate"; hidden says why with no number', () => {
    wrap(
      <BudgetBandChip
        band={{
          state: 'shown',
          scope: 'room',
          low_paise: 1,
          high_paise: 200,
          as_of: '2026-12-01',
          basis: 'b',
        }}
      />,
    );
    expect(screen.getByText(/^Estimate /)).toBeTruthy();
    wrap(<BudgetBandChip band={{ state: 'hidden', scope: 'board', reason: 'rates missing' }} />);
    expect(screen.getByText('No board estimate yet: rates missing')).toBeTruthy();
  });

  it('suggestion: Apply is the only change; applied offers Undo', () => {
    const onApply = jest.fn();
    const { rerender } = wrap(
      <SuggestionCard title="Add a rug" state="proposed" onApply={onApply} onDismiss={jest.fn()} />,
    );
    expect(screen.getByText('Tatva AI suggestion')).toBeTruthy();
    fireEvent.press(screen.getByText('Apply'));
    expect(onApply).toHaveBeenCalledTimes(1);
    rerender(
      <SuggestionCard
        title="Add a rug"
        state="applied"
        onApply={onApply}
        onDismiss={jest.fn()}
        onUndo={jest.fn()}
      />,
    );
    expect(screen.getByText('Undo')).toBeTruthy();
  });

  it('error state is an alert with retry and a support reference', () => {
    const onRetry = jest.fn();
    wrap(<StateBlock kind="error" body="Ideas did not load." onRetry={onRetry} supportRef="R-9" />);
    expect(screen.getByText('Support reference: R-9')).toBeTruthy();
    fireEvent.press(screen.getByText('Try again'));
    expect(onRetry).toHaveBeenCalled();
  });

  it('skeleton is one "Loading" region', () => {
    wrap(<SmcSkeleton variant="masonry" />);
    expect(screen.getByLabelText('Loading')).toBeTruthy();
  });

  it('community cards: count only from data; verified in words', () => {
    wrap(<QuestionCard asker="Priya" question="How do I brighten a small bedroom?" />);
    expect(screen.queryByText(/answers?$/)).toBeNull();
    wrap(<ExpertAnswerCard professional="Studio Verve" answer="Use a lighter palette." />);
    expect(screen.getByText('Verified')).toBeTruthy();
  });

  it('Create disc is a labelled button', () => {
    const onPress = jest.fn();
    wrap(<CreateDisc onPress={onPress} />);
    fireEvent.press(screen.getByLabelText('Create'));
    expect(onPress).toHaveBeenCalled();
  });
});
