import type { BoardMatch } from '@tatva/contracts';
import { localised } from '@/lib/i18n';
import type { SearchPlace } from '@/lib/search-scope';

const PLACE: Record<SearchPlace, string> = {
  all: 'All',
  ideas: 'Ideas',
  professionals: 'Professionals',
  boards: 'My boards',
};
const MATCH: Record<BoardMatch, (text: string) => string> = {
  note: (text) => `Note: ${text}`,
  title: (text) => `Saved: ${text}`,
  section: (text) => `Section: ${text}`,
  liked: (text) => `You liked: ${text}`,
};

/** PT-06: the scope switch, suggestions, "Remove X to see N more" and search inside My boards. */
export const SEARCH_SCOPE = localised({
  en: {
    label: 'Search in',
    place: PLACE,
    groups: {
      rooms: 'Rooms',
      styles: 'Styles',
      professionals: 'Professionals',
      places: 'Cities and areas',
      details: 'Materials and details',
    },
    city: 'City',
    popular: 'Popular searches',
    /** One filter fewer, and what that search finds. */
    relax: (label: string, more: number) => `Remove ${label} to see ${more} more`,
    relaxGroup: 'Try a wider search',
    boardsPlaceholder: 'Search notes, sections and saved ideas',
    boardsPrompt: 'Find anything on your boards by a note, a section, a title or what you liked.',
    boardsLoading: 'Searching your boards',
    boardsCount: (n: number) => `${n} ${n === 1 ? 'board' : 'boards'}`,
    boardsNone: (q: string) => `Nothing on your boards matches “${q}”`,
    boardsNoneHint: 'Try one word from the note or the title.',
    failedTitle: "That didn't load",
    failedOffline: "You're offline. Reconnect to see this.",
    failedGeneric: 'Something went wrong on our side.',
    match: MATCH,
    /** Beside a board's name: how much of it matched, and whose it is. */
    boardLine: (items: number, shared: boolean) =>
      [
        items > 0 ? `${items} ${items === 1 ? 'match' : 'matches'}` : 'Matches the name',
        shared ? 'shared with you' : null,
      ]
        .filter(Boolean)
        .join(', '),
    moreOnBoard: (n: number) => `and ${n} more on this board`,
  },
});
