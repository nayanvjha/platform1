/** Whether this launch of the app has shown its first screen yet. */
const launch = { opened: false };

/**
 * The app opens at "/", which is the Discover tab. A signed-in person starts on their own Home
 * instead (A-02): asked once per launch, so the Discover tab and links to it stay as they are.
 * Only the "/" page itself asks: until the tabs are drawn the router says "/" for every tab's link.
 */
export function startsOnHome(signedIn: boolean): boolean {
  const first = !launch.opened;
  launch.opened = true;
  return first && signedIn;
}

/** The app started on another page, so "/" is no longer where it opens. */
export function startedElsewhere() {
  launch.opened = true;
}

/** For tests: the next screen is a first screen again. */
export function resetLaunch() {
  launch.opened = false;
}
