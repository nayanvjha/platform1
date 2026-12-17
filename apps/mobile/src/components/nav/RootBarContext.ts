import { createContext, type ReactNode } from 'react';

/**
 * SMC-16 (doc 19 section 3a.4): what every root screen's header adds with navigation V3: the
 * avatar (Account left the bar), then Search and Messages before the bell. The tabs layout provides
 * it only while `smc_nav_v3` is on; without it `AppBar` draws exactly what each screen passes.
 */
export interface RootBarExtras {
  avatar?: ReactNode;
  trailing?: ReactNode;
}

export const RootBarContext = createContext<RootBarExtras | null>(null);
