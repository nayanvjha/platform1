import { professionalOnly, quotesOn } from '@/components/pro/professionalOnly';
import { ProQuotesScreen } from '@/components/quotes/ProQuotesScreen';

/** INT-05 (`quotation_studio`): the professional's quotes. */
export default professionalOnly('Quotes', quotesOn, ProQuotesScreen);
