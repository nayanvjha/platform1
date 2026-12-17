import type { AiRun } from '@tatva/contracts';
import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { PushedScreen } from '@/components/PushedScreen';
import { ErrorState, Skeleton } from '@/components/States';
import { aiApi, RUN_POLL_MS } from '@/lib/ai';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { signInFlow } from '@/lib/sign-in-flow';
import { space } from '@/theme';
import { DESIGN_LINK, HUB, RUN_STATUS } from './copy';
import { RunStatus } from './RunStatus';

type State =
  { kind: 'loading' } | { kind: 'gone' } | { kind: 'failed' } | { kind: 'status'; run: AiRun };

/** Where a new one of this kind starts ("Try again"). */
function startOf(run: AiRun): Href {
  if (run.capability === 'design_brief') return '/ai/brief/new';
  if (run.capability === 'room_analysis') return '/ai/room-photo';
  if (run.capability === 'room_redesign')
    return { pathname: '/ai/room-photo', params: { intent: 'redesign' } };
  return '/ai';
}

/**
 * `/ai/designs/{id}` (prompt 70.10, D-A1-11; designs 047 and 048 replace the AI-01 hand-off of
 * D-A1-26): one AI design, owner only. While it is being made, or when it did not work, its status
 * shows here; once finished it opens AI-10 at that design. Missing, deleted and another person's designs answer the same 404
 * (`AI_RUN_NOT_FOUND`), so all show "This is no longer available." with the way to AI-10. Signed
 * out, the person signs in and comes back here. With `features.ai` off the AI layout sends the
 * link to Discover, as every AI route does.
 */
export function AiDesignLink({ id }: { id: string }) {
  const { state: auth } = useAuth();
  const signedIn = auth.kind === 'signed_in';
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (auth.kind === 'signed_out') {
      signInFlow.startGated(DESIGN_LINK.signIn, `/ai/designs/${id}`);
      router.replace('/sign-in');
    }
  }, [auth.kind, id]);

  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    aiApi.run(id).then(
      (run) => {
        if (!active) return;
        if (run.status === 'done' || run.status === 'partial')
          router.replace({ pathname: '/ai/history', params: { focus: run.id } });
        else setState({ kind: 'status', run });
      },
      (err: unknown) => {
        if (!active) return;
        const gone =
          err instanceof ApiError &&
          (err.code === 'AI_RUN_NOT_FOUND' ||
            err.code === 'NOT_FOUND' ||
            err.code === 'VALIDATION_FAILED');
        // A missed re-read while it is being made keeps the status and reads once more.
        // A missed re-read while it is being made keeps the status; the effect below reads again.
        setState((was) =>
          gone ? { kind: 'gone' } : was.kind === 'status' ? { ...was } : { kind: 'failed' },
        );
      },
    );
    return () => {
      active = false;
    };
  }, [signedIn, id, attempt]);

  // While it is being made, read it again until it ends.
  useEffect(() => {
    if (state.kind !== 'status') return;
    if (state.run.status !== 'queued' && state.run.status !== 'running') return;
    const again = setTimeout(() => setAttempt((a) => a + 1), RUN_POLL_MS);
    return () => clearTimeout(again);
  }, [state]);

  let body;
  if (state.kind === 'gone')
    body = (
      <EmptyState
        icon="ai"
        title={DESIGN_LINK.gone}
        body={DESIGN_LINK.goneBody}
        action={<Button label={DESIGN_LINK.goTo} onPress={() => router.replace('/ai/history')} />}
      />
    );
  else if (state.kind === 'status')
    body = (
      <RunStatus
        run={state.run}
        onTryAgain={() => router.replace(startOf(state.run))}
        onCancelled={() => setAttempt((a) => a + 1)}
      />
    );
  else if (state.kind === 'failed')
    body = (
      <ErrorState
        variant="region"
        title={DESIGN_LINK.failed}
        message={DESIGN_LINK.failedBody}
        onRetry={() => {
          setState({ kind: 'loading' });
          setAttempt((a) => a + 1);
        }}
      />
    );
  else
    body = (
      <View style={styles.loading} accessibilityLabel={DESIGN_LINK.loading}>
        <Skeleton lines={2} />
      </View>
    );
  return (
    <PushedScreen title={state.kind === 'status' ? RUN_STATUS.title : HUB.myDesigns}>
      {body}
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  loading: { gap: space[12] },
});
