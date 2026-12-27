import { router } from 'expo-router';
import { featureOn, type Features } from './features';

/**
 * PT-06 (`mvx_search_v2`): one search with a scope. The three search screens stay what they are,
 * universal search (`/search`), Ideas (`/canvas/search`) and Find professionals
 * (`/discover/results`); the scope switch moves between them with the words already typed, and each
 * starts on its own scope, so the default is always the screen the person came from.
 */
export type SearchPlace = 'all' | 'ideas' | 'professionals' | 'boards';

export const searchV2On = (f: Features) => featureOn(f, 'mvx_search_v2');

/** The scopes to offer. Professionals waits for the directory; My boards needs an account. */
export function searchPlaces(f: Features, signedIn: boolean): SearchPlace[] {
  return [
    'all',
    'ideas',
    ...(featureOn(f, 'mvx_directory_v2') ? (['professionals'] as const) : []),
    ...(signedIn && featureOn(f, 'collections') ? (['boards'] as const) : []),
  ];
}

/** The words move in memory, never in a route (MVP-D-077), and are taken once. */
let handed: { place: SearchPlace; text: string } | null = null;

/** The words another search screen handed to this one, or null when it was opened on its own. */
export function takeHandedSearch(...places: readonly SearchPlace[]): {
  place: SearchPlace;
  text: string;
} | null {
  if (!handed || !places.includes(handed.place)) return null;
  const h = handed;
  handed = null;
  return h;
}

/** Opens a scope's own screen in place of this one, so Back still leaves search in one step. */
export function openSearchPlace(place: SearchPlace, text: string): void {
  handed = { place, text };
  if (place === 'ideas') router.replace('/canvas/search');
  else if (place === 'professionals')
    router.replace({ pathname: '/discover/results', params: { focus: '1' } });
  else router.replace('/search');
}
