import { ownProjectLink } from '@/lib/system-link';

/** Expo Router asks this about every link from outside the app before it opens it. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    return ownProjectLink(path);
  } catch {
    return path;
  }
}
