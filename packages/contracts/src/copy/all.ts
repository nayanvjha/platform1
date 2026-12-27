import { CREATE } from './create';
import { HOME } from './home';
import { LABELS } from './labels';
import { NAV } from './nav';
import { STATES } from './states';

/** Every namespace, for the phone (one bundle) and for checks. The website never imports this. */
export const CATALOGUE = { ...NAV, ...CREATE, ...HOME, ...STATES, ...LABELS };
