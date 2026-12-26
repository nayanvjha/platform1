import { currentFeatures, featureOn } from './features';
import { isKnownProject } from './known-projects';
import { projectHref } from './project-routes';

/** `/projects/<id>` on its own, with or without the app's scheme or a web address before it. */
const PROJECT =
  /^([a-z][a-z0-9+.-]*:\/\/)?(?:(?<=:\/\/)[^/?#]*\.[^/?#]*\/)?\/?projects\/([0-9a-f-]{36})\/?$/i;

/**
 * A link from outside to one of the member's own projects, already read on this phone, goes to the
 * project's own address before anything is drawn (UX-07 AC-6): the link page would open first only
 * to send them on. Every other link is left as it came, and the link page still decides.
 */
export function ownProjectLink(path: string): string {
  const id = PROJECT.exec(path)?.[2];
  if (!id || !isKnownProject(id) || !featureOn(currentFeatures(), 'mvx_project_words')) return path;
  return projectHref(id);
}
