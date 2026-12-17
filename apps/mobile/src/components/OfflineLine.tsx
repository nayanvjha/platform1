import { OwnsOfflineNotice } from '@/lib/screen-offline';
import { Banner } from './States';

/**
 * A screen's own offline line, under its app bar (025, 031, 053, 086): what still works here and
 * what waits. The app's general strip stays away while it shows, so the page says it once.
 */
export function OfflineLine({ title, message }: { title: string; message: string }) {
  return (
    <>
      <OwnsOfflineNotice />
      <Banner global tone="neutral" icon="offline" title={title} message={message} />
    </>
  );
}
