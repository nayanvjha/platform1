import { ImportJobScreen } from '@/components/portfolio-import/ImportJobScreen';
import { professionalOnly } from '@/components/pro/professionalOnly';
import { IMPORT_COPY, portfolioImportOn } from '@/lib/portfolio-import';

/** HZ-04: `/pro/portfolio/import`, import a finished Tatva job into the portfolio. */
export default professionalOnly(IMPORT_COPY.importRow, portfolioImportOn, ImportJobScreen);
