import { professionalOnly, quotesOn } from '@/components/pro/professionalOnly';
import { RateLibraryScreen } from '@/components/quotes/QuoteSetupScreens';

/** INT-05 (`quotation_studio`): the professional's own rates. */
export default professionalOnly('Rate library', quotesOn, RateLibraryScreen);
