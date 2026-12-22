'use client';

import { createContext, useContext, type ReactNode } from 'react';

/**
 * UX-07: `mvx_project_words` for the staff pages. The console shell provides it, so a record that
 * can be reached from many places reads the switch once. Off unless the shell says it is on.
 */
const JobWords = createContext(false);

export function JobWordsProvider({ on, children }: { on: boolean; children: ReactNode }) {
  return <JobWords.Provider value={on}>{children}</JobWords.Provider>;
}

export const useJobWords = () => useContext(JobWords);
