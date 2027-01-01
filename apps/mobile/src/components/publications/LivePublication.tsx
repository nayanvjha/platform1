import type { Publication } from '@tatva/contracts';
import { type ReactNode, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { useCopyLink } from '@/lib/copy-link';
import {
  publicationsApi,
  publishProblemOf,
  whatsAppUrl,
  type PublishProblem,
} from '@/lib/publications';
import { publicUrl } from '@/lib/share';
import { space } from '@/theme';
import { Button } from '../Button';
import { Dialog, useToast } from '../Overlays';
import { PushedScreen } from '../PushedScreen';
import { Banner, useOffline } from '../States';
import { Text } from '../Text';
import type { PUBLISH, PUBLISH_CONCEPT } from './publish-copy';

type Copy = typeof PUBLISH | typeof PUBLISH_CONCEPT;

function problemText(p: PublishProblem, C: Copy): string {
  switch (p.kind) {
    case 'offline':
      return C.reason_offline;
    case 'limit':
      return C.limit;
    case 'too_few':
      return C.too_few;
    case 'already':
      return C.already;
    case 'checking':
      return C.checking;
    case 'under_review':
      return C.under_review;
    case 'not_live':
      return C.not_live;
    case 'name':
      return C.name_problem;
    case 'title':
      return C.title_problem;
    case 'statement':
      return C.statement_changed;
    case 'gone':
      return C.gone;
    case 'ineligible':
      return p.items.length > 0 ? C.refused(p.items[0]!.reason) : C.failed;
    default:
      return C.failed;
  }
}

/** One refused publish or withdraw, in plain words. */
export function PublishProblemBanner({
  problem,
  copy,
  failed,
}: {
  problem: PublishProblem;
  copy: Copy;
  /** What to say when it did not go through, where it was not a first publish. */
  failed?: string;
}) {
  const broke = problem.kind === 'failed';
  return (
    <Banner
      tone={broke ? 'danger' : 'warning'}
      title={broke && failed ? failed : problemText(problem, copy)}
    />
  );
}

/** FR-6: WhatsApp and Copy link for a published page. */
export function SharePublished({
  title,
  path,
  copy: C,
}: {
  title: string;
  path: string;
  copy: Copy;
}) {
  const toast = useToast();
  const copyLink = useCopyLink();
  const url = publicUrl(path);
  return (
    <View style={styles.gap}>
      <Text variant="label" accessibilityRole="header">
        {C.share_heading}
      </Text>
      {url ? (
        <>
          <Button
            label={C.whatsapp}
            icon="send"
            variant="secondary"
            onPress={() =>
              void Linking.openURL(whatsAppUrl(C.share_message(title, url))).catch(() =>
                toast(C.failed),
              )
            }
            testID="publish-whatsapp"
          />
          <Button
            label={C.copy}
            icon="link"
            variant="secondary"
            onPress={() => void copyLink(url)}
            testID="publish-copy"
          />
        </>
      ) : (
        <Text tone="secondary">{C.no_link}</Text>
      )}
    </View>
  );
}

/** PT-08 SCR-17, published: what is showing, Share, and Withdraw after a confirm. */
export function LivePublication({
  live,
  copy: C,
  banner,
  onEdit,
  onWithdrawn,
  onProblem,
}: {
  live: Publication;
  copy: Copy;
  banner: ReactNode;
  /** FR-8: absent for a Tatva AI concept, which is one picture. */
  onEdit?: () => void;
  onWithdrawn: () => void;
  onProblem: (p: PublishProblem) => void;
}) {
  const offline = useOffline();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const held = live.status === 'held';

  const withdraw = () => {
    setWithdrawing(true);
    publicationsApi.withdraw(live.id).then(
      () => {
        setWithdrawing(false);
        setConfirm(false);
        toast(C.withdrawn);
        onWithdrawn();
      },
      (err: unknown) => {
        setWithdrawing(false);
        setConfirm(false);
        onProblem(publishProblemOf(err));
      },
    );
  };

  return (
    <PushedScreen
      title={live.title}
      banner={banner}
      sheet={
        <Dialog
          visible={confirm}
          title={C.withdraw_title}
          body={C.withdraw_body}
          confirmLabel={C.withdraw}
          submittingLabel={C.withdrawing}
          submitting={withdrawing}
          destructive
          onConfirm={withdraw}
          onCancel={() => setConfirm(false)}
        />
      }
    >
      <View style={styles.gap} testID="publish-live">
        <Text variant="title3" accessibilityRole="header">
          {held ? C.held : C.published}
        </Text>
        <Text tone="secondary">{held ? C.held_body : C.published_body(live.item_count)}</Text>
        <Text tone="secondary">{C.visibility}</Text>
        {held ? null : <SharePublished title={live.title} path={live.share_path} copy={C} />}
        {onEdit && !held ? (
          <Button
            label={C.edit}
            icon="edit"
            variant="secondary"
            disabled={offline}
            reason={offline ? C.reason_offline : undefined}
            onPress={onEdit}
            testID="publish-edit"
          />
        ) : null}
        <Button
          label={C.withdraw}
          variant="tertiary"
          disabled={offline}
          reason={offline ? C.reason_offline : undefined}
          onPress={() => setConfirm(true)}
          testID="publish-withdraw"
        />
      </View>
    </PushedScreen>
  );
}

const styles = StyleSheet.create({ gap: { gap: space[12] } });
