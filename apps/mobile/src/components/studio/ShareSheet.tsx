import { track } from '@/lib/analytics';
import { useCommunityStatus } from '@/lib/community';
import { publicUrl, shareLink } from '@/lib/share';
import { studioAppLink } from '@/lib/studio';
import { Button } from '../Button';
import { IconButton } from '../IconButton';
import { useToast } from '../Overlays';
import { STUDIO } from './copy';

/**
 * ShareSheet (TC-5b, D-TC-83): ST-02's Share, the system share sheet with "{title} on Tatva" and the
 * app's own link (`tatva://studio/{id}` or `tatva://studio/library/{id}`). The web address joins only
 * when the caller names the page that shows it (`webPath`; the web has no `/studio/{id}`), while
 * `GET /community/status` says `web` and the build has a web origin. Text and links only:
 * never image bytes, never the viewer or the maker, never a source's address. A completed share is
 * tracked once as `studio_shared`; offline the sheet still opens (the event queues).
 */
export function ShareSheet({
  kind,
  id,
  title,
  webPath = null,
  compact = false,
}: {
  kind: 'idea' | 'library';
  id: string;
  title: string;
  /** Its page on the website, or null when it has none: a link to nothing is worse than no link. */
  webPath?: string | null;
  /** Icon only (same name "Share"), for a footer that also holds two labelled buttons. */
  compact?: boolean;
}) {
  const { web } = useCommunityStatus();
  const toast = useToast();
  const onShare = () => {
    const link = studioAppLink(kind, id);
    const webUrl = web && webPath ? publicUrl(webPath) : null;
    shareLink(title, link, webUrl).then(
      (shared) => {
        if (shared === true) {
          track(
            'studio_shared',
            { target: 'design', target_id: id, channel: 'system_sheet' },
            'ST-02',
          );
        }
      },
      () => toast(STUDIO.shareFailed),
    );
  };
  if (compact) {
    return <IconButton icon="share" label={STUDIO.share} variant="outline" onPress={onShare} />;
  }
  return (
    <Button
      label={STUDIO.share}
      icon="share"
      variant="secondary"
      fullWidth={false}
      onPress={onShare}
    />
  );
}
