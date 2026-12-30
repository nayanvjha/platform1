import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { z } from 'zod';
import { ListRow } from '@/components/Display';
import { communityFollowsApi, questionsOn } from '@/lib/community-follows';
import { useFeatures } from '@/lib/features';
import { useKeptCounts } from '@/lib/kept-counts';
import { HOMES } from './homes-copy';
import { t } from '@/lib/t';
import { useLocale } from '@/lib/i18n';

const Waiting = z.object({ n: z.number().int().nonnegative(), more: z.boolean() });

/**
 * PT-09: the way into Questions from the professional's Home and Leads. Behind its own switch, so
 * a professional who has no Leads page can still answer. A read that fails leaves the plain way in.
 */
export function ProQuestionsEntry() {
  useLocale();
  const on = questionsOn(useFeatures());
  const [heard, setHeard] = useState<z.infer<typeof Waiting> | null>(null);
  const [failed, setFailed] = useState(false);
  const { kept, keep } = useKeptCounts('pro-questions-waiting', Waiting);
  const waiting = heard ?? (failed ? null : (kept ?? null));
  useFocusEffect(
    useCallback(() => {
      if (!on) return;
      communityFollowsApi.forPro('waiting').then(
        (p) => {
          const now = { n: p.data.length, more: p.next_cursor !== null };
          setHeard(now);
          keep(now);
        },
        () => setFailed(true),
      );
    }, [on, keep]),
  );
  if (!on) return null;
  return (
    <ListRow
      testID="pro-questions-entry"
      title={t('home.pro.questions')}
      supporting={
        waiting === null
          ? kept === undefined && !failed
            ? ' '
            : t('home.pro.questions_line')
          : waiting.n === 0
            ? t('home.pro.questions_none')
            : t(waiting.more ? 'home.pro.questions_more' : 'home.pro.questions_n', { n: waiting.n })
      }
      icon="messages"
      onPress={() => router.push('/pro/questions')}
    />
  );
}
