import type { BudgetBandView, ProvenanceKind, VerifiedPrice } from '@tatva/contracts';
import { StyleSheet, View } from 'react-native';
import { color, space } from '@/theme';
import { workspaceColor } from '@/theme/workspace';
import { Stack } from '../Layout';
import { Text } from '../Text';
import {
  BudgetBandChip,
  CreateDisc,
  CreateTile,
  ExpertAnswerCard,
  LabelChip,
  PriceChip,
  QuestionCard,
  SmcSkeleton,
  StateBlock,
  SuggestionCard,
  type SmcTheme,
  type StateKind,
  type SuggestionState,
} from './SmcParts';

// Kit sample values only. Never shown in staging or production builds.
const PRICE: VerifiedPrice = {
  amount_paise: 4_250_000,
  currency: 'INR',
  price_type: 'mrp',
  city: 'bengaluru',
  city_name: 'Bengaluru',
  source_label: 'Sample brand price list',
  as_of: '2026-12-01',
};
const BAND: BudgetBandView = {
  state: 'shown',
  scope: 'room',
  low_paise: 12_000_000,
  high_paise: 18_000_000,
  as_of: '2026-12-01',
  basis: 'Sample basis line',
};
const KINDS: ProvenanceKind[] = [
  'real_project',
  'tatva_ai',
  'provider_ai',
  'licensed',
  'catalogue_item',
];
const SUGGESTIONS: SuggestionState[] = ['proposed', 'applied', 'dismissed', 'failed'];
const STATES: StateKind[] = ['empty', 'offline', 'error', 'not_set_up', 'not_available'];

function Parts({ theme, toast }: { theme: SmcTheme; toast: (text: string) => void }) {
  const ground = theme === 'workspace' ? workspaceColor.bgPage : color.bgPage;
  return (
    <View style={[styles.frame, { backgroundColor: ground }]}>
      <Stack gap={12}>
        <Text variant="label">
          {theme === 'workspace' ? 'Tatva AI workspace theme' : 'Default theme'}
        </Text>
        <Text variant="label">LabelChip</Text>
        <View style={styles.row}>
          {KINDS.map((k) => (
            <LabelChip
              key={k}
              kind={k}
              provider={k === 'provider_ai' ? 'Sample provider' : null}
              theme={theme}
            />
          ))}
        </View>
        <Text variant="label">PriceChip and BudgetBandChip</Text>
        <View style={styles.row}>
          <PriceChip price={PRICE} onEnquire={() => toast('Enquire')} theme={theme} />
          <PriceChip price={null} onEnquire={() => toast('Enquire')} theme={theme} />
          <BudgetBandChip band={BAND} theme={theme} />
          <BudgetBandChip band={{ state: 'pending', scope: 'board' }} theme={theme} />
        </View>
        <Text variant="label">SuggestionCard</Text>
        {SUGGESTIONS.map((s) => (
          <SuggestionCard
            key={s}
            title="Swap the ceiling light for a warmer pendant"
            why="Your board leans warm"
            state={s}
            onApply={() => toast('Apply')}
            onUndo={() => toast('Undo')}
            onDismiss={() => toast('Dismiss')}
            onRetry={() => toast('Retry')}
            theme={theme}
          />
        ))}
        <Text variant="label">QuestionCard and ExpertAnswerCard</Text>
        <QuestionCard
          asker="Sample member"
          question="Will a grey sofa work with teak flooring?"
          tags={['Living room', 'Colour']}
          answerCount={3}
          onOpen={() => toast('Open question')}
          theme={theme}
        />
        <ExpertAnswerCard
          professional="Sample architect three"
          practice="Sample practice"
          answer="Yes, if the cushions pick up the warm tone of the wood."
          onOpen={() => toast('Open answer')}
          theme={theme}
        />
        <Text variant="label">CreateTile and CreateDisc</Text>
        <View style={styles.row}>
          <CreateTile
            icon="add"
            label="New board"
            line="Collect pictures and products"
            onPress={() => toast('New board')}
            theme={theme}
          />
          <CreateDisc onPress={() => toast('Create')} theme={theme} />
        </View>
        <Text variant="label">StateBlock</Text>
        {STATES.map((k) => (
          <StateBlock
            key={k}
            kind={k}
            body="Sample line for this state."
            onRetry={() => toast('Retry')}
            theme={theme}
          />
        ))}
        <Text variant="label">SmcSkeleton</Text>
        <SmcSkeleton variant="list" count={2} theme={theme} />
      </Stack>
    </View>
  );
}

/** SMC-17 kit gallery entries: the shared Studio and community parts in both themes. */
export function SmcKit({ toast }: { toast: (text: string) => void }) {
  return (
    <Stack gap={16}>
      <Parts theme="default" toast={toast} />
      <Parts theme="workspace" toast={toast} />
    </Stack>
  );
}

const styles = StyleSheet.create({
  frame: { padding: space[16] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});
