import type {
  MilestoneDetail,
  MilestoneOwner,
  MilestoneOwnerChoices,
  MilestoneOwnerRef,
  ProjectSide,
} from '@tatva/contracts';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Radio } from '@/components/Choice';
import { BottomSheet, useToast } from '@/components/Overlays';
import { ErrorState, Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import { ApiError } from '@/lib/api';
import { space } from '@/theme';
import { milestoneApi, milestoneProblem } from './milestone-api';
import { MILESTONE } from './milestone-copy';

type Choice = MilestoneOwnerChoices['data'][number];
type Choices = Choice[] | 'loading' | 'failed';

/** Who looks after it, from the reader's side: "You", a name, or that it is somebody they may not read. */
export function ownerText(owner: MilestoneOwner | null, mySide: ProjectSide): string {
  if (owner === null) return MILESTONE.ownerNone;
  if (owner.ref === mySide) return MILESTONE.ownerYou;
  return owner.name ?? MILESTONE.ownerHidden;
}

const ROLE: Record<ProjectSide, string> = {
  homeowner: MILESTONE.ownerHomeowner,
  professional: MILESTONE.ownerPro,
};
const roleOf = (ref: MilestoneOwnerRef) =>
  ref === 'homeowner' || ref === 'professional' ? ROLE[ref] : MILESTONE.ownerOnProject;

/**
 * QA-05: who looks after a milestone. Optional, and either person of the job may say so. The list is
 * read when the sheet opens, so somebody who has left since is not offered; a tap saves. `canChange`
 * is false on a closed job and on a confirmed milestone, where the owner is only read.
 */
export function MilestoneOwnerSection({
  projectId,
  milestoneId,
  owner,
  mySide,
  canChange,
  offline,
  onSaved,
  onStale,
}: {
  projectId: string;
  milestoneId: string;
  owner: MilestoneOwner | null;
  mySide: ProjectSide;
  canChange: boolean;
  offline: boolean;
  onSaved: (next: MilestoneDetail) => void;
  /** The milestone or the job changed meanwhile: say so and read it again. */
  onStale: (message: string) => void;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<Choices>('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const read = () => {
    setChoices('loading');
    milestoneApi.owners(projectId).then(
      (r) => setChoices(r.data),
      () => setChoices('failed'),
    );
  };
  const choose = async (ref: MilestoneOwnerRef | null) => {
    if (ref === null ? owner === null : owner?.ref === ref) return setOpen(false);
    setBusy(true);
    setError(null);
    try {
      const next = await milestoneApi.setOwner(projectId, milestoneId, ref);
      setOpen(false);
      toast(MILESTONE.ownerSaved);
      onSaved(next);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'VALIDATION_FAILED') {
        setError(MILESTONE.ownerLeft);
        read();
        return;
      }
      const problem = milestoneProblem(err);
      if (problem.reload) {
        setOpen(false);
        onStale(problem.message);
      } else setError(problem.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Text variant="body" testID="milestone-owner">
        {ownerText(owner, mySide)}
      </Text>
      {canChange ? (
        <Button
          label={owner === null ? MILESTONE.ownerChoose : MILESTONE.ownerChange}
          variant="secondary"
          size="md"
          fullWidth={false}
          disabled={offline}
          onPress={() => {
            setError(null);
            setOpen(true);
            read();
          }}
          testID="milestone-owner-choose"
        />
      ) : null}
      <BottomSheet
        visible={open}
        onClose={() => setOpen(false)}
        title={MILESTONE.ownerTitle}
        dismissible={!busy}
      >
        <View style={styles.sheet} testID="milestone-owner-sheet">
          <Text variant="small" tone="secondary">
            {MILESTONE.ownerHelp}
          </Text>
          {choices === 'loading' ? (
            <Skeleton preset="lines" lines={3} />
          ) : choices === 'failed' ? (
            <ErrorState
              title={MILESTONE.ownersFailed}
              message={MILESTONE.ownersFailedBody}
              onRetry={read}
            />
          ) : (
            <View accessibilityRole="radiogroup" accessibilityLabel={MILESTONE.ownerTitle}>
              {choices.map((c) => (
                <Radio
                  key={c.ref}
                  label={c.ref === mySide ? MILESTONE.ownerYou : c.name}
                  description={roleOf(c.ref)}
                  selected={owner?.ref === c.ref}
                  disabled={busy || offline}
                  onSelect={() => void choose(c.ref)}
                />
              ))}
              <Radio
                label={MILESTONE.ownerNone}
                selected={owner === null}
                disabled={busy || offline}
                onSelect={() => void choose(null)}
              />
            </View>
          )}
          {error || offline ? (
            <Text
              variant="small"
              tone={error ? 'danger' : 'secondary'}
              accessibilityLiveRegion="polite"
            >
              {error ?? MILESTONE.offline}
            </Text>
          ) : null}
        </View>
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  sheet: { gap: space[12], paddingBottom: space[16] },
});
