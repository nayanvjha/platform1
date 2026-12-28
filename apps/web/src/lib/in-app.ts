import { APP_PAGES_AGENT, appPageNeeds } from '@tatva/contracts';
import { headers } from 'next/headers';

/** Whether this page is shown inside the phone app, which draws its own bar and way back. */
export async function shownInApp(): Promise<boolean> {
  const h = await headers();
  return (
    (h.get('user-agent') ?? '').split(' ').includes(APP_PAGES_AGENT) &&
    appPageNeeds(h.get('x-tatva-path') ?? '') !== null
  );
}
