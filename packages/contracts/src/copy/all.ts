import { AI } from './ai';
import { CREATE } from './create';
import { ERRORS } from './errors';
import { HOME } from './home';
import { JOB } from './job';
import { JOURNEY } from './journey';
import { LABELS } from './labels';
import { NAV } from './nav';
import { QUOTE } from './quote';
import { STATES } from './states';

/** Every namespace, for the phone (one bundle) and for checks. The website never imports this. */
export const CATALOGUE = {
  ...NAV,
  ...CREATE,
  ...HOME,
  ...JOURNEY,
  ...AI,
  ...QUOTE,
  ...JOB,
  ...STATES,
  ...ERRORS,
  ...LABELS,
};
