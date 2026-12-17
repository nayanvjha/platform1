import { safePartQuestion } from '@tatva/design';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Banner } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import {
  actError,
  partProposalsApi,
  QUESTION_FALLBACK,
  type ReviewAct,
  usePartProposalAccess,
} from '@/lib/part-proposals';
import { space } from '@/theme';
import { PART_PROPOSAL as T } from './copy';
import { proposalHref } from './WaitingForYou';

/**
 * Ask Tatva AI to change one saved piece, from the piece itself. The answer is a proposal (its own
 * review screen opens, where the person accepts or rejects it), a question, or "that is a plan
 * change". Nothing on the plan changes here. Tatva AI reads the saved plan, so the piece has to be
 * saved first. Not drawn while part proposals or plan edits from the phone are off.
 */
export function AskPiece({
  planId,
  version,
  pieceId,
  unsaved,
}: {
  planId: string;
  version: number;
  pieceId: string;
  /** The editor holds changes the server has not seen. */
  unsaved: boolean;
}) {
  const { decide } = usePartProposalAccess();
  const [words, setWords] = useState('');
  // What was asked before a question came back: the server keeps no memory, so the answer is sent
  // with the request it answers.
  const [asked, setAsked] = useState('');
  const [act, setAct] = useState<ReviewAct>({ kind: 'idle' });
  if (!decide) return null;
  if (unsaved)
    return (
      <View style={styles.block}>
        <Text variant="label">{T.askPieceHeading}</Text>
        <Text variant="small" tone="secondary" testID="ask-piece-save-first">
          {T.askSaveFirst}
        </Text>
      </View>
    );

  const busy = act.kind === 'busy';
  const ask = async () => {
    const typed = words.trim();
    if (!typed || busy) return;
    const message = [asked, typed].filter(Boolean).join('. ').slice(0, 600);
    setAct({ kind: 'busy', what: 'ask' });
    try {
      const r = await partProposalsApi.propose(planId, {
        base_version: version,
        object_id: pieceId,
        message,
      });
      if (r.kind === 'proposal') {
        setWords('');
        setAsked('');
        setAct({ kind: 'idle' });
        router.push(proposalHref({ plan_id: planId, proposal_id: r.proposal.proposal_id }));
      } else if (r.kind === 'question') {
        setAsked(message);
        setWords('');
        setAct({ kind: 'question', text: safePartQuestion(r.question, QUESTION_FALLBACK) });
      } else setAct({ kind: 'route' });
    } catch (e) {
      setAct({ kind: 'error', error: actError(e) });
    }
  };

  return (
    <View style={styles.block}>
      <TextField
        label={T.askPieceHeading}
        placeholder={T.askPlaceholder}
        value={words}
        onChangeText={setWords}
        maxLength={600}
        multiline
        testID="ask-piece-field"
      />
      {act.kind === 'question' ? (
        <Banner tone="neutral" title={T.question} message={act.text} />
      ) : null}
      {act.kind === 'route' ? <Banner tone="neutral" title={T.routeHere} /> : null}
      {act.kind === 'error' ? <Banner tone="neutral" title={T.errors[act.error]} /> : null}
      <Button
        label={T.askSend}
        variant="secondary"
        loading={busy}
        loadingLabel={T.asking}
        disabled={!words.trim()}
        onPress={() => void ask()}
        testID="ask-piece-send"
      />
    </View>
  );
}

const styles = StyleSheet.create({ block: { gap: space[8], paddingTop: space[8] } });
