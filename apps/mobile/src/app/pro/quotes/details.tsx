import { professionalOnly, quotesOn } from '@/components/pro/professionalOnly';
import { QuoteDetailsScreen } from '@/components/quotes/QuoteSetupScreens';

/** INT-05 (`quotation_studio`): the details printed on every quote. */
export default professionalOnly('Business details', quotesOn, QuoteDetailsScreen);
