import type { ConversationPlan } from '@tatva/contracts';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { enquiryShareApi } from '@/lib/enquiry-share';
import { featureOn, useFeatures } from '@/lib/features';
import { planUnits, roomRows } from '@/lib/plan-view-model';
import { space } from '@/theme';
import { FilterChip, Tabs } from '../Display';
import { EmptyState } from '../EmptyState';
import { PLAN_APP, STEP_WORDS } from '../plans/copy';
import { PlanChecks } from '../plans/PlanChecks';
import { PlanIso } from '../plans/PlanIso';
import { PlanView2D } from '../plans/PlanView2D';
import { RoomList } from '../plans/RoomList';
import { PushedScreen } from '../PushedScreen';
import { ErrorState, Skeleton } from '../States';
import { Text } from '../Text';
import { PROJECT_SHARE } from './copy';

type Load =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'gone' }
  | { status: 'ready'; plan: ConversationPlan };

/**
 * A home plan the homeowner shared with this conversation, as the professional reads it
 * (`GET /plans/by-conversation/{conversationId}/{planId}`, DS-061): the current version, to look at
 * only. No editing, no comments and no pictures: the share gives none of those.
 */
export function ReceivedPlanScreen({
  planId,
  conversationId,
}: {
  planId: string;
  conversationId: string;
}) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    enquiryShareApi.plan(conversationId, planId).then(
      (plan) => live && setLoad({ status: 'ready', plan }),
      (e: unknown) =>
        live && setLoad({ status: e instanceof ApiError && e.status === 404 ? 'gone' : 'failed' }),
    );
    return () => {
      live = false;
    };
  }, [conversationId, planId, attempt]);

  if (load.status === 'ready') return <ReceivedPlan plan={load.plan} />;
  return (
    <PushedScreen title={PROJECT_SHARE.planTitle}>
      {load.status === 'gone' ? (
        <EmptyState icon="status-unavailable" title={PROJECT_SHARE.planGone} body="" />
      ) : load.status === 'failed' ? (
        <ErrorState
          title={PLAN_APP.error}
          message={PROJECT_SHARE.loadFailedBody}
          onRetry={() => {
            setLoad({ status: 'loading' });
            setAttempt((a) => a + 1);
          }}
        />
      ) : (
        <View testID="received-plan-loading">
          <Skeleton preset="row" />
          <Skeleton preset="row" />
        </View>
      )}
    </PushedScreen>
  );
}

type Tab = 'plan' | 'rooms' | 'iso' | 'checks';

function ReceivedPlan({ plan: shared }: { plan: ConversationPlan }) {
  const plan = shared.scene;
  const levels = useMemo(() => [...plan.levels].sort((a, b) => a.order - b.order), [plan]);
  const [levelId, setLevelId] = useState(levels[0]!.id);
  const [tab, setTab] = useState<Tab>('plan');
  const [selected, setSelected] = useState<string | null>(null);
  const scaleGate = featureOn(useFeatures(), 'mvx_plan_scale_gate');
  const rows = useMemo(
    () => roomRows(plan, planUnits(plan), [], { scaleGate }).filter((r) => r.level_id === levelId),
    [plan, levelId, scaleGate],
  );
  return (
    <PushedScreen title={shared.title}>
      <Text variant="bodyLg" tone="secondary" testID="received-plan-line">
        {PROJECT_SHARE.planFrom(
          shared.homeowner_first_name,
          shared.version,
          shared.sent_version,
          STEP_WORDS[shared.status],
        )}
      </Text>
      <Tabs
        tabs={[
          { key: 'plan', label: PLAN_APP.tabs.plan },
          { key: 'rooms', label: PLAN_APP.tabs.rooms },
          { key: 'iso', label: PLAN_APP.tabs.iso },
          { key: 'checks', label: PLAN_APP.tabs.checks },
        ]}
        value={tab}
        onChange={setTab}
      />
      {levels.length > 1 && tab !== 'checks' ? (
        <View style={styles.levels} accessibilityLabel={PLAN_APP.level}>
          {levels.map((l) => (
            <FilterChip
              key={l.id}
              single
              label={l.name}
              selected={l.id === levelId}
              onPress={() => setLevelId(l.id)}
            />
          ))}
        </View>
      ) : null}
      {tab === 'plan' ? (
        <PlanView2D
          plan={plan}
          levelId={levelId}
          rows={rows}
          selectedRoomId={selected}
          onSelectRoom={setSelected}
        />
      ) : null}
      {tab === 'rooms' ? (
        <RoomList rows={rows} selectedRoomId={selected} onSelectRoom={setSelected} />
      ) : null}
      {tab === 'iso' ? <PlanIso plan={plan} levelId={levelId} /> : null}
      {tab === 'checks' ? <PlanChecks plan={plan} findings={shared.findings} /> : null}
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  levels: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});
