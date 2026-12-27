import { briefFromParam } from '@tatva/contracts';

/**
 * UX-04 FR-4 on the web: the sentence typed on Home ("Describe the room you want") waits in this tab
 * for the guided designer. The words are never put in the address (an address is logged and kept in
 * the history); the address only says that there are some.
 */
const KEY = 'tatva.designer.brief';

export function keepBrief(sentence: string): void {
  try {
    sessionStorage.setItem(KEY, sentence);
  } catch {
    // Storage refused (private window): the designer opens with an empty sentence.
  }
}

export function readBrief(): string | null {
  try {
    return briefFromParam(sessionStorage.getItem(KEY) ?? undefined);
  } catch {
    return null;
  }
}

export function dropBrief(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to drop.
  }
}
