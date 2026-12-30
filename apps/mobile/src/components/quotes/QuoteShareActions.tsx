import { quoteShareText } from '@tatva/contracts';
import { useRef, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { useIsOffline } from '@/lib/connection';
import { useCopyLink } from '@/lib/copy-link';
import { useLocale } from '@/lib/i18n';
import { proQuoteApi } from '@/lib/quotes';
import { publicUrl } from '@/lib/share';
import { space } from '@/theme';
import { Button } from '../Button';
import { dateInWords } from '../project-record/milestone-copy';
import { Text } from '../Text';
import { SHARE } from './quote-copy';

/** INT-05 FR-4: the link of a sent quote, its words for WhatsApp, and its PDF. */
export function QuoteShareActions({
  jobId,
  version,
  quoteNumber,
  business,
  validUntil,
  homeowner = false,
}: {
  jobId: string;
  version: number;
  quoteNumber: string | null;
  business: string;
  validUntil: string | null;
  /** The homeowner may keep the PDF; the link is the professional's to give. */
  homeowner?: boolean;
}) {
  useLocale();
  const offline = useIsOffline();
  const copy = useCopyLink();
  const [busy, setBusy] = useState<'link' | 'whatsapp' | 'pdf' | null>(null);
  const [failed, setFailed] = useState(false);
  const link = useRef<string | null>(null);
  // With no website address set in this build there is no link to give.
  const canLink = !homeowner && publicUrl('/') !== null;
  /** One link is made and used again on this page, however often it is copied or shared. */
  const linkOf = async () => {
    link.current ??= publicUrl(
      `/shared/quote/${encodeURIComponent((await proQuoteApi.share(jobId, version)).token)}`,
    );
    return link.current!;
  };
  const run = (what: 'link' | 'whatsapp' | 'pdf', work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(what);
    setFailed(false);
    void work()
      .catch(() => setFailed(true))
      .finally(() => setBusy(null));
  };
  return (
    <View style={styles.root} testID="quote-share">
      {canLink ? (
        <>
          <Button
            label={SHARE.copyLink}
            variant="secondary"
            loading={busy === 'link'}
            disabled={offline || busy !== null}
            onPress={() => run('link', async () => copy(await linkOf()))}
          />
          <Button
            label={SHARE.whatsapp}
            variant="secondary"
            loading={busy === 'whatsapp'}
            disabled={offline || busy !== null}
            onPress={() =>
              run('whatsapp', async () => {
                const words = quoteShareText(
                  quoteNumber,
                  business,
                  validUntil ? dateInWords(validUntil) : null,
                );
                await Linking.openURL(
                  `https://wa.me/?text=${encodeURIComponent(`${words} ${await linkOf()}`)}`,
                );
              })
            }
          />
        </>
      ) : null}
      <Button
        label={SHARE.pdf}
        variant="tertiary"
        loading={busy === 'pdf'}
        loadingLabel={SHARE.makingPdf}
        disabled={offline || busy !== null}
        onPress={() =>
          run('pdf', async () => {
            const url = await proQuoteApi.pdf(jobId, version);
            if (!url) throw new Error('no pdf');
            await Linking.openURL(url);
          })
        }
      />
      {failed ? (
        <Text variant="small" tone="danger" accessibilityRole="alert">
          {SHARE.failed}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ root: { gap: space[8] } });
