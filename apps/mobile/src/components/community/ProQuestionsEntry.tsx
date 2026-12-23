import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ListRow } from '@/components/Display';
import { communityFollowsApi, questionsOn } from '@/lib/community-follows';
import { useFeatures } from '@/lib/features';
import { HOMES } from './homes-copy';

/**
 * PT-09: the way into Questions from the professional's Home and Leads. Behind its own switch, so
 * a professional who has no Leads page can still answer. A read that fails leaves the plain way in.
 */
export function ProQuestionsEntry() {
  const on = questionsOn(useFeatures());
  const [waiting, setWaiting] = useState<{ n: number; more: boolean } | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!on) return;
      communityFollowsApi.forPro('waiting').then(
        (p) => setWaiting({ n: p.data.length, more: p.next_cursor !== null }),
        () => undefined,
      );
    }, [on]),
  );
  if (!on) return null;
  return (
    <ListRow
      testID="pro-questions-entry"
      title={HOMES.proEntry}
      supporting={
        waiting === null
          ? HOMES.proEntryBody
          : waiting.n === 0
            ? HOMES.proNoneWaiting
            : HOMES.proWaiting(waiting.n, waiting.more)
      }
      icon="messages"
      onPress={() => router.push('/pro/questions')}
    />
  );
}
